import { randomBytes } from "node:crypto";
import { WebSocket } from "ws";
import {
  generateAiOrders,
  loadCuratedMap,
  parseTurnOrderPayload,
  playerHoldsCommandArsenal,
  reinforcementIncome,
  resolveRound,
  seatsFromPersonalities,
  validateOrders,
  bootstrapAiMatch,
  type CuratedMapId,
  type DispatchEvent,
  type MapGraph,
  type MatchState,
  type Mutators,
  type PlayerId,
  type TurnOrderPayload,
  type VictoryMode,
} from "@winter-quarters/core-sim";
import { visibleTerritories } from "./fog.js";
import type { PlayerView, PublicPing, PublicSeat } from "./protocol.js";

export interface MatchSeat {
  readonly playerId: PlayerId;
  token: string;
  socket: WebSocket | null;
  connected: boolean;
  orders: TurnOrderPayload | null;
}

export interface MatchOptions {
  readonly matchId: string;
  readonly mapId: CuratedMapId;
  readonly playerCount: number;
  readonly mutators: Mutators;
  readonly live: boolean;
  readonly quickPlayMs: number;
  readonly graceMs: number;
  readonly now: number;
  readonly hazardSeed: number;
}

/**
 * Authoritative table. Combat and order legality stay in core-sim.
 * This object only decides who may lock, when the clock expires, and
 * what each socket is allowed to see.
 */
export class AuthoritativeMatch {
  readonly matchId: string;
  readonly mapId: CuratedMapId;
  readonly map: MapGraph;
  readonly live: boolean;
  readonly quickPlayMs: number;
  readonly graceMs: number;
  state: MatchState;
  readonly seats: MatchSeat[];
  phase: "planning" | "dispatch" = "planning";
  deadline: number | null = null;
  graceUntil: number | null = null;
  private pings: PublicPing[] = [];
  private events: readonly DispatchEvent[] = [];

  constructor(options: MatchOptions) {
    this.matchId = options.matchId;
    this.mapId = options.mapId;
    this.map = loadCuratedMap(options.mapId);
    this.live = options.live;
    this.quickPlayMs = options.quickPlayMs;
    this.graceMs = options.graceMs;
    const layout = this.map.spawnLayouts.find((entry) => entry.playerCount === options.playerCount);
    if (!layout) {
      throw new Error(`No ${options.playerCount}-player layout on ${options.mapId}`);
    }
    const victoryMode: VictoryMode = options.playerCount >= 4 ? "landmark_dominion" : "conquest_threshold";
    const seats = seatsFromPersonalities(["cautious_entrencer"], options.playerCount);
    const boot = bootstrapAiMatch({
      map: this.map,
      layout,
      seats,
      hazardSeed: options.hazardSeed,
      victoryMode,
      mutators: options.mutators,
    });
    this.state = {
      ...boot,
      players: boot.players.map((player) => ({ ...player, controlledBy: "human" as const })),
    };
    this.seats = seats.map((seat) => ({
      playerId: seat.playerId,
      token: randomBytes(16).toString("hex"),
      socket: null,
      connected: false,
      orders: null,
    }));
    this.openClock(options.now);
  }

  bind(index: number, socket: WebSocket): MatchSeat {
    const seat = this.seats[index];
    if (!seat) throw new Error("seat index out of range");
    seat.socket = socket;
    seat.connected = true;
    return seat;
  }

  seatByToken(token: string): MatchSeat | undefined {
    return this.seats.find((seat) => seat.token === token);
  }

  seatBySocket(socket: WebSocket): MatchSeat | undefined {
    return this.seats.find((seat) => seat.socket === socket);
  }

  /**
   * Disconnect hands the garrison to the defensive AI immediately.
   * Orders already locked this round are kept. A later resume can take
   * the seat back only while this round is still open and unlocked.
   */
  disconnect(playerId: PlayerId, now: number): void {
    const seat = this.seat(playerId);
    if (!seat) return;
    seat.connected = false;
    seat.socket = null;
    this.state = withController(this.state, playerId, "bot");
    if (this.phase === "planning" && this.winner() === null && this.everyHumanLocked()) {
      this.resolve(now);
      return;
    }
    this.publish("planning");
  }

  resume(playerId: PlayerId, socket: WebSocket): void {
    const seat = this.seat(playerId);
    if (!seat) return;
    seat.socket = socket;
    seat.connected = true;
    if (this.phase === "planning" && seat.orders === null && this.winner() === null) {
      this.state = withController(this.state, playerId, "human");
    }
    this.publish(this.phase);
  }

