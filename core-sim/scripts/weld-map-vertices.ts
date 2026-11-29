/**
 * Snap near-miss shared vertices between adjacent territory polygons so per-cell
 * SVG strokes align exactly. Only welds across graph neighbors (or painted
 * frontiers), never collapses dense points on the same polygon.
 *
 * Usage: npx tsx scripts/weld-map-vertices.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EPS = 0.012;
const mapsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "maps");

interface Pt {
  x: number;
  y: number;
}

interface Territory {
  id: string;
  polygon: Pt[];
  [key: string]: unknown;
}

interface MapFile {
  territories: Territory[];
  edges: readonly { fromId: string; toId: string }[];
  [key: string]: unknown;
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function weldMap(map: MapFile): { weldedPairs: number } {
  const territories = map.territories;
  const parent = new Map<string, string>();

  function key(ti: number, pi: number): string {
    return `${ti}:${pi}`;
  }

  function find(k: string): string {
    let cur = k;
    while (parent.get(cur) !== cur) {
      const p = parent.get(cur);
      if (p === undefined) break;
      cur = p;
    }
    // Path compress
    let walk = k;
    while (walk !== cur) {
      const next = parent.get(walk) ?? cur;
      parent.set(walk, cur);
      walk = next;
    }
    return cur;
  }

  function union(a: string, b: string): void {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }

  for (let ti = 0; ti < territories.length; ti += 1) {
    const poly = territories[ti]!.polygon;
    for (let pi = 0; pi < poly.length; pi += 1) {
      parent.set(key(ti, pi), key(ti, pi));
    }
  }

  const neighborPairs = new Set<string>();
  for (const edge of map.edges) {
    const a = edge.fromId < edge.toId ? edge.fromId : edge.toId;
    const b = edge.fromId < edge.toId ? edge.toId : edge.fromId;
    neighborPairs.add(`${a}|${b}`);
  }

  // Also weld painted frontiers that lack a typed edge (sea gaps aside — only close contacts).
  for (let i = 0; i < territories.length; i += 1) {
    for (let j = i + 1; j < territories.length; j += 1) {
      const a = territories[i]!;
      const b = territories[j]!;
      const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (neighborPairs.has(pairKey)) continue;
      // Cheap proximity gate: any vertex within 2*EPS of the other polygon's bbox pad.
      let close = false;
      for (const pa of a.polygon) {
        for (const pb of b.polygon) {
          if (dist(pa, pb) <= EPS * 2) {
            close = true;
            break;
          }
        }
        if (close) break;
      }
      if (close) neighborPairs.add(pairKey);
    }
  }

  let weldedPairs = 0;
  const idIndex = new Map(territories.map((t, i) => [t.id, i]));

  for (const pair of neighborPairs) {
    const [idA, idB] = pair.split("|") as [string, string];
    const ti = idIndex.get(idA);
    const tj = idIndex.get(idB);
    if (ti === undefined || tj === undefined) continue;
    const polyA = territories[ti]!.polygon;
    const polyB = territories[tj]!.polygon;

    for (let pi = 0; pi < polyA.length; pi += 1) {
      const pa = polyA[pi]!;
      let bestJ = -1;
      let bestD = EPS;
      for (let pj = 0; pj < polyB.length; pj += 1) {
        const d = dist(pa, polyB[pj]!);
        if (d < bestD) {
          bestD = d;
          bestJ = pj;
        }
      }
      if (bestJ < 0) continue;
      // Mutual nearest within EPS — avoids chaining distant coastline points.
      const pb = polyB[bestJ]!;
      let bestBack = -1;
      let bestBackD = EPS;
      for (let pk = 0; pk < polyA.length; pk += 1) {
        const d = dist(pb, polyA[pk]!);
        if (d < bestBackD) {
          bestBackD = d;
          bestBack = pk;
        }
      }
      if (bestBack !== pi) continue;
      union(key(ti, pi), key(tj, bestJ));
      if (bestD > 0) weldedPairs += 1;
    }
  }

  const clusters = new Map<string, { sumX: number; sumY: number; n: number }>();
  for (let ti = 0; ti < territories.length; ti += 1) {
    const poly = territories[ti]!.polygon;
    for (let pi = 0; pi < poly.length; pi += 1) {
      const root = find(key(ti, pi));
      const p = poly[pi]!;
      const bucket = clusters.get(root) ?? { sumX: 0, sumY: 0, n: 0 };
      bucket.sumX += p.x;
      bucket.sumY += p.y;
      bucket.n += 1;
      clusters.set(root, bucket);
    }
  }

  for (let ti = 0; ti < territories.length; ti += 1) {
    const poly = territories[ti]!.polygon;
    for (let pi = 0; pi < poly.length; pi += 1) {
      const root = find(key(ti, pi));
      const bucket = clusters.get(root)!;
      poly[pi] = { x: bucket.sumX / bucket.n, y: bucket.sumY / bucket.n };
    }
  }

  // Project leftover near-miss vertices onto neighboring edges so shared frontiers
  // coincide even when tessellation density differs.
  let projected = 0;
  for (const pair of neighborPairs) {
    const [idA, idB] = pair.split("|") as [string, string];
    const ti = idIndex.get(idA);
    const tj = idIndex.get(idB);
    if (ti === undefined || tj === undefined) continue;
    projected += projectOntoEdges(territories[ti]!.polygon, territories[tj]!.polygon, EPS);
    projected += projectOntoEdges(territories[tj]!.polygon, territories[ti]!.polygon, EPS);
  }

  return { weldedPairs: weldedPairs + projected };
}

function closestOnEdge(p: Pt, a: Pt, b: Pt): { point: Pt; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { point, dist: dist(p, point) };
}

function projectOntoEdges(poly: Pt[], other: Pt[], eps: number): number {
  let moved = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i]!;
    let best = eps;
    let bestPt: Pt | null = null;
    for (let j = 0; j < other.length; j += 1) {
      const hit = closestOnEdge(p, other[j]!, other[(j + 1) % other.length]!);
      if (hit.dist < best) {
        best = hit.dist;
        bestPt = hit.point;
      }
    }
    if (bestPt && best > 1e-9) {
      poly[i] = bestPt;
      moved += 1;
    }
  }
  return moved;
}

for (const file of readdirSync(mapsDir).filter((name) => name.endsWith(".json"))) {
  const path = join(mapsDir, file);
  const map = JSON.parse(readFileSync(path, "utf8")) as MapFile;
  const { weldedPairs } = weldMap(map);
  writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`, "utf8");
  console.log(`${file}: welded ${weldedPairs} near-miss neighbor pairs`);
}
