import type { MapGraph } from "./map-graph.js";
import { findBorder } from "./map-graph.js";
import { asTerritoryId } from "./ids.js";
import type { TerritoryId } from "./ids.js";
import { fail, readArray, readBrandedId, readEnum, readExact } from "./schema.js";
import type { Ctx } from "./schema.js";

export const HAZARD_KINDS = ["blizzard", "deep_freeze", "sea_blockade", "long_winter"] as const;
export type HazardKind = (typeof HAZARD_KINDS)[number];

export const BLIZZARD_MIN_TERRITORIES = 2;
export const BLIZZARD_MAX_TERRITORIES = 4;
export const LONG_WINTER_START_ROUND = 12;
/** Hard sudden-death cap: Winter Armistice ends the match after this round. */
export const LONG_WINTER_END_ROUND = 16;

export interface EdgeRef {
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
}

export type Hazard =
  | { readonly kind: "blizzard"; readonly territoryIds: readonly TerritoryId[] }
  | { readonly kind: "deep_freeze"; readonly edges: readonly EdgeRef[] }
  | { readonly kind: "sea_blockade"; readonly edges: readonly EdgeRef[] }
  | { readonly kind: "long_winter"; readonly territoryIds: readonly TerritoryId[] };

/** Gates for hazards stored on a match. Dispatch logs use structural checks only. */
export interface HazardRules {
  readonly blizzards: boolean;
  readonly freezingRivers: boolean;
  readonly shiftingBlockades: boolean;
  readonly longWinter: boolean;
  readonly appliesOnRound: number;
}

const HAZARD_KEYS = ["kind", "territoryIds", "edges"] as const;
const EDGE_REF_KEYS = ["fromId", "toId"] as const;

export function parseHazardArray(
  value: unknown,
  path: string,
  ctx: Ctx,
  map: MapGraph,
  rules: HazardRules | "structural",
): readonly Hazard[] {
  const items = readArray(value, path, ctx);
  if (items === undefined) return [];

  const hazards: Hazard[] = [];
  const seen = new Set<HazardKind>();
  for (let index = 0; index < items.length; index += 1) {
    const hazard = parseHazard(items[index], `${path}[${index}]`, ctx, map, rules);
    if (hazard === undefined) continue;
    if (seen.has(hazard.kind)) {
      fail(ctx, `${path}[${index}].kind`, "only one hazard of this kind is allowed");
      continue;
    }
    seen.add(hazard.kind);
    hazards.push(hazard);
  }
  return hazards;
}

function parseHazard(
  value: unknown,
  path: string,
  ctx: Ctx,
  map: MapGraph,
  rules: HazardRules | "structural",
): Hazard | undefined {
  const record = readExact(value, path, ctx, HAZARD_KEYS);
  if (record === undefined) return undefined;
  const kind = readEnum(record["kind"], `${path}.kind`, ctx, HAZARD_KINDS);
  if (kind === undefined) return undefined;

  if (kind === "blizzard" || kind === "long_winter") {
    rejectField(record, path, ctx, "edges");
    const territoryIds = parseTerritorySet(record["territoryIds"], `${path}.territoryIds`, ctx, map);
    if (territoryIds === undefined) return undefined;
    if (kind === "blizzard") {
      if (!allows(rules, "blizzards")) {
        fail(ctx, `${path}.kind`, "blizzard mutator is off");
      }
      if (
        territoryIds.length < BLIZZARD_MIN_TERRITORIES ||
        territoryIds.length > BLIZZARD_MAX_TERRITORIES
      ) {
        fail(ctx, `${path}.territoryIds`, "blizzard covers 2 to 4 territories");
      } else if (!isConnectedSet(map, territoryIds)) {
        fail(ctx, `${path}.territoryIds`, "blizzard territories must be connected");
      }
      return { kind, territoryIds };
    }
    if (territoryIds.length === 0) {
      fail(ctx, `${path}.territoryIds`, "expected at least one territory");
    }
    if (rules !== "structural") {
      if (!rules.longWinter) fail(ctx, `${path}.kind`, "long winter mutator is off");
      else if (rules.appliesOnRound < LONG_WINTER_START_ROUND) {
        fail(ctx, `${path}.kind`, "long winter starts at round 12");
      }
    }
    return { kind, territoryIds };
  }

  rejectField(record, path, ctx, "territoryIds");
  const edges = parseEdgeRefs(record["edges"], `${path}.edges`, ctx);
  if (edges === undefined) return undefined;
  if (edges.length === 0) fail(ctx, `${path}.edges`, "expected at least one border");
  const expectedBorder = kind === "deep_freeze" ? "frozen_river" : "sea_lane";
  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];
    if (edge === undefined) continue;
    const border = findBorder(map, edge.fromId, edge.toId);
    if (border === undefined) {
      fail(ctx, `${path}.edges[${index}]`, "unknown border");
    } else if (border.borderType !== expectedBorder) {
      fail(
        ctx,
        `${path}.edges[${index}]`,
        kind === "deep_freeze"
          ? "deep freeze applies to frozen river borders"
          : "blockades apply to sea lanes",
      );
    }
  }
  if (rules !== "structural") {
    if (kind === "deep_freeze" && !rules.freezingRivers) {
      fail(ctx, `${path}.kind`, "freezing rivers mutator is off");
    }
    if (kind === "sea_blockade" && !rules.shiftingBlockades) {
      fail(ctx, `${path}.kind`, "shifting blockades mutator is off");
    }
  }
  return { kind, edges };
}