  lock(playerId: PlayerId, orders: unknown, now: number): string | null {
    if (this.winner() !== null) return "match is already over";
    if (this.phase !== "planning") return "orders are closed until the next planning phase";
    if (this.graceUntil !== null && now > this.graceUntil) return "planning is closed";
    const seat = this.seat(playerId);
    if (!seat) return "unknown player";
    const player = this.state.players.find((entry) => entry.playerId === playerId);
    if (player?.controlledBy !== "human") return "a defensive AI is commanding this seat";
    if (seat.orders) return "orders are already locked";

    const parsed = parseTurnOrderPayload(orders, {
      map: this.map,
      playerIds: this.seats.map((entry) => entry.playerId),
      holdsCommandArsenal: playerHoldsCommandArsenal(this.state, this.map, playerId),
    });
    if (!parsed.ok) return parsed.issues.map((issue) => issue.message).join("; ");
    if (parsed.value.playerId !== playerId) return "orders must be for your own seat";
    const checked = validateOrders(this.state, this.map, parsed.value);
    if (!checked.ok) return checked.issues.map((issue) => issue.message).join("; ");

    seat.orders = parsed.value;
    for (const ping of parsed.value.mapPings) {
      this.pings.push({ playerId, kind: ping.kind, territoryId: ping.territoryId });
    }
    if (this.everyHumanLocked()) this.resolve(now);
    else this.publish("planning");
    return null;
  }

  tick(now: number): void {
    if (this.phase !== "planning" || this.winner() !== null) return;
    if (this.graceUntil === null) return;
    if (now > this.graceUntil) this.resolve(now);
  }

  private resolve(now: number): void {
    if (this.phase !== "planning") return;
    const orders = this.seats.map((seat) => {
      if (seat.orders) return seat.orders;
      return generateAiOrders({
        state: this.state,
        map: this.map,
        playerId: seat.playerId,
        personality: "cautious_entrencer",
      });
    });
    const result = resolveRound({ state: this.state, map: this.map, orders });
    if (!result.ok) {
      this.sendAll({
        type: "error",
        message: result.issues.map((issue) => issue.message).join("; ") || "resolution failed",
      });
      return;
    }
    this.state = result.state;
    this.events = result.events;
    this.phase = "dispatch";
    this.publish("dispatch");
    if (result.state.winnerId !== null) return;
    this.openPlanning(now);
    this.publish("planning");
  }

  private openPlanning(now: number): void {
    for (const seat of this.seats) seat.orders = null;
    this.pings = [];
    this.events = [];
    this.phase = "planning";
    this.openClock(now);
  }

  private openClock(now: number): void {
    if (!this.live) {
      this.deadline = null;
      this.graceUntil = null;
      return;
    }
    this.deadline = now + this.quickPlayMs;
    this.graceUntil = this.deadline + this.graceMs;
  }

  private everyHumanLocked(): boolean {
    const humans = this.seats.filter((seat) => this.controller(seat.playerId) === "human" && seat.connected);
    if (humans.length === 0) return true;
    return humans.every((seat) => seat.orders !== null);
  }

  private controller(playerId: PlayerId): "human" | "bot" {
    return this.state.players.find((player) => player.playerId === playerId)?.controlledBy ?? "bot";
  }

  private winner(): PlayerId | null {
    return this.state.winnerId;
  }

  private seat(playerId: PlayerId): MatchSeat | undefined {
    return this.seats.find((seat) => seat.playerId === playerId);
  }

  view(playerId: PlayerId, phase: "planning" | "dispatch" = this.phase): PlayerView {
    const seat = this.seat(playerId);
    if (!seat) throw new Error("unknown viewer");
    const seats: PublicSeat[] = this.seats.map((entry) => {
      const player = this.state.players.find((candidate) => candidate.playerId === entry.playerId);
      return {
        playerId: entry.playerId,
        faction: player?.faction ?? "continental_navy",
        controlledBy: player?.controlledBy ?? "bot",
        connected: entry.connected,
        locked: entry.orders !== null,
      };
    });
    return {
      type: "state",
      phase,
      matchId: this.matchId,
      mapId: this.mapId,
      victoryMode: this.state.victoryMode,
      mutators: this.state.mutators,
      you: playerId,
      token: seat.token,
      roundNumber: this.state.roundNumber,
      income: reinforcementIncome(this.state, this.map, playerId),
      deadline: this.deadline,
      graceUntil: this.graceUntil,
      yourOrders: phase === "planning" ? seat.orders : null,
      publicPings: this.pings.map((ping) => ({ ...ping })),
      seats,
      territories: visibleTerritories(this.state, this.map, playerId),
      activeHazards: this.state.activeHazards,
      forecastHazards: this.state.forecastHazards,
      winnerId: this.state.winnerId,
      events: phase === "dispatch" ? this.events : [],
    };
  }

  publish(phase: "planning" | "dispatch"): void {
    for (const seat of this.seats) {
      if (!seat.socket || seat.socket.readyState !== WebSocket.OPEN) continue;
      sendJson(seat.socket, this.view(seat.playerId, phase));
    }
  }

  private sendAll(message: { type: "error"; message: string }): void {
    for (const seat of this.seats) {
      if (!seat.socket || seat.socket.readyState !== WebSocket.OPEN) continue;
      sendJson(seat.socket, message);
    }
  }
}

function withController(state: MatchState, playerId: PlayerId, controlledBy: "human" | "bot"): MatchState {
  return {
    ...state,
    players: state.players.map((player) =>
      player.playerId === playerId ? { ...player, controlledBy } : player,
    ),
  };
}

export function sendJson(socket: WebSocket, message: unknown): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(message));
}
