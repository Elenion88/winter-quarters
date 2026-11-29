import { asPlayerId } from "../ids.js";
import type { PlayerId } from "../ids.js";

const square = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Four connected territories covering every border and landmark used by the schemas. */
export const sampleMapInput = {
  id: "twin-rivers-sample",
  name: "Twin Rivers Sample",
  regions: [
    { id: "north", name: "Northern Highlands", bonusReinforcements: 2 },
    { id: "south", name: "The Tidewater", bonusReinforcements: 3 },
  ],
  territories: [
    {
      id: "t1",
      name: "Ridge Fort",
      regionId: "north",
      terrain: "mountain",
      landmark: "star_fort",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t2",
      name: "River Bend",
      regionId: "north",
      terrain: "woods",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t3",
      name: "Arsenal Shore",
      regionId: "south",
      terrain: "plains",
      landmark: "command_arsenal",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "t4",
      name: "Harbor Marsh",
      regionId: "south",
      terrain: "marsh",
      landmark: "harbor_port",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
  ],
  edges: [
    { fromId: "t1", toId: "t2", borderType: "land" },
    { fromId: "t2", toId: "t3", borderType: "river_bridge" },
    { fromId: "t2", toId: "t4", borderType: "frozen_river" },
    { fromId: "t3", toId: "t4", borderType: "sea_lane" },
  ],
  spawnLayouts: [
    { playerCount: 2, slots: [["t1"], ["t3"]] },
  ],
} as const;

/**
 * Larger curated-style board for weather generation: multiple frozen rivers,
 * sea lanes, and a clear outer ring for Long Winter.
 */
export const weatherMapInput = {
  id: "appalachian-ridge-sample",
  name: "Appalachian Ridge Sample",
  regions: [
    { id: "highlands", name: "Northern Highlands", bonusReinforcements: 2 },
    { id: "valley", name: "Central Valley", bonusReinforcements: 3 },
    { id: "coast", name: "The Tidewater", bonusReinforcements: 2 },
  ],
  territories: [
    {
      id: "a1",
      name: "North Spur",
      regionId: "highlands",
      terrain: "mountain",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "a2",
      name: "Ridge Fort",
      regionId: "highlands",
      terrain: "mountain",
      landmark: "star_fort",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "a3",
      name: "East Spur",
      regionId: "highlands",
      terrain: "woods",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "b1",
      name: "West Ford",
      regionId: "valley",
      terrain: "plains",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "b2",
      name: "Arsenal Crossroads",
      regionId: "valley",
      terrain: "plains",
      landmark: "command_arsenal",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "b3",
      name: "East Ford",
      regionId: "valley",
      terrain: "woods",
      landmark: "none",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "c1",
      name: "Harbor West",
      regionId: "coast",
      terrain: "marsh",
      landmark: "harbor_port",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
    {
      id: "c2",
      name: "Harbor East",
      regionId: "coast",
      terrain: "marsh",
      landmark: "harbor_port",
      polygon: square,
      labelAnchor: { x: 0.5, y: 0.5 },
    },
  ],
  edges: [
    { fromId: "a1", toId: "a2", borderType: "land" },
    { fromId: "a2", toId: "a3", borderType: "land" },
    { fromId: "a1", toId: "b1", borderType: "land" },
    { fromId: "a2", toId: "b2", borderType: "land" },
    { fromId: "a3", toId: "b3", borderType: "land" },
    { fromId: "b1", toId: "b2", borderType: "river_bridge" },
    { fromId: "b2", toId: "b3", borderType: "river_bridge" },
    { fromId: "b1", toId: "b3", borderType: "frozen_river" },
    { fromId: "b1", toId: "c1", borderType: "frozen_river" },
    { fromId: "b3", toId: "c2", borderType: "frozen_river" },
    { fromId: "c1", toId: "c2", borderType: "sea_lane" },
    { fromId: "b2", toId: "c1", borderType: "sea_lane" },
    { fromId: "b2", toId: "c2", borderType: "sea_lane" },
  ],
  spawnLayouts: [
    { playerCount: 2, slots: [["a1", "a2"], ["c1", "c2"]] },
  ],
} as const;

export const samplePlayerIds: readonly PlayerId[] = [asPlayerId("p1"), asPlayerId("p2")];

export const allWeatherMutatorsOn = {
  blizzards: true,
  freezingRivers: true,
  shiftingBlockades: true,
  longWinter: true,
} as const;

export function sampleMatchInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mapId: "twin-rivers-sample",
    hazardSeed: 42,
    roundNumber: 3,
    phase: "planning",
    victoryMode: "landmark_dominion",
    mutators: {
      blizzards: true,
      freezingRivers: true,
      shiftingBlockades: true,
      wildernessFog: false,
      longWinter: true,
    },
    players: [
      {
        playerId: "p1",
        faction: "continental_navy",
        isEliminated: false,
        controlledBy: "human",
        underdogCacheGranted: false,
      },
      {
        playerId: "p2",
        faction: "royal_crimson",
        isEliminated: false,
        controlledBy: "bot",
        underdogCacheGranted: false,
      },
    ],
    territories: [
      { territoryId: "t1", ownerId: "p1", troopCount: 5, isEntrenched: false },
      { territoryId: "t2", ownerId: "p1", troopCount: 3, isEntrenched: true },
      { territoryId: "t3", ownerId: "p2", troopCount: 4, isEntrenched: false },
      { territoryId: "t4", ownerId: null, troopCount: 2, isEntrenched: false },
    ],
    activeHazards: [
      { kind: "blizzard", territoryIds: ["t1", "t2"] },
      { kind: "sea_blockade", edges: [{ fromId: "t3", toId: "t4" }] },
    ],
    forecastHazards: [
      { kind: "deep_freeze", edges: [{ fromId: "t2", toId: "t4" }] },
    ],
    winnerId: null,
    ...overrides,
  };
}