function allows(rules: HazardRules | "structural", flag: "blizzards"): boolean {
  return rules === "structural" || rules[flag];
}

function rejectField(
  record: Record<string, unknown>,
  path: string,
  ctx: Ctx,
  field: "edges" | "territoryIds",
): void {
  if (record[field] !== undefined) {
    fail(ctx, `${path}.${field}`, "field does not apply to this hazard");
  }
}

function parseTerritorySet(
  value: unknown,
  path: string,
  ctx: Ctx,
  map: MapGraph,
): readonly TerritoryId[] | undefined {
  const items = readArray(value, path, ctx);
  if (items === undefined) return undefined;
  const ids: TerritoryId[] = [];
  const seen = new Set<string>();
  const known = new Set(map.territories.map((territory) => territory.id as string));
  for (let index = 0; index < items.length; index += 1) {
    const id = readBrandedId(items[index], `${path}[${index}]`, ctx, asTerritoryId);
    if (id === undefined) continue;
    if (seen.has(id)) {
      fail(ctx, `${path}[${index}]`, "duplicate territory");
      continue;
    }
    seen.add(id);
    if (!known.has(id)) fail(ctx, `${path}[${index}]`, "unknown territory");
    ids.push(id);
  }
  return ids.length === items.length ? ids : undefined;
}

function parseEdgeRefs(
  value: unknown,
  path: string,
  ctx: Ctx,
): readonly EdgeRef[] | undefined {
  const items = readArray(value, path, ctx);
  if (items === undefined) return undefined;
  const edges: EdgeRef[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const record = readExact(items[index], `${path}[${index}]`, ctx, EDGE_REF_KEYS);
    if (record === undefined) continue;
    const fromId = readBrandedId(record["fromId"], `${path}[${index}].fromId`, ctx, asTerritoryId);
    const toId = readBrandedId(record["toId"], `${path}[${index}].toId`, ctx, asTerritoryId);
    if (fromId === undefined || toId === undefined) continue;
    const key = fromId < toId ? `${fromId}|${toId}` : `${toId}|${fromId}`;
    if (seen.has(key)) {
      fail(ctx, `${path}[${index}]`, "duplicate border");
      continue;
    }
    seen.add(key);
    edges.push({ fromId, toId });
  }
  return edges.length === items.length ? edges : undefined;
}

function isConnectedSet(map: MapGraph, ids: readonly TerritoryId[]): boolean {
  const first = ids[0];
  if (first === undefined) return false;
  const allowed = new Set<string>(ids);
  const seen = new Set<string>([first]);
  const queue = [first];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const edge of map.edges) {
      const next =
        edge.fromId === current ? edge.toId : edge.toId === current ? edge.fromId : undefined;
      if (next !== undefined && allowed.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size === allowed.size;
}
