import { asMapId, asRegionId, asTerritoryId } from "./ids.js";
import type { MapId, RegionId, TerritoryId } from "./ids.js";
import {
  createCtx,
  fail,
  failure,
  readArray,
  readBrandedId,
  readEnum,
  readExact,
  readFinite,
  readInt,
  readString,
  required,
  succeed,
} from "./schema.js";
import type { ParseResult } from "./schema.js";

export const TERRAIN_TYPES = ["plains", "woods", "marsh", "mountain"] as const;
export type TerrainType = (typeof TERRAIN_TYPES)[number];

export const LANDMARK_TYPES = ["none", "star_fort", "harbor_port", "command_arsenal"] as const;
export type LandmarkType = (typeof LANDMARK_TYPES)[number];

/** Frozen river borders are closed until a deep freeze. Sea lanes open and close with the tide. */
export const BORDER_TYPES = ["land", "river_bridge", "frozen_river", "sea_lane"] as const;
export type BorderType = (typeof BORDER_TYPES)[number];

export const REGION_BONUS_MIN = 2;
export const REGION_BONUS_MAX = 4;

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Region {
  readonly id: RegionId;
  readonly name: string;
  readonly bonusReinforcements: number;
}

export interface TerritoryNode {
  readonly id: TerritoryId;
  readonly name: string;
  readonly regionId: RegionId;
  readonly terrain: TerrainType;
  readonly landmark: LandmarkType;
  /** Stored for the client map. Resolution never reads these coordinates. */
  readonly polygon: readonly Vec2[];
  /**
   * Visual center (pole of inaccessibility) for troop medallions / landmarks.
   * Always inside the clipped polygon — never out in the ocean.
   */
  readonly labelAnchor: Vec2;
}

export interface BorderEdge {
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
  readonly borderType: BorderType;
}

/**
 * One balanced seating for a player count. Slots are equal-sized starting
 * clusters; territories left out of every slot stay neutral at match start.
 */
export interface SpawnLayout {
  readonly playerCount: number;
  readonly slots: readonly (readonly TerritoryId[])[];
}

export interface MapGraph {
  readonly id: MapId;
  readonly name: string;
  readonly regions: readonly Region[];
  readonly territories: readonly TerritoryNode[];
  readonly edges: readonly BorderEdge[];
  readonly spawnLayouts: readonly SpawnLayout[];
}

export const MIN_SPAWN_PLAYER_COUNT = 2;
export const MAX_SPAWN_PLAYER_COUNT = 6;

const MAP_KEYS = ["id", "name", "regions", "territories", "edges", "spawnLayouts"] as const;
const REGION_KEYS = ["id", "name", "bonusReinforcements"] as const;
const TERRITORY_KEYS = ["id", "name", "regionId", "terrain", "landmark", "polygon", "labelAnchor"] as const;
const POINT_KEYS = ["x", "y"] as const;
const EDGE_KEYS = ["fromId", "toId", "borderType"] as const;
const SPAWN_LAYOUT_KEYS = ["playerCount", "slots"] as const;

export function findBorder(
  map: MapGraph,
  fromId: TerritoryId,
  toId: TerritoryId,
): BorderEdge | undefined {
  return map.edges.find(
    (edge) =>
      (edge.fromId === fromId && edge.toId === toId) ||
      (edge.fromId === toId && edge.toId === fromId),
  );
}

export function parseMapGraph(input: unknown): ParseResult<MapGraph> {
  const ctx = createCtx();
  const record = readExact(input, "$", ctx, MAP_KEYS);
  if (record === undefined) return failure(ctx);

  const id = readBrandedId(record["id"], "$.id", ctx, asMapId);
  const name = readString(record["name"], "$.name", ctx, { min: 1, max: 80 });
  const regions = parseRegions(record["regions"], ctx);
  const territories = parseTerritories(record["territories"], ctx, regions);
  const edges = parseEdges(record["edges"], ctx, territories);
  const spawnLayouts = parseSpawnLayouts(record["spawnLayouts"], ctx, territories);

  return succeed(ctx, () => ({
    id: required(id, "$.id"),
    name: required(name, "$.name"),
    regions: required(regions, "$.regions"),
    territories: required(territories, "$.territories"),
    edges: required(edges, "$.edges"),
    spawnLayouts: required(spawnLayouts, "$.spawnLayouts"),
  }));
}

