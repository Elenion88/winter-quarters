/**
 * The maps, as sketches for atlas.mjs. Coordinates are map units (a territory is about
 * one unit across). `site(...)` is one territory; `turned(...)` copies a set of sites to
 * the far side of the board (half a turn about its centre) so both sides are equal.
 */

const site = (id, name, region, x, y, terrain = "plains", landmark = "none", extra = {}) => ({
  id,
  name,
  region,
  x,
  y,
  terrain,
  landmark,
  ...extra,
});

/** Half a turn about (cx, cy). `names` maps each old id to [new id, new name, new region]. */
function turned(sites, cx, cy, names) {
  return sites.map((s) => {
    const [id, name, region] = names[s.id];
    return { ...s, id, name, region, x: 2 * cx - s.x, y: 2 * cy - s.y };
  });
}

const turnPath = (path, cx, cy) => [...path].reverse().map(([x, y, w]) => [2 * cx - x, 2 * cy - y, w]);

// ---------------------------------------------------------------------------------------
// The Crossing: two banks, one river, a fort on the island between them.
// ---------------------------------------------------------------------------------------

const crossingWest = [
  site("w1", "Hemlock Ridge", "northwest", 1.9, 1.8, "mountain"),
  site("w2", "Pine Barrens", "northwest", 3.3, 1.6, "woods"),
  site("w3", "North Ferry", "northwest", 4.8, 1.6, "marsh"),
  site("w4", "Miller's Wood", "northwest", 1.75, 3.0, "woods"),
  site("w5", "Stone Farm", "northwest", 2.9, 2.8, "plains"),
  site("w6", "Powder Mill", "northwest", 3.8, 2.95, "plains", "command_arsenal"),
  site("w7", "Westport", "southwest", 1.8, 4.2, "plains"),
  site("w8", "Long Meadow", "southwest", 3.0, 4.0, "plains"),
  site("w9", "Trent Landing", "narrows", 3.95, 4.25, "marsh"),
  site("w10", "Greystone", "southwest", 2.1, 5.3, "mountain"),
  site("w11", "South Ferry", "southwest", 3.6, 5.3, "woods", "harbor_port"),
];
const crossingEast = turned(crossingWest, 5.2, 3.5, {
  w1: ["e1", "Eagle Crag", "southeast"],
  w2: ["e2", "Cedar Hollow", "southeast"],
  w3: ["e3", "Lower Ferry", "southeast"],
  w4: ["e4", "Tanner's Wood", "southeast"],
  w5: ["e5", "Quaker Fields", "southeast"],
  w6: ["e6", "Iron Foundry", "southeast"],
  w7: ["e7", "Eastport", "northeast"],
  w8: ["e8", "Broad Meadow", "northeast"],
  w9: ["e9", "King's Landing", "narrows"],
  w10: ["e10", "Red Bluff", "northeast"],
  w11: ["e11", "Upper Ferry", "northeast"],
});
const northTrunk = [
  [6.0, 0.1, 0.36],
  [5.9, 1.2, 0.26],
  [5.5, 1.9, 0.24],
  [5.2, 2.4, 0.24],
];
const westChannel = [
  [5.2, 2.4, 0.24],
  [4.5, 2.9, 0.24],
  [4.3, 3.5, 0.24],
  [4.5, 4.1, 0.24],
  [5.2, 4.6, 0.24],
];