export function sampleTurnOrderInput(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    playerId: "p1",
    roundNumber: 3,
    reinforcements: [{ territoryId: "t1", troopCount: 2 }],
    tacticalOrders: [
      { type: "march", fromId: "t2", toId: "t3", troopCount: 2 },
    ],
    mapPings: [{ kind: "watch", territoryId: "t4" }],
    ...overrides,
  };
}

export function sampleDispatchLogInput(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    roundNumber: 3,
    events: [
      { type: "EVENT_ENTRENCH", playerId: "p2", territoryId: "t3" },
      { type: "EVENT_REINFORCE", playerId: "p1", territoryId: "t1", troopCount: 2 },
      {
        type: "EVENT_BORDER_CLASH",
        territoryA: "t2",
        territoryB: "t3",
        sideA: { playerId: "p1", troopsIn: 2, losses: 2, troopsOut: 0 },
        sideB: { playerId: "p2", troopsIn: 3, losses: 2, troopsOut: 1 },
        result: "b_advances",
      },
      {
        type: "EVENT_MARCH_ARRIVE",
        playerId: "p2",
        fromId: "t3",
        toId: "t4",
        troopCount: 1,
        movement: "follow_through",
      },
      {
        type: "EVENT_BATTLE_RESULT",
        territoryId: "t4",
        sides: [
          {
            playerId: null,
            fromTerritoryId: null,
            troopsIn: 2,
            losses: 1,
            troopsOut: 1,
          },
          {
            playerId: "p2",
            fromTerritoryId: "t3",
            troopsIn: 1,
            losses: 1,
            troopsOut: 0,
          },
        ],
        result: "defender_holds",
        ownerId: null,
        garrison: 1,
      },
      {
        type: "EVENT_WEATHER_SHIFT",
        activeHazards: [{ kind: "deep_freeze", edges: [{ fromId: "t2", toId: "t4" }] }],
        forecastHazards: [{ kind: "blizzard", territoryIds: ["t3", "t4"] }],
      },
    ],
    ...overrides,
  };
}