function parseRegions(value: unknown, ctx: ReturnType<typeof createCtx>): readonly Region[] | undefined {
  const items = readArray(value, "$.regions", ctx);
  if (items === undefined) return undefined;
  if (items.length === 0) {
    fail(ctx, "$.regions", "expected at least one region");
    return undefined;
  }

  const regions: Region[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const region = parseRegion(items[index], `$.regions[${index}]`, ctx);
    if (region === undefined) continue;
    if (seen.has(region.id)) {
      fail(ctx, `$.regions[${index}].id`, "duplicate id");
      continue;
    }
    seen.add(region.id);
    regions.push(region);
  }
  return regions;
}

function parseRegion(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
): Region | undefined {
  const record = readExact(value, path, ctx, REGION_KEYS);
  if (record === undefined) return undefined;
  const id = readBrandedId(record["id"], `${path}.id`, ctx, asRegionId);
  const name = readString(record["name"], `${path}.name`, ctx, { min: 1, max: 80 });
  const bonusReinforcements = readInt(record["bonusReinforcements"], `${path}.bonusReinforcements`, ctx, {
    min: REGION_BONUS_MIN,
    max: REGION_BONUS_MAX,
  });
  if (id === undefined || name === undefined || bonusReinforcements === undefined) return undefined;
  return { id, name, bonusReinforcements };
}

function parseTerritories(
  value: unknown,
  ctx: ReturnType<typeof createCtx>,
  regions: readonly Region[] | undefined,
): readonly TerritoryNode[] | undefined {
  const items = readArray(value, "$.territories", ctx);
  if (items === undefined) return undefined;
  if (items.length === 0) {
    fail(ctx, "$.territories", "expected at least one territory");
    return undefined;
  }

  const regionIds = new Set((regions ?? []).map((region) => region.id as string));
  const territories: TerritoryNode[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const territory = parseTerritory(items[index], `$.territories[${index}]`, ctx, regionIds);
    if (territory === undefined) continue;
    if (seen.has(territory.id)) {
      fail(ctx, `$.territories[${index}].id`, "duplicate id");
      continue;
    }
    seen.add(territory.id);
    territories.push(territory);
  }

  if (regions !== undefined) {
    for (const region of regions) {
      if (!territories.some((territory) => territory.regionId === region.id)) {
        fail(ctx, "$.regions", `region ${region.id} has no territories`);
      }
    }
  }
  return territories;
}

function parseTerritory(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
  regionIds: ReadonlySet<string>,
): TerritoryNode | undefined {
  const record = readExact(value, path, ctx, TERRITORY_KEYS);
  if (record === undefined) return undefined;
  const id = readBrandedId(record["id"], `${path}.id`, ctx, asTerritoryId);
  const name = readString(record["name"], `${path}.name`, ctx, { min: 1, max: 80 });
  const regionId = readBrandedId(record["regionId"], `${path}.regionId`, ctx, asRegionId);
  const terrain = readEnum(record["terrain"], `${path}.terrain`, ctx, TERRAIN_TYPES);
  const landmark = readEnum(record["landmark"], `${path}.landmark`, ctx, LANDMARK_TYPES);
  const polygon = parsePolygon(record["polygon"], `${path}.polygon`, ctx);
  const labelAnchor = parsePoint(record["labelAnchor"], `${path}.labelAnchor`, ctx);
  if (regionId !== undefined && !regionIds.has(regionId)) {
    fail(ctx, `${path}.regionId`, "unknown region");
  }
  if (
    id === undefined ||
    name === undefined ||
    regionId === undefined ||
    terrain === undefined ||
    landmark === undefined ||
    polygon === undefined ||
    labelAnchor === undefined
  ) {
    return undefined;
  }
  return { id, name, regionId, terrain, landmark, polygon, labelAnchor };
}