const theCrossing = {
  id: "the-crossing",
  name: "The Crossing",
  size: [10.4, 7],
  symmetry: { turns: 2, cx: 5.2, cy: 3.5 },
  coast: 0.13,
  land: [
    { blob: [[2.3, 2.3, 1.45], [4.4, 2.0, 1.2], [6.6, 1.9, 1.1], [8.3, 2.5, 1.15]] },
    { blob: [[2.1, 4.5, 1.15], [3.8, 5.0, 1.1], [6.0, 5.1, 1.2], [8.1, 4.7, 1.45]] },
    { blob: [[1.9, 3.4, 0.9], [8.5, 3.6, 0.9]] },
    { blob: [[3.0, 3.5, 1.6], [7.4, 3.5, 1.6]] },
  ],
  cut: [{ blob: [[0.5, 3.75, 0.62], [1.05, 3.7, 0.3]] }, { blob: [[9.9, 3.25, 0.62], [9.35, 3.3, 0.3]] }],
  rivers: [
    { path: [...northTrunk, ...westChannel.slice(1), ...turnPath(northTrunk, 5.2, 3.5).slice(1)] },
    { path: [...northTrunk, ...turnPath(westChannel, 5.2, 3.5).slice(1), ...turnPath(northTrunk, 5.2, 3.5).slice(1)] },
  ],
  regions: [
    ["northwest", "Hemlock Country", 3],
    ["southwest", "Westport Shore", 2],
    ["narrows", "The Narrows", 2],
    ["northeast", "Eastport Shore", 2],
    ["southeast", "Cedar Country", 3],
  ],
  sites: [...crossingWest, site("isle", "Fort Resolute", "narrows", 5.2, 3.5, "woods", "star_fort"), ...crossingEast],
  bridges: [
    ["w3", "e11"],
    ["w11", "e3"],
    ["w9", "isle"],
    ["e9", "isle"],
  ],
  spawns: {
    2: [
      ["w1", "w2", "w4", "w5", "w7"],
      ["e1", "e2", "e4", "e5", "e7"],
    ],
    3: [
      ["w1", "w2", "w4", "w5"],
      ["w9", "e3", "e2", "e1"],
      ["e10", "e7", "e8", "e9"],
    ],
    4: [
      ["w2", "w1", "w3"],
      ["w7", "w10", "w8"],
      ["e2", "e1", "e3"],
      ["e7", "e10", "e8"],
    ],
  },
};



// ---------------------------------------------------------------------------------------
// Helpers for round maps
// ---------------------------------------------------------------------------------------

/** A point `r` out from (cx, cy), `deg` clockwise from north. */
const polar = (cx, cy, r, deg) => [cx + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)];

/** Turn a point `deg` clockwise about (cx, cy). */
function spin([x, y, ...rest], cx, cy, deg) {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a), ...rest];
}

const mirrorX = (sites, cx, names) =>
  sites.map((s) => {
    const [id, name, region] = names[s.id];
    return { ...s, id, name, region, x: 2 * cx - s.x };
  });

/** Slide a whole sketch across its sheet. */
function shifted(spec, dx, dy) {
  const move = ([x, y, ...rest]) => [x + dx, y + dy, ...rest];
  const shape = (s) => (s.blob ? { ...s, blob: s.blob.map(move) } : { ...s, poly: s.poly.map(move) });
  return {
    ...spec,
    land: spec.land.map(shape),
    cut: (spec.cut ?? []).map(shape),
    islands: (spec.islands ?? []).map(shape),
    rivers: (spec.rivers ?? []).map((river) => ({ ...river, path: river.path.map(move) })),
    sites: spec.sites.map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })),
  };
}

// ---------------------------------------------------------------------------------------
// Horseshoe Bay: a long way round by land, a short risky way across by sea.
// ---------------------------------------------------------------------------------------

const HB = { cx: 6.2, cy: 5.3, r: 3.5 };
const hb = (id, name, region, r, deg, terrain, landmark) => {
  const [x, y] = polar(HB.cx, HB.cy, r, deg);
  return site(id, name, region, x, y, terrain, landmark);
};
const horseshoeWest = [
  hb("tw", "Hook Point", "westpoint", 3.5, -109, "marsh"),
  hb("ow1", "Saltgrass", "westpoint", 4.1, -92, "marsh"),
  hb("ow2", "Whaler's Rest", "westpoint", 4.1, -75, "woods"),
  hb("ow3", "Juniper Hill", "westshoulder", 4.1, -58, "woods"),
  hb("ow4", "Tollgate", "westshoulder", 4.1, -42, "plains"),
  hb("iw1", "Oyster Flats", "westpoint", 2.9, -88, "plains"),
  hb("iw2", "Cooper's Yard", "westpoint", 2.9, -64, "plains"),
  hb("iw3", "Gunwharf", "westshoulder", 2.9, -42, "plains", "command_arsenal"),
  hb("oc1", "Beacon Heights", "crown", 4.1, -20, "mountain"),
  hb("ic1", "Chandlery", "crown", 2.9, -14, "plains"),
];
const horseshoeEast = mirrorX(horseshoeWest, HB.cx, {
  tw: ["te", "Gallows Point", "eastpoint"],
  ow1: ["oe1", "Driftwood", "eastpoint"],
  ow2: ["oe2", "Sailmaker's Row", "eastpoint"],
  ow3: ["oe3", "Hawthorn Hill", "eastshoulder"],
  ow4: ["oe4", "Turnpike", "eastshoulder"],
  iw1: ["ie1", "Mussel Banks", "eastpoint"],
  iw2: ["ie2", "Shipwright's", "eastpoint"],
  iw3: ["ie3", "Shot Tower", "eastshoulder"],
  oc1: ["oc3", "Ravens' Roost", "crown"],
  ic1: ["ic2", "Ropewalk", "crown"],
});
const horseshoeArc = [];
for (let deg = -114; deg <= 114; deg += 6) {
  const taper = Math.abs(deg) > 96 ? 1.0 : 1.22;
  horseshoeArc.push([...polar(HB.cx, HB.cy, HB.r, deg), taper]);
}

