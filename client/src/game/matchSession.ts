import {
  AI_PERSONALITIES,
  bootstrapAiMatch,
  generateAiOrders,
  loadCuratedMap,
  playerHoldsCommandArsenal,
  reinforcementIncome,
  resolveRound,
  seatsFromPersonalities,
  tacticalOrderCap,
  type AiPersonality,
  type CuratedMapId,
  type DispatchEvent,
  type Faction,
  type MapGraph,
  type MatchState,
  type PlayerId,
  type TurnOrderPayload,
  type VictoryMode,
  FACTIONS,
  DEFAULT_AI_MUTATORS,
  mixSeeds,
  hashString,
} from "@winter-quarters/core-sim";
import { emptyDraft, toPayload, type OrderDraft } from "./orderDraft.js";

let matchSerial = 1;

export type GameMode = "solo" | "pass_and_play";

export type SessionScreen =
  | "setup"
  | "planning"
  | "pass_curtain"
  | "replay"
  | "victory";

export interface SeatConfig {
  readonly playerId: PlayerId;
  readonly faction: Faction;
  readonly controlledBy: "human" | "bot";
  readonly personality: AiPersonality;
  readonly label: string;
}

export interface MatchSession {
  readonly screen: SessionScreen;
  readonly mode: GameMode;
  readonly mapId: CuratedMapId;
  readonly map: MapGraph;
  readonly state: MatchState;
  readonly seats: readonly SeatConfig[];
  readonly humanSeatOrder: readonly PlayerId[];
  readonly currentHumanIndex: number;
  readonly draft: OrderDraft;
  readonly lockedOrders: ReadonlyMap<PlayerId, TurnOrderPayload>;
  readonly lastEvents: readonly DispatchEvent[];
  /** Pre-resolution board kept for Dispatch Replay so outcomes are not spoiled early. */
  readonly replayFromState: MatchState | null;
  readonly passToPlayerId: PlayerId | null;
  readonly error: string | null;
}

export interface SetupOptions {
  readonly mode: GameMode;
  readonly mapId: CuratedMapId;
  readonly playerCount: 2 | 3 | 4;
  readonly humanCount: number;
  readonly victoryMode?: VictoryMode;
  readonly hazardSeed?: number;
}

function seatLabel(faction: Faction): string {
  const names: Record<Faction, string> = {
    continental_navy: "Navy",
    royal_crimson: "Crimson",
    hessian_emerald: "Emerald",
    bourbon_ivory: "Ivory",
    frontier_ochre: "Ochre",
    burgundy_guard: "Burgundy",
  };
  return `${names[faction]} Commander`;
}

export function createMatchSession(options: SetupOptions): MatchSession {
  const map = loadCuratedMap(options.mapId);
  const layout = map.spawnLayouts.find((l) => l.playerCount === options.playerCount);
  if (!layout) {
    const available = map.spawnLayouts.map((l) => l.playerCount).join(", ");
    throw new Error(`No ${options.playerCount}p spawn on ${options.mapId} (have ${available})`);
  }

  const humanCount = Math.max(1, Math.min(options.humanCount, options.playerCount));
  const personalities = AI_PERSONALITIES;
  const botSeats = seatsFromPersonalities(personalities, options.playerCount);

  const seats: SeatConfig[] = botSeats.map((seat, index: number) => {
    const faction = (FACTIONS[index % FACTIONS.length] ?? "continental_navy") as Faction;
    const isHuman = index < humanCount;
    return {
      playerId: seat.playerId,
      faction,
      controlledBy: isHuman ? ("human" as const) : ("bot" as const),
      personality: seat.personality,
      label: seatLabel(faction),
    };
  });

  const hazardSeed =
    options.hazardSeed ??
    mixSeeds(hashString(options.mapId), hashString(options.mode), matchSerial++ >>> 0);
  const state = bootstrapAiMatch({
    map,
    layout,
    seats: seats.map((s) => ({
      playerId: s.playerId,
      personality: s.personality,
      faction: s.faction,
    })),
    hazardSeed,
    victoryMode: options.victoryMode ??
      (options.playerCount >= 4 ? "landmark_dominion" : "conquest_threshold"),
    mutators: {
      ...DEFAULT_AI_MUTATORS,
      longWinter: true,
    },
  });

  // Mark humans in match state controllers.
  const players = state.players.map((p) => {
    const seat = seats.find((s) => s.playerId === p.playerId);
    return {
      ...p,
      controlledBy: seat?.controlledBy === "human" ? ("human" as const) : ("bot" as const),
      faction: seat?.faction ?? p.faction,
    };
  });
  const patched: MatchState = { ...state, players };

  const humanSeatOrder = seats.filter((s) => s.controlledBy === "human").map((s) => s.playerId);
  const firstHuman = humanSeatOrder[0]!;
  const budget = reinforcementIncome(patched, map, firstHuman);
  // Pass & Play starts behind the curtain — withhold draft budget until reveal.
  const startBehindCurtain = options.mode === "pass_and_play";

  return {
    screen: startBehindCurtain ? "pass_curtain" : "planning",
    mode: options.mode,
    mapId: options.mapId,
    map,
    state: patched,
    seats,
    humanSeatOrder,
    currentHumanIndex: 0,
    draft: emptyDraft(startBehindCurtain ? 0 : budget),
    lockedOrders: new Map(),
    lastEvents: [],
    replayFromState: null,
    passToPlayerId: startBehindCurtain ? firstHuman : null,
    error: null,
  };
}

