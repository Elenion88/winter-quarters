import { describe, expect, it } from "vitest";
import { parseMapGraph } from "../map-graph.js";
import { expectOk } from "../testing/parse.js";
import {
  CURATED_MAP_IDS,
  getRawCuratedMap,
  loadAllCuratedMaps,
  loadCuratedMap,
} from "./catalog.js";
import { validateCuratedMap } from "./validate-curated.js";

function pointInPolygon(
  point: { readonly x: number; readonly y: number },
  polygon: readonly { readonly x: number; readonly y: number }[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const hit =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + Number.EPSILON) + a.x;
    if (hit) inside = !inside;
  }
  return inside;
}

describe("curated launch maps", () => {
  it("ships exactly the eight hand-balanced layouts", () => {
    expect([...CURATED_MAP_IDS]).toEqual([
      "twin-rivers",
      "sound-archipelago",
      "appalachian-ridge",
      "tidewater-peninsula",
      "star-fort-crossroads",
      "hudson-narrows",
      "chesapeake-bay",
      "frozen-frontier",
    ]);
    expect(loadAllCuratedMaps()).toHaveLength(8);
  });

  it.each([...CURATED_MAP_IDS])("%s parses, connects, and has balanced spawns", (mapId) => {
    const parsed = parseMapGraph(getRawCuratedMap(mapId));
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    const map = expectOk(parsed);
    expect(map.id).toBe(mapId);

    const issues = validateCuratedMap(map);
    expect(issues, JSON.stringify(issues, null, 2)).toEqual([]);

    expect(new Set(map.territories.map((territory) => territory.id)).size).toBe(
      map.territories.length,
    );
    expect(map.edges.length).toBeGreaterThan(map.territories.length - 1);

    for (const territory of map.territories) {
      expect(
        pointInPolygon(territory.labelAnchor, territory.polygon),
        `${territory.id} labelAnchor outside polygon`,
      ).toBe(true);
    }
  });

  it("keeps Frozen Frontier at 32 territories for 6-player chaos", () => {
    const map = loadCuratedMap("frozen-frontier");
    expect(map.territories).toHaveLength(32);
    expect(map.spawnLayouts.some((layout) => layout.playerCount === 6)).toBe(true);
  });

  it("keeps Hudson Narrows as a 24-tile corridor with 2p and 4p spawns", () => {
    const map = loadCuratedMap("hudson-narrows");
    expect(map.territories).toHaveLength(24);
    expect(map.spawnLayouts.some((layout) => layout.playerCount === 2)).toBe(true);
    expect(map.spawnLayouts.some((layout) => layout.playerCount === 4)).toBe(true);
  });

  it("puts four landmarks on Star-Fort Crossroads", () => {
    const map = loadCuratedMap("star-fort-crossroads");
    const landmarks = map.territories.filter((territory) => territory.landmark !== "none");
    expect(landmarks).toHaveLength(4);
  });
});
