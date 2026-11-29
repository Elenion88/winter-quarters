import appalachianRidge from "../../maps/appalachian-ridge.json" with { type: "json" };
import chesapeakeBay from "../../maps/chesapeake-bay.json" with { type: "json" };
import frozenFrontier from "../../maps/frozen-frontier.json" with { type: "json" };
import hudsonNarrows from "../../maps/hudson-narrows.json" with { type: "json" };
import soundArchipelago from "../../maps/sound-archipelago.json" with { type: "json" };
import starFortCrossroads from "../../maps/star-fort-crossroads.json" with { type: "json" };
import tidewaterPeninsula from "../../maps/tidewater-peninsula.json" with { type: "json" };
import twinRivers from "../../maps/twin-rivers.json" with { type: "json" };
import type { MapGraph } from "../map-graph.js";
import { parseMapGraph } from "../map-graph.js";

/** Launch pool order from the game design document. */
export const CURATED_MAP_IDS = [
  "twin-rivers",
  "sound-archipelago",
  "appalachian-ridge",
  "tidewater-peninsula",
  "star-fort-crossroads",
  "hudson-narrows",
  "chesapeake-bay",
  "frozen-frontier",
] as const;

export type CuratedMapId = (typeof CURATED_MAP_IDS)[number];

const RAW_CURATED_MAPS: Record<CuratedMapId, unknown> = {
  "twin-rivers": twinRivers,
  "sound-archipelago": soundArchipelago,
  "appalachian-ridge": appalachianRidge,
  "tidewater-peninsula": tidewaterPeninsula,
  "star-fort-crossroads": starFortCrossroads,
  "hudson-narrows": hudsonNarrows,
  "chesapeake-bay": chesapeakeBay,
  "frozen-frontier": frozenFrontier,
};

export function getRawCuratedMap(id: CuratedMapId): unknown {
  return RAW_CURATED_MAPS[id];
}

/** Parse and return a curated map. Throws if the JSON fails schema validation. */
export function loadCuratedMap(id: CuratedMapId): MapGraph {
  const parsed = parseMapGraph(RAW_CURATED_MAPS[id]);
  if (!parsed.ok) {
    throw new Error(`curated map ${id} failed schema: ${JSON.stringify(parsed.issues)}`);
  }
  return parsed.value;
}

export function loadAllCuratedMaps(): readonly MapGraph[] {
  return CURATED_MAP_IDS.map((id) => loadCuratedMap(id));
}