const horseshoeBay = {
  id: "horseshoe-bay",
  name: "Horseshoe Bay",
  size: [12.4, 8.8],
  symmetry: { mirror: HB.cx },
  coast: 0.12,
  land: [{ blob: horseshoeArc }, { blob: [[6.2, 5.55, 0.82]] }],
  rivers: [
    { path: [[...polar(HB.cx, HB.cy, 1.8, -31), 0.34], [...polar(HB.cx, HB.cy, 3.4, -33), 0.26], [...polar(HB.cx, HB.cy, 5.3, -30), 0.36]] },
    { path: [[...polar(HB.cx, HB.cy, 1.8, 31), 0.34], [...polar(HB.cx, HB.cy, 3.4, 33), 0.26], [...polar(HB.cx, HB.cy, 5.3, 30), 0.36]] },
  ],
  regions: [
    ["westpoint", "Hook Point", 3],
    ["westshoulder", "West Shoulder", 2],
    ["crown", "The Crown", 4],
    ["eastshoulder", "East Shoulder", 2],
    ["eastpoint", "Gallows Point", 3],
  ],
  sites: [
    ...horseshoeWest,
    hb("oc2", "Fort Crown", "crown", 4.1, 0, "mountain", "star_fort"),
    site("isle", "Gull Island", "crown", 6.2, 5.55, "marsh", "harbor_port"),
    ...horseshoeEast,
  ],
  bridges: [
    ["ow4", "oc1"],
    ["oe4", "oc3"],
  ],
  lanes: [
    ["isle", "tw"],
    ["isle", "te"],
    ["isle", "ic1"],
    ["isle", "ic2"],
  ],
  spawns: {
    2: [
      ["tw", "ow1", "iw1", "ow2", "iw2"],
      ["te", "oe1", "ie1", "oe2", "ie2"],
    ],
    3: [
      ["ow1", "iw1", "ow2", "tw"],
      ["oc1", "ic1", "ow4", "ic2"],
      ["oe1", "ie1", "oe2", "te"],
    ],
    4: [
      ["tw", "iw1", "ow1"],
      ["ow3", "ow4", "oc1"],
      ["oe2", "ie1", "ie2"],
      ["oc3", "ic2", "oe4"],
    ],
  },
};

// ---------------------------------------------------------------------------------------
// Three Sisters: three islands, the batteries between them, and the rock in the middle.
// ---------------------------------------------------------------------------------------

const TS = { cx: 5.8, cy: 5.8, r: 3.5 };
/** Local sister coordinates: `out` away from the middle, `side` clockwise around it. */
const sister = (deg, out, side) => spin([TS.cx + side, TS.cy - TS.r - out], TS.cx, TS.cy, deg);
const sisterSites = (deg, prefix, region, names) => {
  const plan = [
    [-1.05, 0, "marsh", "harbor_port"],
    [-0.3, -1.0, "marsh", "none"],
    [-0.3, 1.0, "plains", "none"],
    [0.1, 0, "plains", "none"],
    [1.0, -1.0, "woods", "none"],
    [1.3, 0, "mountain", "none"],
    [1.0, 1.0, "woods", "none"],
  ];
  return plan.map(([out, side, terrain, landmark], i) => {
    const [x, y] = sister(deg, out, side);
    return site(`${prefix}${i + 1}`, names[i], region, x, y, terrain, landmark);
  });
};
const sisterLand = (deg) => [
  { blob: [[...sister(deg, 0, 0), 1.5]] },
  { blob: [[...sister(deg, 0.8, -0.95), 1.0]] },
  { blob: [[...sister(deg, 0.8, 0.95), 1.0]] },
  { blob: [[...sister(deg, -0.65, 0), 1.0]] },
];

