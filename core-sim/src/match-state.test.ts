import { describe, expect, it } from "vitest";
import { parseMapGraph } from "./map-graph.js";
import { parseMatchState } from "./match-state.js";
import { sampleMapInput, sampleMatchInput } from "./testing/fixtures.js";
import { expectIssue, expectOk } from "./testing/parse.js";

describe("parseMatchState", () => {
  const map = expectOk(parseMapGraph(sampleMapInput));

  it("accepts a full match snapshot against its map", () => {
    const state = expectOk(parseMatchState(sampleMatchInput(), map));
    expect(state.roundNumber).toBe(3);
    expect(state.territories).toHaveLength(4);
    expect(state.activeHazards[0]?.kind).toBe("blizzard");
    expect(state.winnerId).toBeNull();
  });

  it("rejects a map id that does not match the graph", () => {
    expectIssue(
      parseMatchState(sampleMatchInput({ mapId: "other-map" }), map),
      "$.mapId",
      "map id does not match",
    );
  });

  it("rejects a missing territory from the curated map", () => {
    const input = sampleMatchInput({
      territories: [
        { territoryId: "t1", ownerId: "p1", troopCount: 5, isEntrenched: false },
        { territoryId: "t2", ownerId: "p1", troopCount: 3, isEntrenched: true },
        { territoryId: "t3", ownerId: "p2", troopCount: 4, isEntrenched: false },
      ],
    });
    expectIssue(parseMatchState(input, map), "$.territories", "missing territory t4");
  });

  it("rejects a blizzard that is not a connected 2-to-4 set", () => {
    const input = sampleMatchInput({
      activeHazards: [{ kind: "blizzard", territoryIds: ["t1", "t3"] }],
      forecastHazards: [],
    });
    expectIssue(parseMatchState(input, map), "$.activeHazards[0].territoryIds", "connected");
  });

  it("rejects long winter before round 12", () => {
    const input = sampleMatchInput({
      roundNumber: 11,
      activeHazards: [{ kind: "long_winter", territoryIds: ["t1"] }],
      forecastHazards: [],
    });
    expectIssue(parseMatchState(input, map), "$.activeHazards[0].kind", "round 12");
  });

  it("rejects a zero troop garrison", () => {
    const input = sampleMatchInput({
      territories: [
        { territoryId: "t1", ownerId: "p1", troopCount: 0, isEntrenched: false },
        { territoryId: "t2", ownerId: "p1", troopCount: 3, isEntrenched: true },
        { territoryId: "t3", ownerId: "p2", troopCount: 4, isEntrenched: false },
        { territoryId: "t4", ownerId: null, troopCount: 2, isEntrenched: false },
      ],
    });
    expectIssue(parseMatchState(input, map), "$.territories[0].troopCount", "integer from 1");
  });

  it("rejects a duplicate faction", () => {
    const input = sampleMatchInput({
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
          faction: "continental_navy",
          isEliminated: false,
          controlledBy: "bot",
          underdogCacheGranted: false,
        },
      ],
    });
    expectIssue(parseMatchState(input, map), "$.players[1].faction", "duplicate faction");
  });
});
