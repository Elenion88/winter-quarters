/** Find mutually non-adjacent connected spawn clusters after organic edge sync. */

function buildAdj(edges, territoryIds) {
  const adj = new Map(territoryIds.map((id) => [id, []]));
  for (const e of edges) {
    adj.get(e.fromId)?.push(e.toId);
    adj.get(e.toId)?.push(e.fromId);
  }
  return adj;
}

function clustersTouch(adj, a, b) {
  const setB = new Set(b);
  for (const id of a) {
    for (const n of adj.get(id) ?? []) {
      if (setB.has(n)) return true;
    }
  }
  return false;
}

function connectedSubsets(adj, size, limit = 12000) {
  const ids = [...adj.keys()].sort();
  const out = [];

  function grow(chosen) {
    if (out.length >= limit) return;
    if (chosen.length === size) {
      out.push([...chosen]);
      return;
    }
    const last = chosen[chosen.length - 1];
    const frontier = new Set();
    for (const c of chosen) {
      for (const n of adj.get(c) ?? []) {
        if (!chosen.includes(n) && n > last) frontier.add(n);
      }
    }
    for (const id of [...frontier].sort()) {
      grow([...chosen, id]);
      if (out.length >= limit) return;
    }
  }

  for (const start of ids) {
    grow([start]);
    if (out.length >= limit) break;
  }
  return out;
}

export function findSeparatedLayout(map, playerCount, slotSize) {
  const ids = map.territories.map((t) => t.id);
  const adj = buildAdj(map.edges, ids);
  const clusters = connectedSubsets(adj, slotSize, 12000);
  const scored = clusters.map((c) => {
    let border = 0;
    for (const id of c) border += (adj.get(id) ?? []).length;
    return { c, border };
  });
  scored.sort((a, b) => a.border - b.border);

  const pick = [];
  const used = new Set();

  function search(need) {
    if (need === 0) return true;
    for (const { c } of scored) {
      if (c.some((id) => used.has(id))) continue;
      if (pick.some((p) => clustersTouch(adj, p, c))) continue;
      for (const id of c) used.add(id);
      pick.push(c);
      if (search(need - 1)) return true;
      pick.pop();
      for (const id of c) used.delete(id);
    }
    return false;
  }

  if (!search(playerCount)) return null;
  const claimed = pick.reduce((n, s) => n + s.length, 0);
  if (claimed >= map.territories.length) return null;
  return pick;
}

export function layoutSeparated(map, slots) {
  const owner = new Map();
  slots.forEach((slot, index) => {
    for (const id of slot) owner.set(id, index);
  });
  for (const e of map.edges) {
    const left = owner.get(e.fromId);
    const right = owner.get(e.toId);
    if (left !== undefined && right !== undefined && left !== right) return false;
  }
  return true;
}

export function clusterConnected(map, ids) {
  const allow = new Set(ids);
  const adj = buildAdj(
    map.edges.filter((e) => allow.has(e.fromId) && allow.has(e.toId)),
    ids,
  );
  const start = ids[0];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.pop();
    for (const n of adj.get(cur) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen.size === ids.length;
}
