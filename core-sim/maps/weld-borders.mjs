/** Weld shared frontiers on existing curated JSON maps. */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { weldSharedBorders } from "./cartography.mjs";

const root = dirname(fileURLToPath(import.meta.url));

for (const file of readdirSync(root).filter((f) => f.endsWith(".json"))) {
  const path = join(root, file);
  const map = JSON.parse(readFileSync(path, "utf8"));
  weldSharedBorders(map);
  writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`);
  console.log(`welded ${file}`);
}
