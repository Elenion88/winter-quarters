import { useEffect, useMemo, useRef, useState } from "react";
import type { DispatchEvent, MapGraph, TerritoryId } from "@winter-quarters/core-sim";
import { buildTimeline, frameAt, type ReplayFrame } from "../game/dispatchReplay";
import { playDispatchEvent } from "../game/feedback";

interface DispatchReplayOverlayProps {
  readonly events: readonly DispatchEvent[];
  readonly map: MapGraph;
  readonly ownedTerritoryIds: readonly TerritoryId[];
  readonly onComplete: () => void;
  /**
   * Fires when the replay starts and every time a new beat begins. The map uses this to
   * run that beat's animation; it is not called every animation frame.
   */
  readonly onBeat: (frame: ReplayFrame) => void;
}

export function DispatchReplayOverlay(props: DispatchReplayOverlayProps) {
  const timeline = useMemo(() => buildTimeline(props.events), [props.events]);
  const [elapsed, setElapsed] = useState(0);
  const frame = frameAt(props.events, elapsed, timeline);
  const finishedRef = useRef(false);
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;
  const onBeatRef = useRef(props.onBeat);
  onBeatRef.current = props.onBeat;
  const cueRef = useRef({ map: props.map, ownedTerritoryIds: props.ownedTerritoryIds });
  cueRef.current = { map: props.map, ownedTerritoryIds: props.ownedTerritoryIds };

  useEffect(() => {
    finishedRef.current = false;
    let frameId = 0;
    const start = performance.now();
    let lastIndex = -2;
    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onCompleteRef.current();
    };
    const tick = (now: number) => {
      const next = now - start;
      setElapsed(next);
      const f = frameAt(props.events, next, timeline);
      if (f.eventIndex !== lastIndex) {
        lastIndex = f.eventIndex;
        onBeatRef.current(f);
        if (f.event) playDispatchEvent(f.event, cueRef.current);
      }
      if (next >= timeline.totalMs) {
        finish();
        return;
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [props.events, timeline]);

  return (
    <div className="replay-overlay">
      <div className="replay-banner">
        <div className="replay-head">
          <p className="replay-kicker">Dispatch Replay</p>
          {frame.eventCount > 0 && (
            <p className="replay-count">
              {Math.max(0, frame.eventIndex + 1)} / {frame.eventCount}
            </p>
          )}
        </div>
        {/* Keyed so each beat's caption slides in fresh. */}
        <p className="replay-caption" key={frame.eventIndex}>
          {frame.caption}
        </p>
        <div className="replay-meter">
          <div className="replay-meter-fill" style={{ width: `${frame.progress * 100}%` }} />
        </div>
        <button type="button" className="replay-skip" onClick={props.onComplete}>
          Skip
        </button>
      </div>
    </div>
  );
}
