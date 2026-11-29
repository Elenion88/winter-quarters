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
              <LegendDock kind="sea" />
              <span>
                <strong>Sea lane</strong> — dashed route between two boat docks
              </span>
            </li>
            <li>
              <LegendDock kind="bridge" />
              <span>
                <strong>River crossing</strong> — dashed route between two bridge docks
              </span>
            </li>
            <li>
              <span className="legend-swatch ice" />
              <span>
                <strong>Frozen river</strong> — faint dashed until Deep Freeze; then a glowing ice bridge
              </span>
            </li>
            <li>
              <span className="legend-swatch bridge" />
              <span>Blue line on a shared border — river you can cross there</span>
            </li>
          </ul>
          <p className="map-legend-heading">Weather</p>
          <ul>
            <li>
              <span className="legend-swatch blizzard" />
              <span>Local blizzard — frosted storm overlay + snowflake; that tile sealed</span>
            </li>
            <li>
              <span className="legend-swatch ice" />
              <span>Long Winter — muted ice/slate outer rings with lock badge (center playable through Round 16)</span>
            </li>
            <li>
              <LegendDock kind="blocked" />
              <span>Blockade — red lane with an X; no crossing this round</span>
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

function LegendDock(props: { readonly kind: "sea" | "bridge" | "blocked" }) {
  const ring = props.kind === "blocked" ? "#ef5350" : props.kind === "sea" ? "#2b8fb8" : "#3b82c4";
  return (
    <svg className="legend-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.6" fill="#f7efd8" stroke={ring} strokeWidth="1.6" />
      {props.kind === "bridge" ? (
        <g fill="none" stroke={ring} strokeWidth="1.2" strokeLinecap="round">
          <path d="M3.8 9.6 Q8 3.6 12.2 9.6" />
          <path d="M3.2 9.6 H12.8" />
          <path d="M5.6 9.6 V11.6 M10.4 9.6 V11.6" />
        </g>
      ) : (
        <g fill={ring}>
          <path d="M8.5 3.8 L11.6 9.4 H8.5 Z" />
          <path d="M7.5 5.4 L5.4 9.4 H7.5 Z" opacity="0.75" />
          <path d="M4.4 10.2 H11.6 L10.2 12.2 H5.8 Z" />
        </g>
      )}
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
