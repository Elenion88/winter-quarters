import {
  LONG_WINTER_START_ROUND,
  type Hazard,
  type MatchState,
} from "@winter-quarters/core-sim";

/** Banner when Long Winter is about to seal newly forecast tiles. */
export function LongWinterWarning(props: {
  readonly state: Pick<MatchState, "roundNumber" | "mutators" | "activeHazards" | "forecastHazards">;
}) {
  if (!props.state.mutators.longWinter) return null;
  const warningIds = upcomingLongWinterIds(props.state.activeHazards, props.state.forecastHazards);
  if (warningIds.length === 0) return null;

  const starting = props.state.roundNumber === LONG_WINTER_START_ROUND - 1;
  return (
    <p className="long-winter-warning" role="status">
      {starting
        ? `Long Winter begins next round — ${warningIds.length} outer territories will seal (highlighted).`
        : `Long Winter advances next round — ${warningIds.length} more territories will seal (highlighted).`}
    </p>
  );
}

export function upcomingLongWinterIds(
  active: readonly Hazard[],
  forecast: readonly Hazard[],
): readonly string[] {
  const sealed = new Set<string>();
  for (const hazard of active) {
    if (hazard.kind !== "long_winter") continue;
    for (const id of hazard.territoryIds) sealed.add(id);
  }
  const soon: string[] = [];
  for (const hazard of forecast) {
    if (hazard.kind !== "long_winter") continue;
    for (const id of hazard.territoryIds) {
      if (!sealed.has(id)) soon.push(id);
    }
  }
  return soon;
}