function parsePolygon(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
): readonly Vec2[] | undefined {
  const items = readArray(value, path, ctx);
  if (items === undefined) return undefined;
  if (items.length < 3) {
    fail(ctx, path, "expected at least 3 points");
    return undefined;
  }
  const points: Vec2[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const point = parsePoint(items[index], `${path}[${index}]`, ctx);
    if (point !== undefined) points.push(point);
  }
  return points.length === items.length ? points : undefined;
}

function parsePoint(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
): Vec2 | undefined {
  const record = readExact(value, path, ctx, POINT_KEYS);
  if (record === undefined) return undefined;
  const x = readFinite(record["x"], `${path}.x`, ctx);
  const y = readFinite(record["y"], `${path}.y`, ctx);
  if (x === undefined || y === undefined) return undefined;
  return { x, y };
}

function parseEdges(
  value: unknown,
  ctx: ReturnType<typeof createCtx>,
  territories: readonly TerritoryNode[] | undefined,
): readonly BorderEdge[] | undefined {
  const items = readArray(value, "$.edges", ctx);
  if (items === undefined) return undefined;

  const territoryIds = new Set((territories ?? []).map((territory) => territory.id as string));
  const edges: BorderEdge[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const edge = parseEdge(items[index], `$.edges[${index}]`, ctx, territoryIds);
    if (edge === undefined) continue;
    const key = borderKey(edge.fromId, edge.toId);
    if (seen.has(key)) {
      fail(ctx, `$.edges[${index}]`, "duplicate border");
      continue;
    }
    seen.add(key);
    edges.push(edge);
  }
  return edges;
}

function parseEdge(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
  territoryIds: ReadonlySet<string>,
): BorderEdge | undefined {
  const record = readExact(value, path, ctx, EDGE_KEYS);
  if (record === undefined) return undefined;
  const fromId = readBrandedId(record["fromId"], `${path}.fromId`, ctx, asTerritoryId);
  const toId = readBrandedId(record["toId"], `${path}.toId`, ctx, asTerritoryId);
  const borderType = readEnum(record["borderType"], `${path}.borderType`, ctx, BORDER_TYPES);
  if (fromId !== undefined && toId !== undefined && fromId === toId) {
    fail(ctx, path, "self-loop");
  }
  if (fromId !== undefined && !territoryIds.has(fromId)) fail(ctx, `${path}.fromId`, "unknown territory");
  if (toId !== undefined && !territoryIds.has(toId)) fail(ctx, `${path}.toId`, "unknown territory");
  if (fromId === undefined || toId === undefined || borderType === undefined || fromId === toId) {
    return undefined;
  }
  return { fromId, toId, borderType };
}

function parseSpawnLayouts(
  value: unknown,
  ctx: ReturnType<typeof createCtx>,
  territories: readonly TerritoryNode[] | undefined,
): readonly SpawnLayout[] | undefined {
  const items = readArray(value, "$.spawnLayouts", ctx);
  if (items === undefined) return undefined;

  const known = new Set((territories ?? []).map((territory) => territory.id as string));
  const layouts: SpawnLayout[] = [];
  const seenCounts = new Set<number>();
  for (let index = 0; index < items.length; index += 1) {
    const layout = parseSpawnLayout(items[index], `$.spawnLayouts[${index}]`, ctx, known);
    if (layout === undefined) continue;
    if (seenCounts.has(layout.playerCount)) {
      fail(ctx, `$.spawnLayouts[${index}].playerCount`, "duplicate player count");
      continue;
    }
    seenCounts.add(layout.playerCount);
    layouts.push(layout);
  }
  return layouts;
}

