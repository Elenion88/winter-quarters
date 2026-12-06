import {
  BLIZZARD_MAX_TERRITORIES,
  BLIZZARD_MIN_TERRITORIES,
  LONG_WINTER_START_ROUND,
} from "./hazards.js";
import type { EdgeRef, Hazard } from "./hazards.js";
import type { TerritoryId } from "./ids.js";
import type { BorderEdge, MapGraph } from "./map-graph.js";
import type { Mutators } from "./match-state.js";
import { createMulberry32, hashString, mixSeeds, nextIntInclusive, pickOne } from "./prng.js";

/**
 * How long a Local Blizzard blob holds the same tiles before drifting.
 * Capped at 1 so a storm cannot lock the same player out for multiple rounds.
 * (Forecast still telegraphs the next blob one round ahead.)
 */
export const BLIZZARD_DRIFT_ROUNDS = 1;
/** Long Winter expands one annular band every this many rounds (R12 / R14 / R16). */
export const LONG_WINTER_EXPAND_ROUNDS = 2;
export const SEA_BLOCKADE_ROTATE_ROUNDS = 2;
export const DEEP_FREEZE_CYCLE_MIN = 3;
export const DEEP_FREEZE_CYCLE_MAX = 4;

export interface WeatherInput {
  readonly map: MapGraph;
  readonly hazardSeed: number;
  readonly roundNumber: number;
  readonly mutators: Pick<
    Mutators,
    "blizzards" | "freezingRivers" | "shiftingBlockades" | "longWinter"
  >;
}

export interface WeatherState {
  readonly activeHazards: readonly Hazard[];
  readonly forecastHazards: readonly Hazard[];
}

/**
 * Derive active hazards and the one-round forecast from map id + hazard seed + round.
 * Forecast for round N is exactly the active set for round N + 1.
 */
export function generateWeather(input: WeatherInput): WeatherState {
  assertRound(input.roundNumber);
  return {
    activeHazards: hazardsForRound(input.map, input.hazardSeed, input.roundNumber, input.mutators),
    forecastHazards: hazardsForRound(
      input.map,
      input.hazardSeed,
      input.roundNumber + 1,
      input.mutators,
    ),
  };
}

function hazardsForRound(
  map: MapGraph,
  hazardSeed: number,
  roundNumber: number,
  mutators: WeatherInput["mutators"],
): readonly Hazard[] {
  const hazards: Hazard[] = [];

  // Resolve Deep Freeze first so Local Blizzards can avoid open ice-bridge landings.
  const deepFreeze: Extract<Hazard, { kind: "deep_freeze" }> | undefined =
    mutators.freezingRivers && isDeepFreezeRound(map, hazardSeed, roundNumber)
      ? generateDeepFreeze(map)
      : undefined;
  const blizzardExcluded =
    deepFreeze !== undefined ? deepFreezeEndpointIds(deepFreeze) : undefined;

  if (mutators.blizzards) {
    const blizzard = generateBlizzard(map, hazardSeed, roundNumber, blizzardExcluded);
    if (blizzard !== undefined) hazards.push(blizzard);
  }

  if (deepFreeze !== undefined) hazards.push(deepFreeze);

  if (mutators.shiftingBlockades) {
    const blockade = generateSeaBlockade(map, hazardSeed, roundNumber);
    if (blockade !== undefined) hazards.push(blockade);
  }

  if (mutators.longWinter && roundNumber >= LONG_WINTER_START_ROUND) {
    const longWinter = generateLongWinter(map, roundNumber);
    if (longWinter !== undefined) hazards.push(longWinter);
  }

  return hazards;
}

function generateBlizzard(
  map: MapGraph,
  hazardSeed: number,
  roundNumber: number,
  excluded: ReadonlySet<string> | undefined,
): Hazard | undefined {
  if (map.territories.length < BLIZZARD_MIN_TERRITORIES) return undefined;

  const epoch = Math.floor((roundNumber - 1) / BLIZZARD_DRIFT_ROUNDS);
  const rng = createMulberry32(
    mixSeeds(hashString(map.id), hazardSeed >>> 0, hashString("blizzard"), epoch >>> 0),
  );
  const adjacency = buildAdjacency(map);
  const ids = sortedTerritoryIds(map).filter((id) => excluded === undefined || !excluded.has(id));
  if (ids.length < BLIZZARD_MIN_TERRITORIES) return undefined;
  const size = nextIntInclusive(rng, BLIZZARD_MIN_TERRITORIES, BLIZZARD_MAX_TERRITORIES);
  const startOrder = shuffleCopy(ids, rng);
  for (const start of startOrder) {
    const blob = growConnectedBlob(adjacency, start, size, rng, excluded);
    if (blob.length >= BLIZZARD_MIN_TERRITORIES) {
      return { kind: "blizzard", territoryIds: Object.freeze(blob) };
    }
  }
  return undefined;
}

