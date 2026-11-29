/**
 * Nudge spawn layouts against the same match schedule spawn-balance.ts reports.
 * A layout is accepted only when that fixed 1,000-match sample gets closer to
 * an equal share. Long Winter stays off, matching the report.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TOURNAMENT_MUTATORS } from "../src/ai/bootstrap.js";
import { AI_PERSONALITIES } from "../src/ai/personalities.js";
import type { AiPersonality } from "../src/ai/personalities.js";
import { asTerritoryId } from "../src/ids.js";
import type { MapGraph, SpawnLayout } from "../src/map-graph.js";
import { spawnSlotsAreSeparated } from "../src/map-graph.js";
import { loadAllCuratedMaps } from "../src/maps/catalog.js";
import { validateCuratedMap } from "../src/maps/validate-curated.js";
import { createMulberry32, mixSeeds, nextInt, pickOne } from "../src/prng.js";
import { simulateAiMatch } from "../src/tournament/simulate.js";

const REPORT_SEED = 0x5175_b411;
const MATCHES = 1000;
const SEARCH_MATCHES = 160;
const MAX_ROUNDS = 60;
const PASSES = 3;

interface Spec {
  readonly matchIndex: number;
  readonly hazardSeed: number;
  readonly personalities: readonly AiPersonality[];
}

function assignPersonalities(
  playerCount: number,
  matchIndex: number,
  rng: () => number,
): AiPersonality[] {
  const assigned: AiPersonality[] = [];
  for (let index = 0; index < playerCount; index += 1) {
    assigned.push(AI_PERSONALITIES[(matchIndex + index) % AI_PERSONALITIES.length]!);
  }
  if (rng() < 0.25) {
    return Array.from({ length: playerCount }, () => pickOne(rng, AI_PERSONALITIES));
  }
  return assigned;
}

function rotatePersonalities(personalities: readonly AiPersonality[], offset: number): AiPersonality[] {
  if (personalities.length === 0) return [];
  const shift = offset % personalities.length;
  return [...personalities.slice(shift), ...personalities.slice(0, shift)];
}

function schedules(playerCount: number): Map<string, Spec[]> {
  const baseSeed = mixSeeds(REPORT_SEED, playerCount);
  const rng = createMulberry32(baseSeed);
  const out = new Map<string, Spec[]>();
  for (const map of loadAllCuratedMaps()) {
    const specs: Spec[] = [];
    for (let matchIndex = 0; matchIndex < MATCHES; matchIndex += 1) {
      const hazardSeed = nextInt(rng, 0xffffffff);
      const personalities = rotatePersonalities(
        assignPersonalities(playerCount, matchIndex, rng),
        matchIndex,
      );
      specs.push({
        matchIndex,
        hazardSeed: mixSeeds(hazardSeed, matchIndex, baseSeed),
        personalities,
      });
    }
    out.set(map.id, specs);
  }
  return out;
}

function toLayout(playerCount: number, slots: readonly (readonly string[])[]): SpawnLayout {
  return { playerCount, slots: slots.map((slot) => slot.map((id) => asTerritoryId(id))) };
}

function connected(neighbors: ReadonlyMap<string, readonly string[]>, ids: readonly string[]): boolean {
  if (ids.length === 0) return false;
  const allowed = new Set(ids);
  const start = ids[0]!;
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const next of neighbors.get(current) ?? []) {
      if (!allowed.has(next) || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === ids.length;
}

function valid(
  map: MapGraph,
  neighbors: ReadonlyMap<string, readonly string[]>,
  playerCount: number,
  slots: readonly (readonly string[])[],
): boolean {
  if (slots.length !== playerCount) return false;
  const size = slots[0]?.length ?? 0;
  if (size < 2) return false;
  const seen = new Set<string>();
  for (const slot of slots) {
    if (slot.length !== size) return false;
    for (const id of slot) {
      if (seen.has(id)) return false;
      seen.add(id);
    }
    if (!connected(neighbors, slot)) return false;
  }
  if (seen.size >= map.territories.length) return false;
  return spawnSlotsAreSeparated(map, toLayout(playerCount, slots));
}

function measure(
  map: MapGraph,
  playerCount: number,
  slots: readonly (readonly string[])[],
  specs: readonly Spec[],
): { delta: number; rates: number[] } {
  const wins = Array.from({ length: playerCount }, () => 0);
  const layout = toLayout(playerCount, slots);
  for (const spec of specs) {
    const result = simulateAiMatch({
      map,
      layout,
      personalities: spec.personalities,
      hazardSeed: spec.hazardSeed,
      maxRounds: MAX_ROUNDS,
      victoryMode: "conquest_threshold",
      mutators: TOURNAMENT_MUTATORS,
      awardLeaderOnTimeout: true,
    });
    if (result.winnerSpawnSlot !== null) wins[result.winnerSpawnSlot] = (wins[result.winnerSpawnSlot] ?? 0) + 1;
  }
  const equal = 1 / playerCount;
  const rates = wins.map((count) => count / specs.length);
  const delta = rates.reduce((max, rate) => Math.max(max, Math.abs(rate - equal)), 0);
  return { delta, rates };
}

function leaves(neighbors: ReadonlyMap<string, readonly string[]>, ids: readonly string[]): string[] {
  return ids.filter((id) => connected(neighbors, ids.filter((other) => other !== id)));
}

function neutrals(
  neighbors: ReadonlyMap<string, readonly string[]>,
  rest: readonly string[],
  slots: readonly (readonly string[])[],
  slotIndex: number,
): string[] {
  const restSet = new Set(rest);
  const others = new Set<string>();
  slots.forEach((slot, index) => {
    if (index !== slotIndex) for (const id of slot) others.add(id);
  });
  const touching = new Set<string>();
  for (const id of others) for (const next of neighbors.get(id) ?? []) touching.add(next);
  const options = new Set<string>();
  for (const id of rest) {
    for (const next of neighbors.get(id) ?? []) {
      if (!restSet.has(next) && !others.has(next) && !touching.has(next)) options.add(next);
    }
  }
  return [...options];
}

function centerDist(map: MapGraph): Map<string, number> {
  let x = 0;
  let y = 0;
  for (const territory of map.territories) {
    x += territory.labelAnchor.x;
    y += territory.labelAnchor.y;
  }
  const cx = x / map.territories.length;
  const cy = y / map.territories.length;
  return new Map(
    map.territories.map((territory) => [
      territory.id as string,
      Math.hypot(territory.labelAnchor.x - cx, territory.labelAnchor.y - cy),
    ]),
  );
}

function movesFor(
  map: MapGraph,
  neighbors: ReadonlyMap<string, readonly string[]>,
  playerCount: number,
  slots: readonly (readonly string[])[],
  weak: number,
  strong: number,
): string[][][] {
  const dist = centerDist(map);
  const found: string[][][] = [];
  for (const slotIndex of [weak, strong]) {
    const inward = slotIndex === weak;
    const slot = slots[slotIndex];
    if (slot === undefined) continue;
    for (const drop of leaves(neighbors, slot)) {
      const rest = slot.filter((id) => id !== drop);
      const options = neutrals(neighbors, rest, slots, slotIndex).sort((left, right) => {
        const delta = (dist.get(left) ?? 0) - (dist.get(right) ?? 0);
        return inward ? delta : -delta;
      });
      for (const add of options.slice(0, 2)) {
        const next = slots.map((entry, index) => (index === slotIndex ? [...rest, add].sort() : [...entry]));
        if (valid(map, neighbors, playerCount, next)) found.push(next);
      }
    }
  }
  const seen = new Set<string>();
  const unique: string[][][] = [];
  for (const move of found) {
    const key = move.map((slot) => slot.join(",")).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(move);
  }
  return unique.slice(0, 18);
}

function tuneMap(
  map: MapGraph,
  playerCount: number,
  specs: readonly Spec[],
): { slots: string[][]; before: number; after: number; replaced: boolean } {
  const neighbors = new Map<string, string[]>();
  for (const territory of map.territories) neighbors.set(territory.id, []);
  for (const edge of map.edges) {
    neighbors.get(edge.fromId)?.push(edge.toId);
    neighbors.get(edge.toId)?.push(edge.fromId);
  }
  const existing = map.spawnLayouts
    .find((layout) => layout.playerCount === playerCount)!
    .slots.map((slot) => [...slot].sort());
  const slice = specs.filter((_, index) => index % 4 === 0);
  let current = existing;
  let currentMeasure = measure(map, playerCount, current, slice);
  process.stderr.write(
    `${map.id} ${playerCount}p slice Δ ${(currentMeasure.delta * 100).toFixed(1)}%\n`,
  );
  for (let pass = 0; pass < PASSES; pass += 1) {
    let weak = 0;
    let strong = 0;
    currentMeasure.rates.forEach((rate, index) => {
      if (rate < (currentMeasure.rates[weak] ?? 1)) weak = index;
      if (rate > (currentMeasure.rates[strong] ?? 0)) strong = index;
    });
    let best = current;
    let bestMeasure = currentMeasure;
    for (const move of movesFor(map, neighbors, playerCount, current, weak, strong)) {
      const next = measure(map, playerCount, move, slice);
      if (next.delta < bestMeasure.delta) {
        best = move;
        bestMeasure = next;
      }
    }
    if (bestMeasure.delta > currentMeasure.delta - 0.008) break;
    current = best;
    currentMeasure = bestMeasure;
    process.stderr.write(`  pass ${pass + 1}: slice Δ ${(currentMeasure.delta * 100).toFixed(1)}%\n`);
  }
  if (current.map((slot) => slot.join(",")).join("|") === existing.map((slot) => slot.join(",")).join("|")) {
    process.stderr.write("  no slice improvement\n");
    return { slots: existing, before: currentMeasure.delta, after: currentMeasure.delta, replaced: false };
  }
  const before = measure(map, playerCount, existing, specs);
  const after = measure(map, playerCount, current, specs);
  const replaced = after.delta + 0.004 < before.delta;
  process.stderr.write(
    `  full ${MATCHES}: ${(before.delta * 100).toFixed(1)}% → ${(after.delta * 100).toFixed(1)}% ${replaced ? "REPLACE" : "keep"}\n`,
  );
  return { slots: replaced ? current : existing, before: before.delta, after: replaced ? after.delta : before.delta, replaced };
}

function writeSpawns(map: MapGraph, updates: ReadonlyMap<number, readonly (readonly string[])[]>): void {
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
  const modified: MapGraph = {
    ...map,
    spawnLayouts: map.spawnLayouts.map((layout) => {
      const next = updates.get(layout.playerCount);
      return next ? toLayout(layout.playerCount, next) : layout;
    }),
  };
  const issues = validateCuratedMap(modified);
  if (issues.length > 0) throw new Error(`${map.id} invalid: ${JSON.stringify(issues)}`);
  writeFileSync(file, nextText);
}

const FAILING: Record<number, readonly string[]> = {
  2: ["appalachian-ridge", "tidewater-peninsula", "hudson-narrows"],
  4: [
    "twin-rivers",
    "sound-archipelago",
    "appalachian-ridge",
    "tidewater-peninsula",
    "star-fort-crossroads",
    "hudson-narrows",
    "chesapeake-bay",
  ],
};

function main(): void {
  const reports: unknown[] = [];
  for (const playerCount of [2, 4]) {
    const byMap = schedules(playerCount);
    const targets = new Set(FAILING[playerCount] ?? []);
    for (const map of loadAllCuratedMaps()) {
      if (!targets.has(map.id)) continue;
      const specs = byMap.get(map.id);
      if (specs === undefined) continue;
      const result = tuneMap(map, playerCount, specs);
      reports.push({ mapId: map.id, playerCount, ...result });
      if (result.replaced) {
        writeSpawns(map, new Map([[playerCount, result.slots]]));
        process.stderr.write(`  wrote ${map.id} ${playerCount}p\n`);
      }
    }
  }
  const outDir = join(dirname(fileURLToPath(import.meta.url)), "out");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "tune-official.json"), JSON.stringify(reports, null, 2));
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
}
