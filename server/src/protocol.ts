import type {
  CuratedMapId,
  DispatchEvent,
  Hazard,
  MapPingKind,
  Mutators,
  PlayerId,
  TerritoryId,
  TurnOrderPayload,
  VictoryMode,
} from "@winter-quarters/core-sim";
import type { FogBand } from "./fog.js";

export interface PublicSeat {
  readonly playerId: PlayerId;
  readonly faction: string;
  readonly controlledBy: "human" | "bot";
  readonly connected: boolean;
  /** Whether this seat has locked orders this round. The orders themselves stay hidden. */
  readonly locked: boolean;
}

export interface PublicPing {
  readonly playerId: PlayerId;
  readonly kind: MapPingKind;
  readonly territoryId: TerritoryId;
}

export interface VisibleTerritoryWire {
  readonly territoryId: TerritoryId;
  readonly ownerId: PlayerId | null;
  readonly isEntrenched: boolean;
  readonly troopCount: number | null;
  readonly fog: FogBand | null;
}

/**
 * One player's view of the table. `yourOrders` is only that player's lock.
 * Other seats expose locked/connected, never their reinforcements or marches.
 */
export interface PlayerView {
  readonly type: "state";
  readonly phase: "planning" | "dispatch";
  readonly matchId: string;
  readonly mapId: CuratedMapId;
  readonly victoryMode: VictoryMode;
  readonly mutators: Mutators;
  readonly you: PlayerId;
  readonly token: string;
  readonly roundNumber: number;
  readonly income: number;
  readonly deadline: number | null;
  readonly graceUntil: number | null;
  readonly yourOrders: TurnOrderPayload | null;
  readonly publicPings: readonly PublicPing[];
  readonly seats: readonly PublicSeat[];
  readonly territories: readonly VisibleTerritoryWire[];
  readonly activeHazards: readonly Hazard[];
  readonly forecastHazards: readonly Hazard[];
  readonly winnerId: PlayerId | null;
  /** Present for the dispatch beat. Empty while planning. */
  readonly events: readonly DispatchEvent[];
}

export type ClientMessage =
  | { readonly type: "quick_play"; readonly mapId: string }
  | {
      readonly type: "create_room";
      readonly mapId: string;
      readonly playerCount: number;
      readonly mutators?: Partial<Mutators>;
      readonly mode?: "async" | "live";
    }
  | { readonly type: "join_room"; readonly code: string }
  | { readonly type: "lock_orders"; readonly orders: unknown }
  | { readonly type: "resume"; readonly token: string };

export type ServerMessage =
  | PlayerView
  | {
      readonly type: "queued";
      readonly mapId: string;
      readonly waiting: number;
      readonly needed: number;
      /** Seconds remaining before the match starts; null while still filling seats. */
      readonly countdown: number | null;
    }
  | {
      readonly type: "room";
      readonly code: string;
      readonly mapId: string;
      readonly playerCount: number;
      readonly seated: number;
      /** Seconds remaining before the match starts; null while still filling seats. */
      readonly countdown: number | null;
    }
  | { readonly type: "error"; readonly message: string };
