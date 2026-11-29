import type {
  EntrenchOrder,
  MapPing,
  MapPingKind,
  MarchOrder,
  MatchState,
  PlayerId,
  ReinforcementPlacement,
  TacticalOrder,
  TerritoryId,
  TurnOrderPayload,
} from "@winter-quarters/core-sim";
import { ORDER_CAPS } from "@winter-quarters/core-sim";

export interface OrderDraft {
  readonly reinforcements: ReinforcementPlacement[];
  readonly tacticalOrders: TacticalOrder[];
  readonly mapPings: MapPing[];
  readonly selectedFromId: TerritoryId | null;
  readonly pendingMarchToId: TerritoryId | null;
  readonly pendingMarchTroops: number;
  readonly reinforceBudget: number;
  readonly reinforceRemaining: number;
}

export const PING_CAP = ORDER_CAPS.mapPings;

export function emptyDraft(reinforceBudget: number): OrderDraft {
  return {
    reinforcements: [],
    tacticalOrders: [],
    mapPings: [],
    selectedFromId: null,
    pendingMarchToId: null,
    pendingMarchTroops: 0,
    reinforceBudget,
    reinforceRemaining: reinforceBudget,
  };
}

export function occupiedTerritories(draft: OrderDraft): Set<TerritoryId> {
  const used = new Set<TerritoryId>();
  for (const order of draft.tacticalOrders) {
    if (order.type === "entrench") used.add(order.territoryId);
    else {
      used.add(order.fromId);
    }
  }
  for (const r of draft.reinforcements) used.add(r.territoryId);
  return used;
}

export function toPayload(
  draft: OrderDraft,
  playerId: PlayerId,
  roundNumber: number,
): TurnOrderPayload {
  return {
    playerId,
    roundNumber,
    reinforcements: draft.reinforcements,
    tacticalOrders: draft.tacticalOrders,
    mapPings: draft.mapPings,
  };
}

export function troopsAvailable(
  state: MatchState,
  territoryId: TerritoryId,
  draft: OrderDraft,
): number {
  const tile = state.territories.find((t) => t.territoryId === territoryId);
  if (!tile) return 0;
  const reinforced =
    draft.reinforcements.find((r) => r.territoryId === territoryId)?.troopCount ?? 0;
  // Reinforced tiles cannot march this round — treat available as 0 for march UI.
  if (reinforced > 0) return 0;
  return Math.max(0, tile.troopCount - ORDER_CAPS.minGarrison);
}

export function addEntrench(draft: OrderDraft, territoryId: TerritoryId): OrderDraft {
  if (occupiedTerritories(draft).has(territoryId)) return draft;
  const order: EntrenchOrder = { type: "entrench", territoryId };
  return {
    ...draft,
    tacticalOrders: [...draft.tacticalOrders, order],
    selectedFromId: null,
    pendingMarchToId: null,
    pendingMarchTroops: 0,
  };
}

export function beginMarch(
  draft: OrderDraft,
  fromId: TerritoryId,
  toId: TerritoryId,
  maxTroops: number,
): OrderDraft {
  const troops = Math.max(1, Math.min(maxTroops, draft.pendingMarchTroops || maxTroops));
  return {
    ...draft,
    selectedFromId: fromId,
    pendingMarchToId: toId,
    pendingMarchTroops: troops,
  };
}

export function commitMarch(draft: OrderDraft): OrderDraft {
  if (!draft.selectedFromId || !draft.pendingMarchToId || draft.pendingMarchTroops < 1) {
    return draft;
  }
  if (occupiedTerritories(draft).has(draft.selectedFromId)) return draft;
  const order: MarchOrder = {
    type: "march",
    fromId: draft.selectedFromId,
    toId: draft.pendingMarchToId,
    troopCount: draft.pendingMarchTroops,
  };
  return {
    ...draft,
    tacticalOrders: [...draft.tacticalOrders, order],
    selectedFromId: null,
    pendingMarchToId: null,
    pendingMarchTroops: 0,
  };
}

export function cancelPendingMarch(draft: OrderDraft): OrderDraft {
  return {
    ...draft,
    selectedFromId: null,
    pendingMarchToId: null,
    pendingMarchTroops: 0,
  };
}

export function placeReinforcement(
  draft: OrderDraft,
  territoryId: TerritoryId,
  amount: number,
): OrderDraft {
  if (amount <= 0 || draft.reinforceRemaining <= 0) return draft;
  if (draft.reinforcements.length >= ORDER_CAPS.reinforcementTargets) {
    const existing = draft.reinforcements.find((r) => r.territoryId === territoryId);
    if (!existing) return draft;
  }
  const spend = Math.min(amount, draft.reinforceRemaining);
  const others = draft.reinforcements.filter((r) => r.territoryId !== territoryId);
  const prev = draft.reinforcements.find((r) => r.territoryId === territoryId)?.troopCount ?? 0;
  return {
    ...draft,
    reinforcements: [...others, { territoryId, troopCount: prev + spend }],
    reinforceRemaining: draft.reinforceRemaining - spend,
  };
}

export function placeMapPing(
  draft: OrderDraft,
  kind: MapPingKind,
  territoryId: TerritoryId,
): OrderDraft {
  const withoutSame = draft.mapPings.filter((ping) => ping.territoryId !== territoryId);
  if (withoutSame.length >= PING_CAP && withoutSame.length === draft.mapPings.length) {
    return draft;
  }
  const next = [...withoutSame, { kind, territoryId }];
  if (next.length > PING_CAP) return draft;
  return { ...draft, mapPings: next };
}

export function removeLastOrder(draft: OrderDraft): OrderDraft {
  if (draft.pendingMarchToId) return cancelPendingMarch(draft);
  if (draft.tacticalOrders.length > 0) {
    return { ...draft, tacticalOrders: draft.tacticalOrders.slice(0, -1) };
  }
  if (draft.reinforcements.length > 0) {
    const last = draft.reinforcements[draft.reinforcements.length - 1]!;
    return {
      ...draft,
      reinforcements: draft.reinforcements.slice(0, -1),
      reinforceRemaining: draft.reinforceRemaining + last.troopCount,
    };
  }
  if (draft.mapPings.length > 0) {
    return { ...draft, mapPings: draft.mapPings.slice(0, -1) };
  }
  return draft;
}

export function adjustPendingTroops(
  draft: OrderDraft,
  next: number,
  maxTroops: number,
): OrderDraft {
  return {
    ...draft,
    pendingMarchTroops: Math.max(1, Math.min(maxTroops, next)),
  };
}
