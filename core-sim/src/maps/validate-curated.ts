import type { MapGraph, SpawnLayout } from "../map-graph.js";
import { isMapConnected, spawnSlotsAreSeparated } from "../map-graph.js";

export interface CuratedMapIssue {
  readonly path: string;
  readonly message: string;
}

const MIN_TERRITORIES = 20;
const MAX_TERRITORIES = 32;
const MIN_REGIONS = 4;
const MAX_REGIONS = 6;

/**
 * Balance and topology checks beyond parseMapGraph.
 * Curated launch maps must pass these before shipping.
 */
export function validateCuratedMap(map: MapGraph): readonly CuratedMapIssue[] {
  const issues: CuratedMapIssue[] = [];

  if (map.territories.length < MIN_TERRITORIES || map.territories.length > MAX_TERRITORIES) {
    issues.push({
      path: "$.territories",
      message: `expected ${MIN_TERRITORIES} to ${MAX_TERRITORIES} territories`,
    });
  }
  if (map.regions.length < MIN_REGIONS || map.regions.length > MAX_REGIONS) {
    issues.push({
      path: "$.regions",
      message: `expected ${MIN_REGIONS} to ${MAX_REGIONS} regions`,
    });
  }
  if (!isMapConnected(map)) {
    issues.push({ path: "$.edges", message: "map graph must be connected" });
  }

  const degree = new Map<string, number>();
  for (const territory of map.territories) degree.set(territory.id, 0);
  for (const edge of map.edges) {
    degree.set(edge.fromId, (degree.get(edge.fromId) ?? 0) + 1);
    degree.set(edge.toId, (degree.get(edge.toId) ?? 0) + 1);
  }
  for (const territory of map.territories) {
    if ((degree.get(territory.id) ?? 0) < 1) {
      issues.push({ path: `$.territories:${territory.id}`, message: "isolated territory" });
    }
    if (!pointInPolygon(territory.labelAnchor, territory.polygon)) {
      issues.push({
        path: `$.territories:${territory.id}.labelAnchor`,
        message: "labelAnchor must lie inside the territory polygon",
      });
    }
    const area = polygonArea(territory.polygon);
    // 0.48 map-unit² ≈ 1200 display sq units (scale 50²).
    if (area < 0.48) {
      issues.push({
        path: `$.territories:${territory.id}.polygon`,
        message: `polygon area ${area.toFixed(4)} is below minimum 0.48 (~1200 display units²)`,
      });
    }
  }

  const landmarks = map.territories.filter((territory) => territory.landmark !== "none");
  if (landmarks.length < 3) {
    issues.push({ path: "$.territories", message: "expected at least 3 landmarks" });
  }
  const landmarkKinds = new Set(landmarks.map((territory) => territory.landmark));
  for (const required of ["star_fort", "harbor_port", "command_arsenal"] as const) {
    if (!landmarkKinds.has(required)) {
      issues.push({ path: "$.territories", message: `missing landmark ${required}` });
    }
  }

  const borderTypes = new Set(map.edges.map((edge) => edge.borderType));
  if (!borderTypes.has("land")) {
    issues.push({ path: "$.edges", message: "expected land borders" });
  }

  // Catch painted polygons that touch without a graph edge (diagonal Voronoi contacts).
  const linked = new Set(
    map.edges.map((edge) =>
      edge.fromId < edge.toId ? `${edge.fromId}|${edge.toId}` : `${edge.toId}|${edge.fromId}`,
    ),
  );
  for (let i = 0; i < map.territories.length; i += 1) {
    const a = map.territories[i]!;
    for (let j = i + 1; j < map.territories.length; j += 1) {
      const b = map.territories[j]!;
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (linked.has(key)) continue;
      if (!polygonsShareFrontier(a.polygon, b.polygon)) continue;
      issues.push({
        path: "$.edges",
        message: `missing land edge for touching territories ${a.id} ↔ ${b.id}`,
      });
    }
  }

  if (map.spawnLayouts.length === 0) {
    issues.push({ path: "$.spawnLayouts", message: "expected at least one spawn layout" });
  }

  for (const layout of map.spawnLayouts) {
    issues.push(...validateSpawnLayout(map, layout));
  }

  return issues;
}

