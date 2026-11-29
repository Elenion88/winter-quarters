import { useState } from "react";

export function MapLegend() {
  const [open, setOpen] = useState(false);

  return (
    <div className={`map-legend ${open ? "open" : ""}`}>
      <button
        type="button"
        className="map-legend-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Legend
      </button>
      {open && (
        <div className="map-legend-panel" role="region" aria-label="Map legend">
          <p className="map-legend-heading">Landmarks</p>
          <ul>
            <li>
              <LegendStar />
              <span>
                <strong>Star Fort</strong> — +35% Def
              </span>
            </li>
            <li>
              <LegendAnchor />
              <span>
                <strong>Harbor Port</strong> — +1 Troop income
              </span>
            </li>
            <li>
              <LegendArsenal />
              <span>
                <strong>Command Arsenal</strong> — +1 Order
              </span>
            </li>
          </ul>
          <p className="map-legend-heading">Crossings</p>
          <ul>
            <li>
              <span className="legend-swatch bridge" />
              <span>River bridge — short mark in the channel</span>
            </li>
            <li>
              <span className="legend-swatch ice" />
              <span>Frozen river — solid ice crossing</span>
            </li>
            <li>
              <span className="legend-swatch sea" />
              <span>Sea lane — dashed ferry link</span>
            </li>
          </ul>
          <p className="map-legend-heading">Weather</p>
          <ul>
            <li>
              <span className="legend-swatch blizzard" />
              <span>Local blizzard (snowflake) — that tile sealed</span>
            </li>
            <li>
              <span className="legend-swatch ice" />
              <span>Long Winter — outer rings sealed (center playable through Round 16)</span>
            </li>
            <li>
              <span className="legend-swatch blockade" />
              <span>Blockade (red) — sea lane closed</span>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

function LegendStar() {
  return (
    <svg className="legend-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <polygon
        points="8,1 9.6,5.8 14.5,5.8 10.5,8.8 12,13.5 8,10.8 4,13.5 5.5,8.8 1.5,5.8 6.4,5.8"
        fill="currentColor"
      />
    </svg>
  );
}

function LegendAnchor() {
  return (
    <svg className="legend-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="3.2" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 4.8 V12.5 M4.2 9.2 Q8 13.2 11.8 9.2 M5 12.2 H11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LegendArsenal() {
  return (
    <svg className="legend-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 12 L8 3 L13 12 Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 9 H10.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.5 13.2 L13.5 4.2 M2.5 4.2 L13.5 13.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
