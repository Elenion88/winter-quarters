import type { MapGraph, TerritoryId, TerritoryNode, Vec2 } from "@winter-quarters/core-sim";

export interface Rect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface TerritoryGeom {
  readonly id: TerritoryId;
  readonly points: readonly Vec2[];
  readonly centroid: Vec2;
  readonly path: string;
}

/**
 * Presentation-only offsets for detached landmasses whose original placement
 * leaves water routes cramped or visually ambiguous. Gameplay still uses the
 * map's edge graph; these offsets only give the cartography wider channels.
 */
function cartographicOffset(mapId: string, territoryId: string): Vec2 {
  if (mapId === "sound-archipelago") {
    if (territoryId.startsWith("wi-")) return { x: -0.42, y: 0 };
    if (territoryId.startsWith("ei-")) return { x: 0.42, y: 0 };
    if (territoryId.startsWith("ni-")) return { x: 0, y: 0.42 };
    if (territoryId === "ss-6") return { x: 0, y: 0.72 };
    if (territoryId.startsWith("ss-")) return { x: 0, y: -0.38 };
  }
  if (mapId === "twin-rivers") {
    return territoryId.endsWith("3") ||
      territoryId.endsWith("4") ||
      territoryId.endsWith("5")
      ? { x: 0.4, y: 0 }
      : { x: -0.4, y: 0 };
  }
  if (mapId === "chesapeake-bay") {
    return territoryId.endsWith("3") ||
      territoryId.endsWith("4") ||
      territoryId.endsWith("5")
      ? { x: 0.4, y: 0 }
      : { x: -0.4, y: 0 };
  }
  return { x: 0, y: 0 };
}

function visualPolygon(mapId: string, node: TerritoryNode): readonly Vec2[] {
  const offset = cartographicOffset(mapId, node.id);
  return node.polygon.map((point) => ({
    x: point.x + offset.x,
    y: point.y + offset.y,
  }));
}

export function polygonCentroid(points: readonly Vec2[]): Vec2 {
  if (points.length === 0) return { x: 0, y: 0 };
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  area *= 0.5;
  if (Math.abs(area) < 1e-9) {
    const avgX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const avgY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    return { x: avgX, y: avgY };
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function pointInPolygon(point: Vec2, polygon: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const intersect =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + Number.EPSILON) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Bounding box of every territory polygon + padRatio (default 6%) of the longest span. */
export function mapBounds(map: MapGraph, padRatio = 0.06): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const territory of map.territories) {
    for (const point of visualPolygon(map.id, territory)) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const padding = span * padRatio;
  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

/**
 * Expand content bounds to match the SVG element's aspect ratio so the ocean
 * fill covers the full viewport (no empty parchment letterbox bars).
 */
export function framedBounds(content: Rect, aspect: number): Rect {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.05 ? aspect : content.width / content.height;
  const contentAspect = content.width / Math.max(content.height, 1e-6);
  if (contentAspect > safeAspect) {
    const height = content.width / safeAspect;
    const dy = (height - content.height) / 2;
    return {
      minX: content.minX,
      minY: content.minY - dy,
      maxX: content.maxX,
      maxY: content.minY - dy + height,
      width: content.width,
      height,
    };
  }
  const width = content.height * safeAspect;
  const dx = (width - content.width) / 2;
  return {
    minX: content.minX - dx,
    minY: content.minY,
    maxX: content.minX - dx + width,
    maxY: content.maxY,
    width,
    height: content.height,
  };
}

export function polygonPath(points: readonly Vec2[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ") + " Z";
}

/** Expand a cell from its centroid so underlays overlap and seal hairline ocean seams. */
export function inflatePolygon(points: readonly Vec2[], amount: number): Vec2[] {
  if (points.length < 3 || amount === 0) return points.map((p) => ({ x: p.x, y: p.y }));
  const c = polygonCentroid(points);
  return points.map((p) => {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * amount, y: p.y + (dy / len) * amount };
  });
}

export function territoryGeometry(node: TerritoryNode, mapId = ""): TerritoryGeom {
  const points = visualPolygon(mapId, node);
  const fallback = polygonCentroid(points);
  const anchor = node.labelAnchor;
  const offset = cartographicOffset(mapId, node.id);
  const centroid =
    anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)
      ? { x: anchor.x + offset.x, y: anchor.y + offset.y }
      : fallback;
  return { id: node.id, points, centroid, path: polygonPath(points) };
}

export function buildTerritoryIndex(map: MapGraph): Map<TerritoryId, TerritoryGeom> {
  const index = new Map<TerritoryId, TerritoryGeom>();
  for (const node of map.territories) {
    index.set(node.id, territoryGeometry(node, map.id));
  }
  return index;
}

export function hitTestTerritory(
  map: MapGraph,
  point: Vec2,
  geom: ReadonlyMap<TerritoryId, TerritoryGeom>,
): TerritoryId | null {
  // Reverse order so later (often overlapping edge) tiles win consistently by id sort.
  const ordered = [...map.territories].sort((a, b) => (a.id < b.id ? 1 : -1));
  for (const node of ordered) {
    const g = geom.get(node.id);
    if (g && pointInPolygon(point, g.points)) return node.id;
  }
  return null;
}

/** Distance from point to the nearest polygon edge. */
export function clearanceToBorder(point: Vec2, polygon: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)));
  }
  return best;
}

