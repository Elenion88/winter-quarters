/**
 * Hand-drawn campaign cartography: Lloyd-relaxed sites → Voronoi cells clipped
 * to landmass silhouettes → multi-octave fractal shared borders.
 * Deterministic. Does not alter territory IDs or adjacency graphs.
 */

function hash01(seed) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromString(s) {
  return (hash01(s) * 0xffffffff) >>> 0;
}

function dist2(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function len(v) {
  return Math.hypot(v.x, v.y) || 1;
}

function normalize(v) {
  const L = len(v);
  return { x: v.x / L, y: v.y / L };
}

function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    const hit =
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 1e-12) + a.x;
    if (hit) inside = !inside;
  }
  return inside;
}

function polyCentroid(poly) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const c = p.x * q.y - q.x * p.y;
    a += c;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) {
    const sx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    const sy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
    return { x: sx, y: sy };
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) * 0.5;
}

function boundsOf(polys) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const p of poly) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Sutherland–Hodgman clip: keep side where (p - origin)·normal >= 0 */
function clipHalfPlane(poly, origin, normal) {
  if (poly.length === 0) return [];
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn =
      (cur.x - origin.x) * normal.x + (cur.y - origin.y) * normal.y >= -1e-9;
    const prevIn =
      (prev.x - origin.x) * normal.x + (prev.y - origin.y) * normal.y >= -1e-9;
    if (curIn) {
      if (!prevIn) out.push(linePlaneHit(prev, cur, origin, normal));
      out.push(cur);
    } else if (prevIn) {
      out.push(linePlaneHit(prev, cur, origin, normal));
    }
  }
  return out;
}

function linePlaneHit(a, b, origin, normal) {
  const ax = a.x - origin.x;
  const ay = a.y - origin.y;
  const bx = b.x - origin.x;
  const by = b.y - origin.y;
  const da = ax * normal.x + ay * normal.y;
  const db = bx * normal.x + by * normal.y;
  const t = da / (da - db + 1e-12);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function clipToPolygon(subject, clip) {
  let out = subject;
  for (let i = 0; i < clip.length; i += 1) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const edge = { x: b.x - a.x, y: b.y - a.y };
    // inward normal (clip assumed CCW)
    const normal = normalize({ x: -edge.y, y: edge.x });
    out = clipHalfPlane(out, a, normal);
    if (out.length === 0) return [];
  }
  return out;
}

function ensureCcw(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a < 0 ? [...poly].reverse() : poly;
}

function boxPoly(b, pad = 0) {
  return [
    { x: b.minX - pad, y: b.minY - pad },
    { x: b.maxX + pad, y: b.minY - pad },
    { x: b.maxX + pad, y: b.maxY + pad },
    { x: b.minX - pad, y: b.maxY + pad },
  ];
}

/**
 * Voronoi cell for site i among all sites, clipped to landPoly.
 */
function voronoiCell(site, sites, landPoly) {
  const world = boundsOf([landPoly]);
  let cell = ensureCcw(boxPoly(world, Math.max(world.width, world.height)));
  for (const other of sites) {
    if (other.id === site.id) continue;
    // Separate landmasses must not cut each other — river/ocean gaps stay open water.
    if (other.land !== site.land) continue;
    const mid = { x: (site.x + other.x) / 2, y: (site.y + other.y) / 2 };
    const normal = normalize({ x: site.x - other.x, y: site.y - other.y });
    cell = clipHalfPlane(cell, mid, normal);
    if (cell.length < 3) return [];
  }
  cell = clipToPolygon(ensureCcw(cell), ensureCcw(landPoly));
  return cell.length >= 3 ? ensureCcw(cell) : [];
}

function lloydRelax(sites, landOf, iterations) {
  const next = sites.map((s) => ({ ...s }));
  for (let iter = 0; iter < iterations; iter += 1) {
    for (let i = 0; i < next.length; i += 1) {
      const land = landOf(next[i]);
      const cell = voronoiCell(next[i], next, land);
      if (cell.length < 3) continue;
      const c = polyCentroid(cell);
      if (pointInPoly(c, land)) {
        next[i] = { ...next[i], x: c.x, y: c.y };
      }
    }
  }
  return next;
}

