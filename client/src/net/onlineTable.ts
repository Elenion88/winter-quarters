import { useSyncExternalStore } from "react";
import type { CuratedMapId } from "@winter-quarters/core-sim";
import {
  gameServerWs,
  parseServerMessage,
  type ClientMessage,
  type PlayerView,
  type ServerMessage,
} from "./messages.js";
import { clearSeatToken, loadSeatToken, saveSeatToken } from "./seatStore.js";

export interface TableModel {
  readonly view: PlayerView;
  readonly screen: "planning" | "replay" | "holding" | "victory";
  readonly replayEvents: PlayerView["events"];
  /** Planning-phase board captured when dispatch begins, for unspoiled replay. */
  readonly replayFromView: PlayerView | null;
  readonly queuedPlanning: PlayerView | null;
  readonly replayDone: boolean;
}

export interface OnlineSnapshot {
  readonly phase: "off" | "connecting" | "queued" | "room" | "table";
  readonly link: "idle" | "connecting" | "open" | "closed";
  readonly error: string | null;
  readonly statusLine: string;
  readonly resuming: boolean;
  readonly queued: { readonly mapId: string; readonly waiting: number; readonly needed: number } | null;
  readonly queuedCountdown: number | null;
  readonly room: {
    readonly code: string;
    readonly mapId: string;
    readonly playerCount: number;
    readonly seated: number;
    readonly countdown: number | null;
  } | null;
  readonly code: string | null;
  readonly table: TableModel | null;
}

const INITIAL: OnlineSnapshot = {
  phase: "off",
  link: "idle",
  error: null,
  statusLine: "",
  resuming: false,
  queued: null,
  queuedCountdown: null,
  room: null,
  code: null,
  table: null,
};

let snapshot: OnlineSnapshot = INITIAL;
const listeners = new Set<() => void>();

function emit(next: OnlineSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

class GameConnection {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private lastHello: ClientMessage | null = null;
  private pendingLock: ClientMessage | null = null;
  private closedByUser = false;
  private retry: ReturnType<typeof setTimeout> | null = null;

  hello(message: ClientMessage): void {
    this.closedByUser = false;
    this.token = null;
    this.lastHello = message;
    this.pendingLock = null;
    clearSeatToken();
    this.reopen();
  }

  resume(token: string): void {
    this.closedByUser = false;
    this.token = token;
    this.lastHello = null;
    this.pendingLock = null;
    this.reopen();
  }

  lock(orders: unknown): void {
    const message: ClientMessage = { type: "lock_orders", orders };
    this.pendingLock = message;
    this.transmit(message);
  }

  settleLock(): void {
    this.pendingLock = null;
  }

  forget(): void {
    this.token = null;
    this.lastHello = null;
    this.pendingLock = null;
    clearSeatToken();
  }

  leave(): void {
    this.closedByUser = true;
    this.token = null;
    this.lastHello = null;
    this.pendingLock = null;
    clearSeatToken();
    if (this.retry) clearTimeout(this.retry);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    emit(INITIAL);
  }

  /** Pull a fresh table after the app returns. The seat token is the only credential. */
  sync(): void {
    if (this.closedByUser) return;
    if (!this.token) {
      const stored = loadSeatToken();
      if (stored) this.token = stored;
    }
    if (!this.token && !this.lastHello) return;
    const ws = this.ws;
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      this.open();
      return;
    }
    if (ws.readyState === WebSocket.OPEN && this.token) {
      this.transmit({ type: "resume", token: this.token });
    }
  }

  private reopen(): void {
    if (this.retry) clearTimeout(this.retry);
    const previous = this.ws;
    this.ws = null;
    previous?.close();
    this.open();
  }

  private open(): void {
    emit({ ...snapshot, link: "connecting" });
    const ws = new WebSocket(gameServerWs());
    this.ws = ws;
    ws.addEventListener("open", () => {
      if (this.ws !== ws) return;
      emit({ ...snapshot, link: "open", error: null });
      if (this.token) this.transmit({ type: "resume", token: this.token });
      else if (this.lastHello) this.transmit(this.lastHello);
      if (this.pendingLock) this.transmit(this.pendingLock);
    });
    ws.addEventListener("message", (event) => {
      if (this.ws !== ws) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data)) as unknown;
      } catch {
        return;
      }
      const message = parseServerMessage(parsed);
      if (!message) return;
      accept(message, (token) => {
        this.token = token;
      });
    });
    ws.addEventListener("close", () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closedByUser) return;
      emit({
        ...snapshot,
        link: "closed",
        statusLine: this.token ? "Reconnecting…" : "Connection lost",
      });
      if (this.token || this.lastHello) {
        this.retry = setTimeout(() => this.open(), 1000);
      }
    });
  }

  private transmit(message: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(message));
  }
}

const connection = new GameConnection();
let booted = false;

export function bootOnline(): void {
  if (booted) return;
  booted = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") connection.sync();
  });
  const token = loadSeatToken();
  if (!token) return;
  emit({
    ...INITIAL,
    phase: "connecting",
    link: "connecting",
    resuming: true,
    statusLine: "Rejoining your table…",
  });
  connection.resume(token);
}

export function quickPlay(mapId: CuratedMapId): void {
  emit({
    ...INITIAL,
    phase: "connecting",
    link: "connecting",
    statusLine: "Finding a live table…",
  });
  connection.hello({ type: "quick_play", mapId });
}