/**
 * Place a badge near `anchor` along `offset`, but always inside the polygon with
 * at least `radius` clearance from the border (falls back to the anchor).
 */
export function placeInsidePolygon(
  polygon: readonly Vec2[],
  anchor: Vec2,
  offset: Vec2,
  radius: number,
): Vec2 {
  if (polygon.length < 3) return anchor;
  for (const scale of [1, 0.75, 0.5, 0.3, 0.15, 0]) {
    const p = {
      x: anchor.x + offset.x * scale,
      y: anchor.y + offset.y * scale,
    };
    if (pointInPolygon(p, polygon) && clearanceToBorder(p, polygon) >= radius) {
      return p;
    }
  }
  if (pointInPolygon(anchor, polygon)) return anchor;
  // Last resort: nudge toward polygon centroid until inside.
  const c = polygonCentroid(polygon);
  for (let i = 1; i <= 8; i += 1) {
    const t = i / 8;
    const p = { x: anchor.x + (c.x - anchor.x) * t, y: anchor.y + (c.y - anchor.y) * t };
    if (pointInPolygon(p, polygon) && clearanceToBorder(p, polygon) >= radius * 0.6) return p;
  }
  return c;
}

/** Quadratic Bezier control point offset for order arrows. */
export function curvedArrowPath(from: Vec2, to: Vec2): string {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ox = (-dy / len) * Math.min(0.55, len * 0.28);
  const oy = (dx / len) * Math.min(0.55, len * 0.28);
  return `M ${from.x} ${from.y} Q ${mx + ox} ${my + oy} ${to.x} ${to.y}`;
}

export function edgeMidpoint(
  geom: ReadonlyMap<TerritoryId, TerritoryGeom>,
  a: TerritoryId,
  b: TerritoryId,
): Vec2 {
  const ga = geom.get(a);
  const gb = geom.get(b);
  if (!ga || !gb) return { x: 0, y: 0 };
  return {
    x: (ga.centroid.x + gb.centroid.x) / 2,
    y: (ga.centroid.y + gb.centroid.y) / 2,
  };
}

/** Shorten a centroid-to-centroid connector so sea/river ink stays off land interiors. */
export function insetConnector(
  a: Vec2,
  b: Vec2,
  insetRatio: number,
): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const t = Math.min(Math.max(insetRatio, 0), 0.48);
  return {
    x1: a.x + dx * t,
    y1: a.y + dy * t,
    x2: b.x - dx * t,
    y2: b.y - dy * t,
  };
}

function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

function distToPolygonBoundary(p: Vec2, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const q = closestPointOnSegment(p, poly[i]!, poly[(i + 1) % poly.length]!);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best) best = d;
  }
  return best;
}

