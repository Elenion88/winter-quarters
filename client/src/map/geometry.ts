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
 * Presentation-only placement for detached landmasses whose original position leaves
 * water routes cramped, crossed, or visually ambiguous. Gameplay still uses the map's
 * edge graph; placement only decides where each island is *drawn*, so a lane can join
 * the coasts that really face each other.
 *
 * `turnAround` spins an island 180° about its own centre (before translating).
 */
interface Placement {
  readonly dx: number;
  readonly dy: number;
  readonly turnAround?: Vec2;
}

/** Centre of the Sound Archipelago's north isles in map data space. */
const NORTH_ISLES_CENTER: Vec2 = { x: 2.21, y: 4.03 };

function cartographicPlacement(mapId: string, territoryId: string): Placement {
  if (mapId === "sound-archipelago") {
    if (territoryId.startsWith("wi-")) return { dx: -0.42, dy: 0 };
    if (territoryId.startsWith("ei-")) return { dx: 0.42, dy: 0 };
    // The south island is drawn turned around: its neutral shore tiles (ni-4/5/6) then
    // face the west and east islands, and its seat-owned tiles face the Inner Harbor.
    if (territoryId.startsWith("ni-")) return { dx: 0, dy: 0.8, turnAround: NORTH_ISLES_CENTER };
    // Inner Harbor rides just off the south island's seat-owned shore.
    if (territoryId === "ss-6") return { dx: 0, dy: 1.37 };
    if (territoryId.startsWith("ss-")) return { dx: 0, dy: -0.38 };
  }
  if (mapId === "twin-rivers" || mapId === "chesapeake-bay") {
    return territoryId.endsWith("3") || territoryId.endsWith("4") || territoryId.endsWith("5")
      ? { dx: 0.4, dy: 0 }
      : { dx: -0.4, dy: 0 };
  }
  return { dx: 0, dy: 0 };
}

/** Map a data-space point of `territoryId` to where it is drawn. */
function placePoint(mapId: string, territoryId: string, point: Vec2): Vec2 {
  const placement = cartographicPlacement(mapId, territoryId);
  let x = point.x;
  let y = point.y;
  if (placement.turnAround) {
    x = 2 * placement.turnAround.x - x;
    y = 2 * placement.turnAround.y - y;
  }
  return { x: x + placement.dx, y: y + placement.dy };
}

function visualPolygon(mapId: string, node: TerritoryNode): readonly Vec2[] {
  return node.polygon.map((point) => placePoint(mapId, node.id, point));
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
  const centroid =
    anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)
      ? placePoint(mapId, node.id, anchor)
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
    const visualAnchor = placePoint(map.id, node.id, anchor);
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