function validateSpawnLayout(map: MapGraph, layout: SpawnLayout): CuratedMapIssue[] {
  const issues: CuratedMapIssue[] = [];
  const path = `$.spawnLayouts[playerCount=${layout.playerCount}]`;
  const slot = layout.slots[0];
  if (slot === undefined) {
    issues.push({ path, message: "missing slots" });
    return issues;
  }

  const claimed = layout.slots.reduce((sum, entries) => sum + entries.length, 0);
  if (claimed >= map.territories.length) {
    issues.push({ path, message: "expected neutral territories between spawn clusters" });
  }
  if (!spawnSlotsAreSeparated(map, layout)) {
    issues.push({ path, message: "spawn clusters must be separated by neutrals" });
  }

  for (let slotIndex = 0; slotIndex < layout.slots.length; slotIndex += 1) {
    const territories = layout.slots[slotIndex] ?? [];
    if (!isClusterConnected(map, territories)) {
      issues.push({
        path: `${path}.slots[${slotIndex}]`,
        message: "spawn cluster must be internally connected",
      });
    }
  }
  return issues;
}

function pointInPolygon(
  point: { readonly x: number; readonly y: number },
  polygon: readonly { readonly x: number; readonly y: number }[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const hit =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + Number.EPSILON) + a.x;
    if (hit) inside = !inside;
  }
  return inside;
}

function polygonArea(polygon: readonly { readonly x: number; readonly y: number }[]): number {
  let area = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

function isClusterConnected(map: MapGraph, territoryIds: readonly string[]): boolean {
  if (territoryIds.length === 0) return false;
  const allowed = new Set(territoryIds);
  const adjacency = new Map<string, string[]>();
  for (const id of territoryIds) adjacency.set(id, []);
  for (const edge of map.edges) {
    if (!allowed.has(edge.fromId) || !allowed.has(edge.toId)) continue;
    adjacency.get(edge.fromId)?.push(edge.toId);
    adjacency.get(edge.toId)?.push(edge.fromId);
  }
  const start = territoryIds[0];
  if (start === undefined) return false;
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const next of adjacency.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === territoryIds.length;
}

type Pt = { readonly x: number; readonly y: number };

function distToEdges(pt: Pt, poly: readonly Pt[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1e-12;
    let t = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)));
  }
  return best;
}

function polygonCentroid(poly: readonly Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(poly.length, 1);
  return { x: x / n, y: y / n };
}

/** True when painted borders run together long enough to play as adjacent. */
function polygonsShareFrontier(a: readonly Pt[], b: readonly Pt[]): boolean {
  const eps = 0.045;
  const minContact = 0.24;
  let contact = 0;
  for (const [poly, other] of [
    [a, b],
    [b, a],
  ] as const) {
    const anchor = polygonCentroid(other);
    for (let i = 0; i < poly.length; i += 1) {
      const a1 = poly[i]!;
      const a2 = poly[(i + 1) % poly.length]!;
      const segLen = Math.hypot(a2.x - a1.x, a2.y - a1.y);
      if (segLen < 1e-9) continue;
      const steps = Math.max(2, Math.ceil(segLen / 0.03));
      let run = 0;
      let prev = false;
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const p = { x: a1.x + (a2.x - a1.x) * t, y: a1.y + (a2.y - a1.y) * t };
        const close = distToEdges(p, other) <= eps;
        let ok = false;
        if (close) {
          const dx = anchor.x - p.x;
          const dy = anchor.y - p.y;
          const L = Math.hypot(dx, dy) || 1;
          ok = pointInPolygon({ x: p.x + (dx / L) * 0.035, y: p.y + (dy / L) * 0.035 }, other);
        }
        if (ok) {
          if (prev) run += segLen / steps;
          prev = true;
        } else {
          contact += run;
          run = 0;
          prev = false;
        }
      }
      contact += run;
    }
  }
  return contact >= minContact;
}