function generateDeepFreeze(
  map: MapGraph,
): Extract<Hazard, { kind: "deep_freeze" }> | undefined {
  const edges = sortedEdgeRefs(map.edges.filter((edge) => edge.borderType === "frozen_river"));
  if (edges.length === 0) return undefined;
  return { kind: "deep_freeze", edges: Object.freeze(edges) };
}

/** Landing tiles of every frozen-river edge opened by an active Deep Freeze. */
function deepFreezeEndpointIds(deepFreeze: Extract<Hazard, { kind: "deep_freeze" }>): Set<string> {
  const ids = new Set<string>();
  for (const edge of deepFreeze.edges) {
    ids.add(edge.fromId);
    ids.add(edge.toId);
  }
  return ids;
}

function isDeepFreezeRound(map: MapGraph, hazardSeed: number, roundNumber: number): boolean {
  if (!map.edges.some((edge) => edge.borderType === "frozen_river")) return false;
  const rng = createMulberry32(
    mixSeeds(hashString(map.id), hazardSeed >>> 0, hashString("deep_freeze_cycle")),
  );
  const cycle = nextIntInclusive(rng, DEEP_FREEZE_CYCLE_MIN, DEEP_FREEZE_CYCLE_MAX);
  const phase = nextIntInclusive(rng, 0, cycle - 1);
  return (roundNumber - 1) % cycle === phase;
}

function generateSeaBlockade(
  map: MapGraph,
  hazardSeed: number,
  roundNumber: number,
): Hazard | undefined {
  const seaLanes = sortedEdgeRefs(map.edges.filter((edge) => edge.borderType === "sea_lane"));
  if (seaLanes.length === 0) return undefined;

  const epoch = Math.floor((roundNumber - 1) / SEA_BLOCKADE_ROTATE_ROUNDS);
  const rng = createMulberry32(
    mixSeeds(hashString(map.id), hazardSeed >>> 0, hashString("sea_blockade"), epoch >>> 0),
  );
  const blockCount = nextIntInclusive(rng, 1, seaLanes.length);
  const pool = [...seaLanes];
  const blocked: EdgeRef[] = [];
  for (let index = 0; index < blockCount; index += 1) {
    const choice = pickOne(rng, pool);
    blocked.push(choice);
    const removeAt = pool.findIndex(
      (edge) => edge.fromId === choice.fromId && edge.toId === choice.toId,
    );
    if (removeAt >= 0) pool.splice(removeAt, 1);
  }
  blocked.sort(compareEdgeRef);
  return { kind: "sea_blockade", edges: Object.freeze(blocked) };
}

/**
 * Freeze outer annular bands inward on R12 / R14 / R16.
 * Bands are built from geometric distance so seals advance evenly around the map
 * rather than collapsing one graph-distance flank first. The central Landmark
 * core stays playable through Round 16 so the map never soft-locks.
 */
function generateLongWinter(map: MapGraph, roundNumber: number): Hazard | undefined {
  const bands = computeSymmetricSealBands(map);
  if (bands.length === 0) return undefined;

  const depth = Math.floor(
    (roundNumber - LONG_WINTER_START_ROUND) / LONG_WINTER_EXPAND_ROUNDS,
  );
  const cappedDepth = Math.min(depth, bands.length - 1);
  const ids: TerritoryId[] = [];
  for (let band = 0; band <= cappedDepth; band += 1) {
    const ring = bands[band];
    if (ring !== undefined) ids.push(...ring);
  }
  if (ids.length === 0) return undefined;
  ids.sort(compareId);
  return { kind: "long_winter", territoryIds: Object.freeze(ids) };
}

function growConnectedBlob(
  adjacency: ReadonlyMap<string, readonly TerritoryId[]>,
  start: TerritoryId,
  targetSize: number,
  rng: () => number,
  excluded: ReadonlySet<string> | undefined,
): TerritoryId[] {
  const selected = new Set<string>([start]);
  const ordered: TerritoryId[] = [start];
  while (ordered.length < targetSize) {
    const frontier: TerritoryId[] = [];
    const seenFrontier = new Set<string>();
    for (const id of ordered) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (excluded?.has(neighbor)) continue;
        if (!selected.has(neighbor) && !seenFrontier.has(neighbor)) {
          seenFrontier.add(neighbor);
          frontier.push(neighbor);
        }
      }
    }
    if (frontier.length === 0) break;
    frontier.sort(compareId);
    const next = pickOne(rng, frontier);
    selected.add(next);
    ordered.push(next);
  }
  return [...ordered].sort(compareId);
}

function shuffleCopy<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(rng() * (index + 1));
    const current = copy[index] as T;
    copy[index] = copy[swapWith] as T;
    copy[swapWith] = current;
  }
  return copy;
}

