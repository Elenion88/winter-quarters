import type { TerritoryId, Vec2 } from "@winter-quarters/core-sim";
import {
  clearanceToBorder,
  pointInPolygon,
  polygonCentroid,
  sharedBorderPath,
  type TerritoryGeom,
} from "./geometry";

/**
 * Presentation planner for every non-land edge (sea lanes, river bridges, ice crossings).
 *
 * Rules the drawing follows, so a player can always read the board:
 *  1. A crossing between tiles that physically touch is traced along their shared
 *     border ("seam"). No docks - there is no water to cross.
 *  2. A crossing between tiles that almost touch (a pinched corner) is a short bridge
 *     mark at the pinch point.
 *  3. Everything else is a *route*: one clear line over open water from a dock on the
 *     exposed coast of tile A to a dock on the exposed coast of tile B. A tile owns at
 *     most one dock per stretch of coast, so several lanes leaving the same tile fan
 *     out from a single, unambiguous port.
 */

export interface CrossingEdgeRef {
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
}

export interface CrossingRoute {
  readonly key: string;
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
  readonly dockFromId: string;
  readonly dockToId: string;
  /** SVG path from one coast to the other (the land-covered ends are masked by the map). */
  readonly path: string;
  readonly mid: Vec2;
  readonly length: number;
}

export interface CrossingDock {
  readonly id: string;
  readonly territoryId: TerritoryId;
  /** Point on the shoreline where lanes leave the tile. */
  readonly coast: Vec2;
  /** Marker centre, nudged just inside the owning tile. */
  readonly pos: Vec2;
  readonly routeKeys: readonly string[];
}

export interface ContactCrossing {
  readonly key: string;
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
  readonly path: string;
  readonly mid: Vec2;
}

export interface CrossingPlan {
  readonly routes: readonly CrossingRoute[];
  readonly docks: readonly CrossingDock[];
  readonly contacts: readonly ContactCrossing[];
}

