import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  CURATED_MAP_IDS,
  DEFAULT_AI_MUTATORS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  loadCuratedMap,
  type CuratedMapId,
  type Mutators,
  type PlayerId,
} from "@winter-quarters/core-sim";
import { randomRoomCode } from "./codes.js";
import { GRACE_MS, MATCH_START_COUNTDOWN_MS, QUICK_PLAY_MS } from "./constants.js";
import { AuthoritativeMatch, sendJson } from "./match.js";
import type { ClientMessage, ServerMessage } from "./protocol.js";
import { resolveClientDist, serveClient } from "./static.js";

export interface GameServerOptions {
  readonly port?: number;
  readonly host?: string;
  /** Frozen clock for tests. Production leaves this unset and ticks with Date.now. */
  readonly now?: number;
  readonly autoTick?: boolean;
  readonly quickPlayMs?: number;
  readonly graceMs?: number;
  /** Humans required to start a Live Quick Play table. The public default is 4. */
  readonly quickPlayPlayers?: number;
  readonly nextCode?: () => string;
  readonly nextHazardSeed?: () => number;
  /** Vite `client/dist`. When present, the same port serves the game UI. */
  readonly clientDist?: string;
}

export interface RunningServer {
  readonly port: number;
  readonly host: string;
  readonly url: string;
  readonly clientDist: string | null;
  /** Advance the authoritative clock. Live tables resolve after deadline + grace. */
  tick(now: number): void;
  close(): Promise<void>;
}

interface SeatBinding {
  match: AuthoritativeMatch;
  playerId: PlayerId;
}

interface WaitingRoom {
  code: string;
  mapId: CuratedMapId;
  playerCount: number;
  mutators: Mutators;
  live: boolean;
  sockets: WebSocket[];
  match: AuthoritativeMatch | null;
  /** When set, the table is full and the 3-2-1 countdown is running. */
  countdownEndsAt: number | null;
  lastCountdownSec: number | null;
}

interface QueueEntry {
  socket: WebSocket;
  mapId: CuratedMapId;
}

interface PendingQuickStart {
  mapId: CuratedMapId;
  sockets: WebSocket[];
  countdownEndsAt: number;
  lastCountdownSec: number | null;
}

/**
 * HTTP + WebSocket table server. Quick Play is a public queue with a 35s
 * clock and a 2s grace buffer. Async Friends tables use a 4-character code
 * and resolve when the last human locks in.
 */