function closestShorePair(
  polyA: readonly Vec2[],
  polyB: readonly Vec2[],
): { a: Vec2; b: Vec2; gap: number } | null {
  if (polyA.length < 2 || polyB.length < 2) return null;
  let bestA = polyA[0]!;
  let bestB = polyB[0]!;
  let bestD = Infinity;
  for (const p of polyA) {
    for (let i = 0; i < polyB.length; i += 1) {
      const q = closestPointOnSegment(p, polyB[i]!, polyB[(i + 1) % polyB.length]!);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bestD) {
        bestD = d;
        bestA = p;
        bestB = q;
      }
    }
  }
  for (const p of polyB) {
    for (let i = 0; i < polyA.length; i += 1) {
      const q = closestPointOnSegment(p, polyA[i]!, polyA[(i + 1) % polyA.length]!);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bestD) {
        bestD = d;
        bestA = q;
        bestB = p;
      }
    }
  }
  return { a: bestA, b: bestB, gap: bestD };
}

function evalQuad(a: Vec2, c: Vec2, b: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  };
}

/** Midpoint of the shoreline edge that most directly faces another polygon. */
function facingShoreMidpoint(
  polygon: readonly Vec2[],
  other: readonly Vec2[],
  allPolygons: readonly (readonly Vec2[])[],
): Vec2 | null {
  let best: Vec2 | null = null;
  let bestDistance = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const p1 = polygon[i]!;
    const p2 = polygon[(i + 1) % polygon.length]!;
    const midpoint = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    // A port may only use exposed coast. Reject edges shared with any other
    // territory, even when that internal edge happens to face the destination.
    const sharedWithTerritory = allPolygons.some(
      (candidate) =>
        candidate !== polygon &&
        distToPolygonBoundary(p1, candidate) <= 1e-3 &&
        distToPolygonBoundary(midpoint, candidate) <= 1e-3 &&
        distToPolygonBoundary(p2, candidate) <= 1e-3,
    );
    if (sharedWithTerritory) continue;
    const distance = distToPolygonBoundary(midpoint, other);
    if (distance < bestDistance) {
      best = midpoint;
      bestDistance = distance;
    }
  }
  return best;
}

/** Pull a coastline anchor into its owning territory so the badge cannot straddle the shore. */
function insetPort(polygon: readonly Vec2[], coast: Vec2): Vec2 {
  const center = polygonCentroid(polygon);
  const dx = center.x - coast.x;
  const dy = center.y - coast.y;
  const length = Math.hypot(dx, dy) || 1;
  for (const inset of [0.14, 0.1, 0.07, 0.04]) {
    const candidate = {
      x: coast.x + (dx / length) * inset,
      y: coast.y + (dy / length) * inset,
    };
    if (pointInPolygon(candidate, polygon) && clearanceToBorder(candidate, polygon) >= 0.035) {
      return candidate;
    }
  }
  return coast;
}

/**
 * Shared frontier polyline between two touching territories (e.g. a river border
 * along welded cells). Traces the exact seam so marks never stab into land interiors.
 *
 * Matching is exact-by-vertex: the map generator emits one identical shared polyline
 * for both cells, so anything looser would let a straight chord cut across a curved
 * shore and make the river ink look like it runs over land.
 */
export function sharedBorderPath(
  polyA: readonly Vec2[],
  polyB: readonly Vec2[],
  tolerance = 1e-3,
): { path: string; mx: number; my: number } | null {
  const segments: Array<{ a: Vec2; b: Vec2; len: number }> = [];
  for (let i = 0; i < polyA.length; i += 1) {
    const a = polyA[i]!;
    const b = polyA[(i + 1) % polyA.length]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (
      distToPolygonBoundary(a, polyB) <= tolerance &&
      distToPolygonBoundary(b, polyB) <= tolerance &&
      distToPolygonBoundary(mid, polyB) <= tolerance
    ) {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > 1e-4) segments.push({ a, b, len });
    }
  }
  if (segments.length === 0) return null;
  const path = segments
    .map((s) => `M${s.a.x} ${s.a.y} L${s.b.x} ${s.b.y}`)
    .join(" ");
  // Use the midpoint of the longest segment for better visual centering
  const longest = segments.reduce((best, s) => s.len > best.len ? s : best, segments[0]!);
  const midPt = {
    x: (longest.a.x + longest.b.x) / 2,
    y: (longest.a.y + longest.b.y) / 2,
  };
  return { path, mx: midPt.x, my: midPt.y };
}