function almostEq(a, b, eps = 1e-4) {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps;
}

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

/**
 * Gentle shared border: low-frequency Catmull-Rom bay/curve (not fractal noise).
 * Coasts get deeper organic scallops; interior borders stay subtler.
 */
function smoothEdge(a, b, seed, amplitudeScale = 0.08) {
  const rng = mulberry32(seedFromString(seed));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L;
  const ny = dx / L;
  const amp = L * amplitudeScale;
  const o1 = (rng() - 0.5) * amp;
  const o2 = (rng() - 0.5) * amp * 0.7;
  const o3 = (rng() - 0.5) * amp * 0.35;
  const c1 = { x: a.x + dx * 0.25 + nx * o1, y: a.y + dy * 0.25 + ny * o1 };
  const c2 = { x: a.x + dx * 0.5 + nx * o2, y: a.y + dy * 0.5 + ny * o2 };
  const c3 = { x: a.x + dx * 0.75 + nx * o3, y: a.y + dy * 0.75 + ny * o3 };
  const controls = [a, a, c1, c2, c3, b, b];
  const out = [{ ...a }];
  for (let seg = 0; seg < controls.length - 3; seg += 1) {
    const steps = 6;
    for (let i = 1; i <= steps; i += 1) {
      out.push(
        catmullRomPoint(
          controls[seg],
          controls[seg + 1],
          controls[seg + 2],
          controls[seg + 3],
          i / steps,
        ),
      );
    }
  }
  out[out.length - 1] = { ...b };
  return out;
}

