import { asPlayerId, asTerritoryId } from "../ids.js";
import type { PlayerId, TerritoryId } from "../ids.js";
import { parseMapGraph } from "../map-graph.js";
import type { MapGraph } from "../map-graph.js";
import type { MatchState, Mutators } from "../match-state.js";
import { reinforcementIncome } from "../reinforcements.js";
import type { TurnOrderPayload } from "../turn-order.js";
import { expectOk } from "./parse.js";

const square = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Compact board: t1-t2-t3-t4 with land, bridge, frozen river, and sea lane. */
export const resolutionMapInput = {
  id: "resolution-grid",
  name: "Resolution Grid",
  regions: [
    { id: "west", name: "West", bonusReinforcements: 2 },
    { id: "east", name: "East", bonusReinforcements: 2 },
  ],
  territories: [
    {
      id: "t1",
      name: "West Camp",
      regionId: "west",
      terrain: "plains",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t2",
      name: "West Woods",
      regionId: "west",
      terrain: "woods",
      landmark: "star_fort",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t3",
      name: "East Arsenal",
      regionId: "east",
      terrain: "plains",
      landmark: "command_arsenal",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t4",
      name: "East Harbor",
      regionId: "east",
      terrain: "marsh",
      landmark: "harbor_port",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t5",
      name: "East Rear",
      regionId: "east",
      terrain: "plains",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
  ],
  edges: [
    { fromId: "t1", toId: "t2", borderType: "land" },
    { fromId: "t2", toId: "t3", borderType: "river_bridge" },
    { fromId: "t2", toId: "t4", borderType: "frozen_river" },
    { fromId: "t3", toId: "t4", borderType: "sea_lane" },
    { fromId: "t1", toId: "t4", borderType: "land" },
    { fromId: "t3", toId: "t5", borderType: "land" },
  ],
  spawnLayouts: [{ playerCount: 2, slots: [["t1"], ["t3"]] }],
} as const;

export const P1 = asPlayerId("p1");
export const P2 = asPlayerId("p2");

export const defaultMutators: Mutators = {
  blizzards: true,
  freezingRivers: true,
  shiftingBlockades: true,
  wildernessFog: false,
  longWinter: true,
};

export function loadResolutionMap(): MapGraph {
  return expectOk(parseMapGraph(resolutionMapInput));
}

export function baseState(
  map: MapGraph,
  overrides: Partial<MatchState> & {
    readonly territories?: MatchState["territories"];
    readonly activeHazards?: MatchState["activeHazards"];
  } = {},
): MatchState {
  return {
    mapId: map.id,
    hazardSeed: 1,
    roundNumber: 1,
    phase: "planning",
    victoryMode: "total_elimination",
    mutators: defaultMutators,
    players: [
      {
        playerId: P1,
        faction: "continental_navy",
        isEliminated: false,
        controlledBy: "human",
        underdogCacheGranted: false,
      },
      {
        playerId: P2,
        faction: "royal_crimson",
        isEliminated: false,
        controlledBy: "human",
        underdogCacheGranted: false,
      },
    ],
    territories: [
      { territoryId: asTerritoryId("t1"), ownerId: P1, troopCount: 5, isEntrenched: false },
      { territoryId: asTerritoryId("t2"), ownerId: P1, troopCount: 4, isEntrenched: false },
      { territoryId: asTerritoryId("t3"), ownerId: P2, troopCount: 5, isEntrenched: false },
      { territoryId: asTerritoryId("t4"), ownerId: P2, troopCount: 3, isEntrenched: false },
      { territoryId: asTerritoryId("t5"), ownerId: P2, troopCount: 3, isEntrenched: false },
    ],
    activeHazards: [],
    forecastHazards: [],
    winnerId: null,
    ...overrides,
  };
}

export function emptyOrders(
  state: MatchState,
  map: MapGraph,
  playerId: PlayerId,
  extras: Partial<TurnOrderPayload> = {},
): TurnOrderPayload {
  const income = reinforcementIncome(state, map, playerId);
  const owned = state.territories
    .filter((territory) => territory.ownerId === playerId)
    .map((territory) => territory.territoryId as TerritoryId);
  const target = owned[0]!;
  return {
    playerId,
    roundNumber: state.roundNumber,
    reinforcements: income > 0 ? [{ territoryId: target, troopCount: income }] : [],
    tacticalOrders: [],
    mapPings: [],
    ...extras,
  };
}
