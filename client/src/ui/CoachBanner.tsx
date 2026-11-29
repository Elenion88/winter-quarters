import type { OrderDraft } from "../game/orderDraft";
import type { MapPingKind } from "@winter-quarters/core-sim";

interface CoachBannerProps {
  readonly draft: OrderDraft;
  readonly reinforceMode: boolean;
  readonly pingKind: MapPingKind | null;
  readonly orderCap: number;
  /** True when the selected origin is under an active blizzard / Long Winter seal. */
  readonly originSealed?: boolean;
}

export function coachMessage(props: CoachBannerProps): string {
  const { draft, reinforceMode, pingKind, orderCap, originSealed } = props;
  const usedOrders = draft.tacticalOrders.length;
  const reinforceSpent = draft.reinforceBudget - draft.reinforceRemaining;
  const reinforceTargets = draft.reinforcements.length;

  if (pingKind) {
    return "Ping mode: tap any territory to drop a signal (auto-clears after one). Tap the active ping button again to cancel.";
  }

  if (draft.pendingMarchToId) {
    if (draft.tacticalOrders.length >= orderCap) {
      return `Order cap full (${draft.tacticalOrders.length}/${orderCap}). Cancel this draft, or Undo a March/Entrench to free a slot.`;
    }
    return "Set troop count with All / Half / −1 / +1, read the casualty badge, then tap March — or Cancel.";
  }

  if (draft.selectedFromId && !draft.pendingMarchToId) {
    if (originSealed) {
      return "Blizzard sealed this territory — you can Entrench (double-tap), but you cannot March out until it clears.";
    }
    return "Step 2: Tap an adjacent tile to March, or double-tap the selected tile to Entrench (+25% defense).";
  }

  if (reinforceMode) {
    if (draft.reinforceRemaining <= 0) {
      return "All militia placed — Reinforce mode closed. Issue Marches or Entrench next.";
    }
    if (reinforceTargets >= 2) {
      return "Two reinforce targets chosen — tap them again to add more troops, or wait until the budget is spent.";
    }
    return `Reinforce: tap an owned territory to place +1 (${draft.reinforceRemaining} left, max 2 targets). Mode exits when the budget is spent.`;
  }

  if (reinforceSpent === 0 && draft.reinforceBudget > 0 && usedOrders === 0) {
    return `Step 1: Tap Reinforce (${draft.reinforceBudget}), then tap up to 2 owned territories.`;
  }

  if (usedOrders < orderCap) {
    const left = orderCap - usedOrders;
    return `Step 2: Tap an owned territory, then an adjacent tile to March — or double-tap to Entrench (${left} order${left === 1 ? "" : "s"} left).`;
  }

  return "Ready! Tap LOCK IN when your plan is set — or Undo to revise.";
}

export function CoachBanner(props: CoachBannerProps) {
  return (
    <p className="coach-banner" role="status">
      {coachMessage(props)}
    </p>
  );
}
