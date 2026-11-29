import { CURATED_MAP_IDS, loadCuratedMap, type CuratedMapId } from "@winter-quarters/core-sim";
import { useMemo, useState } from "react";
import type { GameMode, SetupOptions } from "../game/matchSession";
import { normalizeRoomCode } from "./OnlineLobby";

const MAP_BLURBS: Record<CuratedMapId, string> = {
  "twin-rivers": "Two valleys split by a freezing river.",
  "sound-archipelago": "Island clusters and shifting sea lanes.",
  "appalachian-ridge": "Mountain passes under Nor'easter threat.",
  "tidewater-peninsula": "Coastal hubs and flood-prone marshes.",
  "star-fort-crossroads": "Open plains around four landmarks.",
  "hudson-narrows": "A tight river corridor duel.",
  "chesapeake-bay": "Broad bay with contested harbors.",
  "frozen-frontier": "Wide frontier — up to six commanders.",
};

interface SetupScreenProps {
  readonly onStart: (options: SetupOptions) => void;
  readonly onQuickPlay: (mapId: CuratedMapId) => void;
  readonly onCreateRoom: (options: {
    mapId: CuratedMapId;
    playerCount: 2 | 3 | 4;
    wildernessFog: boolean;
  }) => void;
  readonly onJoinRoom: (code: string) => void;
  readonly notice?: string | null;
}

type DeskMode = GameMode | "quick_play" | "async";

