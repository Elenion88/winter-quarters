import { loadCuratedMap, type CuratedMapId } from "@winter-quarters/core-sim";
import type { OnlineSnapshot } from "../net/onlineTable.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function OnlineLobby(props: {
  readonly snap: OnlineSnapshot;
  readonly onLeave: () => void;
}) {
  const mapId = (props.snap.room?.mapId ?? props.snap.queued?.mapId) as CuratedMapId | undefined;
  const mapName = mapId ? safeMapName(mapId) : "Winter Quarters";
  const code = props.snap.room?.code ?? props.snap.code;

  return (
    <div className="device-shell">
      <div className="device-frame">
        <div className="setup-screen">
          <header className="setup-brand">
            <p className="brand-mark">Winter Quarters</p>
            <h1>{props.snap.phase === "room" ? "Friends Table" : "Live Quick Play"}</h1>
            <p className="setup-lead">{props.snap.statusLine}</p>
          </header>
          <section className="setup-block">
            <h2>{mapName}</h2>
            {props.snap.phase === "queued" && props.snap.queued && (
              <p className="queue-count" aria-live="polite">
                {props.snap.queued.waiting} / {props.snap.queued.needed} commanders
              </p>
            )}
            {props.snap.phase === "room" && code && (
              <>
                <p className="room-code" aria-label={`Room code ${code.split("").join(" ")}`}>
                  {code}
                </p>
                <p className="setup-lead">
                  {props.snap.room
                    ? `${props.snap.room.seated} of ${props.snap.room.playerCount} seated. The round starts when the table is full.`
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
            {props.snap.phase === "connecting" && <p className="setup-lead">Holding the line open.</p>}
            {props.snap.error && <p className="error-banner">{props.snap.error}</p>}
          </section>
          <button type="button" className="start-campaign" onClick={props.onLeave}>
            Back to the desk
          </button>
        </div>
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