export function crossingKey(a: TerritoryId, b: TerritoryId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

interface Seg {
  readonly a: Vec2;
  readonly b: Vec2;
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Tiles closer than this (map units) read as "touching"; they get a bridge mark, not docks. */
const PINCH_GAP = 0.2;
/** Docks on one tile closer than this merge into one port. */
const DOCK_MERGE_DISTANCE = 0.42;
const SHARED_EDGE_TOLERANCE = 1e-3;

function boxOf(points: readonly Vec2[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function boxContains(box: Box, p: Vec2, pad = 0): boolean {
  return (
    p.x >= box.minX - pad && p.x <= box.maxX + pad && p.y >= box.minY - pad && p.y <= box.maxY + pad
  );
}

function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

function distToPoly(p: Vec2, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const q = closestOnSegment(p, poly[i]!, poly[(i + 1) % poly.length]!);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best) best = d;
  }
  return best;
}

interface Land {
  readonly id: TerritoryId;
  readonly points: readonly Vec2[];
  readonly box: Box;
  /** Where the troop medallion sits. */
  readonly anchor: Vec2;
  /** Outline segments no other tile shares: the real shoreline. */
  readonly coast: readonly Seg[];
  /** Outline segments shared with a neighbouring tile (inland borders). */
  readonly borders: readonly Seg[];
}

type RawLand = Omit<Land, "coast" | "borders">;

/** Split a tile's outline into shoreline and inland borders. */
function splitOutline(self: number, lands: readonly RawLand[]): { coast: Seg[]; borders: Seg[] } {
  const me = lands[self]!;
  const out: Seg[] = [];
  const borders: Seg[] = [];
  for (let i = 0; i < me.points.length; i += 1) {
    const a = me.points[i]!;
    const b = me.points[(i + 1) % me.points.length]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let shared = false;
    for (let k = 0; k < lands.length && !shared; k += 1) {
      if (k === self) continue;
      const other = lands[k]!;
      if (!boxContains(other.box, mid, SHARED_EDGE_TOLERANCE)) continue;
      shared =
        distToPoly(a, other.points) <= SHARED_EDGE_TOLERANCE &&
        distToPoly(b, other.points) <= SHARED_EDGE_TOLERANCE &&
        distToPoly(mid, other.points) <= SHARED_EDGE_TOLERANCE;
    }
    (shared ? borders : out).push({ a, b });
  }
  return { coast: out, borders };
}

const SITE_STEP = 0.04;
/**
 * Dock placement preferences, best first: [clearance from inland borders, clearance from the
 * troop medallion]. A dock should not be mistaken for the neighbouring tile's, and should
 * not sit on top of the troop count, but small tiles relax both rather than lose their dock.
 */
const SITE_PREFERENCES: readonly (readonly [number, number])[] = [
  [0.26, 0.55],
  [0.26, 0.45],
  [0.18, 0.4],
  [0.18, 0.3],
  [0.1, 0.3],
  [0.1, 0],
  [0, 0],
];

/**
 * Candidate dock sites: points along the shoreline that sit at least `margin` away from
 * every inland border (so a dock can never be read as belonging to the next tile over) and
 * at least `anchorClear` from the tile's medallion.
 */
function dockSites(land: Land, margin: number, anchorClear: number): Vec2[] {
  const sites: Vec2[] = [];
  for (const seg of land.coast) {
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const steps = Math.max(1, Math.ceil(len / SITE_STEP));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const p = { x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t };
      if (Math.hypot(p.x - land.anchor.x, p.y - land.anchor.y) < anchorClear) continue;
      let clear = true;
      for (const border of land.borders) {
        const q = closestOnSegment(p, border.a, border.b);
        if (Math.hypot(p.x - q.x, p.y - q.y) < margin) {
          clear = false;
          break;
        }
      }
      if (clear) sites.push(p);
    }
  }
  return sites;
}

/**
 * Facing dock sites for two tiles. Each tile independently takes its most comfortable
 * placement preference (so a roomy tile is not dragged into crowding its medallion just
 * because its neighbour is tiny), as long as the lane stays close to the shortest possible
 * crossing `gap`.
 */
function nearestDockPair(a: Land, b: Land, gap: number): { a: Vec2; b: Vec2 } | null {
  const levels = SITE_PREFERENCES.length;
  const cache = new Map<string, Vec2[]>();
  const sites = (land: Land, level: number): Vec2[] => {
    const key = `${land.id}:${level}`;
    let found = cache.get(key);
    if (!found) {
      const [margin, anchorClear] = SITE_PREFERENCES[level]!;
      found = dockSites(land, margin, anchorClear);
      cache.set(key, found);
    }
    return found;
  };
  const longest = (gap * 1.35 + 0.3) ** 2;
  for (let total = 0; total <= 2 * (levels - 1); total += 1) {
    for (let ia = Math.max(0, total - (levels - 1)); ia <= Math.min(total, levels - 1); ia += 1) {
      const sa = sites(a, ia);
      const sb = sites(b, total - ia);
      if (sa.length === 0 || sb.length === 0) continue;
      let best: { a: Vec2; b: Vec2; d: number } | null = null;
      for (const p of sa) {
        for (const q of sb) {
          const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
          if (!best || d < best.d) best = { a: p, b: q, d };
        }
      }
      if (best && best.d <= longest) return { a: best.a, b: best.b };
    }
  }
  return null;
}

/** Closest pair of points between two shorelines (exact for non-crossing outlines). */
function nearestCoastPair(
  from: readonly Seg[],
  to: readonly Seg[],
): { a: Vec2; b: Vec2; gap: number } | null {
  let best: { a: Vec2; b: Vec2; gap: number } | null = null;
  const consider = (a: Vec2, b: Vec2) => {
    const gap = Math.hypot(a.x - b.x, a.y - b.y);
    if (!best || gap < best.gap) best = { a, b, gap };
  };
  for (const sa of from) {
    for (const pt of [sa.a, sa.b]) {
      for (const sb of to) consider(pt, closestOnSegment(pt, sb.a, sb.b));
    }
  }
  for (const sb of to) {
    for (const pt of [sb.a, sb.b]) {
      for (const sa of from) consider(closestOnSegment(pt, sa.a, sa.b), pt);
    }
  }
  return best;
}

/**
 * Marker centre for a dock: the coast point pushed a little way into its own tile so the
 * badge belongs to exactly one territory and never straddles a neighbour.
 */
function dockInside(land: Land, coast: Vec2): Vec2 {
  let nearest: Seg | null = null;
  let nearestD = Infinity;
  for (const seg of land.coast) {
    const q = closestOnSegment(coast, seg.a, seg.b);
    const d = Math.hypot(coast.x - q.x, coast.y - q.y);
    if (d < nearestD) {
      nearestD = d;
      nearest = seg;
    }
  }
  if (!nearest) return coast;
  const dx = nearest.b.x - nearest.a.x;
  const dy = nearest.b.y - nearest.a.y;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  const probe = { x: coast.x + nx * 0.03, y: coast.y + ny * 0.03 };
  if (!pointInPolygon(probe, land.points)) {
    nx = -nx;
    ny = -ny;
  }
  for (const inset of [0.1, 0.075, 0.05, 0.03]) {
    const candidate = { x: coast.x + nx * inset, y: coast.y + ny * inset };
    if (pointInPolygon(candidate, land.points) && clearanceToBorder(candidate, land.points) >= inset * 0.5) {
      return candidate;
    }
  }
  return coast;
}

function quadAt(a: Vec2, c: Vec2, b: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  };
}

