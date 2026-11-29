/**
 * Search fairer 2p and 4p spawn clusters for curated maps.
 * Keeps a layout when a fresh AI sample is closer to an equal share than
 * the current clusters. Pass --apply to rewrite spawnLayouts in the map JSON.
 *
 * Usage:
 *   npx tsx scripts/search-spawns.ts --apply
 *   npx tsx scripts/search-spawns.ts --map twin-rivers --players 2
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { asTerritoryId } from "../src/ids.js";
import type { MapGraph, SpawnLayout } from "../src/map-graph.js";
import { spawnSlotsAreSeparated } from "../src/map-graph.js";
import { loadAllCuratedMaps } from "../src/maps/catalog.js";
import { validateCuratedMap } from "../src/maps/validate-curated.js";
import { hashString, mixSeeds } from "../src/prng.js";
import { sampleLayout } from "../src/tournament/simulate.js";
import type { MapTournamentStats } from "../src/tournament/simulate.js";

const MOVE_MATCHES = 110;
const CONFIRM_MATCHES = 260;
const SEARCH_ROUNDS = 60;
const LOCAL_PASSES = 4;
const SNAP = 0.9;
const SCREEN_SEED = 0x5c4e_0001;
const REFINE_SEED = 0x5c4e_0002;
const HILL_SEED = 0x5c4e_0003;
const CONFIRM_SEED = 0xc0ff_ee01;
const HOLDOUT_SEED = 0x0a11_ce01;

interface TerritoryPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly regionId: string;
  readonly landmark: string;
}

interface SearchContext {
  readonly map: MapGraph;
  readonly points: readonly TerritoryPoint[];
  readonly pos: ReadonlyMap<string, TerritoryPoint>;
  readonly neighbors: ReadonlyMap<string, readonly string[]>;
  readonly neighborSets: ReadonlyMap<string, ReadonlySet<string>>;
  readonly cx: number;
  readonly cy: number;
  readonly distCenter: ReadonlyMap<string, number>;
  readonly arsenalDist: ReadonlyMap<string, number>;
  readonly harborDist: ReadonlyMap<string, number>;
  readonly regionOf: ReadonlyMap<string, string>;
  readonly regionMembers: ReadonlyMap<string, readonly string[]>;
  readonly regionBonus: ReadonlyMap<string, number>;
  readonly landmarkOf: ReadonlyMap<string, string>;
}

type Rank = (slot: number, id: string, chosen: readonly (readonly string[])[]) => number;

interface Proposal {
  readonly mapId: string;
  readonly playerCount: number;
  readonly keptCurrent: boolean;
  readonly beforeDelta: number;
  readonly afterDelta: number;
  readonly beforeRounds: number;
  readonly afterRounds: number;
  readonly slots: readonly (readonly string[])[];
}

function buildContext(map: MapGraph): SearchContext {
  const points: TerritoryPoint[] = map.territories.map((territory) => ({
    id: territory.id as string,
    x: territory.labelAnchor.x,
    y: territory.labelAnchor.y,
    regionId: territory.regionId as string,
    landmark: territory.landmark,
  }));
  const pos = new Map(points.map((point) => [point.id, point]));
  const neighbors = new Map<string, string[]>();
  const neighborSets = new Map<string, Set<string>>();
  for (const point of points) {
    neighbors.set(point.id, []);
    neighborSets.set(point.id, new Set());
  }
  for (const edge of map.edges) {
    const from = edge.fromId as string;
    const to = edge.toId as string;
    neighbors.get(from)?.push(to);
    neighbors.get(to)?.push(from);
    neighborSets.get(from)?.add(to);
    neighborSets.get(to)?.add(from);
  }
  const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const cy = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const distCenter = new Map(
    points.map((point) => [point.id, Math.hypot(point.x - cx, point.y - cy)]),
  );
  const arsenalDist = multiSourceDist(
    neighbors,
    points.filter((point) => point.landmark === "command_arsenal").map((point) => point.id),
  );
  const harborDist = multiSourceDist(
    neighbors,
    points.filter((point) => point.landmark === "harbor_port").map((point) => point.id),
  );
  const regionOf = new Map(points.map((point) => [point.id, point.regionId]));
  const regionMembers = new Map<string, string[]>();
  for (const point of points) {
    const list = regionMembers.get(point.regionId) ?? [];
    list.push(point.id);
    regionMembers.set(point.regionId, list);
  }
  const regionBonus = new Map(map.regions.map((region) => [region.id as string, region.bonusReinforcements]));
  const landmarkOf = new Map(points.map((point) => [point.id, point.landmark]));
  return {
    map,
    points,
    pos,
    neighbors,
    neighborSets,
    cx,
    cy,
    distCenter,
    arsenalDist,
    harborDist,
    regionOf,
    regionMembers,
    regionBonus,
    landmarkOf,
  };
}

function multiSourceDist(
  neighbors: ReadonlyMap<string, readonly string[]>,
  sources: readonly string[],
): Map<string, number> {
  const dist = new Map<string, number>();
  const queue = [...sources];
  for (const source of sources) dist.set(source, 0);
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    const base = dist.get(current) ?? 0;
    for (const next of neighbors.get(current) ?? []) {
      if (dist.has(next)) continue;
      dist.set(next, base + 1);
      queue.push(next);
    }
  }
  return dist;
}

function toLayout(playerCount: number, slots: readonly (readonly string[])[]): SpawnLayout {
  return {
    playerCount,
    slots: slots.map((slot) => slot.map((id) => asTerritoryId(id))),
  };
}

function sortWithin(slots: readonly (readonly string[])[]): string[][] {
  return slots.map((slot) => [...slot].sort());
}

function canonical(slots: readonly (readonly string[])[]): string {
  return sortWithin(slots)
    .map((slot) => slot.join(","))
    .sort()
    .join("|");
}

function orderKey(slots: readonly (readonly string[])[]): string {
  return sortWithin(slots)
    .map((slot) => slot.join(","))
    .join("|");
}

function isConnected(ctx: SearchContext, ids: readonly string[]): boolean {
  if (ids.length === 0) return false;
  const allowed = new Set(ids);
  const start = ids[0];
  if (start === undefined) return false;
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.pop();
    if (current === undefined) break;
    for (const next of ctx.neighbors.get(current) ?? []) {
      if (!allowed.has(next) || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === ids.length;
}

function isValid(ctx: SearchContext, playerCount: number, slots: readonly (readonly string[])[]): boolean {
  if (slots.length !== playerCount || slots.length === 0) return false;
  const size = slots[0]?.length ?? 0;
  if (size < 2) return false;
  const seen = new Set<string>();
  for (const slot of slots) {
    if (slot.length !== size) return false;
    for (const id of slot) {
      if (seen.has(id) || !ctx.pos.has(id)) return false;
      seen.add(id);
    }
    if (!isConnected(ctx, slot)) return false;
  }
  if (seen.size >= ctx.points.length) return false;
  return spawnSlotsAreSeparated(ctx.map, toLayout(playerCount, slots));
}

function seedsSeparated(ctx: SearchContext, seeds: readonly string[]): boolean {
  if (new Set(seeds).size !== seeds.length) return false;
  for (let left = 0; left < seeds.length; left += 1) {
    for (let right = left + 1; right < seeds.length; right += 1) {
      if (ctx.neighborSets.get(seeds[left]!)?.has(seeds[right]!)) return false;
    }
  }
  return true;
}

function wouldComplete(ctx: SearchContext, id: string, slot: readonly string[]): boolean {
  const region = ctx.regionOf.get(id);
  if (region === undefined) return false;
  const members = ctx.regionMembers.get(region) ?? [];
  if (members.length > slot.length + 1) return false;
  const have = new Set(slot);
  have.add(id);
  return members.every((member) => have.has(member));
}

function growTogether(
  ctx: SearchContext,
  seeds: readonly string[],
  size: number,
  rank: Rank,
  extraBlocked: ReadonlySet<string>,
  penalizeLandmarks: boolean,
): string[][] | null {
  if (!seedsSeparated(ctx, seeds)) return null;
  for (const seed of seeds) {
    if (extraBlocked.has(seed)) return null;
  }
  const chosen = seeds.map((seed) => [seed]);
  while (chosen.some((slot) => slot.length < size)) {
    let grew = false;
    for (let slot = 0; slot < chosen.length; slot += 1) {
      const current = chosen[slot];
      if (current === undefined || current.length >= size) continue;
      const sets = chosen.map((ids) => new Set(ids));
      const options: string[] = [];
      const seen = new Set<string>();
      for (const member of current) {
        for (const next of ctx.neighbors.get(member) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          if (!canAdd(ctx, next, slot, sets, extraBlocked)) continue;
          options.push(next);
        }
      }
      if (options.length === 0) return null;
      options.sort((left, right) => {
        const leftScore = scored(ctx, rank, penalizeLandmarks, slot, left, chosen);
        const rightScore = scored(ctx, rank, penalizeLandmarks, slot, right, chosen);
        if (rightScore !== leftScore) return rightScore - leftScore;
        return left < right ? -1 : left > right ? 1 : 0;
      });
      const pick = options[0];
      if (pick === undefined) return null;
      current.push(pick);
      grew = true;
    }
    if (!grew) return null;
  }
  return sortWithin(chosen);
}

function canAdd(
  ctx: SearchContext,
  id: string,
  slot: number,
  sets: readonly Set<string>[],
  extraBlocked: ReadonlySet<string>,
): boolean {
  if (extraBlocked.has(id)) return false;
  for (const set of sets) {
    if (set.has(id)) return false;
  }
  const own = sets[slot];
  if (own === undefined) return false;
  let borders = false;
  for (const member of own) {
    if (ctx.neighborSets.get(member)?.has(id)) borders = true;
  }
  if (!borders) return false;
  for (let other = 0; other < sets.length; other += 1) {
    if (other === slot) continue;
    for (const member of sets[other] ?? []) {
      if (ctx.neighborSets.get(member)?.has(id)) return false;
    }
  }
  return true;
}

function scored(
  ctx: SearchContext,
  rank: Rank,
  penalizeLandmarks: boolean,
  slot: number,
  id: string,
  chosen: readonly (readonly string[])[],
): number {
  let score = rank(slot, id, chosen);
  if (penalizeLandmarks) {
    const kind = ctx.landmarkOf.get(id);
    if (kind === "command_arsenal") score -= 50;
    else if (kind === "harbor_port") score -= 12;
    else if (kind === "star_fort") score -= 8;
  }
  const owned = chosen[slot] ?? [];
  if (wouldComplete(ctx, id, owned)) score -= 25;
  return score;
}

function extreme(ctx: SearchContext, score: (point: TerritoryPoint) => number): string {
  let best = ctx.points[0];
  if (best === undefined) throw new Error("map has no territories");
  let bestScore = score(best);
  for (const point of ctx.points) {
    const value = score(point);
    if (value > bestScore || (value === bestScore && point.id < best.id)) {
      best = point;
      bestScore = value;
    }
  }
  return best.id;
}

function farthestPair(ctx: SearchContext): readonly string[] {
  let best = -1;
  let pair: readonly string[] = [ctx.points[0]?.id ?? "", ctx.points[1]?.id ?? ""];
  for (let left = 0; left < ctx.points.length; left += 1) {
    for (let right = left + 1; right < ctx.points.length; right += 1) {
      const a = ctx.points[left]!;
      const b = ctx.points[right]!;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > best) {
        best = distance;
        pair = [a.id, b.id];
      }
    }
  }
  return pair;
}

function farthestPointSample(ctx: SearchContext, count: number): string[] {
  const start = extreme(ctx, (point) => ctx.distCenter.get(point.id) ?? 0);
  const chosen = [start];
  while (chosen.length < count) {
    let bestId = "";
    let bestDistance = -1;
    for (const point of ctx.points) {
      if (chosen.includes(point.id)) continue;
      let nearest = Number.POSITIVE_INFINITY;
      for (const id of chosen) {
        const other = ctx.pos.get(id);
        if (other === undefined) continue;
        nearest = Math.min(nearest, Math.hypot(point.x - other.x, point.y - other.y));
      }
      if (nearest > bestDistance || (nearest === bestDistance && point.id < bestId)) {
        bestDistance = nearest;
        bestId = point.id;
      }
    }
    if (bestId === "") break;
    chosen.push(bestId);
  }
  return chosen;
}

function quadrant(ctx: SearchContext, point: TerritoryPoint): number {
  const east = point.x >= ctx.cx;
  const north = point.y >= ctx.cy;
  if (!east && north) return 0;
  if (east && north) return 1;
  if (east && !north) return 2;
  return 3;
}

function quadrantSeeds(ctx: SearchContext, score: (point: TerritoryPoint) => number): string[] | null {
  const best: { id: string; score: number }[] = [
    { id: "", score: Number.NEGATIVE_INFINITY },
    { id: "", score: Number.NEGATIVE_INFINITY },
    { id: "", score: Number.NEGATIVE_INFINITY },
    { id: "", score: Number.NEGATIVE_INFINITY },
  ];
  for (const point of ctx.points) {
    const index = quadrant(ctx, point);
    const value = score(point);
    const slot = best[index];
    if (slot === undefined) continue;
    if (value > slot.score || (value === slot.score && (slot.id === "" || point.id < slot.id))) {
      best[index] = { id: point.id, score: value };
    }
  }
  if (best.some((entry) => entry.id === "")) return null;
  return best.map((entry) => entry.id);
}

function projectCluster(
  ctx: SearchContext,
  source: readonly string[],
  transform: (x: number, y: number) => { x: number; y: number },
  blocked: ReadonlySet<string>,
): string[] | null {
  const local = new Set(blocked);
  const picked: string[] = [];
  for (const id of source) {
    const point = ctx.pos.get(id);
    if (point === undefined) return null;
    const target = transform(point.x, point.y);
    let best: string | null = null;
    let bestDistance = SNAP;
    for (const candidate of ctx.points) {
      if (local.has(candidate.id)) continue;
      const distance = Math.hypot(candidate.x - target.x, candidate.y - target.y);
      if (distance < bestDistance || (distance === bestDistance && best !== null && candidate.id < best)) {
        bestDistance = distance;
        best = candidate.id;
      }
    }
    if (best === null) return null;
    picked.push(best);
    local.add(best);
  }
  return picked;
}

function currentSlots(map: MapGraph, playerCount: number): string[][] {
  const layout = map.spawnLayouts.find((entry) => entry.playerCount === playerCount);
  if (layout === undefined) {
    throw new Error(`${map.id} has no ${playerCount}-player spawn layout`);
  }
  return sortWithin(layout.slots.map((slot) => slot.map((id) => id as string)));
}

function sizesFor(playerCount: number, territoryCount: number, current: number): number[] {
  const sizes = new Set<number>([current]);
  const candidates = playerCount === 2 ? [4, 5, 6] : [2, 3, 4];
  for (const size of candidates) {
    if (size >= 2 && size * playerCount < territoryCount - playerCount) sizes.add(size);
  }
  return [...sizes].sort((left, right) => left - right);
}

function rankers(ctx: SearchContext): { name: string; penalize: boolean; rank: Rank }[] {
  return [
    { name: "out", penalize: true, rank: (_slot, id) => ctx.distCenter.get(id) ?? 0 },
    { name: "in", penalize: true, rank: (_slot, id) => -(ctx.distCenter.get(id) ?? 0) },
    { name: "arsenal", penalize: false, rank: (_slot, id) => -(ctx.arsenalDist.get(id) ?? 8) },
    { name: "away", penalize: true, rank: (_slot, id) => ctx.arsenalDist.get(id) ?? 0 },
    { name: "harbor", penalize: false, rank: (_slot, id) => -(ctx.harborDist.get(id) ?? 8) },
    {
      name: "expand",
      penalize: true,
      rank: (slot, id, chosen) => externalDegree(ctx, id, new Set(chosen[slot] ?? [])),
    },
    {
      name: "compact",
      penalize: true,
      rank: (slot, id, chosen) => -externalDegree(ctx, id, new Set(chosen[slot] ?? [])),
    },
  ];
}

function externalDegree(ctx: SearchContext, id: string, slot: ReadonlySet<string>): number {
  let count = 0;
  for (const next of ctx.neighbors.get(id) ?? []) {
    if (!slot.has(next)) count += 1;
  }
  return count;
}

function seedSets(ctx: SearchContext, playerCount: number, existing: readonly (readonly string[])[]): string[][] {
  const sets: string[][] = [];
  if (playerCount === 2) {
    sets.push([...farthestPair(ctx)]);
    sets.push([extreme(ctx, (point) => -point.x), extreme(ctx, (point) => point.x)]);
    sets.push([extreme(ctx, (point) => -point.y), extreme(ctx, (point) => point.y)]);
    sets.push([
      extreme(ctx, (point) => -(point.x + point.y)),
      extreme(ctx, (point) => point.x + point.y),
    ]);
    sets.push([
      extreme(ctx, (point) => -(point.x - point.y)),
      extreme(ctx, (point) => point.x - point.y),
    ]);
  } else {
    sets.push(farthestPointSample(ctx, 4));
    const byCenter = quadrantSeeds(ctx, (point) => ctx.distCenter.get(point.id) ?? 0);
    const byArsenal = quadrantSeeds(ctx, (point) => ctx.arsenalDist.get(point.id) ?? 0);
    if (byCenter) sets.push(byCenter);
    if (byArsenal) sets.push(byArsenal);
  }
  const fromCurrent = existing.map((slot) =>
    slot.reduce((best, id) => ((ctx.distCenter.get(id) ?? 0) > (ctx.distCenter.get(best) ?? 0) ? id : best)),
  );
  sets.push(fromCurrent);
  return sets.filter((seeds) => seeds.length === playerCount && seedsSeparated(ctx, seeds));
}

function mirrorCandidates(ctx: SearchContext, playerCount: number, sizes: readonly number[]): string[][][] {
  const found: string[][][] = [];
  const outward: Rank = (_slot, id) => ctx.distCenter.get(id) ?? 0;
  if (playerCount === 2) {
    const halves: { blocked: Set<string>; seed: string; mirror: (x: number, y: number) => { x: number; y: number } }[] = [
      {
        seed: extreme(ctx, (point) => -point.x),
        blocked: new Set(ctx.points.filter((point) => point.x > ctx.cx).map((point) => point.id)),
        mirror: (x, y) => ({ x: 2 * ctx.cx - x, y }),
      },
      {
        seed: extreme(ctx, (point) => -point.y),
        blocked: new Set(ctx.points.filter((point) => point.y > ctx.cy).map((point) => point.id)),
        mirror: (x, y) => ({ x, y: 2 * ctx.cy - y }),
      },
    ];
    for (const half of halves) {
      for (const size of sizes) {
        const grown = growTogether(ctx, [half.seed], size, outward, half.blocked, true);
        const source = grown?.[0];
        if (source === undefined) continue;
        const reflected = projectCluster(ctx, source, half.mirror, new Set(source));
        if (reflected === null) continue;
        found.push([source, reflected]);
      }
    }
    return found;
  }

  for (const size of sizes) {
    const northWest = quadrantSeeds(ctx, (point) => ctx.distCenter.get(point.id) ?? 0)?.[0];
    const northEast = quadrantSeeds(ctx, (point) => ctx.distCenter.get(point.id) ?? 0)?.[1];
    if (northWest === undefined || northEast === undefined) continue;
    const westBlock = new Set(
      ctx.points.filter((point) => quadrant(ctx, point) !== 0).map((point) => point.id),
    );
    const eastBlock = new Set(
      ctx.points.filter((point) => quadrant(ctx, point) !== 1).map((point) => point.id),
    );
    const nw = growTogether(ctx, [northWest], size, outward, westBlock, true)?.[0];
    if (nw === undefined) continue;
    for (const id of nw) eastBlock.add(id);
    const ne = growTogether(ctx, [northEast], size, outward, eastBlock, true)?.[0];
    if (ne === undefined) continue;
    const used = new Set([...nw, ...ne]);
    const se = projectCluster(ctx, nw, (x, y) => ({ x: 2 * ctx.cx - x, y: 2 * ctx.cy - y }), used);
    if (se === null) continue;
    for (const id of se) used.add(id);
    const sw = projectCluster(ctx, ne, (x, y) => ({ x: 2 * ctx.cx - x, y: 2 * ctx.cy - y }), used);
    if (sw === null) continue;
    found.push([nw, ne, se, sw]);
  }
  return found;
}

function leaves(ctx: SearchContext, ids: readonly string[]): string[] {
  if (ids.length <= 1) return [...ids];
  return ids.filter((id) => isConnected(ctx, ids.filter((other) => other !== id)));
}

function legalNeutrals(
  ctx: SearchContext,
  rest: readonly string[],
  slots: readonly (readonly string[])[],
  slotIndex: number,
): string[] {
  const restSet = new Set(rest);
  const others = new Set<string>();
  slots.forEach((slot, index) => {
    if (index !== slotIndex) {
      for (const id of slot) others.add(id);
    }
  });
  const touchingOthers = new Set<string>();
  for (const id of others) {
    for (const next of ctx.neighbors.get(id) ?? []) touchingOthers.add(next);
  }
  const options = new Set<string>();
  for (const id of rest) {
    for (const next of ctx.neighbors.get(id) ?? []) {
      if (restSet.has(next) || others.has(next) || touchingOthers.has(next)) continue;
      options.add(next);
    }
  }
  return [...options];
}

function pushSwaps(
  ctx: SearchContext,
  out: string[][][],
  slots: readonly (readonly string[])[],
  slotIndex: number,
  prefer: (id: string, rest: readonly string[]) => number,
  limitPerLeaf: number,
  playerCount: number,
): void {
  const slot = slots[slotIndex];
  if (slot === undefined) return;
  for (const drop of leaves(ctx, slot)) {
    const rest = slot.filter((id) => id !== drop);
    const options = legalNeutrals(ctx, rest, slots, slotIndex);
    options.sort((left, right) => {
      const delta = prefer(right, rest) - prefer(left, rest);
      if (delta !== 0) return delta;
      return left < right ? -1 : left > right ? 1 : 0;
    });
    for (const add of options.slice(0, limitPerLeaf)) {
      if (add === drop) continue;
      const next = slots.map((entry, index) => (index === slotIndex ? [...rest, add] : [...entry]));
      if (isValid(ctx, playerCount, next)) out.push(sortWithin(next));
    }
  }
}

function neighborhood(
  ctx: SearchContext,
  slots: readonly (readonly string[])[],
  playerCount: number,
): string[][][] {
  const moves: string[][][] = [];
  for (let slot = 0; slot < slots.length; slot += 1) {
    pushSwaps(ctx, moves, slots, slot, (id) => -(ctx.arsenalDist.get(id) ?? 6), 1, playerCount);
    pushSwaps(ctx, moves, slots, slot, (id) => ctx.arsenalDist.get(id) ?? 0, 1, playerCount);
    pushSwaps(ctx, moves, slots, slot, (id) => -(ctx.distCenter.get(id) ?? 0), 1, playerCount);
    pushSwaps(ctx, moves, slots, slot, (id) => ctx.distCenter.get(id) ?? 0, 1, playerCount);
    pushSwaps(ctx, moves, slots, slot, (id, rest) => (wouldComplete(ctx, id, rest) ? 5 : 0), 1, playerCount);
  }
  const seen = new Set<string>();
  const unique: string[][][] = [];
  for (const move of moves) {
    const key = canonical(move);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(move);
    if (unique.length >= 36) break;
  }
  return unique;
}

function generateCandidates(ctx: SearchContext, playerCount: number, existing: string[][]): string[][][] {
  const sizes = sizesFor(playerCount, ctx.points.length, existing[0]?.length ?? 2);
  const found: string[][][] = [existing];
  for (const seeds of seedSets(ctx, playerCount, existing)) {
    for (const size of sizes) {
      for (const ranker of rankers(ctx)) {
        const grown = growTogether(ctx, seeds, size, ranker.rank, new Set(), ranker.penalize);
        if (grown) found.push(grown);
      }
    }
  }
  found.push(...mirrorCandidates(ctx, playerCount, sizes));
  found.push(...neighborhood(ctx, existing, playerCount));
  const seen = new Set<string>();
  const unique: string[][][] = [];
  for (const slots of found) {
    if (!isValid(ctx, playerCount, slots)) continue;
    const key = canonical(slots);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(sortWithin(slots));
  }
  return unique;
}

function layoutSeed(mapId: string, playerCount: number, salt: number): number {
  return mixSeeds(salt, hashString(mapId), playerCount);
}

function evaluate(
  ctx: SearchContext,
  cache: Map<string, MapTournamentStats | null>,
  playerCount: number,
  slots: readonly (readonly string[])[],
  matches: number,
  seed: number,
  maxRounds: number,
): MapTournamentStats | null {
  const key = `${seed}:${matches}:${maxRounds}:${orderKey(slots)}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  try {
    const stats = sampleLayout({
      map: ctx.map,
      layout: toLayout(playerCount, slots),
      matches,
      seed,
      maxRounds,
      mutators: undefined,
      victoryMode: "conquest_threshold",
      awardLeaderOnTimeout: true,
    });
    cache.set(key, stats);
    return stats;
  } catch (error) {
    process.stderr.write(
      `    rejected ${ctx.map.id} ${playerCount}p: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    cache.set(key, null);
    return null;
  }
}

function hillClimb(
  ctx: SearchContext,
  cache: Map<string, MapTournamentStats | null>,
  playerCount: number,
  start: string[][],
  seed: number,
): string[][] {
  let current = start;
  let currentStats = evaluate(ctx, cache, playerCount, current, HILL_MATCHES, seed, REFINE_ROUNDS);
  if (currentStats === null) return start;
  for (let round = 0; round < HILL_ROUNDS; round += 1) {
    if (currentStats.maxSpawnDelta <= 0.02) break;
    let weak = 0;
    let strong = 0;
    for (const slot of currentStats.spawnWinRates) {
      const weakRate = currentStats.spawnWinRates[weak]?.winRate ?? 1;
      const strongRate = currentStats.spawnWinRates[strong]?.winRate ?? 0;
      if (slot.winRate < weakRate) weak = slot.slot;
      if (slot.winRate > strongRate) strong = slot.slot;
    }
    const moves: string[][][] = [];
    pushSwaps(ctx, moves, current, weak, (id) => -(ctx.arsenalDist.get(id) ?? 6), 2, playerCount);
    pushSwaps(ctx, moves, current, weak, (id) => -(ctx.harborDist.get(id) ?? 6), 2, playerCount);
    pushSwaps(ctx, moves, current, weak, (id) => -(ctx.distCenter.get(id) ?? 0), 2, playerCount);
    pushSwaps(ctx, moves, current, weak, (id, rest) => (wouldComplete(ctx, id, rest) ? 8 : 0), 1, playerCount);
    pushSwaps(ctx, moves, current, strong, (id) => ctx.arsenalDist.get(id) ?? 0, 2, playerCount);
    pushSwaps(ctx, moves, current, strong, (id) => ctx.distCenter.get(id) ?? 0, 2, playerCount);
    const seen = new Set<string>();
    let bestSlots = current;
    let bestStats = currentStats;
    let tried = 0;
    for (const move of moves) {
      const key = canonical(move);
      if (seen.has(key)) continue;
      seen.add(key);
      tried += 1;
      if (tried > 16) break;
      const stats = evaluate(ctx, cache, playerCount, move, HILL_MATCHES, seed, REFINE_ROUNDS);
      if (stats !== null && stats.maxSpawnDelta < bestStats.maxSpawnDelta) {
        bestSlots = move;
        bestStats = stats;
      }
    }
    if (bestSlots === current) break;
    current = bestSlots;
    currentStats = bestStats;
    process.stderr.write(
      `    hill ${round + 1}: Δ ${(currentStats.maxSpawnDelta * 100).toFixed(1)}%\n`,
    );
  }
  return current;
}

function preferNew(currentDelta: number, nextDelta: number): boolean {
  if (currentDelta <= 0.03 && nextDelta >= currentDelta - 0.005) return false;
  if (nextDelta < currentDelta - 0.005) return true;
  return currentDelta > 0.03 && nextDelta <= 0.03;
}

function orderGeographically(ctx: SearchContext, slots: readonly (readonly string[])[]): string[][] {
  const placed = sortWithin(slots).map((slot) => {
    let x = 0;
    let y = 0;
    for (const id of slot) {
      x += ctx.pos.get(id)?.x ?? 0;
      y += ctx.pos.get(id)?.y ?? 0;
    }
    return { slot, x: x / slot.length, y: y / slot.length };
  });
  placed.sort((left, right) => {
    const leftAngle = Math.atan2(left.y - ctx.cy, left.x - ctx.cx);
    const rightAngle = Math.atan2(right.y - ctx.cy, right.x - ctx.cx);
    if (Math.abs(leftAngle - rightAngle) > 1e-9) return leftAngle - rightAngle;
    return left.slot[0]! < right.slot[0]! ? -1 : 1;
  });
  return placed.map((entry) => entry.slot);
}

function balanceMoves(
  ctx: SearchContext,
  slots: readonly (readonly string[])[],
  playerCount: number,
  weak: number,
  strong: number,
): string[][][] {
  const moves: string[][][] = [];
  const touch = new Set<number>([weak, strong]);
  for (const slot of touch) {
    const seek = slot === weak;
    pushSwaps(
      ctx,
      moves,
      slots,
      slot,
      (id, rest) => (wouldComplete(ctx, id, rest) ? (seek ? 12 : -8) : 0),
      3,
      playerCount,
    );
    pushSwaps(
      ctx,
      moves,
      slots,
      slot,
      (id) => (seek ? -1 : 1) * (ctx.arsenalDist.get(id) ?? 6),
      2,
      playerCount,
    );
    pushSwaps(
      ctx,
      moves,
      slots,
      slot,
      (id) => (seek ? -1 : 1) * (ctx.harborDist.get(id) ?? 6),
      2,
      playerCount,
    );
    pushSwaps(
      ctx,
      moves,
      slots,
      slot,
      (id) => (seek ? -1 : 1) * (ctx.distCenter.get(id) ?? 0),
      2,
      playerCount,
    );
  }
  const seen = new Set<string>();
  const unique: string[][][] = [];
  for (const move of moves) {
    const key = canonical(move);
    if (seen.has(key) || key === canonical(slots)) continue;
    seen.add(key);
    unique.push(move);
    if (unique.length >= 24) break;
  }
  return unique;
}

function searchPlayerCount(ctx: SearchContext, playerCount: number): Proposal {
  const cache = new Map<string, MapTournamentStats | null>();
  const existing = currentSlots(ctx.map, playerCount);
  const seeds = [
    layoutSeed(ctx.map.id, playerCount, HILL_SEED),
    layoutSeed(ctx.map.id, playerCount, CONFIRM_SEED),
  ];
  process.stderr.write(`${ctx.map.id} ${playerCount}p — local spawn search\n`);

  const scoreOf = (slots: readonly (readonly string[])[]): MapTournamentStats | null => {
    let worst: MapTournamentStats | null = null;
    for (const seed of seeds) {
      const stats = evaluate(ctx, cache, playerCount, slots, MOVE_MATCHES, seed, SEARCH_ROUNDS);
      if (stats === null) return null;
      if (worst === null || stats.maxSpawnDelta > worst.maxSpawnDelta) worst = stats;
    }
    return worst;
  };

  let current = existing;
  let currentStats = scoreOf(current);
  if (currentStats === null) throw new Error(`baseline sample failed for ${ctx.map.id}`);
  process.stderr.write(`    start Δ ${(currentStats.maxSpawnDelta * 100).toFixed(1)}%\n`);

  for (let pass = 0; pass < LOCAL_PASSES; pass += 1) {
    let weak = 0;
    let strong = 0;
    for (const slot of currentStats.spawnWinRates) {
      if (slot.winRate < (currentStats.spawnWinRates[weak]?.winRate ?? 1)) weak = slot.slot;
      if (slot.winRate > (currentStats.spawnWinRates[strong]?.winRate ?? 0)) strong = slot.slot;
    }
    const moves = balanceMoves(ctx, current, playerCount, weak, strong);
    let bestSlots = current;
    let bestStats = currentStats;
    for (const move of moves) {
      const stats = scoreOf(move);
      if (stats !== null && stats.maxSpawnDelta < bestStats.maxSpawnDelta) {
        bestSlots = move;
        bestStats = stats;
      }
    }
    if (bestStats.maxSpawnDelta > currentStats.maxSpawnDelta - 0.008) break;
    current = bestSlots;
    currentStats = bestStats;
    process.stderr.write(`    pass ${pass + 1}: Δ ${(currentStats.maxSpawnDelta * 100).toFixed(1)}%\n`);
  }

  const confirmSeed = layoutSeed(ctx.map.id, playerCount, HOLDOUT_SEED);
  const before = evaluate(ctx, cache, playerCount, existing, CONFIRM_MATCHES, confirmSeed, SEARCH_ROUNDS);
  const after = evaluate(ctx, cache, playerCount, current, CONFIRM_MATCHES, confirmSeed, SEARCH_ROUNDS);
  if (before === null || after === null) {
    throw new Error(`confirm sample failed for ${ctx.map.id} ${playerCount}p`);
  }
  const takeNew = canonical(current) !== canonical(existing) && preferNew(before.maxSpawnDelta, after.maxSpawnDelta);
  const chosen = takeNew ? current : existing;
  const chosenStats = takeNew ? after : before;
  process.stderr.write(
    `    confirm current ${(before.maxSpawnDelta * 100).toFixed(1)}% challenger ${(after.maxSpawnDelta * 100).toFixed(1)}% → ${(chosenStats.maxSpawnDelta * 100).toFixed(1)}% ${takeNew ? "REPLACE" : "keep"}\n`,
  );
  return {
    mapId: ctx.map.id,
    playerCount,
    keptCurrent: !takeNew,
    beforeDelta: before.maxSpawnDelta,
    afterDelta: chosenStats.maxSpawnDelta,
    beforeRounds: before.avgRounds,
    afterRounds: chosenStats.avgRounds,
    slots: chosen,
  };
}

function writeSpawnUpdates(map: MapGraph, updates: ReadonlyMap<number, readonly (readonly string[])[]>): void {
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", "maps", `${map.id}.json`);
  const text = readFileSync(file, "utf8");
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const parsed = JSON.parse(text) as { spawnLayouts: { playerCount: number; slots: string[][] }[] };
  for (const layout of parsed.spawnLayouts) {
    const next = updates.get(layout.playerCount);
    if (next) layout.slots = next.map((slot) => [...slot]);
  }
  const marker = `${newline}  "spawnLayouts": `;
  const start = text.lastIndexOf(marker);
  if (start < 0) throw new Error(`spawnLayouts missing in ${map.id}`);
  const body = JSON.stringify(parsed.spawnLayouts, null, 2)
    .split("\n")
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join(newline);
  const nextText = `${text.slice(0, start)}${marker}${body}${newline}}${newline}`;
  const polygonCount = (value: string) => value.match(/"polygon"/g)?.length ?? 0;
  if (polygonCount(text) !== polygonCount(nextText)) {
    throw new Error(`rewrite dropped polygons in ${map.id}`);
  }
  JSON.parse(nextText);
  const modified: MapGraph = {
    ...map,
    spawnLayouts: map.spawnLayouts.map((layout) => {
      const next = updates.get(layout.playerCount);
      return next ? toLayout(layout.playerCount, next) : layout;
    }),
  };
  const issues = validateCuratedMap(modified);
  if (issues.length > 0) {
    throw new Error(`${map.id} failed curated checks: ${JSON.stringify(issues)}`);
  }
  writeFileSync(file, nextText);
}

function parseArgs(argv: readonly string[]): { apply: boolean; maps: ReadonlySet<string> | null; players: number[] } {
  let apply = false;
  let maps: Set<string> | null = null;
  let players = [2, 4];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--apply") apply = true;
    else if (arg === "--map" && next !== undefined) {
      maps ??= new Set();
      for (const id of next.split(",")) maps.add(id);
      index += 1;
    } else if (arg === "--players" && next !== undefined) {
      players = next.split(",").map((value) => Number.parseInt(value, 10));
      index += 1;
    }
  }
  return { apply, maps, players };
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const proposals: Proposal[] = [];
  for (const map of loadAllCuratedMaps()) {
    if (options.maps && !options.maps.has(map.id)) continue;
    const ctx = buildContext(map);
    const updates = new Map<number, readonly (readonly string[])[]>();
    for (const playerCount of options.players) {
      const proposal = searchPlayerCount(ctx, playerCount);
      proposals.push(proposal);
      if (!proposal.keptCurrent) updates.set(playerCount, proposal.slots);
    }
    if (options.apply && updates.size > 0) {
      writeSpawnUpdates(map, updates);
      process.stderr.write(`    wrote ${map.id} (${[...updates.keys()].join(", ")}p)\n`);
    }
  }

  const outDir = join(dirname(fileURLToPath(import.meta.url)), "out");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "spawn-proposals.json"), JSON.stringify(proposals, null, 2));
  const replaced = proposals.filter((proposal) => !proposal.keptCurrent);
  process.stderr.write(
    `\n${replaced.length}/${proposals.length} layouts selected for replacement${options.apply ? " and written" : ""}\n`,
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
}
