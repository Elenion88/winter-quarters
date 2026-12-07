import type { PlayerId } from "../ids.js";
import type { MapGraph } from "../map-graph.js";
import type { MatchState } from "../match-state.js";
import type { TurnOrderPayload } from "../turn-order.js";
import { greedyOrders } from "./greedy.js";
import type { AiPersonality } from "./personalities.js";
import { strategistOrders } from "./strategist.js";
import type { StrategistSettings } from "./strategist.js";

export const AI_DIFFICULTIES = ["easy", "normal", "hard"] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];
export const DEFAULT_AI_DIFFICULTY: AiDifficulty = "normal";

export interface GenerateAiOrdersInput {
  readonly state: MatchState;
  readonly map: MapGraph;
  readonly playerId: PlayerId;
  readonly personality: AiPersonality;
  /** Defaults to "normal". */
  readonly difficulty?: AiDifficulty;
}

/**
 * Recruit takes the first good-looking order for each stack and never looks at what you
 * might do. Captain plays the round out before committing, but expects you to sit still.
 * General tests every plan against a rival who digs in, one who raids, and one who answers
 * its own best move, and guards against the worst of the three.
 */
const SETTINGS: Record<Exclude<AiDifficulty, "easy">, StrategistSettings> = {
  normal: {
    passes: 1,
    rivals: ["turtle"],
    massedAttacks: false,
    starts: 1,
    caution: 0,
    danger: 0.5,
    reach: 0.6,
  },
  hard: {
    passes: 3,
    rivals: ["raider", "turtle", "counter"],
    massedAttacks: true,
    starts: 2,
    caution: 0.35,
    danger: 1,
    reach: 0.8,
  },
};

/** Orders for a computer commander. Deterministic for a given board, personality and level. */
export function generateAiOrders(input: GenerateAiOrdersInput): TurnOrderPayload {
  const difficulty = input.difficulty ?? DEFAULT_AI_DIFFICULTY;
  if (difficulty === "easy") {
    return greedyOrders({
      state: input.state,
      map: input.map,
      playerId: input.playerId,
      personality: input.personality,
    });
  }
  return strategistOrders({
    state: input.state,
    map: input.map,
    playerId: input.playerId,
    personality: input.personality,
    settings: SETTINGS[difficulty],
  });
}