export function currentHumanId(session: MatchSession): PlayerId {
  return session.humanSeatOrder[session.currentHumanIndex] ?? session.humanSeatOrder[0]!;
}

export function currentSeat(session: MatchSession): SeatConfig {
  const id = currentHumanId(session);
  return session.seats.find((s) => s.playerId === id) ?? session.seats[0]!;
}

export function orderCapFor(session: MatchSession, playerId: PlayerId): number {
  return tacticalOrderCap(playerHoldsCommandArsenal(session.state, session.map, playerId));
}

export function revealPassCurtain(session: MatchSession): MatchSession {
  const playerId = currentHumanId(session);
  const budget = reinforcementIncome(session.state, session.map, playerId);
  return {
    ...session,
    screen: "planning",
    draft: emptyDraft(budget),
    passToPlayerId: null,
    error: null,
  };
}

export function setDraft(session: MatchSession, draft: OrderDraft): MatchSession {
  return { ...session, draft, error: null };
}

function lockCurrentHuman(session: MatchSession): MatchSession {
  const playerId = currentHumanId(session);
  const payload = toPayload(session.draft, playerId, session.state.roundNumber);
  const locked = new Map(session.lockedOrders);
  locked.set(playerId, payload);

  const nextHumanIndex = session.currentHumanIndex + 1;
  if (nextHumanIndex < session.humanSeatOrder.length) {
    const nextId = session.humanSeatOrder[nextHumanIndex]!;
    if (session.mode === "pass_and_play") {
      return {
        ...session,
        lockedOrders: locked,
        currentHumanIndex: nextHumanIndex,
        screen: "pass_curtain",
        passToPlayerId: nextId,
        draft: emptyDraft(0),
        error: null,
      };
    }
  }

  return resolveLockedRound({ ...session, lockedOrders: locked });
}

export function lockInOrders(session: MatchSession): MatchSession {
  const cap = orderCapFor(session, currentHumanId(session));
  if (session.draft.tacticalOrders.length > cap) {
    return { ...session, error: `Order cap is ${cap}` };
  }
  return lockCurrentHuman(session);
}

function resolveLockedRound(session: MatchSession): MatchSession {
  const orders: TurnOrderPayload[] = [];
  for (const seat of session.seats) {
    if (seat.controlledBy === "human") {
      const locked = session.lockedOrders.get(seat.playerId);
      if (locked) orders.push(locked);
      else {
        orders.push({
          playerId: seat.playerId,
          roundNumber: session.state.roundNumber,
          reinforcements: [],
          tacticalOrders: [],
          mapPings: [],
        });
      }
    } else {
      orders.push(
        generateAiOrders({
          state: session.state,
          map: session.map,
          playerId: seat.playerId,
          personality: seat.personality,
        }),
      );
    }
  }

  const result = resolveRound({ state: session.state, map: session.map, orders });
  if (!result.ok) {
    return {
      ...session,
      error:
        [...new Set(result.issues.map((i) => i.message))].join("; ") || "Resolution failed",
      lockedOrders: new Map(),
      screen: "planning",
    };
  }

  const winner = result.state.winnerId;
  return {
    ...session,
    state: result.state,
    lastEvents: result.events,
    replayFromState: session.state,
    lockedOrders: new Map(),
    currentHumanIndex: 0,
    draft: emptyDraft(0),
    screen: winner ? "victory" : "replay",
    passToPlayerId: null,
    error: null,
  };
}

export function finishReplay(session: MatchSession): MatchSession {
  if (session.state.winnerId) {
    return { ...session, screen: "victory" };
  }
  const firstHuman = session.humanSeatOrder[0]!;
  const budget = reinforcementIncome(session.state, session.map, firstHuman);
  if (session.mode === "pass_and_play") {
    return {
      ...session,
      screen: "pass_curtain",
      currentHumanIndex: 0,
      passToPlayerId: firstHuman,
      draft: emptyDraft(budget),
      lastEvents: [],
      replayFromState: null,
    };
  }
  return {
    ...session,
    screen: "planning",
    currentHumanIndex: 0,
    draft: emptyDraft(budget),
    lastEvents: [],
    replayFromState: null,
  };
}

export function resetToSetup(session: MatchSession): MatchSession {
  return {
    ...session,
    screen: "setup",
    lockedOrders: new Map(),
    lastEvents: [],
    error: null,
  };
}
