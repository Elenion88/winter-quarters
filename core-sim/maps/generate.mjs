/**
 * Authoring helper for curated JSON maps. JSON in this folder is the source of truth.
 * Run: node maps/generate.mjs
 *
 * Geometry is painted last via cartography.mjs (Voronoi + fractal borders) so
 * territory IDs, edges, and balance data stay authoritative.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  freeformSites,
  gridSites,
  paintOrganicPolygons,
  silhouettes,
} from "./cartography.mjs";
import {
  clusterConnected,
  findSeparatedLayout,
  layoutSeparated,
} from "./spawn-search.mjs";

const root = dirname(fileURLToPath(import.meta.url));

/** Placeholder rect — replaced by paintOrganicPolygons before write. */
function territory(id, name, regionId, terrain, landmark, col, row) {
  return {
    id,
    name,
    regionId,
    terrain,
    landmark,
    polygon: [
      { x: col, y: row },
      { x: col + 1, y: row },
      { x: col + 1, y: row + 1 },
      { x: col, y: row + 1 },
    ],
    labelAnchor: { x: col + 0.5, y: row + 0.5 },
  };
}

function edge(fromId, toId, borderType = "land") {
  return { fromId, toId, borderType };
}

function dedupeEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const item of edges) {
    const key = item.fromId < item.toId ? `${item.fromId}|${item.toId}` : `${item.toId}|${item.fromId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function gridIds(prefix, cols, rows) {
  const ids = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) ids.push(`${prefix}-${row}${col}`);
  }
  return ids;
}

function gridEdges(ids, cols, rows, borderAt) {
  const edges = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const here = ids[row * cols + col];
      if (col + 1 < cols) {
        const right = ids[row * cols + col + 1];
        edges.push(edge(here, right, borderAt?.(here, right) ?? "land"));
      }
      if (row + 1 < rows) {
        const below = ids[(row + 1) * cols + col];
        edges.push(edge(here, below, borderAt?.(here, below) ?? "land"));
      }
    }
  }
  return edges;
}

function adjacency(edges) {
  const map = new Map();
  for (const e of edges) {
    if (!map.has(e.fromId)) map.set(e.fromId, []);
    if (!map.has(e.toId)) map.set(e.toId, []);
    map.get(e.fromId).push(e.toId);
    map.get(e.toId).push(e.fromId);
  }
  return map;
}

function connected(ids, edges) {
  if (ids.length === 0) return false;
  const allowed = new Set(ids);
  const adj = adjacency(edges);
  const seen = new Set([ids[0]]);
  const queue = [ids[0]];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of adj.get(cur) ?? []) {
      if (!allowed.has(next) || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === ids.length;
}

function separated(slots, edges) {
  const owner = new Map();
  slots.forEach((slot, index) => slot.forEach((id) => owner.set(id, index)));
  for (const e of edges) {
    const a = owner.get(e.fromId);
    const b = owner.get(e.toId);
    if (a !== undefined && b !== undefined && a !== b) return false;
  }
  return true;
}

function assertMap(map) {
  const ids = new Set(map.territories.map((t) => t.id));
  if (ids.size !== map.territories.length) throw new Error(`${map.id}: duplicate territory`);
  if (!connected([...ids], map.edges)) throw new Error(`${map.id}: not connected`);
  for (const layout of map.spawnLayouts) {
    if (layout.slots.length !== layout.playerCount) {
      throw new Error(`${map.id}: bad slot count for ${layout.playerCount}`);
    }
    const size = layout.slots[0].length;
    const used = new Set();
    for (const slot of layout.slots) {
      if (slot.length !== size) throw new Error(`${map.id}: unequal slots`);
      if (!connected(slot, map.edges)) {
        throw new Error(`${map.id}: disconnected cluster ${slot.join(",")}`);
      }
      for (const id of slot) {
        if (!ids.has(id)) throw new Error(`${map.id}: unknown spawn ${id}`);
        if (used.has(id)) throw new Error(`${map.id}: reused spawn ${id}`);
        used.add(id);
      }
    }
    if (!separated(layout.slots, map.edges)) {
      throw new Error(`${map.id}: spawns touch for ${layout.playerCount}p`);
    }
    if (used.size >= map.territories.length) {
      throw new Error(`${map.id}: no neutrals for ${layout.playerCount}p`);
    }
  }
}

/** Keep spawn clusters separated after organic diagonal contacts appear. */
const SPAWN_OVERRIDES = {
  "twin-rivers": {
    4: [
      ["tr-00", "tr-01", "tr-10"],
      ["tr-04", "tr-05", "tr-14"],
      ["tr-30", "tr-31", "tr-32"],
      ["tr-34", "tr-35", "tr-25"],
    ],
  },
  "appalachian-ridge": {
    2: [
      ["ar-00", "ar-10", "ar-20", "ar-30", "ar-40"],
      ["ar-12", "ar-22", "ar-32", "ar-42", "ar-52"],
    ],
    4: [
      ["ar-00", "ar-10", "ar-20"],
      ["ar-02", "ar-12", "ar-22"],
      ["ar-70", "ar-71", "ar-60"],
      ["ar-72", "ar-62", "ar-52"],
    ],
  },
  "chesapeake-bay": {
    4: [
      ["cb-00", "cb-01", "cb-10"],
      ["cb-04", "cb-15", "cb-14"],
      ["cb-30", "cb-31", "cb-21"],
      ["cb-34", "cb-35", "cb-33"],
    ],
  },
  "frozen-frontier": {
    6: [
      ["ff-00", "ff-10"],
      ["ff-07", "ff-17"],
      ["ff-30", "ff-31"],
      ["ff-37", "ff-36"],
      ["ff-12", "ff-22"],
      ["ff-15", "ff-14"],
    ],
  },
  "hudson-narrows": {
    2: [
      ["hn-00", "hn-10", "hn-20", "hn-30", "hn-40"],
      ["hn-72", "hn-62", "hn-52", "hn-42", "hn-71"],
    ],
    4: [
      ["hn-00", "hn-10", "hn-20"],
      ["hn-02", "hn-12", "hn-22"],
      ["hn-70", "hn-60", "hn-50"],
      ["hn-72", "hn-62", "hn-71"],
    ],
  },
  "star-fort-crossroads": {
    4: [
      ["sf-00", "sf-01", "sf-10"],
      ["sf-04", "sf-03", "sf-14"],
      ["sf-40", "sf-41", "sf-31"],
      ["sf-44", "sf-43", "sf-34"],
    ],
  },
  "tidewater-peninsula": {
    3: [
      ["tp-00", "tp-10", "tp-01", "tp-11"],
      ["tp-03", "tp-13", "tp-33", "tp-23"],
      ["tp-50", "tp-52", "tp-40", "tp-41"],
    ],
  },
};

function write(map) {
  map.edges = dedupeEdges(map.edges);
  const override = SPAWN_OVERRIDES[map.id];
  if (override) {
    for (const layout of map.spawnLayouts) {
      const slots = override[layout.playerCount];
      if (slots) layout.slots = slots;
    }
  }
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
    }
  }
  assertMap(map);
  writeFileSync(join(root, `${map.id}.json`), `${JSON.stringify(map, null, 2)}\n`);
  console.log(`wrote ${map.id} (${map.territories.length} territories)`);
}

function finish(map, layout) {
  paintOrganicPolygons(map, layout);
  return map;
}

function twinRivers() {
  const cols = 6;
  const rows = 4;
  const ids = gridIds("tr", cols, rows);
  const regions = [
    { id: "west-valley", name: "West Valley", bonusReinforcements: 3 },
    { id: "east-valley", name: "East Valley", bonusReinforcements: 3 },
    { id: "north-bend", name: "North Bend", bonusReinforcements: 2 },
    { id: "south-fork", name: "South Fork", bonusReinforcements: 2 },
  ];
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const regionId =
      row === 0 ? "north-bend" : row === 3 ? "south-fork" : col < 3 ? "west-valley" : "east-valley";
    let landmark = "none";
    if (id === "tr-11") landmark = "star_fort";
    if (id === "tr-14") landmark = "command_arsenal";
    if (id === "tr-12") landmark = "harbor_port";
    if (id === "tr-13") landmark = "harbor_port";
    const terrain =
      landmark !== "none"
        ? "plains"
        : row === 0 || row === 3
          ? "marsh"
          : col === 2 || col === 3
            ? "woods"
            : "plains";
    return territory(id, `Twin Rivers ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  const rename = {
    "tr-11": "West Star Fort",
    "tr-14": "East Arsenal",
    "tr-12": "West Mid Harbor",
    "tr-13": "East Mid Harbor",
  };
  for (const t of territories) if (rename[t.id]) t.name = rename[t.id];

  const edges = gridEdges(ids, cols, rows, (a, b) => {
    const ac = Number(a.slice(-1));
    const bc = Number(b.slice(-1));
    if (Math.abs(ac - bc) === 1 && Math.min(ac, bc) === 2) {
      if (a.startsWith("tr-1") || a.startsWith("tr-2")) return "river_bridge";
      return "frozen_river";
    }
    return "land";
  });

  const lands = silhouettes.twinRiversLands();
  return finish(
    {
      id: "twin-rivers",
      name: "Twin Rivers",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["tr-00", "tr-01", "tr-10", "tr-20", "tr-30", "tr-31"],
            ["tr-04", "tr-05", "tr-15", "tr-25", "tr-34", "tr-35"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["tr-00", "tr-01", "tr-10", "tr-11"],
            ["tr-04", "tr-05", "tr-14", "tr-15"],
            ["tr-30", "tr-31", "tr-32", "tr-33"],
          ],
        },
        {
          playerCount: 4,
          // Corners that stay separated after organic diagonal contacts.
          // NE includes the arsenal so clusters don't touch across mid-valley.
          slots: [
            ["tr-00", "tr-01", "tr-10"],
            ["tr-04", "tr-05", "tr-14"],
            ["tr-30", "tr-31", "tr-32"],
            ["tr-34", "tr-35", "tr-25"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "twin-rivers", {
        landFor: (col) => (col < 3 ? 0 : 1),
        gapCol: 3,
        gapWidth: 1.35,
        stretchX: 0.85,
        stretchY: 0.9,
        ox: 0.55,
        oy: 0.35,
        jitter: 0.18,
      }),
      relax: 14,
    },
  );
}

function soundArchipelago() {
  // Distinct irregular islands with sea lanes between them.
  const regions = [
    { id: "north-isles", name: "North Isles", bonusReinforcements: 2 },
    { id: "west-isles", name: "West Isles", bonusReinforcements: 2 },
    { id: "east-isles", name: "East Isles", bonusReinforcements: 2 },
    { id: "south-sound", name: "South Sound", bonusReinforcements: 3 },
  ];
  const specs = [
    ["ni-1", "Gull Rock", "north-isles", "mountain", "none", 1, 4],
    ["ni-2", "North Cay", "north-isles", "marsh", "none", 2, 4],
    ["ni-3", "Storm Cay", "north-isles", "woods", "none", 3, 4],
    ["ni-4", "Beacon Isle", "north-isles", "plains", "none", 2, 3],
    ["ni-5", "Fog Bank", "north-isles", "woods", "none", 1, 3],
    ["ni-6", "Gale Point", "north-isles", "mountain", "none", 3, 3],
    ["wi-1", "West Spit", "west-isles", "marsh", "none", 0, 2],
    ["wi-2", "West Harbor", "west-isles", "marsh", "harbor_port", 1, 2],
    ["wi-3", "Kelp Flat", "west-isles", "marsh", "none", 0, 1],
    ["wi-4", "Driftwood", "west-isles", "woods", "none", 1, 1],
    ["wi-5", "West Shoal", "west-isles", "marsh", "none", 0, 3],
    ["wi-6", "West Cove", "west-isles", "plains", "none", 1, 0],
    ["ei-1", "East Spit", "east-isles", "marsh", "none", 4, 2],
    ["ei-2", "East Harbor", "east-isles", "marsh", "harbor_port", 3, 2],
    ["ei-3", "Shell Bank", "east-isles", "marsh", "none", 4, 1],
    ["ei-4", "Pine Cay", "east-isles", "woods", "none", 3, 1],
    ["ei-5", "East Shoal", "east-isles", "marsh", "none", 4, 3],
    ["ei-6", "East Cove", "east-isles", "plains", "none", 3, 0],
    ["ss-1", "Sound Fort", "south-sound", "plains", "star_fort", 2, 2],
    ["ss-2", "Arsenal Quay", "south-sound", "plains", "command_arsenal", 2, 1],
    ["ss-3", "South Jetty", "south-sound", "marsh", "none", 1, 0],
    ["ss-4", "South Quay", "south-sound", "marsh", "none", 2, 0],
    ["ss-5", "South Spit", "south-sound", "marsh", "none", 3, 0],
    // Harbor on the north approach so the south 4p seat is not gifted income.
    ["ss-6", "Inner Harbor", "south-sound", "marsh", "harbor_port", 2, 5],
  ];
  const territories = specs.map((s) =>
    territory(s[0], s[1], s[2], s[3], s[4], s[5], s[6]),
  );
  const land = [
    ["ni-1", "ni-2"], ["ni-2", "ni-3"], ["ni-1", "ni-5"], ["ni-2", "ni-4"], ["ni-3", "ni-6"],
    ["ni-5", "ni-4"], ["ni-4", "ni-6"], ["ni-2", "ss-6"],
    ["wi-5", "wi-1"], ["wi-1", "wi-2"], ["wi-1", "wi-3"], ["wi-2", "wi-4"], ["wi-3", "wi-4"], ["wi-4", "wi-6"],
    ["ei-5", "ei-1"], ["ei-1", "ei-2"], ["ei-1", "ei-3"], ["ei-2", "ei-4"], ["ei-3", "ei-4"], ["ei-4", "ei-6"],
    ["ss-1", "ss-2"], ["ss-2", "ss-4"], ["ss-3", "ss-4"], ["ss-4", "ss-5"], ["ss-3", "wi-6"], ["ss-5", "ei-6"],
  ].map(([a, b]) => edge(a, b));
  const sea = [
    ["ni-5", "wi-5"], ["ni-6", "ei-5"], ["ni-4", "ss-1"], ["wi-2", "ss-1"], ["ei-2", "ss-1"],
    ["wi-2", "ss-2"], ["ei-2", "ss-2"], ["wi-4", "ss-3"], ["ei-4", "ss-5"], ["ss-6", "ni-1"], ["ss-6", "ni-3"],
    ["wi-5", "ss-1"], ["ei-5", "ss-1"],
  ].map(([a, b]) => edge(a, b, "sea_lane"));

  function islandLand(id) {
    if (id.startsWith("ni")) return 0;
    if (id.startsWith("wi")) return 1;
    if (id.startsWith("ei")) return 2;
    if (id === "ss-6") return 4;
    return 3;
  }

  const lands = silhouettes.archipelagoLands();
  const siteEntries = specs.map((s) => ({
    id: s[0],
    col: s[5],
    row: s[6],
    land: islandLand(s[0]),
  }));

  return finish(
    {
      id: "sound-archipelago",
      name: "The Sound & Archipelago",
      regions,
      territories,
      edges: [...land, ...sea],
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["wi-1", "wi-3", "wi-4", "wi-6", "wi-2"],
            ["ei-1", "ei-3", "ei-4", "ei-6", "ei-2"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["wi-1", "wi-3", "wi-4", "wi-6"],
            ["ei-1", "ei-3", "ei-4", "ei-6"],
            ["ni-1", "ni-2", "ni-3", "ni-4"],
          ],
        },
        {
          playerCount: 4,
          // Harbors / fort / arsenal stay contested neutrals.
          slots: [
            ["wi-1", "wi-3", "wi-5"],
            ["ei-1", "ei-3", "ei-5"],
            ["ni-1", "ni-2", "ni-3"],
            ["ss-3", "ss-4", "ss-5"],
          ],
        },
      ],
    },
    {
      lands,
      sites: freeformSites(siteEntries, lands, "sound-archipelago"),
      relax: 14,
    },
  );
}