/**
 * Visible sea-lane ink for a river or sea crossing.
 *
 * Lanes render *behind* every territory fill, so any part that overlaps land is
 * clipped by the art anyway. What matters is that each lane shows a clear run of
 * dash in real open water — never hidden entirely, and never appearing to slice
 * through a territory. So we sample a few candidate chords and return the longest
 * contiguous open-water span of the best one.
 */
export function waterChannelRoute(
  polyA: readonly Vec2[],
  polyB: readonly Vec2[],
  allPolygons: readonly (readonly Vec2[])[],
): {
  path: string;
  mx: number;
  my: number;
  gap: number;
  start: Vec2;
  end: Vec2;
} | null {
  const pair = closestShorePair(polyA, polyB);
  if (!pair) return null;
  const { gap } = pair;

  // Ports always sit at the midpoint of one shoreline segment, never at a
  // polygon vertex or at an averaged point floating inside the territory.
  const a = facingShoreMidpoint(polyA, polyB, allPolygons);
  const b = facingShoreMidpoint(polyB, polyA, allPolygons);
  if (!a || !b) return null;
  const portA = insetPort(polyA, a);
  const portB = insetPort(polyB, b);

  const isWater = (pt: Vec2) => !allPolygons.some((poly) => pointInPolygon(pt, poly));

  // Candidate chords: the direct line plus gentle bows on both sides, so a lane
  // can slip past an island sitting between the two shores.
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const bows = [0, 0.18, -0.18, 0.34, -0.34, 0.55, -0.55, 0.8, -0.8, 1.1, -1.1, 1.4, -1.4];

  let best: { p1: Vec2; p2: Vec2; run: number } | null = null;
  const samples = 96;

  for (const bow of bows) {
    const offset = bow * Math.max(0.5, len * 0.55);
    const ctrl = { x: mid.x + nx * offset, y: mid.y + ny * offset };
    let runStart: number | null = null;
    let runLen = 0;
    let bestStart = 0;
    let bestLen = 0;

    for (let i = 0; i <= samples; i += 1) {
      const t = i / samples;
      const pt =
        bow === 0
          ? { x: a.x + dx * t, y: a.y + dy * t }
          : evalQuad(a, ctrl, b, t);
      if (isWater(pt)) {
        if (runStart === null) runStart = i;
        runLen += 1;
        if (runLen > bestLen) {
          bestLen = runLen;
          bestStart = runStart!;
        }
      } else {
        runStart = null;
        runLen = 0;
      }
    }

    if (bestLen === 0) continue;
    // Ignore slivers — a lane needs a readable stretch of dash.
    const covered = bestLen / (samples + 1);
    if (covered < 0.06) continue;

    const t1 = bestStart / samples;
    const t2 = (bestStart + bestLen - 1) / samples;
    const pointAt = (t: number): Vec2 =>
      bow === 0 ? { x: a.x + dx * t, y: a.y + dy * t } : evalQuad(a, ctrl, b, t);

    if (!best || bestLen > best.run) {
      best = { p1: pointAt(t1), p2: pointAt(t2), run: bestLen };
    }
    if (bow === 0 && covered > 0.98) break;
  }

  if (!best) {
    // Narrow slot: no chord exposes a long clear run. Draw a short mark in the
    // middle of the actual water gap — but only if that whole mark is wet.
    if (gap < 0.12) return null;
    const half = Math.min(gap * 0.42, 0.18);
    const ux = dx / len;
    const uy = dy / len;
    const p1 = { x: mid.x - ux * half, y: mid.y - uy * half };
    const p2 = { x: mid.x + ux * half, y: mid.y + uy * half };
    if (!isWater(mid)) return null;
    return {
      path: `M${p1.x.toFixed(3)} ${p1.y.toFixed(3)} L${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`,
      mx: mid.x,
      my: mid.y,
      gap,
      start: portA,
      end: portB,
    };
  }

  // Trim the run so the drawn chord itself never clips an island: walk inward
  // from each end while the midpoint sampling says the chord crosses land.
  const p1 = trimToWater(best.p1, best.p2, best.p1, isWater);
  const p2 = trimToWater(best.p2, best.p1, best.p2, isWater);
  if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.02) return null;

  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  return {
    path: `M${p1.x.toFixed(3)} ${p1.y.toFixed(3)} L${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`,
    mx,
    my,
    gap,
    start: portA,
    end: portB,
  };
}

