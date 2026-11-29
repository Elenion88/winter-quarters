/**
 * Add geometric land contacts, then ensure spawn layouts stay separated.
 * Run: node maps/repair-adjacency.mjs
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { landContactLength } from "./cartography.mjs";
import {
  clusterConnected,
  findSeparatedLayout,
  layoutSeparated,
} from "./spawn-search.mjs";

const root = dirname(fileURLToPath(import.meta.url));

function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function syncAll(map) {
  const existing = new Set(map.edges.map((e) => edgeKey(e.fromId, e.toId)));
  const added = [];
  for (let i = 0; i < map.territories.length; i += 1) {
    const a = map.territories[i];
    for (let j = i + 1; j < map.territories.length; j += 1) {
      const b = map.territories[j];
      const key = edgeKey(a.id, b.id);
      if (existing.has(key)) continue;
      const contact =
        landContactLength(a.polygon, b.polygon) + landContactLength(b.polygon, a.polygon);
      if (contact < 0.24) continue;
      map.edges.push({ fromId: a.id, toId: b.id, borderType: "land" });
      existing.add(key);
      added.push(key);
    }
  }
  return added;
}

for (const file of readdirSync(root).filter((f) => f.endsWith(".json"))) {
  const path = join(root, file);
  const map = JSON.parse(readFileSync(path, "utf8"));
  const added = syncAll(map);

  const fails = [];
  for (const layout of map.spawnLayouts) {
    const ok =
      layoutSeparated(map, layout.slots) &&
      layout.slots.every((s) => clusterConnected(map, s));
    if (ok) continue;
    const size = layout.slots[0]?.length ?? 3;
    const found = findSeparatedLayout(map, layout.playerCount, size);
    if (found) {
      layout.slots = found;
      console.log(`  ${map.id} ${layout.playerCount}p: auto-fixed spawn layout`);
    } else {
      fails.push(`${layout.playerCount}p`);
    }
  }

  writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`);
  console.log(
    `${file}: +${added.length} edges${added.includes("tr-10|tr-21") ? " (tr-10|tr-21)" : ""}${fails.length ? ` FAIL ${fails.join(",")}` : " ok"}`,
  );
}