export function createRoom(options: {
  mapId: CuratedMapId;
  playerCount: number;
  wildernessFog: boolean;
}): void {
  emit({
    ...INITIAL,
    phase: "connecting",
    link: "connecting",
    statusLine: "Opening a friends table…",
  });
  connection.hello({
    type: "create_room",
    mapId: options.mapId,
    playerCount: options.playerCount,
    mode: "async",
    mutators: { wildernessFog: options.wildernessFog },
  });
}

export function joinRoom(code: string): void {
  emit({
    ...INITIAL,
    phase: "connecting",
    link: "connecting",
    code: code.toUpperCase(),
    statusLine: "Joining the table…",
  });
  connection.hello({ type: "join_room", code: code.toUpperCase() });
}

export function leaveOnline(): void {
  connection.leave();
}

export function lockOnlineOrders(orders: unknown): void {
  connection.lock(orders);
}

export function finishOnlineReplay(): void {
  const table = snapshot.table;
  if (!table) return;
  if (table.view.winnerId !== null) {
    emit({
      ...snapshot,
      table: {
        ...table,
        screen: "victory",
        replayEvents: [],
        replayFromView: null,
        replayDone: true,
      },
    });
    return;
  }
  if (table.queuedPlanning) {
    emit({
      ...snapshot,
      error: null,
      table: {
        view: table.queuedPlanning,
        screen: table.queuedPlanning.winnerId ? "victory" : "planning",
        replayEvents: [],
        replayFromView: null,
        queuedPlanning: null,
        replayDone: false,
      },
    });
    return;
  }
  emit({
    ...snapshot,
    table: {
      ...table,
      screen: "holding",
      replayDone: true,
      replayEvents: table.view.events,
      replayFromView: null,
    },
  });
}

function accept(message: ServerMessage, remember: (token: string) => void): void {
  if (message.type === "error") {
    connection.settleLock();
    if (message.message === "unknown seat") {
      connection.forget();
      emit({
        ...INITIAL,
        error: "That table has already closed.",
      });
      return;
    }
    if (snapshot.phase === "connecting" || snapshot.phase === "off") {
      emit({ ...INITIAL, error: message.message });
      return;
    }
    emit({ ...snapshot, error: message.message });
    return;
  }
  if (message.type === "queued") {
    const countdown = message.countdown ?? null;
    emit({
      ...snapshot,
      phase: "queued",
      error: null,
      resuming: false,
      statusLine:
        countdown != null && countdown > 0
          ? `Table full — starting in ${countdown}`
          : `Waiting for commanders · ${message.waiting}/${message.needed}`,
      queued: message,
      queuedCountdown: countdown,
      table: null,
    });
    return;
  }
  if (message.type === "room") {
    const countdown = message.countdown ?? null;
    emit({
      ...snapshot,
      phase: "room",
      error: null,
      resuming: false,
      code: message.code,
      room: {
        code: message.code,
        mapId: message.mapId,
        playerCount: message.playerCount,
        seated: message.seated,
        countdown,
      },
      queuedCountdown: null,
      statusLine:
        countdown != null && countdown > 0
          ? `Table full — starting in ${countdown}`
          : `Share code ${message.code} · ${message.seated}/${message.playerCount} seated`,
      table: null,
    });
    return;
  }
  remember(message.token);
  saveSeatToken(message.token);
  if (message.yourOrders) connection.settleLock();
  emit({ ...snapshot, ...reduceTable(snapshot, message), error: null, resuming: false });
}

function reduceTable(
  current: OnlineSnapshot,
  view: PlayerView,
): Pick<OnlineSnapshot, "phase" | "table" | "statusLine" | "code" | "queued" | "room"> {
  const code = current.code;
  if (view.winnerId !== null && view.phase !== "dispatch") {
    return {
      phase: "table",
      code,
      queued: null,
      room: current.room,
      statusLine: "Campaign decided",
      table: {
        view,
        screen: "victory",
        replayEvents: view.events,
        replayFromView: null,
        queuedPlanning: null,
        replayDone: true,
      },
    };
  }
  if (view.phase === "dispatch" && view.events.length > 0) {
    const live = current.table;
    if (
      live &&
      live.screen === "replay" &&
      !live.replayDone &&
      live.view.matchId === view.matchId &&
      live.view.roundNumber === view.roundNumber
    ) {
      return {
        phase: "table",
        code,
        queued: null,
        room: current.room,
        statusLine: "Dispatch",
        table: { ...live, view },
      };
    }
    return {
      phase: "table",
      code,
      queued: null,
      room: current.room,
      statusLine: "Dispatch",
      table: {
        view,
        screen: "replay",
        replayEvents: view.events,
        replayFromView: live?.screen === "planning" ? live.view : live?.replayFromView ?? null,
        queuedPlanning: null,
        replayDone: false,
      },
    };
  }
  const live = current.table;
  if (live && live.screen === "replay" && !live.replayDone) {
    return {
      phase: "table",
      code,
      queued: null,
      room: current.room,
      statusLine: "Dispatch",
      table: { ...live, queuedPlanning: view },
    };
  }
  return {
    phase: "table",
    code,
    queued: null,
    room: current.room,
    statusLine: view.deadline === null ? "Async table" : "Live table",
    table: {
      view,
      screen: view.winnerId ? "victory" : "planning",
      replayEvents: [],
      replayFromView: null,
      queuedPlanning: null,
      replayDone: false,
    },
  };
}

export function useOnlineTable(): OnlineSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