const f3 = (n: number) => n.toFixed(3);

/**
 * Pick a line from coast `a` to coast `b` that stays on open water: straight when it can,
 * otherwise the gentlest bow that clears intervening land.
 */
function routeOverWater(
  a: Vec2,
  b: Vec2,
  lands: readonly Land[],
): { path: string; mid: Vec2; length: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1e-6;
  const nx = -dy / length;
  const ny = dx / length;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const isWater = (p: Vec2) => !lands.some((l) => boxContains(l.box, p) && pointInPolygon(p, l.points));

  const sags = [0, 0.07, -0.07, 0.14, -0.14, 0.22, -0.22, 0.32, -0.32, 0.45, -0.45, 0.6, -0.6];
  const samples = 48;
  let best: { sag: number; wet: number } | null = null;
  for (const sag of sags) {
    const ctrl = { x: mid.x + nx * sag * length * 2, y: mid.y + ny * sag * length * 2 };
    let wet = 0;
    let total = 0;
    for (let i = 2; i <= samples - 2; i += 1) {
      const t = i / samples;
      const p = sag === 0 ? { x: a.x + dx * t, y: a.y + dy * t } : quadAt(a, ctrl, b, t);
      total += 1;
      if (isWater(p)) wet += 1;
    }
    const frac = wet / total;
    if (frac === 1) {
      best = { sag, wet: 1 };
      break;
    }
    if (!best || frac > best.wet + 1e-9) best = { sag, wet: frac };
  }
  const sag = best?.sag ?? 0;
  if (sag === 0) {
    return { path: `M${f3(a.x)} ${f3(a.y)} L${f3(b.x)} ${f3(b.y)}`, mid, length };
  }
  const ctrl = { x: mid.x + nx * sag * length * 2, y: mid.y + ny * sag * length * 2 };
  return {
    path: `M${f3(a.x)} ${f3(a.y)} Q${f3(ctrl.x)} ${f3(ctrl.y)} ${f3(b.x)} ${f3(b.y)}`,
    mid: quadAt(a, ctrl, b, 0.5),
    length,
  };
}

interface Candidate {
  readonly edge: CrossingEdgeRef;
  readonly key: string;
  readonly gap: number;
  /** Final coast points per end (mutated during dock merging). */
  coastFrom: Vec2;
  coastTo: Vec2;
}

