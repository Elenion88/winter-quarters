import type { Hazard } from "./hazards.js";
import type { TerritoryId } from "./ids.js";
import type { BorderEdge, MapGraph } from "./map-graph.js";
import { findBorder } from "./map-graph.js";

export const SCOUT_MARCH_MAX = 2;

export interface MarchPassability {
  readonly ok: boolean;
  readonly reason?: string;
  /** True when attackers take the unfrozen river-bridge penalty. */
  readonly riverCrossing: boolean;
  readonly denseWoods: boolean;
  /** True when the march crosses a bridge, a frozen river or a sea lane. */
  readonly overWater?: boolean;
}

export function isTerritorySealed(
  territoryId: TerritoryId,
  hazards: readonly Hazard[],
): boolean {
  for (const hazard of hazards) {
    if (hazard.kind === "blizzard" || hazard.kind === "long_winter") {
      if (hazard.territoryIds.includes(territoryId)) return true;
    }
  }
  return false;
}

export function isEdgeBlockaded(
  fromId: TerritoryId,
  toId: TerritoryId,
  hazards: readonly Hazard[],
): boolean {
  for (const hazard of hazards) {
    if (hazard.kind !== "sea_blockade") continue;
    for (const edge of hazard.edges) {
      if (
        (edge.fromId === fromId && edge.toId === toId) ||
        (edge.fromId === toId && edge.toId === fromId)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isDeepFreezeActive(hazards: readonly Hazard[]): boolean {
  return hazards.some((hazard) => hazard.kind === "deep_freeze");
}

export function isFrozenRiverOpen(
  border: BorderEdge,
  hazards: readonly Hazard[],
): boolean {
  if (border.borderType !== "frozen_river") return true;
  if (!isDeepFreezeActive(hazards)) return false;
  return hazards.some(
    (hazard) =>
      hazard.kind === "deep_freeze" &&
      hazard.edges.some(
        (edge) =>
          (edge.fromId === border.fromId && edge.toId === border.toId) ||
          (edge.fromId === border.toId && edge.toId === border.fromId),
      ),
  );
}

/**
 * Weather and terrain gates for a March. Blizzard/Long Winter seal tiles.
 * Frozen rivers need Deep Freeze. Blockaded sea lanes allow 1–2 scout marches only.
 */
export function evaluateMarchPassability(
  map: MapGraph,
  hazards: readonly Hazard[],
  fromId: TerritoryId,
  toId: TerritoryId,
  troopCount: number,
): MarchPassability {
  if (isTerritorySealed(fromId, hazards)) {
    return {
      ok: false,
      reason: "blizzard sealed this territory — no marches out",
      riverCrossing: false,
      denseWoods: false,
    };
  }
  if (isTerritorySealed(toId, hazards)) {
    return {
      ok: false,
      reason: "blizzard sealed that territory — no marches in",
      riverCrossing: false,
      denseWoods: false,
    };
  }

  const border = findBorder(map, fromId, toId);
  if (border === undefined) {
    return {
      ok: false,
      reason: "territories are not adjacent",
      riverCrossing: false,
      denseWoods: false,
    };
  }

  if (border.borderType === "frozen_river" && !isFrozenRiverOpen(border, hazards)) {
    return {
      ok: false,
      reason: "frozen river is closed",
      riverCrossing: false,
      denseWoods: false,
    };
  }

  const blockaded =
    border.borderType === "sea_lane" && isEdgeBlockaded(fromId, toId, hazards);
  if (blockaded && troopCount > SCOUT_MARCH_MAX) {
    return {
      ok: false,
      reason: "blockaded sea lane allows only 1–2 scout troops",
      riverCrossing: false,
      denseWoods: false,
    };
  }

  const destination = map.territories.find((territory) => territory.id === toId);
  const denseWoods = destination?.terrain === "woods";
  const riverCrossing =
    border.borderType === "river_bridge" && !isDeepFreezeActive(hazards);

  return { ok: true, riverCrossing, denseWoods: denseWoods === true, overWater: border.borderType !== "land" };
}