export async function startGameServer(options: GameServerOptions = {}): Promise<RunningServer> {
  const quickPlayMs = options.quickPlayMs ?? QUICK_PLAY_MS;
  const graceMs = options.graceMs ?? GRACE_MS;
  const quickPlayPlayers = options.quickPlayPlayers ?? 4;
  const nextCode = options.nextCode ?? (() => randomRoomCode());
  let hazardSerial = 1;
  const nextHazardSeed = options.nextHazardSeed ?? (() => (hazardSerial = (hazardSerial + 1) >>> 0));
  let now = options.now ?? Date.now();
  let matchSerial = 1;

  const matches = new Set<AuthoritativeMatch>();
  const rooms = new Map<string, WaitingRoom>();
  const queues = new Map<string, QueueEntry[]>();
  const pendingQuickStarts: PendingQuickStart[] = [];
  const binding = new WeakMap<WebSocket, SeatBinding>();
  const host = ipv4Host(options.host ?? "127.0.0.1");
  const clientDist = resolveClientDist(options.clientDist);

  const httpServer = createServer((req, res) => {
    void handleHttp(req, res);
  });
  const wss = new WebSocketServer({ server: httpServer, host });
  wss.on("error", (error) => {
    console.error(error);
  });

  function handleTick(next: number): void {
    now = next;
    for (const match of matches) match.tick(now);
    for (const room of rooms.values()) {
      if (room.match || room.countdownEndsAt === null) continue;
      const remainingMs = room.countdownEndsAt - now;
      const sec = Math.max(1, Math.ceil(remainingMs / 1000));
      if (remainingMs <= 0) {
        beginRoomMatch(room);
        continue;
      }
      if (room.lastCountdownSec !== sec) {
        room.lastCountdownSec = sec;
        broadcastRoom(room);
      }
    }
    for (let index = pendingQuickStarts.length - 1; index >= 0; index -= 1) {
      const pending = pendingQuickStarts[index]!;
      const remainingMs = pending.countdownEndsAt - now;
      const sec = Math.max(1, Math.ceil(remainingMs / 1000));
      if (remainingMs <= 0) {
        pendingQuickStarts.splice(index, 1);
        beginQuickMatch(pending.mapId, pending.sockets);
        continue;
      }
      if (pending.lastCountdownSec !== sec) {
        pending.lastCountdownSec = sec;
        broadcastQueued(pending.mapId, pending.sockets.length, quickPlayPlayers, sec);
      }
    }
  }

  const timer =
    options.autoTick === false
      ? null
      : setInterval(() => handleTick(Date.now()), 200);
  timer?.unref();

  async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/health") {
        return json(res, 200, { ok: true, quickPlayMs: QUICK_PLAY_MS, graceMs: GRACE_MS });
      }
      if (req.method === "POST" && url.pathname === "/rooms") {
        const body = await readJson(req);
        const room = openRoom(body);
        if (typeof room === "string") return json(res, 400, { error: room });
        return json(res, 201, {
          code: room.code,
          mapId: room.mapId,
          playerCount: room.playerCount,
          mode: room.live ? "live" : "async",
        });
      }
      const roomMatch = url.pathname.match(/^\/rooms\/([A-Za-z0-9]{4})$/);
      if (req.method === "GET" && roomMatch) {
        const room = rooms.get(roomMatch[1]!.toUpperCase());
        if (!room) return json(res, 404, { error: "unknown room" });
        return json(res, 200, {
          code: room.code,
          mapId: room.mapId,
          playerCount: room.playerCount,
          seated: room.match ? room.match.seats.filter((seat) => seat.connected).length : room.sockets.length,
          needed: room.playerCount,
        });
      }
      if (clientDist && serveClient(clientDist, req, res, url.pathname)) return;
      json(res, 404, { error: "not found" });
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : "bad request" });
    }
  }

  function openRoom(body: unknown): WaitingRoom | string {
    if (!isRecord(body)) return "expected a JSON object";
    const mapId = body["mapId"];
    if (!isCuratedMapId(mapId)) return "unknown map";
    const playerCount = body["playerCount"];
    if (typeof playerCount !== "number" || !Number.isInteger(playerCount)) return "playerCount is required";
    if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
      return `playerCount must be ${MIN_PLAYERS} to ${MAX_PLAYERS}`;
    }
    const map = loadCuratedMap(mapId);
    if (!map.spawnLayouts.some((layout) => layout.playerCount === playerCount)) {
      return `no ${playerCount}-player layout on ${mapId}`;
    }
    const mode = body["mode"] === "live" ? "live" : "async";
    const mutators = mergeMutators(body["mutators"]);
    let code = nextCode().toUpperCase();
    for (let attempt = 0; attempt < 8 && rooms.has(code); attempt += 1) code = nextCode().toUpperCase();
    if (rooms.has(code)) return "could not allocate a room code";
    if (code.length !== 4) return "room codes must be 4 characters";
    const room: WaitingRoom = {
      code,
      mapId,
      playerCount,
      mutators,
      live: mode === "live",
      sockets: [],
      match: null,
      countdownEndsAt: null,
      lastCountdownSec: null,
    };
    rooms.set(code, room);
    return room;
  }

  wss.on("connection", (socket) => {
    socket.on("message", (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        sendJson(socket, { type: "error", message: "invalid JSON" } satisfies ServerMessage);
        return;
      }
      handleSocket(socket, message);
    });
    socket.on("close", () => {
      const seat = binding.get(socket);
      if (!seat) {
        for (const queue of queues.values()) {
          const index = queue.findIndex((entry) => entry.socket === socket);
          if (index >= 0) queue.splice(index, 1);
        }
        for (const room of rooms.values()) {
          room.sockets = room.sockets.filter((waiting) => waiting !== socket);
        }
        return;
      }
      if (seat.match.seatBySocket(socket)?.playerId === seat.playerId) {
        seat.match.disconnect(seat.playerId, now);
      }
    });
  });

  function handleSocket(socket: WebSocket, message: unknown): void {
    if (!isRecord(message) || typeof message["type"] !== "string") {
      sendJson(socket, { type: "error", message: "unknown message" });
      return;
    }
    const type = message["type"];
    if (type === "resume") {
      const token = message["token"];
      if (typeof token !== "string") {
        sendJson(socket, { type: "error", message: "token is required" });
        return;
      }
      for (const match of matches) {
        const seat = match.seatByToken(token);
        if (!seat) continue;
        const previous = seat.socket;
        binding.set(socket, { match, playerId: seat.playerId });
        match.resume(seat.playerId, socket);
        if (previous && previous !== socket) {
          binding.delete(previous);
          previous.close();
        }
        return;
      }
      sendJson(socket, { type: "error", message: "unknown seat" });
      return;
    }
    if (binding.get(socket) && type === "lock_orders") {
      const seat = binding.get(socket)!;
      if (seat.match.seatBySocket(socket)?.playerId !== seat.playerId) {
        sendJson(socket, { type: "error", message: "this seat is attached to another connection" });
        return;
      }
      const error = seat.match.lock(seat.playerId, message["orders"], now);
      if (error) sendJson(socket, { type: "error", message: error });
      return;
    }
    if (type === "quick_play") {
      const mapId = message["mapId"];
      if (!isCuratedMapId(mapId)) {
        sendJson(socket, { type: "error", message: "unknown map" });
        return;
      }
      enqueue(socket, mapId);
      return;
    }
    if (type === "create_room") {
      const room = openRoom(message);
      if (typeof room === "string") {
        sendJson(socket, { type: "error", message: room });
        return;
      }
      joinRoom(socket, room);
      return;
    }
    if (type === "join_room") {
      const code = typeof message["code"] === "string" ? message["code"].toUpperCase() : "";
      const room = rooms.get(code);
      if (!room) {
        sendJson(socket, { type: "error", message: "unknown room" });
        return;
      }
      joinRoom(socket, room);
      return;
    }
    sendJson(socket, { type: "error", message: "unknown message" });
  }

  function enqueue(socket: WebSocket, mapId: CuratedMapId): void {
    const queue = queues.get(mapId) ?? [];
    if (!queue.some((entry) => entry.socket === socket)) queue.push({ socket, mapId });
    queues.set(mapId, queue);
    if (queue.length < quickPlayPlayers) {
      broadcastQueued(mapId, queue.length, quickPlayPlayers, null);
      return;
    }
    const starters = queue.splice(0, quickPlayPlayers).map((entry) => entry.socket);
    const pending: PendingQuickStart = {
      mapId,
      sockets: starters,
      countdownEndsAt: now + MATCH_START_COUNTDOWN_MS,
      lastCountdownSec: 3,
    };
    pendingQuickStarts.push(pending);
    broadcastQueued(mapId, starters.length, quickPlayPlayers, 3);
  }

  function beginQuickMatch(mapId: CuratedMapId, sockets: readonly WebSocket[]): void {
    const match = createMatch(mapId, quickPlayPlayers, { ...DEFAULT_AI_MUTATORS }, true);
    sockets.forEach((socket, index) => {
      const seat = match.bind(index, socket);
      binding.set(socket, { match, playerId: seat.playerId });
    });
    match.publish("planning");
  }

  function broadcastQueued(
    mapId: string,
    waiting: number,
    needed: number,
    countdown: number | null,
  ): void {
    const message = {
      type: "queued",
      mapId,
      waiting,
      needed,
      countdown,
    } satisfies ServerMessage;
    const queue = queues.get(mapId) ?? [];
    for (const entry of queue) sendJson(entry.socket, message);
    for (const pending of pendingQuickStarts) {
      if (pending.mapId !== mapId) continue;
      for (const socket of pending.sockets) sendJson(socket, message);
    }
  }

  function joinRoom(socket: WebSocket, room: WaitingRoom): void {
    if (room.match || room.countdownEndsAt !== null) {
      sendJson(socket, { type: "error", message: "room is already full" });
      return;
    }
    if (room.sockets.includes(socket)) return;
    if (room.sockets.length >= room.playerCount) {
      sendJson(socket, { type: "error", message: "room is already full" });
      return;
    }
    room.sockets.push(socket);
    broadcastRoom(room);
    if (room.sockets.length < room.playerCount) return;
    room.countdownEndsAt = now + MATCH_START_COUNTDOWN_MS;
    room.lastCountdownSec = 3;
    broadcastRoom(room);
  }

  function beginRoomMatch(room: WaitingRoom): void {
    if (room.match) return;
    room.countdownEndsAt = null;
    room.lastCountdownSec = null;
    const match = createMatch(room.mapId, room.playerCount, room.mutators, room.live);
    room.match = match;
    room.sockets.forEach((waiting, index) => {
      const seat = match.bind(index, waiting);
      binding.set(waiting, { match, playerId: seat.playerId });
    });
    match.publish("planning");
  }

  function broadcastRoom(room: WaitingRoom): void {
    const countdown =
      room.countdownEndsAt === null
        ? null
        : Math.max(1, Math.ceil((room.countdownEndsAt - now) / 1000));
    const message = {
      type: "room",
      code: room.code,
      mapId: room.mapId,
      playerCount: room.playerCount,
      seated: room.sockets.length,
      countdown: room.countdownEndsAt === null ? null : countdown,
    } satisfies ServerMessage;
    for (const socket of room.sockets) sendJson(socket, message);
  }

  function createMatch(
    mapId: CuratedMapId,
    playerCount: number,
    mutators: Mutators,
    live: boolean,
  ): AuthoritativeMatch {
    const match = new AuthoritativeMatch({
      matchId: `m${matchSerial++}`,
      mapId,
      playerCount,
      mutators,
      live,
      quickPlayMs,
      graceMs,
      now,
      hazardSeed: nextHazardSeed(),
    });
    matches.add(match);
    return match;
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(options.port ?? 0, host, () => resolve());
  });
  const address = httpServer.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const advertise = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;

  return {
    port,
    host,
    url: `http://${advertise}:${port}`,
    clientDist,
    tick: handleTick,
    async close() {
      if (timer) clearInterval(timer);
      for (const client of wss.clients) client.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

/** Node cannot resolve bracketed `[::]`. Bind the IPv4 any-address instead. */
export function ipv4Host(value: string | undefined): string {
  const host = value?.trim();
  if (!host || host === "::" || host === "[::]") return "0.0.0.0";
  return host;
}

function mergeMutators(value: unknown): Mutators {
  const base = { ...DEFAULT_AI_MUTATORS };
  if (!isRecord(value)) return base;
  for (const key of ["blizzards", "freezingRivers", "shiftingBlockades", "wildernessFog", "longWinter"] as const) {
    const flag = value[key];
    if (typeof flag === "boolean") base[key] = flag;
  }
  return base;
}

function isCuratedMapId(value: unknown): value is CuratedMapId {
  return typeof value === "string" && (CURATED_MAP_IDS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      if (chunks.reduce((sum, part) => sum + part.length, 0) > 100_000) {
        reject(new Error("body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (text.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text) as unknown);
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}