export function planCrossings(
  edges: readonly CrossingEdgeRef[],
  geom: ReadonlyMap<TerritoryId, TerritoryGeom>,
): CrossingPlan {
  const partial: RawLand[] = [];
  for (const g of geom.values()) {
    partial.push({ id: g.id, points: g.points, box: boxOf(g.points), anchor: g.centroid });
  }
  const lands: Land[] = partial.map((land, index) => ({ ...land, ...splitOutline(index, partial) }));
  const byId = new Map(lands.map((l) => [l.id, l] as const));

  const contacts: ContactCrossing[] = [];
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  for (const edge of edges) {
    const key = crossingKey(edge.fromId, edge.toId);
    if (seen.has(key)) continue;
    seen.add(key);
    const a = byId.get(edge.fromId);
    const b = byId.get(edge.toId);
    if (!a || !b) continue;

    // 1. Tiles that share a border: trace the border itself.
    const shared = sharedBorderPath(a.points, b.points);
    if (shared) {
      contacts.push({
        key,
        fromId: edge.fromId,
        toId: edge.toId,
        path: shared.path,
        mid: { x: shared.mx, y: shared.my },
      });
      continue;
    }

    const pair = nearestCoastPair(a.coast.length > 0 ? a.coast : segsOf(a.points), b.coast.length > 0 ? b.coast : segsOf(b.points));
    if (!pair) continue;

    // 2. Pinched corner: a short bridge mark, no docks.
    if (pair.gap < PINCH_GAP) {
      const ca = polygonCentroid(a.points);
      const cb = polygonCentroid(b.points);
      const ux = cb.x - ca.x;
      const uy = cb.y - ca.y;
      const ul = Math.hypot(ux, uy) || 1;
      const m = { x: (pair.a.x + pair.b.x) / 2, y: (pair.a.y + pair.b.y) / 2 };
      const half = 0.3;
      const p1 = { x: m.x - (ux / ul) * half, y: m.y - (uy / ul) * half };
      const p2 = { x: m.x + (ux / ul) * half, y: m.y + (uy / ul) * half };
      contacts.push({
        key,
        fromId: edge.fromId,
        toId: edge.toId,
        path: `M${f3(p1.x)} ${f3(p1.y)} L${f3(p2.x)} ${f3(p2.y)}`,
        mid: m,
      });
      continue;
    }

    // 3. Open water: a docked route between the facing, corner-safe stretches of coast.
    const docksPair = nearestDockPair(a, b, pair.gap) ?? { a: pair.a, b: pair.b };
    candidates.push({ edge, key, gap: pair.gap, coastFrom: docksPair.a, coastTo: docksPair.b });
  }

  // Merge docks: lanes leaving the same stretch of one tile's coast share a single port.
  const docks: { id: string; territoryId: TerritoryId; coast: Vec2; routeKeys: string[] }[] = [];
  const dockFor = new Map<string, string>(); // `${key}:${end}` -> dock id
  const claim = (territoryId: TerritoryId, coast: Vec2, key: string, end: "from" | "to"): Vec2 => {
    let dock = docks.find(
      (d) =>
        d.territoryId === territoryId &&
        Math.hypot(d.coast.x - coast.x, d.coast.y - coast.y) < DOCK_MERGE_DISTANCE,
    );
    if (!dock) {
      dock = { id: `dock-${territoryId}-${docks.filter((d) => d.territoryId === territoryId).length}`, territoryId, coast, routeKeys: [] };
      docks.push(dock);
    }
    dock.routeKeys.push(key);
    dockFor.set(`${key}:${end}`, dock.id);
    return dock.coast;
  };
  for (const c of candidates) {
    c.coastFrom = claim(c.edge.fromId, c.coastFrom, c.key, "from");
    c.coastTo = claim(c.edge.toId, c.coastTo, c.key, "to");
  }

  const routes: CrossingRoute[] = candidates.map((c) => {
    const r = routeOverWater(c.coastFrom, c.coastTo, lands);
    return {
      key: c.key,
      fromId: c.edge.fromId,
      toId: c.edge.toId,
      dockFromId: dockFor.get(`${c.key}:from`)!,
      dockToId: dockFor.get(`${c.key}:to`)!,
      path: r.path,
      mid: r.mid,
      length: r.length,
    };
  });

  return {
    routes,
    contacts,
    docks: docks.map((d) => ({
      id: d.id,
      territoryId: d.territoryId,
      coast: d.coast,
      pos: dockInside(byId.get(d.territoryId)!, d.coast),
      routeKeys: d.routeKeys,
    })),
  };
}

function segsOf(points: readonly Vec2[]): Seg[] {
  return points.map((a, i) => ({ a, b: points[(i + 1) % points.length]! }));
}