export function SetupScreen(props: SetupScreenProps) {
  const [mode, setMode] = useState<DeskMode>("solo");
  const [mapId, setMapId] = useState<CuratedMapId>("twin-rivers");
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(2);
  const [humanCount, setHumanCount] = useState(1);
  const [wildernessFog, setWildernessFog] = useState(false);
  const [joinCode, setJoinCode] = useState("");

  const tableSizes = useMemo(() => {
    const map = loadCuratedMap(mapId);
    return map.spawnLayouts
      .map((layout) => layout.playerCount)
      .filter((n): n is 2 | 3 | 4 => n === 2 || n === 3 || n === 4)
      .sort((a, b) => a - b);
  }, [mapId]);

  const maxTable = (tableSizes[tableSizes.length - 1] ?? 2) as 2 | 3 | 4;
  const effectivePlayers = (tableSizes.includes(playerCount) ? playerCount : tableSizes[0] ?? 2) as
    | 2
    | 3
    | 4;
  const humansShown =
    mode === "pass_and_play" ? Math.min(Math.max(2, humanCount), maxTable) : 1;
  const tableForHumans = Math.max(effectivePlayers, humansShown) as 2 | 3 | 4;
  const aiShown = Math.max(0, tableForHumans - humansShown);

  function setHumans(next: number) {
    const clamped = Math.max(2, Math.min(next, maxTable));
    setHumanCount(clamped);
    // Dragging humans past the current table size grows the table to match.
    if (clamped > playerCount && tableSizes.includes(clamped as 2 | 3 | 4)) {
      setPlayerCount(clamped as 2 | 3 | 4);
    }
  }

  const quickPlayReady = tableSizes.includes(4);

  function start() {
    if (mode === "quick_play") {
      if (quickPlayReady) props.onQuickPlay(mapId);
      return;
    }
    if (mode === "async") {
      const seats = (tableSizes.includes(effectivePlayers) ? effectivePlayers : maxTable) as 2 | 3 | 4;
      props.onCreateRoom({ mapId, playerCount: seats, wildernessFog });
      return;
    }
    const seats = (
      tableSizes.includes(tableForHumans) ? tableForHumans : maxTable
    ) as 2 | 3 | 4;
    props.onStart({
      mode,
      mapId,
      playerCount: seats,
      humanCount: mode === "solo" ? 1 : Math.max(2, Math.min(humanCount, seats)),
    });
  }

  return (
    <div className="setup-screen">
      <header className="setup-brand">
        <p className="brand-mark">Winter Quarters</p>
        <h1>Campaign Desk</h1>
        <p className="setup-lead">
          Solo, pass-and-play, a 35-second live table, or an async room with a 4-character code.
        </p>
        {props.notice && <p className="error-banner">{props.notice}</p>}
      </header>

      <section className="setup-block">
        <h2>Mode</h2>
        <div className="choice-row">
          <button
            type="button"
            className={mode === "solo" ? "choice active" : "choice"}
            onClick={() => {
              setMode("solo");
              setHumanCount(1);
            }}
          >
            Solo Skirmish
          </button>
          <button
            type="button"
            className={mode === "pass_and_play" ? "choice active" : "choice"}
            onClick={() => {
              setMode("pass_and_play");
              setHumans(Math.max(2, humanCount));
            }}
          >
            Pass &amp; Play
          </button>
          <button
            type="button"
            className={mode === "quick_play" ? "choice active" : "choice"}
            onClick={() => setMode("quick_play")}
          >
            Quick Play
          </button>
          <button
            type="button"
            className={mode === "async" ? "choice active" : "choice"}
            onClick={() => setMode("async")}
          >
            Friends
          </button>
        </div>
      </section>

      <section className="setup-block">
        <h2>Curated map</h2>
        <div className="map-grid">
          {CURATED_MAP_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={mapId === id ? "map-card active" : "map-card"}
              onClick={() => {
                setMapId(id);
                const sizes = loadCuratedMap(id)
                  .spawnLayouts.map((layout) => layout.playerCount)
                  .filter((n): n is 2 | 3 | 4 => n === 2 || n === 3 || n === 4);
                const mapMax = sizes[sizes.length - 1] ?? 2;
                if (playerCount > mapMax) setPlayerCount(mapMax);
                if (humanCount > mapMax) setHumanCount(mapMax);
              }}
            >
              <strong>{id.replace(/-/g, " ")}</strong>
              <span>{MAP_BLURBS[id]}</span>
            </button>
          ))}
        </div>
      </section>

      {mode !== "quick_play" && (
      <section className="setup-block">
        <h2>Table size</h2>
        <div className="choice-row">
          {tableSizes.map((n) => (
            <button
              key={n}
              type="button"
              className={effectivePlayers === n ? "choice active" : "choice"}
              onClick={() => {
                setPlayerCount(n);
                if (mode === "pass_and_play") setHumanCount(Math.min(Math.max(2, humanCount), n));
              }}
            >
              {n}p
            </button>
          ))}
        </div>
        {mode === "pass_and_play" && (
          <label className="human-count">
            <span className="human-count-label">Human commanders</span>
            <span className="human-count-value">
              {humansShown}
              {aiShown > 0 ? ` · ${aiShown} AI` : " · all human"}
            </span>
            <input
              type="range"
              min={2}
              max={maxTable}
              step={1}
              value={humansShown}
              onChange={(e) => setHumans(Number(e.target.value))}
              aria-valuemin={2}
              aria-valuemax={maxTable}
              aria-valuenow={humansShown}
            />
          </label>
        )}
      </section>
      )}

      {mode === "quick_play" && (
        <section className="setup-block">
          <h2>Live table</h2>
          <p className="setup-lead">
            Four commanders. 35-second turns, with 2 seconds of grace so a late tap still counts.
          </p>
          {!quickPlayReady && <p className="error-banner">This map has no 4-player table.</p>}
        </section>
      )}

      {mode === "async" && (
        <section className="setup-block">
          <h2>Friends room</h2>
          <label className="fog-toggle">
            <input
              type="checkbox"
              checked={wildernessFog}
              onChange={(event) => setWildernessFog(event.target.checked)}
            />
            Wilderness Fog (Low / Med / High)
          </label>
          <label className="join-code">
            <span>Join with a code</span>
            <input
              value={joinCode}
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={4}
              placeholder="4 characters"
              aria-label="Room code"
              onChange={(event) => setJoinCode(normalizeRoomCode(event.target.value))}
            />
          </label>
          <button
            type="button"
            className="choice"
            disabled={joinCode.length !== 4}
            onClick={() => props.onJoinRoom(joinCode)}
          >
            Join room
          </button>
        </section>
      )}

      <button
        type="button"
        className="start-campaign"
        disabled={mode === "quick_play" && !quickPlayReady}
        onClick={start}
      >
        {mode === "quick_play" ? "Find a Table" : mode === "async" ? "Create Room" : "Open the Map"}
      </button>
    </div>
  );
}
