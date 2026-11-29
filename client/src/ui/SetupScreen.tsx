import { CURATED_MAP_IDS, loadCuratedMap, type CuratedMapId } from "@winter-quarters/core-sim";
import { useMemo, useState } from "react";
import type { GameMode, SetupOptions } from "../game/matchSession";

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
}

export function SetupScreen(props: SetupScreenProps) {
  const [mode, setMode] = useState<GameMode>("solo");
  const [mapId, setMapId] = useState<CuratedMapId>("twin-rivers");
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(2);
  const [humanCount, setHumanCount] = useState(1);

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

  function start() {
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
          Solo skirmish against AI commanders, or pass-and-play around one phone.
        </p>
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

      <button type="button" className="start-campaign" onClick={start}>
        Open the Map
      </button>
    </div>
  );
}
