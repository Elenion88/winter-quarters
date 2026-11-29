export const AI_PERSONALITIES = [
  "cautious_entrencer",
  "aggressive_raider",
  "weather_opportunist",
] as const;

export type AiPersonality = (typeof AI_PERSONALITIES)[number];

/** Utility weights for candidate scoring. Higher = more preferred. */
export interface PersonalityWeights {
  readonly reinforceFrontier: number;
  readonly reinforceLandmark: number;
  readonly reinforceChoke: number;
  readonly reinforceAttackStaging: number;
  readonly reinforceBlizzardTile: number;
  readonly entrenchLandmark: number;
  readonly entrenchFrontier: number;
  readonly entrenchForecastBlizzard: number;
  readonly attackLethal: number;
  readonly attackStrongWin: number;
  readonly attackEven: number;
  readonly attackLosing: number;
  readonly attackScoutMarsh: number;
  readonly friendlyTransfer: number;
  readonly stageFreezeCrossing: number;
  readonly evacuateForecastBlizzard: number;
  readonly openFreezeCrossing: number;
}

export const PERSONALITY_WEIGHTS: Record<AiPersonality, PersonalityWeights> = {
  cautious_entrencer: {
    reinforceFrontier: 12,
    reinforceLandmark: 16,
    reinforceChoke: 14,
    reinforceAttackStaging: 3,
    reinforceBlizzardTile: 2,
    entrenchLandmark: 22,
    entrenchFrontier: 16,
    entrenchForecastBlizzard: 10,
    attackLethal: 10,
    attackStrongWin: 14,
    attackEven: -6,
    attackLosing: -20,
    attackScoutMarsh: -4,
    friendlyTransfer: 6,
    stageFreezeCrossing: 2,
    evacuateForecastBlizzard: 8,
    openFreezeCrossing: 2,
  },
  aggressive_raider: {
    reinforceFrontier: 8,
    reinforceLandmark: 4,
    reinforceChoke: 3,
    reinforceAttackStaging: 18,
    reinforceBlizzardTile: -2,
    entrenchLandmark: 4,
    entrenchFrontier: 2,
    entrenchForecastBlizzard: 1,
    attackLethal: 24,
    attackStrongWin: 28,
    attackEven: 10,
    attackLosing: -2,
    attackScoutMarsh: 16,
    friendlyTransfer: 3,
    stageFreezeCrossing: 4,
    evacuateForecastBlizzard: 2,
    openFreezeCrossing: 6,
  },
  weather_opportunist: {
    reinforceFrontier: 6,
    reinforceLandmark: 6,
    reinforceChoke: 5,
    reinforceAttackStaging: 8,
    reinforceBlizzardTile: -10,
    entrenchLandmark: 8,
    entrenchFrontier: 6,
    entrenchForecastBlizzard: 24,
    attackLethal: 14,
    attackStrongWin: 16,
    attackEven: 0,
    attackLosing: -12,
    attackScoutMarsh: 6,
    friendlyTransfer: 5,
    stageFreezeCrossing: 20,
    evacuateForecastBlizzard: 26,
    openFreezeCrossing: 22,
  },
};
