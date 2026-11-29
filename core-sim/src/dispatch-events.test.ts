import { describe, expect, it } from "vitest";
import { parseDispatchLog } from "./dispatch-events.js";
import { parseMapGraph } from "./map-graph.js";
import {
  sampleDispatchLogInput,
  sampleMapInput,
  samplePlayerIds,
} from "./testing/fixtures.js";
import { expectIssue, expectOk } from "./testing/parse.js";

describe("parseDispatchLog", () => {
  const map = expectOk(parseMapGraph(sampleMapInput));
  const context = { map, playerIds: samplePlayerIds };

  it("accepts a resolution-ordered dispatch log", () => {
    const log = expectOk(parseDispatchLog(sampleDispatchLogInput(), context));
    expect(log.events.map((event) => event.type)).toEqual([
      "EVENT_ENTRENCH",
      "EVENT_REINFORCE",
      "EVENT_BORDER_CLASH",
      "EVENT_MARCH_ARRIVE",
      "EVENT_BATTLE_RESULT",
      "EVENT_WEATHER_SHIFT",
    ]);
  });

  it("rejects events that skip backward in resolution order", () => {
    const input = sampleDispatchLogInput({
      events: [
        { type: "EVENT_REINFORCE", playerId: "p1", territoryId: "t1", troopCount: 2 },
        { type: "EVENT_ENTRENCH", playerId: "p2", territoryId: "t3" },
      ],
    });
    expectIssue(
      parseDispatchLog(input, context),
      "$.events[1]",
      "follow resolution order",
    );
  });

  it("rejects a border clash with inconsistent survivors", () => {
    const input = sampleDispatchLogInput({
      events: [
        {
          type: "EVENT_BORDER_CLASH",
          territoryA: "t2",
          territoryB: "t3",
          sideA: { playerId: "p1", troopsIn: 2, losses: 1, troopsOut: 1 },
          sideB: { playerId: "p2", troopsIn: 2, losses: 1, troopsOut: 1 },
          result: "mutual_annihilation",
        },
      ],
    });
    expectIssue(
      parseDispatchLog(input, context),
      "$.events[0].result",
      "wipes both marching stacks",
    );
  });

  it("rejects a capture whose owner is not a surviving attacker", () => {
    const input = sampleDispatchLogInput({
      events: [
        {
          type: "EVENT_BATTLE_RESULT",
          territoryId: "t4",
          sides: [
            {
              playerId: null,
              fromTerritoryId: null,
              troopsIn: 2,
              losses: 2,
              troopsOut: 0,
            },
            {
              playerId: "p1",
              fromTerritoryId: "t2",
              troopsIn: 3,
              losses: 1,
              troopsOut: 2,
            },
          ],
          result: "capture",
          ownerId: "p2",
          garrison: 2,
        },
      ],
    });
    expectIssue(
      parseDispatchLog(input, context),
      "$.events[0].ownerId",
      "surviving attacker",
    );
  });

  it("rejects a bounce that leaves more than one garrison", () => {
    const input = sampleDispatchLogInput({
      events: [
        {
          type: "EVENT_BATTLE_RESULT",
          territoryId: "t4",
          sides: [
            {
              playerId: null,
              fromTerritoryId: null,
              troopsIn: 2,
              losses: 2,
              troopsOut: 0,
            },
            {
              playerId: "p1",
              fromTerritoryId: "t2",
              troopsIn: 2,
              losses: 1,
              troopsOut: 1,
            },
            {
              playerId: "p2",
              fromTerritoryId: "t3",
              troopsIn: 2,
              losses: 1,
              troopsOut: 1,
            },
          ],
          result: "bounce",
          ownerId: null,
          garrison: 2,
        },
      ],
    });
    expectIssue(parseDispatchLog(input, context), "$.events[0].garrison", "leaves 1 garrison");
  });

  it("rejects two weather shifts", () => {
    const input = sampleDispatchLogInput({
      events: [
        {
          type: "EVENT_WEATHER_SHIFT",
          activeHazards: [],
          forecastHazards: [],
        },
        {
          type: "EVENT_WEATHER_SHIFT",
          activeHazards: [],
          forecastHazards: [],
        },
      ],
    });
    expectIssue(parseDispatchLog(input, context), "$.events", "only one weather shift");
  });
});