const threeSisters = {
  id: "three-sisters",
  name: "Three Sisters",
  size: [11.6, 10.2],
  symmetry: { turns: 3, cx: TS.cx, cy: TS.cy, flip: true },
  coast: 0.14,
  land: [
    ...sisterLand(0),
    ...sisterLand(120),
    ...sisterLand(240),
    { blob: [[TS.cx, TS.cy, 1.0]] },
    { blob: [[...polar(TS.cx, TS.cy, 3.3, 60), 0.78]] },
    { blob: [[...polar(TS.cx, TS.cy, 3.3, 180), 0.78]] },
    { blob: [[...polar(TS.cx, TS.cy, 3.3, 300), 0.78]] },
  ],
  regions: [
    ["prudence", "Prudence", 3],
    ["patience", "Patience", 3],
    ["hope", "Hope", 3],
    ["shoals", "The Shoals", 4],
  ],
  sites: [
    ...sisterSites(0, "pr", "prudence", ["Prudence Harbor", "West Landing", "East Landing", "Meeting House", "Sheep Pasture", "North Light", "Old Orchard"]),
    ...sisterSites(120, "pa", "patience", ["Patience Harbor", "Clam Cove", "Kelp Landing", "Chapel Green", "Fox Hollow", "Windmill Hill", "Stone Wall"]),
    ...sisterSites(240, "ho", "hope", ["Hope Harbor", "Tar Bay", "Anchor Reach", "Common Field", "Deer Run", "Signal Hill", "The Quarry"]),
    site("rock", "Admiralty Rock", "shoals", TS.cx, TS.cy, "mountain", "command_arsenal"),
    site("bat1", "Dyer Battery", "shoals", ...polar(TS.cx, TS.cy, 3.3, 60), "plains", "star_fort"),
    site("bat2", "Gould Battery", "shoals", ...polar(TS.cx, TS.cy, 3.3, 180), "plains", "star_fort"),
    site("bat3", "Rose Battery", "shoals", ...polar(TS.cx, TS.cy, 3.3, 300), "plains", "star_fort"),
  ],
  lanes: [
    ["rock", "pr1"],
    ["rock", "pa1"],
    ["rock", "ho1"],
    ["pr3", "bat1"],
    ["bat1", "pa2"],
    ["pa3", "bat2"],
    ["bat2", "ho2"],
    ["ho3", "bat3"],
    ["bat3", "pr2"],
  ],
  spawns: {
    2: [
      ["pa4", "pa5", "pa6", "pa7"],
      ["ho4", "ho5", "ho6", "ho7"],
    ],
    3: [
      ["pr4", "pr5", "pr6", "pr7"],
      ["pa4", "pa5", "pa6", "pa7"],
      ["ho4", "ho5", "ho6", "ho7"],
    ],
  },
};

// ---------------------------------------------------------------------------------------
// Great Lake: a ring of country around an inland sea, cut in three by its rivers.
// ---------------------------------------------------------------------------------------