/**
 * Freezable annular bands (outer → inner). Root the distance rings at the territory
 * nearest the geometric centroid so seals advance evenly around the map instead of
 * collapsing one eccentricity flank first. The central ring stays playable.
 */
function computeSymmetricSealBands(map: MapGraph): readonly (readonly TerritoryId[])[] {
  const adjacency = buildAdjacency(map);
  const ids = sortedTerritoryIds(map);
  if (ids.length === 0) return [];

  const center = pickGeometricCenter(map, ids);
  const distances = bfsDistances(center, adjacency);
  let maxDistance = 0;
  for (const id of ids) {
    maxDistance = Math.max(maxDistance, distances.get(id) ?? 0);
  }

  // rings[0] = outermost … rings[last] = central playable core.
  const rings: TerritoryId[][] = [];
  for (let distance = maxDistance; distance >= 0; distance -= 1) {
    const band = ids.filter((id) => (distances.get(id) ?? 0) === distance);
    if (band.length > 0) rings.push(band);
  }
  if (rings.length <= 1) return [];

  const freezable = rings.slice(0, -1);
  // Collapse into at most three waves of roughly equal size so R12/R14/R16
  // each seal a balanced outer annulus rather than a single lopsided BFS ring.
  const flat = freezable.flat();
  const waveCount = Math.min(3, flat.length);
  if (waveCount === 0) return [];
  if (freezable.length <= waveCount) return freezable;

  const bands: TerritoryId[][] = [];
  const baseSize = Math.floor(flat.length / waveCount);
  let remainder = flat.length % waveCount;
  let cursor = 0;
  for (let wave = 0; wave < waveCount; wave += 1) {
    const size = baseSize + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    const slice = flat.slice(cursor, cursor + size);
    slice.sort(compareId);
    bands.push(slice);
    cursor += size;
  }
  return bands;
}

function pickGeometricCenter(map: MapGraph, ids: readonly TerritoryId[]): TerritoryId {
  let cx = 0;
  let cy = 0;
  const byId = new Map(map.territories.map((territory) => [territory.id as string, territory]));
  for (const id of ids) {
    const node = byId.get(id);
    if (!node) continue;
    cx += node.labelAnchor.x;
    cy += node.labelAnchor.y;
  }
  const n = ids.length || 1;
  cx /= n;
  cy /= n;

  let best = ids[0] as TerritoryId;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const node = byId.get(id);
    if (!node) continue;
    const dist = Math.hypot(node.labelAnchor.x - cx, node.labelAnchor.y - cy);
    if (dist < bestDist || (dist === bestDist && id < best)) {
      best = id;
      bestDist = dist;
    }
  }
  return best;
}

function bfsDistances(
  start: TerritoryId,
  adjacency: ReadonlyMap<string, readonly TerritoryId[]>,
): Map<string, number> {
  const distances = new Map<string, number>([[start, 0]]);
  const queue: TerritoryId[] = [start];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    const currentDistance = distances.get(current) ?? 0;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, currentDistance + 1);
      queue.push(neighbor);
    }
  }
  return distances;
}

function buildAdjacency(map: MapGraph): ReadonlyMap<string, readonly TerritoryId[]> {
  const adjacency = new Map<string, TerritoryId[]>();
  for (const territory of map.territories) {
    adjacency.set(territory.id, []);
  }
  for (const edge of map.edges) {
    adjacency.get(edge.fromId)?.push(edge.toId);
    adjacency.get(edge.toId)?.push(edge.fromId);
  }
  for (const [id, neighbors] of adjacency) {
    neighbors.sort(compareId);
    adjacency.set(id, neighbors);
  }
  return adjacency;
}

function sortedTerritoryIds(map: MapGraph): TerritoryId[] {
  return map.territories.map((territory) => territory.id).sort(compareId);
}

function sortedEdgeRefs(edges: readonly BorderEdge[]): EdgeRef[] {
  return edges
    .map((edge) => normalizeEdge(edge.fromId, edge.toId))
    .sort(compareEdgeRef);
}

function normalizeEdge(fromId: TerritoryId, toId: TerritoryId): EdgeRef {
  return fromId < toId ? { fromId, toId } : { fromId: toId, toId: fromId };
}

function compareEdgeRef(a: EdgeRef, b: EdgeRef): number {
  return a.fromId < b.fromId
    ? -1
    : a.fromId > b.fromId
      ? 1
      : a.toId < b.toId
        ? -1
        : a.toId > b.toId
          ? 1
          : 0;
}

function compareId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function assertRound(roundNumber: number): void {
  if (!Number.isSafeInteger(roundNumber) || roundNumber < 1) {
    throw new Error("roundNumber must be a safe integer >= 1");
  }
}
