import { describe, expect, it } from "vitest";
import { parseMapGraph } from "./map-graph.js";
import { sampleMapInput } from "./testing/fixtures.js";
import { expectIssue, expectOk } from "./testing/parse.js";

describe("parseMapGraph", () => {
  it("accepts a curated map graph", () => {
    const map = expectOk(parseMapGraph(sampleMapInput));
    expect(map.id).toBe("twin-rivers-sample");
    expect(map.territories).toHaveLength(4);
    expect(map.edges).toHaveLength(4);
  });

  it("rejects an unknown region on a territory", () => {
    const input = {
      ...sampleMapInput,
      territories: sampleMapInput.territories.map((territory, index) =>
        index === 0 ? { ...territory, regionId: "ghost" } : territory,
      ),
    };
    expectIssue(parseMapGraph(input), "$.territories[0].regionId", "unknown region");
  });

  it("rejects a self-loop edge", () => {
    const input = {
      ...sampleMapInput,
      edges: [...sampleMapInput.edges, { fromId: "t1", toId: "t1", borderType: "land" }],
    };
    expectIssue(parseMapGraph(input), "$.edges[4]", "self-loop");
  });

  it("rejects a duplicate undirected border", () => {
    const input = {
      ...sampleMapInput,
      edges: [...sampleMapInput.edges, { fromId: "t2", toId: "t1", borderType: "land" }],
    };
    expectIssue(parseMapGraph(input), "$.edges[4]", "duplicate border");
  });

  it("rejects a polygon with fewer than three points", () => {
    const input = {
      ...sampleMapInput,
      territories: sampleMapInput.territories.map((territory, index) =>
        index === 0
          ? { ...territory, polygon: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }
          : territory,
      ),
    };
    expectIssue(parseMapGraph(input), "$.territories[0].polygon", "at least 3 points");
  });

  it("rejects an unknown field", () => {
    expectIssue(parseMapGraph({ ...sampleMapInput, shader: true }), "$.shader", "unknown field");
  });
});