const GL = { cx: 5.2, cy: 5.2 };
const lakeNames = {
  outer: [
    ["Birch Landing", "Moose Run", "Fort Trapper", "Cedar Swamp", "Blackwater", "Otter Ford"],
    ["Portage", "Granite Notch", "Fort Wolf", "Tamarack", "Loon Cove", "Beaver Dam"],
    ["Sawmill", "High Pines", "Fort Eagle", "Burnt Hill", "Fiddlehead", "Kettle Pond"],
  ],
  inner: [
    ["Sedge Bank", "Lakehead", "Reed Bank"],
    ["Willow Bank", "Midwater", "Heron Marsh"],
    ["Alder Bank", "Southshore", "Pike Shallows"],
  ],
};
const lakeRegions = ["north", "east", "west"];
const lakeSites = [];
for (let third = 0; third < 3; third += 1) {
  const terrains = ["plains", "woods", "mountain", "woods", "marsh"];
  for (let k = 0; k < 5; k += 1) {
    const [x, y] = polar(GL.cx, GL.cy, 3.6, third * 120 + 12 + k * 24);
    lakeSites.push(
      site(`o${third * 5 + k + 1}`, lakeNames.outer[third][k], lakeRegions[third], x, y, terrains[k], k === 2 ? "star_fort" : "none"),
    );
  }
  for (let k = 0; k < 3; k += 1) {
    const [x, y] = polar(GL.cx, GL.cy, 2.35, third * 120 + 20 + k * 40);
    lakeSites.push(
      site(
        `i${third * 3 + k + 1}`,
        lakeNames.inner[third][k],
        "lakeshore",
        x,
        y,
        k === 1 ? "plains" : "marsh",
        k === 1 ? "harbor_port" : "none",
      ),
    );
  }
}
const lakeRiver = (deg) => ({
  path: [
    [...polar(GL.cx, GL.cy, 1.25, deg), 0.3],
    [...polar(GL.cx, GL.cy, 2.4, deg + 2), 0.24],
    [...polar(GL.cx, GL.cy, 3.6, deg - 2), 0.26],
    [...polar(GL.cx, GL.cy, 5.0, deg), 0.4],
  ],
});

const greatLake = {
  id: "great-lake",
  name: "Great Lake",
  size: [10.4, 10.4],
  symmetry: { turns: 3, cx: GL.cx, cy: GL.cy, flip: true },
  coast: 0.13,
  land: [{ blob: [[GL.cx, GL.cy, 4.35]] }],
  cut: [{ blob: [[GL.cx, GL.cy, 1.72]] }],
  // The fort's island is added back after the lake is cut.
  islands: [{ blob: [[GL.cx, GL.cy, 0.74]] }],
  rivers: [lakeRiver(0), lakeRiver(120), lakeRiver(240)],
  regions: [
    ["north", "Birch Country", 3],
    ["east", "Granite Country", 3],
    ["west", "Pine Country", 3],
    ["lakeshore", "The Lakeshore", 4],
  ],
  sites: [...lakeSites, site("fort", "Admiralty Isle", "lakeshore", GL.cx, GL.cy, "woods", "command_arsenal")],
  bridges: [
    ["o5", "o6"],
    ["o10", "o11"],
    ["o15", "o1"],
  ],
  lanes: [
    ["fort", "i2"],
    ["fort", "i5"],
    ["fort", "i8"],
  ],
  spawns: {
    2: [
      ["o2", "o3", "o4", "i2"],
      ["o7", "o8", "o9", "i5"],
    ],
    3: [
      ["o2", "o3", "o4", "i2"],
      ["o7", "o8", "o9", "i5"],
      ["o12", "o13", "o14", "i8"],
    ],
    6: [
      ["o1", "o2"],
      ["o4", "i3"],
      ["o6", "o7"],
      ["o9", "i6"],
      ["o11", "o12"],
      ["o14", "i9"],
    ],
  },
};

// ---------------------------------------------------------------------------------------
// Iron Pass: two countries joined by one mountain road, with an island off either coast.
// ---------------------------------------------------------------------------------------