/** Slide `from` toward `toward` until the whole chord sits in open water. */
function trimToWater(
  from: Vec2,
  toward: Vec2,
  fallback: Vec2,
  isWater: (p: Vec2) => boolean,
): Vec2 {
  for (let step = 0; step <= 12; step += 1) {
    const t = step / 24;
    const p = { x: from.x + (toward.x - from.x) * t, y: from.y + (toward.y - from.y) * t };
    if (chordIsWater(p, toward, isWater)) return p;
  }
  return fallback;
}

function chordIsWater(a: Vec2, b: Vec2, isWater: (p: Vec2) => boolean): boolean {
  const steps = 24;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    if (!isWater({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
  }
  return true;
}

/**
 * Short water-channel mark between two land polygons (bridge / sea lane).
 * Kept for compatibility; MapView now uses waterChannelRoute + sharedBorderPath.
 */
export function channelCrossingMarker(
  polyA: readonly Vec2[],
  polyB: readonly Vec2[],
  markLength = 0.42,
): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number; gap: number } | null {
  const pair = closestShorePair(polyA, polyB);
  if (!pair) return null;
  const { a: bestA, b: bestB, gap: bestD } = pair;
  const mx = (bestA.x + bestB.x) / 2;
  const my = (bestA.y + bestB.y) / 2;
  let dx = bestB.x - bestA.x;
  let dy = bestB.y - bestA.y;
  let len = Math.hypot(dx, dy);
  if (len < 1e-4 || bestD < 0.12) {
    const ca = polygonCentroid(polyA);
    const cb = polygonCentroid(polyB);
    dx = cb.x - ca.x;
    dy = cb.y - ca.y;
    len = Math.hypot(dx, dy);
    if (len < 1e-4) return null;
  }
  const ux = dx / len;
  const uy = dy / len;
  const half =
    bestD < 0.12
      ? markLength / 2
      : Math.min(markLength, Math.max(bestD * 0.85, 0.28)) / 2;
  return {
    x1: mx - ux * half,
    y1: my - uy * half,
    x2: mx + ux * half,
    y2: my + uy * half,
    mx,
    my,
    gap: bestD,
  };
}

/** Bounds that also leave room for landmark badges above troop medallions. */
export function mapBoundsWithBadges(map: MapGraph, padRatio = 0.1): Rect {
  const base = mapBounds(map, 0);
  let minX = base.minX;
  let minY = base.minY;
  let maxX = base.maxX;
  let maxY = base.maxY;
  for (const node of map.territories) {
    const anchor = node.labelAnchor;
    if (!anchor) continue;
    const offset = cartographicOffset(map.id, node.id);
    const visualAnchor = { x: anchor.x + offset.x, y: anchor.y + offset.y };
    // Landmark badge sits diagonally (+0.38, −0.38) from the medallion, r≈0.17.
    minX = Math.min(minX, visualAnchor.x - 0.25);
    maxX = Math.max(maxX, visualAnchor.x + 0.6);
    minY = Math.min(minY, visualAnchor.y - 0.6);
    maxY = Math.max(maxY, visualAnchor.y + 0.25);
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const padding = span * padRatio;
  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}