function parseSpawnLayout(
  value: unknown,
  path: string,
  ctx: ReturnType<typeof createCtx>,
  known: ReadonlySet<string>,
): SpawnLayout | undefined {
  const record = readExact(value, path, ctx, SPAWN_LAYOUT_KEYS);
  if (record === undefined) return undefined;
  const playerCount = readInt(record["playerCount"], `${path}.playerCount`, ctx, {
    min: MIN_SPAWN_PLAYER_COUNT,
    max: MAX_SPAWN_PLAYER_COUNT,
  });
  const slotItems = readArray(record["slots"], `${path}.slots`, ctx);
  if (playerCount === undefined || slotItems === undefined) return undefined;
  if (slotItems.length !== playerCount) {
    fail(ctx, `${path}.slots`, `expected ${playerCount} slots`);
  }

  const slots: TerritoryId[][] = [];
  const used = new Set<string>();
  let slotSize: number | undefined;
  for (let slotIndex = 0; slotIndex < slotItems.length; slotIndex += 1) {
    const slotPath = `${path}.slots[${slotIndex}]`;
    const territoryItems = readArray(slotItems[slotIndex], slotPath, ctx);
    if (territoryItems === undefined) continue;
    if (territoryItems.length === 0) {
      fail(ctx, slotPath, "expected at least one territory");
      continue;
    }
    if (slotSize === undefined) slotSize = territoryItems.length;
    else if (territoryItems.length !== slotSize) {
      fail(ctx, slotPath, "spawn slots must be equal size");
    }

    const slot: TerritoryId[] = [];
    for (let territoryIndex = 0; territoryIndex < territoryItems.length; territoryIndex += 1) {
      const territoryId = readBrandedId(
        territoryItems[territoryIndex],
        `${slotPath}[${territoryIndex}]`,
        ctx,
        asTerritoryId,
      );
      if (territoryId === undefined) continue;
      if (!known.has(territoryId)) {
        fail(ctx, `${slotPath}[${territoryIndex}]`, "unknown territory");
        continue;
      }
      if (used.has(territoryId)) {
        fail(ctx, `${slotPath}[${territoryIndex}]`, "territory already assigned");
        continue;
      }
      used.add(territoryId);
      slot.push(territoryId);
    }
    slots.push(slot);
  }

  if (slots.length !== slotItems.length) return undefined;
  return { playerCount, slots };
}

function borderKey(fromId: string, toId: string): string {
  return fromId < toId ? `${fromId}|${toId}` : `${toId}|${fromId}`;
}

/** Undirected walkability over the static map graph (including seasonal borders). */
export function isMapConnected(map: MapGraph): boolean {
  if (map.territories.length === 0) return false;
  const adjacency = new Map<string, string[]>();
  for (const territory of map.territories) adjacency.set(territory.id, []);
  for (const edge of map.edges) {
    adjacency.get(edge.fromId)?.push(edge.toId);
    adjacency.get(edge.toId)?.push(edge.fromId);
  }
  const start = map.territories[0]?.id;
  if (start === undefined) return false;
  const seen = new Set<string>([start]);
  const queue: string[] = [start];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const next of adjacency.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === map.territories.length;
}

/** True when no spawn territory borders a different player's spawn territory. */
export function spawnSlotsAreSeparated(map: MapGraph, layout: SpawnLayout): boolean {
  const owner = new Map<string, number>();
  for (let slotIndex = 0; slotIndex < layout.slots.length; slotIndex += 1) {
    for (const territoryId of layout.slots[slotIndex] ?? []) {
      owner.set(territoryId, slotIndex);
    }
  }
  for (const edge of map.edges) {
    const left = owner.get(edge.fromId);
    const right = owner.get(edge.toId);
    if (left !== undefined && right !== undefined && left !== right) return false;
  }
  return true;
}
