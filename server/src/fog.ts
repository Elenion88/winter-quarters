import type { MapGraph, MatchState, PlayerId, TerritoryId } from "@winter-quarters/core-sim";
import { FOG_LOW_MAX, FOG_MED_MAX } from "./constants.js";

export type FogBand = "low" | "med" | "high";

export interface VisibleTerritory {
  readonly territoryId: TerritoryId;
  readonly ownerId: PlayerId | null;
  readonly isEntrenched: boolean;
  /** Exact count. Null when Wilderness Fog hides this tile. */
  readonly troopCount: number | null;
  /** Band shown instead of an exact count. Null when the count is exact. */
  readonly fog: FogBand | null;
}

export function fogBand(troopCount: number): FogBand {
  if (troopCount <= FOG_LOW_MAX) return "low";
  if (troopCount <= FOG_MED_MAX) return "med";
  return "high";
}

function adjacency(map: MapGraph): Map<string, Set<string>> {
  const neighbors = new Map<string, Set<string>>();
  for (const territory of map.territories) neighbors.set(territory.id, new Set());
  for (const edge of map.edges) {
    neighbors.get(edge.fromId)?.add(edge.toId);
    neighbors.get(edge.toId)?.add(edge.fromId);
  }
  return neighbors;
}

/**
 * When Wilderness Fog is on, enemy (and neutral) stacks the viewer does not
 * border lose their exact troop count. Owned tiles and bordered tiles stay exact.
 * Fog off returns every count unchanged.
 */
export function visibleTerritories(
  state: MatchState,
  map: MapGraph,
  viewerId: PlayerId,
): readonly VisibleTerritory[] {
  const owned = new Set(
    state.territories.filter((territory) => territory.ownerId === viewerId).map((territory) => territory.territoryId),
  );
  const neighbors = adjacency(map);
  const bordered = new Set<string>();
  for (const territoryId of owned) {
    for (const next of neighbors.get(territoryId) ?? []) bordered.add(next);
  }

  return state.territories.map((territory) => {
    const exact =
      !state.mutators.wildernessFog ||
      owned.has(territory.territoryId) ||
      bordered.has(territory.territoryId);
    return {
      territoryId: territory.territoryId,
      ownerId: territory.ownerId,
      isEntrenched: territory.isEntrenched,
      troopCount: exact ? territory.troopCount : null,
      fog: exact ? null : fogBand(territory.troopCount),
    };
  });
}
