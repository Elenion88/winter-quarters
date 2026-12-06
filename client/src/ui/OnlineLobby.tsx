import { loadCuratedMap, type CuratedMapId } from "@winter-quarters/core-sim";
import { useState } from "react";
import type { OnlineSnapshot } from "../net/onlineTable.js";
import { TutorialOverlay } from "./TutorialOverlay";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function OnlineLobby(props: {
  readonly snap: OnlineSnapshot;
  readonly onLeave: () => void;
}) {
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const mapId = (props.snap.room?.mapId ?? props.snap.queued?.mapId) as CuratedMapId | undefined;
  const mapName = mapId ? safeMapName(mapId) : "Winter Quarters";
  const code = props.snap.room?.code ?? props.snap.code;
  const seated = props.snap.room?.seated ?? props.snap.queued?.waiting ?? 0;
  const needed =
    props.snap.room?.playerCount ?? props.snap.queued?.needed ?? props.snap.room?.playerCount ?? 0;
  const countdown = props.snap.room?.countdown ?? props.snap.queuedCountdown ?? null;

  return (
    <div className="device-shell">
      <div className="device-frame">
        <div className="setup-screen">
          <button
            type="button"
            className="setup-help"
            aria-label="How to Play"
            onClick={() => setTutorialOpen(true)}
          >
            ?
          </button>
          <header className="setup-brand">
            <p className="brand-mark">Winter Quarters</p>
            <h1>{props.snap.phase === "room" ? "Friends Table" : "Live Quick Play"}</h1>
            <p className="setup-lead">{props.snap.statusLine}</p>
          </header>
          <section className="setup-block">
            <h2>{mapName}</h2>
            {(props.snap.phase === "queued" || props.snap.phase === "room") && needed > 0 && (
              <p className="lobby-roster" aria-live="polite">
                {seated} of {needed} commanders joined
              </p>
            )}
            {props.snap.phase === "room" && code && (
              <>
                <p className="room-code" aria-label={`Room code ${code.split("").join(" ")}`}>
                  {code}
                </p>
                <p className="setup-lead">
                  {props.snap.room
                    ? seated >= needed
                      ? "Table is full — match starting."
                      : `Waiting for ${needed - seated} more commander${needed - seated === 1 ? "" : "s"}.`
                    : "Waiting for the rest of the table."}
                </p>
                <button
                  type="button"
                  className="choice"
                  onClick={() => {
                    void navigator.clipboard?.writeText(code);
                  }}
                >
                  Copy code
                </button>
              </>
            )}
            {countdown != null && countdown > 0 && (
              <div className="lobby-countdown" role="status" aria-live="assertive">
                <p className="lobby-countdown-label">Match begins in</p>
                <p className="lobby-countdown-digit">{countdown}</p>
              </div>
            )}
            {props.snap.phase === "connecting" && <p className="setup-lead">Holding the line open.</p>}
            {props.snap.error && <p className="error-banner">{props.snap.error}</p>}
          </section>
          <button type="button" className="start-campaign" onClick={props.onLeave}>
            Back to the desk
          </button>
          <button
            type="button"
            className="choice"
            aria-label="How to Play"
            onClick={() => setTutorialOpen(true)}
          >
            How to Play
          </button>
        </div>
        <TutorialOverlay open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
      </div>
    </div>
  );
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((char) => CODE_ALPHABET.includes(char))
    .slice(0, 4)
    .join("");
}

function safeMapName(mapId: CuratedMapId): string {
  try {
    return loadCuratedMap(mapId).name;
  } catch {
    return mapId;
  }
}
