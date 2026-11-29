import type { DispatchEvent, TerritoryId } from "@winter-quarters/core-sim";

/** Pull the camera home before dispatch events start rolling. */
export const REPLAY_CAMERA_LEAD_IN_MS = 700;

/** Quiet pause before the first beat, so the eye can settle on the theater. */
export const REPLAY_INTRO_MS = 500;
/** Hold after the last beat so the final outcome can be read before the replay closes. */
export const REPLAY_OUTRO_MS = 900;
/** A round with nothing to show still pauses long enough to read "Quiet round". */
const QUIET_ROUND_MS = 1800;

/** How long each kind of event is on screen (ms). Big moments get more time. */
const BEAT_MS: Record<DispatchEvent["type"], number> = {
  // Routine set-up beats stay brisk (there are many of them); the fights get room to breathe.
  EVENT_ENTRENCH: 850,
  EVENT_REINFORCE: 900,
  EVENT_BORDER_CLASH: 1900,
  EVENT_MARCH_ARRIVE: 1600,
  EVENT_BATTLE_RESULT: 2300,
  EVENT_WEATHER_SHIFT: 1800,
};

/**
 * A very busy round would otherwise drag on. Beats shrink together until the whole replay
 * fits this budget, but never below `MIN_BEAT_SCALE` so each one stays readable.
 */
const EVENTS_BUDGET_MS = 18000;
const MIN_BEAT_SCALE = 0.55;

export interface ReplayTimeline {
  /** Start offset of each event, measured from the start of the replay. */
  readonly starts: readonly number[];
  readonly durations: readonly number[];
  readonly totalMs: number;
}

export function buildTimeline(events: readonly DispatchEvent[]): ReplayTimeline {
  if (events.length === 0) {
    return { starts: [], durations: [], totalMs: QUIET_ROUND_MS };
  }
  const raw = events.map((event) => BEAT_MS[event.type] ?? 1500);
  const rawTotal = raw.reduce((sum, ms) => sum + ms, 0);
  const scale = Math.max(MIN_BEAT_SCALE, Math.min(1, EVENTS_BUDGET_MS / rawTotal));
  const durations = raw.map((ms) => Math.round(ms * scale));
  const starts: number[] = [];
  let cursor = REPLAY_INTRO_MS;
  for (const ms of durations) {
    starts.push(cursor);
    cursor += ms;
  }
  return { starts, durations, totalMs: cursor + REPLAY_OUTRO_MS };
}

export interface ReplayFrame {
  /** 0..1 across the whole replay. */
  readonly progress: number;
  /** -1 during the intro. */
  readonly eventIndex: number;
  readonly eventCount: number;
  readonly event: DispatchEvent | null;
  /** 0..1 within the current beat. */
  readonly beatProgress: number;
  readonly beatMs: number;
  readonly highlightTerritoryIds: readonly TerritoryId[];
  readonly caption: string;
}

function territoriesForEvent(event: DispatchEvent): TerritoryId[] {
  switch (event.type) {
    case "EVENT_ENTRENCH":
    case "EVENT_REINFORCE":
      return [event.territoryId];
    case "EVENT_BORDER_CLASH":
      return [event.territoryA, event.territoryB];
    case "EVENT_MARCH_ARRIVE":
      return [event.fromId, event.toId];
    case "EVENT_BATTLE_RESULT":
      return [event.territoryId];
    case "EVENT_WEATHER_SHIFT":
      return event.activeHazards.flatMap((h) =>
        "territoryIds" in h ? [...h.territoryIds] : [],
      );
    default:
      return [];
  }
}

function captionForEvent(event: DispatchEvent): string {
  switch (event.type) {
    case "EVENT_ENTRENCH":
      return "Earthworks raised";
    case "EVENT_REINFORCE":
      return `+${event.troopCount} militia deploy`;
    case "EVENT_BORDER_CLASH":
      return event.result === "mutual_annihilation"
        ? "Border clash — mutual annihilation"
        : "Border clash resolved";
    case "EVENT_MARCH_ARRIVE":
      return event.movement === "friendly_transfer"
        ? "Friendly transfer"
        : "Follow-through march";
    case "EVENT_BATTLE_RESULT":
      if (event.result === "capture") return "Territory captured";
      if (event.result === "bounce") return "Attackers bounce home";
      return "Defender holds";
    case "EVENT_WEATHER_SHIFT":
      return "Weather shifts across the theater";
    default:
      return "Dispatch";
  }
}

export function frameAt(
  events: readonly DispatchEvent[],
  elapsedMs: number,
  timeline: ReplayTimeline = buildTimeline(events),
): ReplayFrame {
  const progress = Math.min(1, Math.max(0, elapsedMs / timeline.totalMs));
  if (events.length === 0) {
    return {
      progress,
      eventIndex: -1,
      eventCount: 0,
      event: null,
      beatProgress: 0,
      beatMs: 0,
      highlightTerritoryIds: [],
      caption: "Quiet round",
    };
  }

  // The latest beat that has started. Before the first one, we are in the intro.
  let index = -1;
  for (let i = 0; i < events.length; i += 1) {
    if ((timeline.starts[i] ?? Infinity) <= elapsedMs) index = i;
    else break;
  }
  if (index < 0) {
    return {
      progress,
      eventIndex: -1,
      eventCount: events.length,
      event: null,
      beatProgress: 0,
      beatMs: 0,
      highlightTerritoryIds: [],
      caption: "The round unfolds…",
    };
  }

  const event = events[index] ?? null;
  const beatMs = timeline.durations[index] ?? 1;
  const beatProgress = Math.min(1, Math.max(0, (elapsedMs - (timeline.starts[index] ?? 0)) / beatMs));
  return {
    progress,
    eventIndex: index,
    eventCount: events.length,
    event,
    beatProgress,
    beatMs,
    highlightTerritoryIds: event ? territoriesForEvent(event) : [],
    caption: event ? captionForEvent(event) : "",
  };
}
