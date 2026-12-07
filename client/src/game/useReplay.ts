/**
 * Plays a round's dispatch log back, beat by beat. Owns the clock; the screen only
 * hears about it when a beat starts or an outcome lands on the board.
 */
import type { DispatchEvent, MapGraph, TerritoryId } from "@winter-quarters/core-sim";
import { useEffect, useRef, useState } from "react";
import type { ReplayFx } from "../map/ReplayFxLayer";
import { REPLAY_CAMERA_LEAD_IN_MS, buildTimeline, frameAt } from "./dispatchReplay";
import { playDispatchEvent } from "./feedback";
import { pulse } from "./haptics";

/** How far through its beat an event's outcome appears on the board. */
const LANDS_AT: Record<DispatchEvent["type"], number> = {
  EVENT_ENTRENCH: 0.4,
  EVENT_REINFORCE: 0.45,
  EVENT_BORDER_CLASH: 0.6,
  EVENT_MARCH_ARRIVE: 0.72,
  EVENT_BATTLE_RESULT: 0.5,
  EVENT_WEATHER_SHIFT: 0.3,
};

export interface ReplayPlayback {
  /** Changes for every run, so progress animations restart. */
  readonly runKey: number;
  /** False while the camera pulls back before the first beat. */
  readonly rolling: boolean;
  /** Index of the beat on screen; -1 before the first. */
  readonly index: number;
  readonly count: number;
  readonly event: DispatchEvent | null;
  /** How many events have landed on the board. */
  readonly committed: number;
  readonly fx: ReplayFx | null;
  readonly totalMs: number;
}

export function useReplay(input: {
  /** The log to play, or null when no replay is running. */
  readonly events: readonly DispatchEvent[] | null;
  readonly map: MapGraph;
  /** Territories the viewer holds, for the "your border froze" buzz. */
  readonly ownedTerritoryIds: readonly TerritoryId[];
  readonly you: string | null;
  readonly onDone: () => void;
}): ReplayPlayback | null {
  const { events } = input;
  const [played, setPlayed] = useState<{ source: readonly DispatchEvent[]; playback: ReplayPlayback } | null>(null);
  const runs = useRef(0);
  const live = useRef(input);
  live.current = input;

  useEffect(() => {
    if (!events) {
      setPlayed(null);
      return;
    }
    const setPlayback = (playback: ReplayPlayback) => setPlayed({ source: events, playback });
    runs.current += 1;
    const runKey = runs.current;
    const timeline = buildTimeline(events);
    const totalMs = timeline.totalMs + REPLAY_CAMERA_LEAD_IN_MS;
    const startAt = performance.now() + REPLAY_CAMERA_LEAD_IN_MS;
    let frameId = 0;
    let lastIndex = -2;
    let lastCommitted = -1;
    let rolling = false;
    setPlayback({ runKey, rolling: false, index: -1, count: events.length, event: null, committed: 0, fx: null, totalMs });

    const tick = (now: number) => {
      const elapsed = now - startAt;
      if (elapsed >= 0) {
        const frame = frameAt(events, elapsed, timeline);
        let committed = 0;
        for (let i = 0; i < events.length; i += 1) {
          const landsAt = (timeline.starts[i] ?? 0) + (timeline.durations[i] ?? 0) * LANDS_AT[events[i]!.type];
          if (elapsed < landsAt) break;
          committed = i + 1;
        }
        if (!rolling || frame.eventIndex !== lastIndex || committed !== lastCommitted) {
          if (frame.eventIndex !== lastIndex && frame.event) {
            const ctx = live.current;
            playDispatchEvent(frame.event, { map: ctx.map, ownedTerritoryIds: ctx.ownedTerritoryIds, you: ctx.you });
            if (
              frame.event.type === "EVENT_BATTLE_RESULT" &&
              ctx.you !== null &&
              frame.event.sides.some((side) => side.playerId === ctx.you)
            ) {
              pulse("majorBattle");
            }
          }
          rolling = true;
          lastIndex = frame.eventIndex;
          lastCommitted = committed;
          setPlayback({
            runKey,
            rolling: true,
            index: frame.eventIndex,
            count: events.length,
            event: frame.event,
            committed,
            fx: frame.event
              ? { key: runKey * 10_000 + frame.eventIndex, event: frame.event, beatMs: frame.beatMs }
              : null,
            totalMs,
          });
        }
        if (elapsed >= timeline.totalMs) {
          live.current.onDone();
          return;
        }
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [events]);

  // A new log shows nothing of the previous run while its first frame is being set up.
  return events && played?.source === events ? played.playback : null;
}
