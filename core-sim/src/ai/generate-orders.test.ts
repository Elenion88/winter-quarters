import { describe, expect, it } from "vitest";
import { loadCuratedMap } from "../maps/catalog.js";
import { validateOrders } from "../validate-orders.js";
import { bootstrapAiMatch, seatsFromPersonalities } from "./bootstrap.js";
import { generateAiOrders } from "./generate-orders.js";
import { AI_PERSONALITIES } from "./personalities.js";
import type { AiPersonality } from "./personalities.js";

describe("generateAiOrders", () => {
  const map = loadCuratedMap("twin-rivers");
  const layout = map.spawnLayouts.find((entry) => entry.playerCount === 2)!;

  function start(personalities: readonly AiPersonality[]) {
    const seats = seatsFromPersonalities(personalities, layout.playerCount);
    const state = bootstrapAiMatch({
      map,
      layout,
      seats,
      hazardSeed: 0xc0ffee,
    });
    return { state, seats };
  }

  it("emits schema-valid orders for every personality", () => {
    for (const personality of AI_PERSONALITIES) {
      const { state, seats } = start([personality, "aggressive_raider"]);
      const orders = generateAiOrders({
        state,
        map,
        playerId: seats[0]!.playerId,
        personality,
      });
      const validation = validateOrders(state, map, orders);
      expect(validation.ok, `${personality}: ${JSON.stringify(validation.issues)}`).toBe(true);
      expect(orders.playerId).toBe(seats[0]!.playerId);
      expect(orders.roundNumber).toBe(state.roundNumber);
    }
  });

  it("is deterministic for the same state and personality", () => {
    const { state, seats } = start(["weather_opportunist", "cautious_entrencer"]);
    const first = generateAiOrders({
      state,
      map,
      playerId: seats[0]!.playerId,
      personality: "weather_opportunist",
    });
    for (let index = 0; index < 20; index += 1) {
      expect(
        generateAiOrders({
          state,
          map,
          playerId: seats[0]!.playerId,
          personality: "weather_opportunist",
        }),
      ).toEqual(first);
    }
  });

  it("biases Cautious Entrencher toward entrench orders on openers", () => {
    const { state, seats } = start(["cautious_entrencer", "aggressive_raider"]);
    const orders = generateAiOrders({
      state,
      map,
      playerId: seats[0]!.playerId,
      personality: "cautious_entrencer",
    });
    const entrenches = orders.tacticalOrders.filter((order) => order.type === "entrench");
    expect(entrenches.length).toBeGreaterThan(0);
  });

  it("biases Aggressive Raider toward marches when lethal targets exist", () => {
    const { state, seats } = start(["aggressive_raider", "cautious_entrencer"]);
    // Pump a border stack so lethal odds appear.
    const playerId = seats[0]!.playerId;
    const owned = state.territories.filter((tile) => tile.ownerId === playerId);
    const frontier = owned[0]!;
    const boosted = {
      ...state,
      territories: state.territories.map((tile) =>
        tile.territoryId === frontier.territoryId
          ? { ...tile, troopCount: 12 }
          : tile,
      ),
    };
    const orders = generateAiOrders({
      state: boosted,
      map,
      playerId,
      personality: "aggressive_raider",
    });
    const marches = orders.tacticalOrders.filter((order) => order.type === "march");
    expect(marches.length).toBeGreaterThan(0);
  });
});
