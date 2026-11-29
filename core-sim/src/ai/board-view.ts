import type { Hazard } from "../hazards.js";
import type { TerritoryId } from "../ids.js";
import type { MapGraph, TerritoryNode } from "../map-graph.js";
import type { MatchState, TerritoryState } from "../match-state.js";

export function buildAdjacency(map: MapGraph): Map<string, TerritoryId[]> {
  const adjacency = new Map<string, TerritoryId[]>();
  for (const node of map.territories) adjacency.set(node.id, []);
  for (const edge of map.edges) {
    adjacency.get(edge.fromId)?.push(edge.toId);
    adjacency.get(edge.toId)?.push(edge.fromId);
  }
  for (const [id, neighbors] of adjacency) {
    neighbors.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    adjacency.set(id, neighbors);
  }
  return adjacency;
}

export function territoryIndex(
  state: MatchState,
): Map<string, TerritoryState> {
  return new Map(state.territories.map((tile) => [tile.territoryId, tile]));
}

export function nodeIndex(map: MapGraph): Map<string, TerritoryNode> {
  return new Map(map.territories.map((node) => [node.id, node]));
}

export function sealedTerritoryIds(hazards: readonly Hazard[]): Set<string> {
  const sealed = new Set<string>();
  for (const hazard of hazards) {
    if (hazard.kind === "blizzard" || hazard.kind === "long_winter") {
      for (const id of hazard.territoryIds) sealed.add(id);
    }
  }
  return sealed;
}

export function deepFreezeEdgeKeys(hazards: readonly Hazard[]): Set<string> {
  const keys = new Set<string>();
  for (const hazard of hazards) {
    if (hazard.kind !== "deep_freeze") continue;
    for (const edge of hazard.edges) {
      keys.add(edgeKey(edge.fromId, edge.toId));
    }
  }
  return keys;
}

export function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function isFrontierTile(
  tile: TerritoryState,
  adjacency: Map<string, TerritoryId[]>,
  tiles: Map<string, TerritoryState>,
  playerId: string,
): boolean {
  for (const neighborId of adjacency.get(tile.territoryId) ?? []) {
    const neighbor = tiles.get(neighborId);
    if (neighbor === undefined) continue;
    if (neighbor.ownerId !== playerId) return true;
  }
  return false;
}

export function neighborDegree(
  territoryId: TerritoryId,
  adjacency: Map<string, TerritoryId[]>,
): number {
  return adjacency.get(territoryId)?.length ?? 0;
}

/** Low degree among frontiers ≈ choke / corridor. */
export function isChoke(
  territoryId: TerritoryId,
  adjacency: Map<string, TerritoryId[]>,
): boolean {
  const degree = neighborDegree(territoryId, adjacency);
  return degree > 0 && degree <= 2;
}