const passWest = [
  site("wa", "Fox Covert", "westfar", 2.2, 1.9, "woods"),
  site("wb", "Abbot's Bridge", "westnear", 4.35, 2.1, "plains"),
  site("wc", "Windward", "westfar", 1.25, 3.0, "plains"),
  site("wd", "Ashgrove", "westfar", 2.35, 3.1, "woods"),
  site("we", "Coldbrook", "westnear", 4.05, 3.15, "plains"),
  site("wf", "Mere Side", "westfar", 1.55, 4.25, "marsh"),
  site("wg", "Ironmonger's", "westnear", 4.35, 4.1, "mountain"),
  site("wh", "Southdown", "westfar", 1.55, 5.35, "plains"),
  site("wi", "Tarn Foot", "westnear", 3.3, 5.25, "marsh"),
  site("wj", "Cutter's Quay", "westnear", 4.55, 5.25, "plains"),
];
const passEast = mirrorX(passWest, 6, {
  wa: ["ea", "Hare Warren", "eastfar"],
  wb: ["eb", "Friar's Bridge", "eastnear"],
  wc: ["ec", "Leeward", "eastfar"],
  wd: ["ed", "Elmgrove", "eastfar"],
  we: ["ee", "Stillbrook", "eastnear"],
  wf: ["ef", "Lake Side", "eastfar"],
  wg: ["eg", "Coalheaver's", "eastnear"],
  wh: ["eh", "Northdown", "eastfar"],
  wi: ["ei", "Fell Foot", "eastnear"],
  wj: ["ej", "Lugger's Quay", "eastnear"],
});
const passRiver = (flip) => {
  const x = (v) => (flip ? 12 - v : v);
  return {
    path: [
      [x(4.0), 0.2, 0.4],
      [x(3.55), 1.5, 0.26],
      [x(3.3), 2.4, 0.24],
      [x(2.95), 3.3, 0.24],
      [x(2.9), 4.4, 0.24],
      [x(2.45), 5.2, 0.26],
      [x(2.3), 7.2, 0.44],
    ],
  };
};

const ironPass = shifted({
  id: "iron-pass",
  name: "Iron Pass",
  size: [12, 8.4],
  symmetry: { mirror: 6 },
  coast: 0.13,
  land: [
    { blob: [[2.95, 3.65, 2.3]] },
    { blob: [[2.0, 2.1, 1.2], [4.05, 2.25, 0.95]] },
    { blob: [[1.8, 5.2, 1.0], [4.3, 5.1, 0.95]] },
    { blob: [[9.05, 3.65, 2.3]] },
    { blob: [[10.0, 2.1, 1.2], [7.95, 2.25, 0.95]] },
    { blob: [[10.2, 5.2, 1.0], [7.7, 5.1, 0.95]] },
    { blob: [[4.9, 3.75, 0.6], [7.1, 3.75, 0.6]] },
    { blob: [[5.85, 0.7, 0.5], [6.2, 0.85, 0.62]] },
    { blob: [[6.1, 6.75, 0.55], [5.75, 6.6, 0.62]] },
  ],
  cut: [{ blob: [[2.95, 3.95, 0.52]] }, { blob: [[9.05, 3.95, 0.52]] }],
  rivers: [passRiver(false), passRiver(true)],
  regions: [
    ["westfar", "Westmarch", 3],
    ["westnear", "Western Reach", 3],
    ["heights", "The Heights", 2],
    ["eastnear", "Eastern Reach", 3],
    ["eastfar", "Eastmarch", 3],
  ],
  sites: [
    ...passWest,
    site("pass", "Iron Pass", "heights", 6, 3.75, "mountain", "star_fort"),
    site("north", "Wolf Rock", "heights", 6.05, 0.8, "woods", "command_arsenal"),
    site("south", "Smuggler's Cay", "heights", 5.9, 6.65, "marsh", "harbor_port"),
    ...passEast,
  ],
  bridges: [
    ["wa", "wb"],
    ["ea", "eb"],
  ],
  lanes: [
    ["north", "wb"],
    ["north", "eb"],
    ["south", "wj"],
    ["south", "ej"],
  ],
  spawns: {
    2: [
      ["wa", "wc", "wd", "wf", "wh"],
      ["ea", "ec", "ed", "ef", "eh"],
    ],
    3: [
      ["wa", "wb", "wc", "wd"],
      ["wj", "wg", "wi", "wh"],
      ["ea", "eb", "ec", "ed"],
    ],
    4: [
      ["wa", "wb", "wc", "wd"],
      ["wg", "wi", "wj", "wh"],
      ["ea", "eb", "ec", "ed"],
      ["ej", "eg", "ei", "eh"],
    ],
  },
}, 0, 0.5);

// ---------------------------------------------------------------------------------------
// Four Winds: four capes round one fort, with a key between each pair of neighbours.
// ---------------------------------------------------------------------------------------

