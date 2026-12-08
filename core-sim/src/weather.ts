import {
  BLIZZARD_MAX_TERRITORIES,
  BLIZZARD_MIN_TERRITORIES,
  LONG_WINTER_END_ROUND,
  LONG_WINTER_START_ROUND,
} from "./hazards.js";
import type { EdgeRef, Hazard } from "./hazards.js";
import type { TerritoryId } from "./ids.js";
import type { BorderEdge, MapGraph } from "./map-graph.js";
import type { Mutators } from "./match-state.js";
import { createMulberry32, hashString, mixSeeds, nextIntInclusive, pickOne } from "./prng.js";

export const BLIZZARD_DRIFT_ROUNDS = 2;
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

  if (mutators.blizzards) {
    const blizzard = generateBlizzard(map, hazardSeed, roundNumber);
    if (blizzard !== undefined) hazards.push(blizzard);
  }

  if (mutators.freezingRivers && isDeepFreezeRound(map, hazardSeed, roundNumber)) {
    const deepFreeze = generateDeepFreeze(map);
    if (deepFreeze !== undefined) hazards.push(deepFreeze);
  }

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
): Hazard | undefined {
  if (map.territories.length < BLIZZARD_MIN_TERRITORIES) return undefined;

  const epoch = Math.floor((roundNumber - 1) / BLIZZARD_DRIFT_ROUNDS);
  const rng = createMulberry32(
    mixSeeds(hashString(map.id), hazardSeed >>> 0, hashString("blizzard"), epoch >>> 0),
  );
  const adjacency = buildAdjacency(map);
  const ids = sortedTerritoryIds(map);
  const size = nextIntInclusive(rng, BLIZZARD_MIN_TERRITORIES, BLIZZARD_MAX_TERRITORIES);
  const startOrder = shuffleCopy(ids, rng);
  for (const start of startOrder) {
    const blob = growConnectedBlob(adjacency, start, size, rng);
    if (blob.length >= BLIZZARD_MIN_TERRITORIES) {
      return { kind: "blizzard", territoryIds: Object.freeze(blob) };
    }
  }
  return undefined;
}

function generateDeepFreeze(map: MapGraph): Hazard | undefined {
  const edges = sortedEdgeRefs(map.edges.filter((edge) => edge.borderType === "frozen_river"));
  if (edges.length === 0) return undefined;
  return { kind: "deep_freeze", edges: Object.freeze(edges) };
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

/** Share of the map the Long Winter has sealed in its first round, and by its last. */
export const LONG_WINTER_FIRST_SHARE = 0.12;
export const LONG_WINTER_LAST_SHARE = 0.4;

/** How many territories the Long Winter seals in a round: a few more each round, never most of the map. */
export function longWinterSealedCount(territoryCount: number, roundNumber: number): number {
  if (roundNumber < LONG_WINTER_START_ROUND) return 0;
  const span = Math.max(1, LONG_WINTER_END_ROUND - LONG_WINTER_START_ROUND);
  const t = Math.min(1, (roundNumber - LONG_WINTER_START_ROUND) / span);
  const share = LONG_WINTER_FIRST_SHARE + (LONG_WINTER_LAST_SHARE - LONG_WINTER_FIRST_SHARE) * t;
  return Math.max(1, Math.round(territoryCount * share));
}

/**
 * The cold creeps in from the edge of the map: a few more territories every round from
 * round 12, farthest from the centre first, and never more than two fifths of the map.
 * Sealing whole rings froze 21 of 25 territories by round 14 and left nothing to play for.
 */
function generateLongWinter(map: MapGraph, roundNumber: number): Hazard | undefined {
  const rings = computeOuterRings(map);
  // rings[0] = outermost … rings[last] = the centre, which never freezes.
  const outer = rings.slice(0, -1).flat();
  const count = Math.min(outer.length, longWinterSealedCount(map.territories.length, roundNumber));
  if (count === 0) return undefined;
  const ids = outer.slice(0, count);
  ids.sort(compareId);
  return { kind: "long_winter", territoryIds: Object.freeze(ids) };
}

function growConnectedBlob(
  adjacency: ReadonlyMap<string, readonly TerritoryId[]>,
  start: TerritoryId,
  targetSize: number,
  rng: () => number,
): TerritoryId[] {
  const selected = new Set<string>([start]);
  const ordered: TerritoryId[] = [start];
  while (ordered.length < targetSize) {
    const frontier: TerritoryId[] = [];
    const seenFrontier = new Set<string>();
    for (const id of ordered) {
      for (const neighbor of adjacency.get(id) ?? []) {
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

function computeOuterRings(map: MapGraph): readonly (readonly TerritoryId[])[] {
  const adjacency = buildAdjacency(map);
  const ids = sortedTerritoryIds(map);
  if (ids.length === 0) return [];

  const center = pickGraphCenter(ids, adjacency);
  const distances = bfsDistances(center, adjacency);
  let maxDistance = 0;
  for (const id of ids) {
    maxDistance = Math.max(maxDistance, distances.get(id) ?? 0);
  }

  const rings: TerritoryId[][] = [];
  for (let distance = maxDistance; distance >= 0; distance -= 1) {
    const band = ids.filter((id) => (distances.get(id) ?? 0) === distance);
    if (band.length > 0) rings.push(band);
  }
  return rings;
}

function pickGraphCenter(
  ids: readonly TerritoryId[],
  adjacency: ReadonlyMap<string, readonly TerritoryId[]>,
): TerritoryId {
  let best = ids[0] as TerritoryId;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const distances = bfsDistances(id, adjacency);
    let eccentricity = 0;
    for (const other of ids) {
      eccentricity = Math.max(eccentricity, distances.get(other) ?? 0);
    }
    if (eccentricity < bestScore || (eccentricity === bestScore && id < best)) {
      best = id;
      bestScore = eccentricity;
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