function appalachianRidge() {
  const cols = 3;
  const rows = 8;
  const ids = gridIds("ar", cols, rows);
  const regions = [
    { id: "north-ridge", name: "North Ridge", bonusReinforcements: 2 },
    { id: "west-slopes", name: "West Slopes", bonusReinforcements: 3 },
    { id: "east-slopes", name: "East Slopes", bonusReinforcements: 3 },
    { id: "south-gap", name: "South Gap", bonusReinforcements: 2 },
  ];
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const regionId =
      row <= 1 ? "north-ridge" : row >= 6 ? "south-gap" : col === 0 ? "west-slopes" : col === 2 ? "east-slopes" : "north-ridge";
    let landmark = "none";
    if (id === "ar-21") landmark = "star_fort";
    if (id === "ar-31") landmark = "command_arsenal";
    if (id === "ar-71") landmark = "harbor_port";
    const terrain = col === 1 ? (row === 7 ? "marsh" : "mountain") : "woods";
    return territory(id, `Ridge ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "ar-21") t.name = "Star Fort Pass";
    if (t.id === "ar-31") t.name = "Arsenal Bench";
    if (t.id === "ar-71") t.name = "South Harbor";
  }
  const edges = gridEdges(ids, cols, rows, (a, b) => {
    if ((a === "ar-40" && b === "ar-41") || (a === "ar-41" && b === "ar-42")) return "frozen_river";
    if ((a === "ar-50" && b === "ar-51") || (a === "ar-51" && b === "ar-52")) return "river_bridge";
    return "land";
  });
  const lands = silhouettes.ridgeLands();
  return finish(
    {
      id: "appalachian-ridge",
      name: "Appalachian Ridge",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["ar-00", "ar-10", "ar-20", "ar-30", "ar-40"],
            ["ar-02", "ar-12", "ar-22", "ar-32", "ar-42"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["ar-00", "ar-10", "ar-20", "ar-30"],
            ["ar-02", "ar-12", "ar-22", "ar-32"],
            ["ar-70", "ar-71", "ar-72", "ar-60"],
          ],
        },
        {
          playerCount: 4,
          slots: [
            ["ar-00", "ar-10", "ar-20"],
            ["ar-02", "ar-12", "ar-22"],
            ["ar-70", "ar-60", "ar-50"],
            ["ar-72", "ar-62", "ar-52"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "appalachian-ridge", {
        stretchX: 0.85,
        stretchY: 0.95,
        ox: 0.15,
        oy: 0.1,
        jitter: 0.38,
      }),
      relax: 12,
    },
  );
}

function tidewaterPeninsula() {
  const regions = [
    { id: "upper-neck", name: "Upper Neck", bonusReinforcements: 2 },
    { id: "west-shore", name: "West Shore", bonusReinforcements: 3 },
    { id: "east-shore", name: "East Shore", bonusReinforcements: 3 },
    { id: "cape-marsh", name: "Cape Marsh", bonusReinforcements: 2 },
  ];
  // 4x6 grid
  const cols = 4;
  const rows = 6;
  const ids = gridIds("tp", cols, rows);
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const regionId =
      row <= 1 ? "cape-marsh" : row >= 4 ? "upper-neck" : col <= 1 ? "west-shore" : "east-shore";
    let landmark = "none";
    // Arsenal on the west mid-column — extra order offset for 2p west; fort east of the river.
    if (id === "tp-21") landmark = "command_arsenal";
    if (id === "tp-22") landmark = "star_fort";
    if (id === "tp-31") landmark = "harbor_port";
    if (id === "tp-32") landmark = "harbor_port";
    const terrain = row <= 1 || col === 0 || col === 3 ? "marsh" : "plains";
    return territory(id, `Tidewater ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "tp-21") t.name = "West Arsenal";
    if (t.id === "tp-22") t.name = "East Star Fort";
    if (t.id === "tp-31") t.name = "West Harbor";
    if (t.id === "tp-32") t.name = "East Harbor";
  }
  const edges = gridEdges(ids, cols, rows, (a, b) => {
    const ac = Number(a.slice(-1));
    const bc = Number(b.slice(-1));
    if (Math.min(ac, bc) === 1 && Math.max(ac, bc) === 2 && a.slice(0, 4) === b.slice(0, 4)) {
      if (a.startsWith("tp-3") || a.startsWith("tp-4")) return "river_bridge";
      return "frozen_river";
    }
    return "land";
  });
  // Horizontal harbor sea lane only — a vertical mid lane biased the east bank.
  edges.push(edge("tp-31", "tp-32", "sea_lane"));
  const lands = silhouettes.tidewaterLands();
  return finish(
    {
      id: "tidewater-peninsula",
      name: "Tidewater Peninsula",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          // East-west banks — more symmetric under Long Winter than north-south capes.
          slots: [
            ["tp-00", "tp-10", "tp-20", "tp-30", "tp-40"],
            ["tp-03", "tp-13", "tp-23", "tp-33", "tp-43"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["tp-00", "tp-10", "tp-01", "tp-11"],
            ["tp-03", "tp-13", "tp-23", "tp-33"],
            ["tp-50", "tp-51", "tp-52", "tp-40"],
          ],
        },
        {
          playerCount: 4,
          // Compact mirrored corners (3-tile clusters force a harbor/fort lip on this 4×6).
          slots: [
            ["tp-00", "tp-10"],
            ["tp-03", "tp-13"],
            ["tp-50", "tp-40"],
            ["tp-53", "tp-43"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "tidewater-peninsula", {
        stretchX: 0.7,
        stretchY: 0.85,
        ox: 0.25,
        oy: 0.2,
        jitter: 0.36,
      }),
      relax: 12,
    },
  );
}

function starFortCrossroads() {
  // Full 5×5 (25 tiles) — dropping a corner broke 4p mirror symmetry under Long Winter.
  const cols = 5;
  const rows = 5;
  const ids = gridIds("sf", cols, rows);
  const regions = [
    { id: "northwest", name: "Northwest Plains", bonusReinforcements: 2 },
    { id: "northeast", name: "Northeast Plains", bonusReinforcements: 2 },
    { id: "southwest", name: "Southwest Plains", bonusReinforcements: 2 },
    { id: "southeast", name: "Southeast Plains", bonusReinforcements: 2 },
    { id: "crossroads", name: "The Crossroads", bonusReinforcements: 3 },
  ];
  const territories = ids.map((id) => {
    const col = Number(id.slice(-1));
    const row = Number(id.slice(-2, -1));
    let regionId = "crossroads";
    if (row <= 1 && col <= 1) regionId = "northwest";
    else if (row <= 1 && col >= 3) regionId = "northeast";
    else if (row >= 3 && col <= 1) regionId = "southwest";
    else if (row >= 3 && col >= 3) regionId = "southeast";
    else if (col === 2 || row === 2) regionId = "crossroads";
    else if (col < 2) regionId = "northwest";
    else regionId = "northeast";

    let landmark = "none";
    // E–W symmetric landmarks; arsenal on the center column for 2p fairness.
    if (id === "sf-22") landmark = "star_fort";
    if (id === "sf-21") landmark = "harbor_port";
    if (id === "sf-23") landmark = "harbor_port";
    if (id === "sf-32") landmark = "command_arsenal";
    const terrain = landmark === "harbor_port" ? "marsh" : col === 2 || row === 2 ? "plains" : "woods";
    return territory(id, `Crossroads ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "sf-22") t.name = "Center Star Fort";
    if (t.id === "sf-21") t.name = "West Harbor";
    if (t.id === "sf-23") t.name = "East Harbor";
    if (t.id === "sf-32") t.name = "South Arsenal";
  }
  const edges = gridEdges(ids, cols, rows);
  edges.push(edge("sf-21", "sf-23", "sea_lane"));
  // Four symmetric frozen approaches onto the crossroads (N/E/S/W).
  for (const e of edges) {
    const key = e.fromId < e.toId ? `${e.fromId}|${e.toId}` : `${e.toId}|${e.fromId}`;
    if (
      key === "sf-12|sf-22" ||
      key === "sf-22|sf-32" ||
      key === "sf-21|sf-22" ||
      key === "sf-22|sf-23"
    ) {
      e.borderType = "frozen_river";
    }
    if (key === "sf-21|sf-23") e.borderType = "sea_lane";
  }
  const lands = silhouettes.starFortLands();
  return finish(
    {
      id: "star-fort-crossroads",
      name: "Star-Fort Crossroads",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["sf-00", "sf-01", "sf-10", "sf-11", "sf-20"],
            ["sf-04", "sf-03", "sf-14", "sf-13", "sf-24"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["sf-00", "sf-01", "sf-10"],
            ["sf-04", "sf-03", "sf-14"],
            ["sf-40", "sf-41", "sf-42"],
          ],
        },
        {
          playerCount: 4,
          slots: [
            ["sf-00", "sf-01", "sf-10"],
            ["sf-04", "sf-03", "sf-14"],
            ["sf-40", "sf-41", "sf-30"],
            ["sf-44", "sf-43", "sf-34"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "star-fort-crossroads", {
        stretchX: 0.9,
        stretchY: 0.9,
        ox: 0.2,
        oy: 0.2,
        jitter: 0.4,
      }),
      relax: 12,
    },
  );
}

function hudsonNarrows() {
  // 3×8 corridor: west bank | river spine | east bank — supports fair 2p and 4p seats.
  const cols = 3;
  const rows = 8;
  const ids = gridIds("hn", cols, rows);
  const regions = [
    { id: "north-reach", name: "North Reach", bonusReinforcements: 2 },
    { id: "west-bank", name: "West Bank", bonusReinforcements: 3 },
    { id: "east-bank", name: "East Bank", bonusReinforcements: 3 },
    { id: "south-reach", name: "South Reach", bonusReinforcements: 2 },
  ];
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const regionId =
      row <= 1 ? "north-reach" : row >= 6 ? "south-reach" : col === 0 ? "west-bank" : col === 2 ? "east-bank" : "north-reach";
    let landmark = "none";
    if (id === "hn-31") landmark = "star_fort";
    if (id === "hn-41") landmark = "command_arsenal";
    if (id === "hn-32") landmark = "harbor_port";
    const terrain =
      landmark !== "none" ? "plains" : col === 1 ? "marsh" : row >= 6 ? "marsh" : "woods";
    const bank = col === 0 ? "West" : col === 2 ? "East" : "Channel";
    return territory(id, `${bank} ${row + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "hn-31") t.name = "Channel Star Fort";
    if (t.id === "hn-41") t.name = "Channel Arsenal";
    if (t.id === "hn-32") t.name = "East Channel Harbor";
  }
  const edges = gridEdges(ids, cols, rows, (a, b) => {
    const ac = Number(a.slice(-1));
    const bc = Number(b.slice(-1));
    if (Math.abs(ac - bc) === 1 && a.slice(0, 4) === b.slice(0, 4)) {
      const row = Number(a.slice(3, 4));
      return row === 3 || row === 4 ? "river_bridge" : "frozen_river";
    }
    return "land";
  });
  const lands = silhouettes.hudsonLands();
  return finish(
    {
      id: "hudson-narrows",
      name: "Hudson Narrows",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["hn-00", "hn-10", "hn-20", "hn-30", "hn-01"],
            ["hn-72", "hn-62", "hn-52", "hn-42", "hn-71"],
          ],
        },
        {
          playerCount: 4,
          slots: [
            ["hn-00", "hn-10", "hn-20"],
            ["hn-02", "hn-12", "hn-22"],
            ["hn-50", "hn-60", "hn-70"],
            ["hn-52", "hn-62", "hn-72"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "hudson-narrows", {
        stretchX: 0.8,
        stretchY: 0.95,
        ox: 0.2,
        oy: 0.1,
        jitter: 0.36,
      }),
      relax: 12,
    },
  );
}

function chesapeakeBay() {
  const cols = 6;
  const rows = 4;
  const ids = gridIds("cb", cols, rows);
  const regions = [
    { id: "western-shore", name: "Western Shore", bonusReinforcements: 3 },
    { id: "eastern-shore", name: "Eastern Shore", bonusReinforcements: 3 },
    { id: "north-head", name: "North Head", bonusReinforcements: 2 },
    { id: "bay-mouth", name: "Bay Mouth", bonusReinforcements: 2 },
  ];
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const regionId =
      row === 0 ? "north-head" : row === 3 ? "bay-mouth" : col <= 2 ? "western-shore" : "eastern-shore";
    let landmark = "none";
    if (id === "cb-11") landmark = "star_fort";
    if (id === "cb-14") landmark = "command_arsenal";
    if (id === "cb-20") landmark = "harbor_port";
    if (id === "cb-25") landmark = "harbor_port";
    const terrain = row === 3 || col === 0 || col === 5 ? "marsh" : "plains";
    return territory(id, `Bay ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "cb-11") t.name = "West Star Fort";
    if (t.id === "cb-14") t.name = "East Arsenal";
    if (t.id === "cb-20") t.name = "West Harbor";
    if (t.id === "cb-25") t.name = "East Harbor";
  }
  const edges = gridEdges(ids, cols, rows, (a, b) => {
    const ac = Number(a.slice(-1));
    const bc = Number(b.slice(-1));
    if (Math.min(ac, bc) === 2 && Math.max(ac, bc) === 3 && a.slice(0, 4) === b.slice(0, 4)) {
      if (a.startsWith("cb-1") || a.startsWith("cb-2")) return "river_bridge";
      return "frozen_river";
    }
    return "land";
  });
  edges.push(edge("cb-21", "cb-24", "sea_lane"));
  edges.push(edge("cb-22", "cb-23", "sea_lane"));
  edges.push(edge("cb-12", "cb-13", "sea_lane"));
  const lands = silhouettes.chesapeakeLands();
  return finish(
    {
      id: "chesapeake-bay",
      name: "Chesapeake Bay",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["cb-00", "cb-01", "cb-10", "cb-11", "cb-20"],
            ["cb-05", "cb-04", "cb-15", "cb-14", "cb-25"],
          ],
        },
        {
          playerCount: 3,
          slots: [
            ["cb-00", "cb-01", "cb-10", "cb-11"],
            ["cb-05", "cb-04", "cb-15", "cb-14"],
            ["cb-30", "cb-31", "cb-32", "cb-33"],
          ],
        },
        {
          playerCount: 4,
          slots: [
            ["cb-00", "cb-01", "cb-11"],
            ["cb-05", "cb-04", "cb-14"],
            ["cb-30", "cb-20", "cb-31"],
            ["cb-35", "cb-25", "cb-34"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "chesapeake-bay", {
        landFor: (col) => (col < 3 ? 0 : 1),
        gapCol: 3,
        gapWidth: 1.4,
        stretchX: 0.85,
        stretchY: 1.0,
        ox: 0.2,
        oy: 0.15,
        jitter: 0.4,
      }),
      relax: 12,
    },
  );
}

function frozenFrontier() {
  const cols = 8;
  const rows = 4;
  const ids = gridIds("ff", cols, rows);
  const regions = [
    { id: "northwest", name: "Northwest Basin", bonusReinforcements: 2 },
    { id: "northeast", name: "Northeast Basin", bonusReinforcements: 2 },
    { id: "west-march", name: "West March", bonusReinforcements: 3 },
    { id: "east-march", name: "East March", bonusReinforcements: 3 },
    { id: "southwest", name: "Southwest Basin", bonusReinforcements: 2 },
    { id: "southeast", name: "Southeast Basin", bonusReinforcements: 2 },
  ];
  const territories = ids.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    let regionId = "west-march";
    if (row <= 1 && col <= 2) regionId = "northwest";
    else if (row <= 1 && col >= 5) regionId = "northeast";
    else if (row >= 2 && col <= 2) regionId = "southwest";
    else if (row >= 2 && col >= 5) regionId = "southeast";
    else if (col <= 3) regionId = "west-march";
    else regionId = "east-march";
    let landmark = "none";
    // Fort east of the river / arsenal west — offsets 2p west-bank fort rush.
    if (id === "ff-14") landmark = "star_fort";
    if (id === "ff-13") landmark = "command_arsenal";
    if (id === "ff-02") landmark = "harbor_port";
    if (id === "ff-05") landmark = "harbor_port";
    const terrain =
      landmark !== "none" ? "plains" : col === 3 || col === 4 ? "woods" : row === 0 || row === 3 ? "mountain" : "plains";
    return territory(id, `Frontier ${row + 1}-${col + 1}`, regionId, terrain, landmark, col, rows - 1 - row);
  });
  for (const t of territories) {
    if (t.id === "ff-14") t.name = "Central Star Fort";
    if (t.id === "ff-13") t.name = "Central Arsenal";
    if (t.id === "ff-02") t.name = "Northwest Harbor";
    if (t.id === "ff-05") t.name = "Northeast Harbor";
  }
  const edges = gridEdges(ids, cols, rows, (a, b) => {
    const ac = Number(a.slice(-1));
    const bc = Number(b.slice(-1));
    if (Math.min(ac, bc) === 3 && Math.max(ac, bc) === 4 && a.slice(0, 4) === b.slice(0, 4)) {
      if (a.startsWith("ff-1") || a.startsWith("ff-2")) return "river_bridge";
      return "frozen_river";
    }
    return "land";
  });
  edges.push(edge("ff-02", "ff-12", "sea_lane"));
  edges.push(edge("ff-05", "ff-15", "sea_lane"));
  const lands = silhouettes.frontierLands();
  return finish(
    {
      id: "frozen-frontier",
      name: "The Frozen Frontier",
      regions,
      territories,
      edges,
      spawnLayouts: [
        {
          playerCount: 2,
          slots: [
            ["ff-00", "ff-01", "ff-10", "ff-11", "ff-20", "ff-30"],
            ["ff-07", "ff-06", "ff-17", "ff-16", "ff-27", "ff-37"],
          ],
        },
        {
          playerCount: 4,
          // Compact corners off the harbor lip (ff-01/06); north still reaches ff-02/05 next.
          slots: [
            ["ff-00", "ff-10"],
            ["ff-07", "ff-17"],
            ["ff-30", "ff-31"],
            ["ff-37", "ff-36"],
          ],
        },
        {
          playerCount: 6,
          slots: [
            ["ff-00", "ff-10"],
            ["ff-07", "ff-17"],
            ["ff-30", "ff-31"],
            ["ff-37", "ff-36"],
            ["ff-12", "ff-22"],
            ["ff-15", "ff-25"],
          ],
        },
      ],
    },
    {
      lands,
      sites: gridSites(ids, cols, rows, "frozen-frontier", {
        stretchX: 0.95,
        stretchY: 0.9,
        ox: 0.15,
        oy: 0.2,
        jitter: 0.42,
      }),
      relax: 12,
    },
  );
}

const maps = [
  twinRivers(),
  soundArchipelago(),
  appalachianRidge(),
  tidewaterPeninsula(),
  starFortCrossroads(),
  hudsonNarrows(),
  chesapeakeBay(),
  frozenFrontier(),
];

for (const map of maps) write(map);
console.log(`generated ${maps.length} maps`);
