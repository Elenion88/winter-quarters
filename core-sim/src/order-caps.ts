/**
 * Hard order budgets from the game design document.
 * Callers reject payloads over these caps. They do not clamp and continue.
 */
export const ORDER_CAPS = {
  /** Reinforcements may split across at most this many owned territories. */
  reinforcementTargets: 2,
  /** Tactical orders (March or Entrench) without a Command Arsenal. */
  baseTacticalOrders: 3,
  /** Tactical orders while the player holds a Command Arsenal. */
  commandArsenalTacticalOrders: 4,
  /** Non-binding map pings. They never affect resolution. */
  mapPings: 2,
  /** Every March must leave at least this many troops behind. */
  minGarrison: 1,
} as const;

export type OrderCaps = typeof ORDER_CAPS;

/** Tactical-order cap for one player. The Arsenal bonus is state, not a lobby setting. */
export function tacticalOrderCap(holdsCommandArsenal: boolean): number {
  return holdsCommandArsenal
    ? ORDER_CAPS.commandArsenalTacticalOrders
    : ORDER_CAPS.baseTacticalOrders;
}