function undirectedEndKey(a, b) {
  const qa = `${a.x.toFixed(3)},${a.y.toFixed(3)}`;
  const qb = `${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  return qa < qb ? `${qa}~${qb}` : `${qb}~${qa}`;
}

/**
 * Rebuild cell borders with shared gentle Catmull-Rom curves (not fractal noise).
 * Interior edges are cached per neighbor+endpoints so both cells reuse one polyline.
 */
/**
 * Rebuild cell borders so each cell keeps an organic coastline while every
 * interior frontier stays exactly closed.
 *
 * Contract: a shared frontier is emitted as the *raw* Voronoi line by both
 * neighbours. Two cells' edges along the same frontier are collinear by
 * construction, so straight segments coincide exactly — no hairline ocean gap
 * (which is what showed through as a fake river) and no overlap.
 *
 * Only genuine coastline edges are curved, and only when the curve stays clear of
 * every sibling cell. Curving shared edges independently per cell was the bug:
 * the two curves drifted apart and opened a channel between territories.
 */
function smoothCells(cells, sitesById, graphAdj, mapId) {
  const result = new Map();
  const polyIds = [...cells.keys()].filter((id) => (cells.get(id)?.length ?? 0) >= 3);

  /** Is this edge an interior frontier (touching a sibling on the same land)? */
  function hasNeighbor(cellId, a, b) {
    const site = sitesById.get(cellId);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    for (const otherId of polyIds) {
      if (otherId === cellId) continue;
      const otherSite = sitesById.get(otherId);
      if (site && otherSite && site.land !== otherSite.land) continue;
      const poly = cells.get(otherId);
      if (distToEdges(mid, poly) <= 0.02) return true;
    }
    return false;
  }

  /** Would this curve steal area from a sibling cell of the same landmass? */
  function intrudes(cellId, points) {
    const site = sitesById.get(cellId);
    for (const otherId of polyIds) {
      if (otherId === cellId) continue;
      const otherSite = sitesById.get(otherId);
      if (site && otherSite && site.land !== otherSite.land) continue;
      const poly = cells.get(otherId);
      for (const p of points) {
        if (pointInPoly(p, poly)) return true;
      }
    }
    return false;
  }

  for (const id of polyIds) {
    const poly = cells.get(id);
    const rebuilt = [];

    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];

      let seg;
      if (hasNeighbor(id, a, b)) {
        // Interior frontier: straight and identical on both sides.
        seg = [{ ...a }, { ...b }];
      } else {
        // Coastline: deepest curve that stays clear of every sibling cell.
        const key = `${mapId}|coast|${id}|${i}`;
        let chosen = null;
        for (const amp of [0.12, 0.09, 0.06, 0.035, 0.015, 0]) {
          const candidate = smoothEdge(a, b, key, amp);
          if (!intrudes(id, candidate)) {
            chosen = candidate;
            break;
          }
        }
        seg = chosen ?? [{ ...a }, { ...b }];
      }

      if (rebuilt.length === 0) rebuilt.push(...seg);
      else rebuilt.push(...seg.slice(1));
    }

    const clean = [];
    for (const p of rebuilt) {
      if (clean.length === 0 || !almostEq(clean[clean.length - 1], p, 1e-5)) clean.push(p);
    }
    if (clean.length > 2 && almostEq(clean[0], clean[clean.length - 1], 1e-5)) clean.pop();
    result.set(id, clean.length >= 3 ? clean : poly);
  }
  return result;
}

function closestPointOnSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function closestPointOnPoly(p, poly) {
  let best = poly[0];
  let bestD = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const q = closestPointOnSeg(p, poly[i], poly[(i + 1) % poly.length]);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return { point: best, dist: bestD };
}

/**
 * Pull graph-neighbor boundaries onto a shared midline so ocean never shows through.
 * Gentle: only close hairline seams, don't collapse cells.
 */
export function weldSharedBorders(map, eps = 0.055) {
  const adj = graphAdj(map.edges);
  const byId = new Map(map.territories.map((t) => [t.id, t]));
  for (let pass = 0; pass < 3; pass += 1) {
    for (const t of map.territories) {
      for (const nid of adj.get(t.id) ?? []) {
        if (t.id > nid) continue;
        const other = byId.get(nid);
        if (!other) continue;
        for (let i = 0; i < t.polygon.length; i += 1) {
          const p = t.polygon[i];
          const { point, dist } = closestPointOnPoly(p, other.polygon);
          if (dist > 1e-7 && dist < eps) {
            const mid = { x: (p.x + point.x) / 2, y: (p.y + point.y) / 2 };
            t.polygon[i] = mid;
            // Snap the nearest vertex on the neighbor too, if it's on this seam.
            let bestJ = -1;
            let bestD = eps;
            for (let j = 0; j < other.polygon.length; j += 1) {
              const d = Math.hypot(other.polygon[j].x - mid.x, other.polygon[j].y - mid.y);
              if (d < bestD) {
                bestD = d;
                bestJ = j;
              }
            }
            if (bestJ >= 0) other.polygon[bestJ] = { ...mid };
          }
        }
      }
    }
  }
}

/** Project a point strictly inside a polygon (binary search toward an interior seed). */
function projectIntoPoly(p, poly) {
  if (pointInPoly(p, poly)) return { x: p.x, y: p.y };
  let inside = polyCentroid(poly);
  if (!pointInPoly(inside, poly)) {
    const b = boundsOf([poly]);
    let found = null;
    const step = Math.min(b.width, b.height) / 24 || 0.05;
    for (let y = b.minY + step; y < b.maxY && !found; y += step) {
      for (let x = b.minX + step; x < b.maxX; x += step) {
        const q = { x, y };
        if (pointInPoly(q, poly)) {
          found = q;
          break;
        }
      }
    }
    inside = found ?? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  if (!pointInPoly(p, poly) && pointInPoly(inside, poly)) {
    let lo = 0;
    let hi = 1;
    let best = inside;
    for (let i = 0; i < 20; i += 1) {
      const t = (lo + hi) / 2;
      const q = lerp(p, inside, t);
      if (pointInPoly(q, poly)) {
        best = q;
        hi = t;
      } else {
        lo = t;
      }
    }
    // Nudge slightly further inside from the boundary.
    return lerp(best, inside, 0.15);
  }
  return inside;
}

function ellipsePoly(cx, cy, rx, ry, steps = 48, rot = 0) {
  const poly = [];
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (let i = 0; i < steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    const lx = Math.cos(t) * rx;
    const ly = Math.sin(t) * ry;
    poly.push({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });
  }
  return ensureCcw(poly);
}

function blobPoly(cx, cy, rx, ry, seed, steps = 56) {
  const poly = [];
  for (let i = 0; i < steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    // Low-frequency bays/peninsulas — organic coasts without high-frequency spikes.
    const n =
      0.82 +
      0.14 * Math.sin(t * 2 + hash01(`${seed}:a`) * 6) +
      0.1 * Math.sin(t * 3 + hash01(`${seed}:b`) * 4) +
      0.05 * Math.sin(t * 5 + hash01(`${seed}:c`) * 7);
    poly.push({
      x: cx + Math.cos(t) * rx * n,
      y: cy + Math.sin(t) * ry * n,
    });
  }
  return ensureCcw(poly);
}

/** Build graph adjacency from map edges (ignore border type). */
function graphAdj(edges) {
  const map = new Map();
  for (const e of edges) {
    if (!map.has(e.fromId)) map.set(e.fromId, []);
    if (!map.has(e.toId)) map.set(e.toId, []);
    map.get(e.fromId).push(e.toId);
    map.get(e.toId).push(e.fromId);
  }
  return map;
}

/**
 * @param {object} map curated map object (mutated polygons only)
 * @param {{
 *   sites: {id:string,x:number,y:number,land:number}[],
 *   lands: {x:number,y:number}[][],
 *   relax?: number
 * }} layout
 */
/** Distance from point to segment ab. */
function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = a.x + t * dx;
  const qy = a.y + t * dy;
  return Math.hypot(p.x - qx, p.y - qy);
}

function distToEdges(p, poly) {
  let min = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    min = Math.min(min, distToSeg(p, poly[i], poly[(i + 1) % poly.length]));
  }
  return min;
}

/**
 * Pole of inaccessibility — point inside the polygon farthest from the boundary.
 * Used as the troop/landmark medallion anchor so badges never float in the ocean.
 */
export function poleOfInaccessibility(poly, precision = 0.03) {
  if (!poly || poly.length < 3) return { x: 0, y: 0 };
  const b = boundsOf([poly]);
  const cellSize = Math.min(b.width, b.height) / 8 || 0.1;
  let best = polyCentroid(poly);
  if (!pointInPoly(best, poly)) {
    best = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  let bestDist = pointInPoly(best, poly) ? distToEdges(best, poly) : -1;

  const queue = [];
  for (let y = b.minY; y <= b.maxY; y += cellSize) {
    for (let x = b.minX; x <= b.maxX; x += cellSize) {
      const p = { x: x + cellSize / 2, y: y + cellSize / 2 };
      if (!pointInPoly(p, poly)) continue;
      const d = distToEdges(p, poly);
      queue.push({ x: p.x, y: p.y, h: d, size: cellSize });
      if (d > bestDist) {
        bestDist = d;
        best = p;
      }
    }
  }

  while (queue.length) {
    queue.sort((a, c) => c.h - a.h);
    const cell = queue.shift();
    if (!cell || cell.h - cell.size * 0.5 * Math.SQRT2 <= bestDist) continue;
    if (cell.size <= precision) continue;
    const half = cell.size / 2;
    for (const [ox, oy] of [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
    ]) {
      const p = { x: cell.x + ox * cell.size * 2, y: cell.y + oy * cell.size * 2 };
      if (!pointInPoly(p, poly)) continue;
      const d = distToEdges(p, poly);
      if (d > bestDist) {
        bestDist = d;
        best = p;
      }
      queue.push({ x: p.x, y: p.y, h: d, size: half });
    }
  }

  return best;
}

function computeCells(sites, landOf) {
  const cells = new Map();
  for (const site of sites) {
    const cell = voronoiCell(site, sites, landOf(site));
    if (cell.length >= 3 && polyArea(cell) > 1e-6) cells.set(site.id, cell);
    else cells.set(site.id, null);
  }
  return cells;
}

function minAreaFor(site, sites, land) {
  const n = sites.filter((s) => s.land === site.land).length || 1;
  const share = polyArea(land) / n;
  // Roomier than a crushed sliver: at least ~40% of fair share, floor = 1200 display-units².
  return Math.max(0.48, share * 0.4);
}

/** Push crushed seeds inward / apart until every clipped cell is roomy. */
function repairTinyCells(sites, landOf, maxPasses = 40) {
  let cells = computeCells(sites, landOf);
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let worst = null;
    for (const site of sites) {
      const land = landOf(site);
      const cell = cells.get(site.id);
      const area = cell ? polyArea(cell) : 0;
      const need = minAreaFor(site, sites, land);
      if (area < need && (!worst || area < worst.area)) {
        worst = { site, area, need, land };
      }
    }
    if (!worst) return cells;

    const { site, land } = worst;
    const c = projectIntoPoly(polyCentroid(land), land);
    // Pull toward land interior.
    site.x = site.x * 0.55 + c.x * 0.45;
    site.y = site.y * 0.55 + c.y * 0.45;

    // Repel from nearest same-land neighbor so Voronoi stops collapsing.
    let nearest = null;
    let bestD = Infinity;
    for (const other of sites) {
      if (other.id === site.id || other.land !== site.land) continue;
      const d = dist2(site, other);
      if (d < bestD) {
        bestD = d;
        nearest = other;
      }
    }
    if (nearest && bestD > 1e-8) {
      const d = Math.sqrt(bestD);
      const push = Math.max(0.12, Math.sqrt(worst.need) * 0.35);
      site.x += ((site.x - nearest.x) / d) * push;
      site.y += ((site.y - nearest.y) / d) * push;
    }

    const pinned = projectIntoPoly(site, land);
    site.x = pinned.x;
    site.y = pinned.y;
    cells = computeCells(sites, landOf);
  }
  return cells;
}

/**
 * Map coordinates are authored in a compact unit space (~0–8). We treat
 * 1 map-unit² as 2500 “display sq units”, so the playtest floor of 1200 ≈ 0.48
 * map-unit². Repair targets that floor before coastal smoothing.
 */
export const MIN_TERRITORY_AREA = 0.48;

/**
 * Last-resort cell for a site whose Voronoi cell collapsed. Shrinks a diamond
 * until no vertex of it lands inside a neighbour, so the fallback can never
 * overlap another territory on the board.
 */
function carveFreeDiamond(site, cells, land) {
  const others = [...cells.entries()].filter(([, p]) => p && p.length >= 3);
  const inside = projectIntoPoly({ x: site.x, y: site.y }, land);
  let r = Math.sqrt(Math.max(MIN_TERRITORY_AREA, 0.5) / 2) * 1.05;
  let best = null;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const diamond = [
      { x: inside.x - r, y: inside.y },
      { x: inside.x, y: inside.y - r },
      { x: inside.x + r, y: inside.y },
      { x: inside.x, y: inside.y + r },
    ];
    best = diamond;
    const clear = diamond.every(
      (p) => !others.some(([, other]) => pointInPoly(p, other)),
    );
    if (clear) return diamond;
    r *= 0.8;
  }
  return best ?? [
    { x: inside.x - 0.1, y: inside.y },
    { x: inside.x, y: inside.y - 0.1 },
    { x: inside.x + 0.1, y: inside.y },
    { x: inside.x, y: inside.y + 0.1 },
  ];
}

export function paintOrganicPolygons(map, layout) {
  let lands = layout.lands.map((p) => ensureCcw(p));

  // Grow the coast until every cell clears the curated area floor. The Voronoi
  // partition is exact, so growing land can never create overlapping territories —
  // unlike the old approach of overwriting small cells with oversized diamonds.
  let painted = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    painted = paintCells(map, layout, lands);
    const smallest = Math.min(...painted.map((p) => p.area));
    if (smallest >= MIN_TERRITORY_AREA) break;
    const shortage = MIN_TERRITORY_AREA / Math.max(smallest, 1e-6);
    // One uniform bump per attempt: area grows with k², so k = √shortage.
    const k = Math.min(1.6, Math.sqrt(shortage) * 1.02);
    lands = lands.map((land) => scaleAbout(land, polyCentroid(land), k));
  }

  for (const t of map.territories) {
    const result = painted?.find((p) => p.id === t.id);
    if (!result) throw new Error(`${map.id}: no painted polygon for ${t.id}`);
    t.polygon = result.polygon;
    let anchor = poleOfInaccessibility(result.polygon, 0.02);
    if (!pointInPoly(anchor, result.polygon)) {
      anchor = projectIntoPoly(polyCentroid(result.polygon), result.polygon);
    }
    t.labelAnchor = projectIntoPoly(anchor, result.polygon);
  }

  // Organic cells can touch diagonal neighbors the curated grid graph never listed.
  // Promote those real land contacts into land edges so march adjacency matches the art.
  syncLandAdjacencyFromGeometry(map);
}

function scaleAbout(poly, center, k) {
  if (k === 1) return poly;
  return ensureCcw(
    poly.map((p) => ({ x: center.x + (p.x - center.x) * k, y: center.y + (p.y - center.y) * k })),
  );
}

/** One full partition pass: seed → relax → Voronoi → organic borders. */
function paintCells(map, layout, lands) {
  let sites = layout.sites.map((s) => ({ ...s }));
  const landOf = (site) => lands[site.land] ?? lands[0];

  for (const s of sites) {
    const pinned = projectIntoPoly(s, landOf(s));
    s.x = pinned.x;
    s.y = pinned.y;
  }

  sites = lloydRelax(sites, landOf, layout.relax ?? 12);

  for (const s of sites) {
    const pinned = projectIntoPoly(s, landOf(s));
    s.x = pinned.x;
    s.y = pinned.y;
  }

  const cells = repairTinyCells(sites, landOf);

  for (const site of sites) {
    const cell = cells.get(site.id);
    if (!cell || cell.length < 3) {
      cells.set(site.id, carveFreeDiamond(site, cells, landOf(site)));
      console.warn(`  ${map.id}: ${site.id} had no Voronoi cell — used isolated fallback`);
    }
  }

  const sitesById = new Map(sites.map((s) => [s.id, s]));
  const adj = graphAdj(map.edges);
  const warped = smoothCells(cells, sitesById, adj, map.id);

  const out = [];
  for (const t of map.territories) {
    const site = sitesById.get(t.id);
    const raw = site ? cells.get(site.id) : null;
    const curved = warped.get(t.id);
    let poly = null;
    const rawArea = raw && raw.length >= 3 ? polyArea(raw) : 0;
    const curvedArea = curved && curved.length >= 3 ? polyArea(curved) : 0;
    // Prefer the organic curve whenever it kept most of the exact cell's area.
    // smoothCells guarantees shared edges are identical on both sides and that
    // coast curves stay clear of neighbours, so this cannot introduce overlap.
    if (curved && curvedArea > 0 && curvedArea >= rawArea * 0.7) poly = curved;
    else if (rawArea > 0) poly = raw;
    else if (curved && curvedArea > 0) poly = curved;

    if (!poly || poly.length < 3) {
      poly = carveFreeDiamond(site ?? { x: 0, y: 0 }, cells, lands[0]);
      console.warn(`  ${map.id}: ${t.id} had no Voronoi cell — used isolated fallback`);
    }
    out.push({ id: t.id, polygon: poly, area: polyArea(poly) });
  }
  return out;
}

/**
 * Measure how much of polyA's perimeter runs against polyB (within eps), requiring
 * a short probe toward B to land inside B so river gaps don't invent false edges.
 */
export function landContactLength(polyA, polyB, eps = 0.045) {
  const bAnchor = polyCentroid(polyB);
  let length = 0;
  for (let i = 0; i < polyA.length; i += 1) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    const segLen = Math.hypot(a2.x - a1.x, a2.y - a1.y);
    if (segLen < 1e-9) continue;
    const steps = Math.max(2, Math.ceil(segLen / 0.03));
    let run = 0;
    let prev = false;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const p = { x: a1.x + (a2.x - a1.x) * t, y: a1.y + (a2.y - a1.y) * t };
      const close = distToEdges(p, polyB) <= eps;
      let ok = false;
      if (close) {
        const dx = bAnchor.x - p.x;
        const dy = bAnchor.y - p.y;
        const L = Math.hypot(dx, dy) || 1;
        const probe = { x: p.x + (dx / L) * 0.035, y: p.y + (dy / L) * 0.035 };
        ok = pointInPoly(probe, polyB);
      }
      if (ok) {
        if (prev) run += segLen / steps;
        prev = true;
      } else {
        if (run > 0) length += run;
        run = 0;
        prev = false;
      }
    }
    if (run > 0) length += run;
  }
  return length;
}

const MIN_CONTACT_FOR_LAND_EDGE = 0.12;
/**
 * Add missing land edges wherever painted polygons share a real frontier.
 * March adjacency must match what players see; spawn layouts are adjusted separately.
 */
export function syncLandAdjacencyFromGeometry(map) {
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const byId = new Map(map.territories.map((t) => [t.id, t]));

  const contactOf = (a, b) =>
    landContactLength(a.polygon, b.polygon) + landContactLength(b.polygon, a.polygon);

  // Contact changes as the coast is rescaled, so reconcile to a fixed point:
  // drop land edges with no shared frontier, then add edges for real contacts that
  // the curated grid never listed. Repeat until neither set changes.
  for (let pass = 0; pass < 6; pass += 1) {
    let changed = false;

    const kept = [];
    for (const e of map.edges) {
      if (e.borderType !== "land") {
        kept.push(e);
        continue;
      }
      const a = byId.get(e.fromId);
      const b = byId.get(e.toId);
      if (!a || !b || contactOf(a, b) >= MIN_CONTACT_FOR_LAND_EDGE) {
        kept.push(e);
        continue;
      }
      console.warn(`  ${map.id}: dropped non-touching land edge ${pairKey(e.fromId, e.toId)}`);
      changed = true;
    }
    map.edges = kept;

    const existing = new Set(map.edges.map((e) => pairKey(e.fromId, e.toId)));
    for (let i = 0; i < map.territories.length; i += 1) {
      const a = map.territories[i];
      for (let j = i + 1; j < map.territories.length; j += 1) {
        const b = map.territories[j];
        const key = pairKey(a.id, b.id);
        if (existing.has(key)) continue;
        if (contactOf(a, b) < MIN_CONTACT_FOR_LAND_EDGE) continue;
        map.edges.push({ fromId: a.id, toId: b.id, borderType: "land" });
        existing.add(key);
        changed = true;
      }
    }

    if (!changed) break;
  }
}

export const silhouettes = {
  twinRiversLands() {
    // Two curving continental valleys separated by a wide winding river.
    const west = blobPoly(1.85, 2.05, 2.15, 2.65, "tr-west", 72);
    const east = blobPoly(5.55, 2.05, 2.15, 2.65, "tr-east", 72);
    return [west, east];
  },
  archipelagoLands() {
    return [
      blobPoly(2.15, 4.15, 1.65, 1.25, "ni", 56),
      blobPoly(0.55, 1.85, 1.25, 1.65, "wi", 52),
      blobPoly(3.85, 1.85, 1.25, 1.65, "ei", 52),
      blobPoly(2.15, 0.7, 1.55, 1.05, "ss", 52),
      blobPoly(2.15, 5.55, 0.75, 0.5, "inner", 40),
    ];
  },
  ridgeLands() {
    return [blobPoly(1.05, 3.6, 1.65, 4.55, "ridge", 80)];
  },
  tidewaterLands() {
    // Tapering coastal headland — wider north, cape tip south.
    const poly = [];
    const steps = 72;
    for (let i = 0; i < steps; i += 1) {
      const ang = (i / steps) * Math.PI * 2;
      const northness = 0.5 + 0.5 * Math.sin(ang);
      const rx =
        (0.85 + 1.35 * northness) *
        (0.88 + 0.1 * Math.sin(ang * 3 + 0.7) + 0.06 * Math.sin(ang * 7));
      const ry =
        (2.45 + 0.55 * northness) *
        (0.9 + 0.08 * Math.cos(ang * 4 + 1.2));
      poly.push({
        x: 1.55 + Math.cos(ang) * rx,
        y: 2.55 + Math.sin(ang) * ry,
      });
    }
    return [ensureCcw(poly)];
  },
  starFortLands() {
    return [blobPoly(2.15, 2.15, 2.75, 2.75, "sf", 80)];
  },
  hudsonLands() {
    return [blobPoly(1.05, 3.6, 1.55, 4.65, "hn", 76)];
  },
  chesapeakeLands() {
    // Two jagged bayside peninsulas facing a central waterway.
    const west = blobPoly(1.2, 1.85, 1.55, 2.35, "cb-w", 64);
    const east = blobPoly(4.8, 1.85, 1.55, 2.35, "cb-e", 64);
    return [west, east];
  },
  frontierLands() {
    return [blobPoly(3.7, 1.65, 4.45, 2.45, "ff", 88)];
  },
};

/**
 * Jittered grid sites. `landFor(col, row)` assigns landmass index.
 * Display y flips rows so row 0 sits at the top of the board.
 */
export function gridSites(ids, cols, rows, mapId, opts = {}) {
  const {
    landFor = () => 0,
    gapCol = null,
    gapWidth = 0,
    stretchX = 1,
    stretchY = 1,
    ox = 0,
    oy = 0,
    jitter = 0.28,
  } = typeof opts === "number" ? { landFor: () => opts } : opts;

  const sites = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const id = ids[row * cols + col];
      if (!id) continue;
      let x = (col + 0.5) * stretchX + ox;
      if (gapCol !== null && col >= gapCol) x += gapWidth;
      const y = (rows - 1 - row + 0.5) * stretchY + oy;
      const jx = (hash01(`${mapId}|${id}|x`) - 0.5) * jitter * stretchX;
      const jy = (hash01(`${mapId}|${id}|y`) - 0.5) * jitter * stretchY;
      sites.push({ id, x: x + jx, y: y + jy, land: landFor(col, row) });
    }
  }
  return sites;
}

/**
 * Place freeform sites (col/row hints) into landmass bounding boxes so islands
 * keep relative layout without sitting on a global rectangular lattice.
 */
export function freeformSites(entries, lands, mapId) {
  const byLand = new Map();
  for (const entry of entries) {
    const list = byLand.get(entry.land) ?? [];
    list.push(entry);
    byLand.set(entry.land, list);
  }
  const sites = [];
  for (const [landIndex, group] of byLand) {
    const land = lands[landIndex];
    if (!land) continue;
    const b = boundsOf([land]);
    const padX = b.width * 0.18;
    const padY = b.height * 0.18;
    const minC = Math.min(...group.map((e) => e.col));
    const maxC = Math.max(...group.map((e) => e.col));
    const minR = Math.min(...group.map((e) => e.row));
    const maxR = Math.max(...group.map((e) => e.row));
    const spanC = Math.max(1, maxC - minC);
    const spanR = Math.max(1, maxR - minR);
    for (const e of group) {
      const u = spanC === 0 ? 0.5 : (e.col - minC) / spanC;
      const v = spanR === 0 ? 0.5 : (e.row - minR) / spanR;
      let x = b.minX + padX + u * (b.width - padX * 2);
      let y = b.minY + padY + (1 - v) * (b.height - padY * 2);
      const jx = (hash01(`${mapId}|${e.id}|x`) - 0.5) * b.width * 0.08;
      const jy = (hash01(`${mapId}|${e.id}|y`) - 0.5) * b.height * 0.08;
      x += jx;
      y += jy;
      const pinned = projectIntoPoly({ x, y }, land);
      sites.push({ id: e.id, x: pinned.x, y: pinned.y, land: landIndex });
    }
  }
  return sites;
}

export { blobPoly, ellipsePoly, pointInPoly, polyCentroid, ensureCcw, boundsOf, hash01 };