const FW = { cx: 5.75, cy: 5.75 };
/** Local cape coordinates: `out` from the middle of the board, `side` clockwise. */
const wind = (deg, out, side) => spin([FW.cx + side, FW.cy - out], FW.cx, FW.cy, deg);
const capes = [
  [0, "n", "north", ["Frostgate", "Snowfield", "Icefall", "North Cape"], "North Road"],
  [90, "e", "east", ["Dawngate", "Sunrise Fields", "Morning Wood", "East Cape"], "East Road"],
  [180, "s", "south", ["Hearthgate", "Summer Fields", "Honey Wood", "South Cape"], "South Road"],
  [270, "w", "west", ["Duskgate", "Evening Fields", "Twilight Wood", "West Cape"], "West Road"],
];
const windSites = [];
const windLand = [{ blob: [[FW.cx, FW.cy, 1.05]] }];
const windRivers = [];
for (const [deg, p, region, names, road] of capes) {
  const plan = [
    [3.2, 0, "plains"],
    [3.9, -0.9, "woods"],
    [3.9, 0.9, "woods"],
    [4.65, 0, "mountain"],
  ];
  plan.forEach(([out, side, terrain], i) => {
    const [x, y] = wind(deg, out, side);
    windSites.push(site(`${p}${i + 1}`, names[i], region, x, y, terrain));
  });
  const [gx, gy] = wind(deg, 1.75, 0);
  windSites.push(site(`${p}r`, road, "crossroads", gx, gy, "marsh"));
  windLand.push({ blob: [[...wind(deg, 3.75, 0), 1.5]] });
  windLand.push({ blob: [[...wind(deg, 0.8, 0), 0.75], [...wind(deg, 2.7, 0), 0.75]] });
  windRivers.push({
    path: [
      [...wind(deg, 2.3, -1.5), 0.34],
      [...wind(deg, 2.55, -0.5), 0.24],
      [...wind(deg, 2.55, 0.5), 0.24],
      [...wind(deg, 2.3, 1.5), 0.34],
    ],
  });
}
const keys = [
  [45, "k1", "Tern Key", "harbor_port"],
  [135, "k2", "Powder Key", "command_arsenal"],
  [225, "k3", "Seal Key", "harbor_port"],
  [315, "k4", "Cannon Key", "command_arsenal"],
];
for (const [deg, id, name, landmark] of keys) {
  const [x, y] = polar(FW.cx, FW.cy, 4.55, deg);
  windSites.push(site(id, name, "keys", x, y, landmark === "harbor_port" ? "marsh" : "plains", landmark));
  windLand.push({ blob: [[x, y, 0.74]] });
}

const fourWinds = {
  id: "four-winds",
  name: "Four Winds",
  size: [11.5, 11.5],
  symmetry: { turns: 4, cx: FW.cx, cy: FW.cy, flip: true },
  coast: 0.13,
  land: windLand,
  rivers: windRivers,
  regions: [
    ["north", "North Cape", 2],
    ["east", "East Cape", 2],
    ["south", "South Cape", 2],
    ["west", "West Cape", 2],
    ["crossroads", "The Crossroads", 4],
    ["keys", "The Keys", 3],
  ],
  sites: [...windSites, site("fort", "Fort Compass", "crossroads", FW.cx, FW.cy, "plains", "star_fort")],
  bridges: [
    ["n1", "nr"],
    ["e1", "er"],
    ["s1", "sr"],
    ["w1", "wr"],
  ],
  lanes: [
    ["n3", "k1"],
    ["k1", "e2"],
    ["e3", "k2"],
    ["k2", "s2"],
    ["s3", "k3"],
    ["k3", "w2"],
    ["w3", "k4"],
    ["k4", "n2"],
  ],
  spawns: {
    2: [
      ["n1", "n2", "n3", "n4"],
      ["s1", "s2", "s3", "s4"],
    ],
    3: [
      ["n1", "n2", "n3", "n4"],
      ["e3", "e1", "e4", "e2"],
      ["w2", "w1", "w4", "w3"],
    ],
    4: [
      ["n1", "n2", "n3", "n4"],
      ["e1", "e2", "e3", "e4"],
      ["s1", "s2", "s3", "s4"],
      ["w1", "w2", "w3", "w4"],
    ],
  },
};

export const ATLAS = [theCrossing, horseshoeBay, threeSisters, ironPass, fourWinds, greatLake];
