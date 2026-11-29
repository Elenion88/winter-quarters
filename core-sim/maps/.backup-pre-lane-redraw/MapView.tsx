import {
  type DispatchEvent,
  type Faction,
  type Hazard,
  type MapGraph,
  type MapPing,
  type MatchState,
  type PlayerId,
  type ReinforcementPlacement,
  type TerritoryId,
} from "@winter-quarters/core-sim";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { MapPingKind } from "@winter-quarters/core-sim";
import { FACTION_THEMES, REGION_FILLS } from "../theme/factions";
import {
  buildTerritoryIndex,
  curvedArrowPath,
  hitTestTerritory,
  mapBoundsWithBadges,
  placeInsidePolygon,
  sharedBorderPath,
  waterChannelRoute,
} from "./geometry";

export interface DraftArrow {
  readonly fromId: TerritoryId;
  readonly toId: TerritoryId;
  readonly troopCount: number;
  readonly previewLabel: string | null;
  readonly committed: boolean;
}

interface MapViewProps {
  readonly map: MapGraph;
  readonly state: MatchState;
  readonly localPlayerId: PlayerId | null;
  readonly selectedId: TerritoryId | null;
  readonly highlightIds: readonly TerritoryId[];
  readonly draftArrows: readonly DraftArrow[];
  readonly mapPings: readonly MapPing[];
  readonly reinforcements?: readonly ReinforcementPlacement[];
  readonly replayEvent: DispatchEvent | null;
  readonly interactive: boolean;
  /** When false (Reinforce / Ping modes), every tap fires onTerritoryTap — no double-tap swallow. */
  readonly doubleTapEnabled?: boolean;
  /**
   * When this token changes, ease the camera back to the full-map home pose.
   * Used before Dispatch Replay so the theater is fully visible.
   */
  readonly cameraHomeToken?: string | number | null;
  readonly onTerritoryTap: (id: TerritoryId) => void;
  readonly onTerritoryDoubleTap: (id: TerritoryId) => void;
}

function ownerFaction(state: MatchState, ownerId: PlayerId | null): Faction | null {
  if (!ownerId) return null;
  return state.players.find((p) => p.playerId === ownerId)?.faction ?? null;
}

/** Local drifting blizzard only — not the map-wide Long Winter seal. */
function blizzardTerritorySet(hazards: readonly Hazard[]): Set<string> {
  const ids = new Set<string>();
  for (const h of hazards) {
    if (h.kind !== "blizzard") continue;
    for (const id of h.territoryIds) ids.add(id);
  }
  return ids;
}

function longWinterTerritorySet(hazards: readonly Hazard[]): Set<string> {
  const ids = new Set<string>();
  for (const h of hazards) {
    if (h.kind !== "long_winter") continue;
    for (const id of h.territoryIds) ids.add(id);
  }
  return ids;
}

function edgeKeys(hazards: readonly Hazard[], kind: Hazard["kind"]): Set<string> {
  const keys = new Set<string>();
  for (const h of hazards) {
    if (h.kind !== kind) continue;
    if (!("edges" in h)) continue;
    for (const e of h.edges) {
      keys.add(e.fromId < e.toId ? `${e.fromId}|${e.toId}` : `${e.toId}|${e.fromId}`);
    }
  }
  return keys;
}

export function MapView(props: MapViewProps) {
  const [stageAspect, setStageAspect] = useState(0.768);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setStageAspect(r.width / r.height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);

  const bounds = mapBoundsWithBadges(props.map, 0.04);
  const geom = useMemo(() => buildTerritoryIndex(props.map), [props.map]);
  const contentAspect = bounds.width / Math.max(bounds.height, 1e-6);
  const anchorY = contentAspect > stageAspect ? "YMin" : "YMid";
  const preserve = `xMid${anchorY} meet`;
  const landUnionPath = useMemo(() => {
    // One path containing every territory subpath. With `fill-rule="nonzero"` the
    // union fills solidly while the per-cell stroke ink underneath stays covered.
    return props.map.territories
      .map((node) => geom.get(node.id)?.path)
      .filter((d): d is string => Boolean(d))
      .join(" ");
  }, [props.map, geom]);

  const crossings = useMemo(() => {
    const allPolygons = props.map.territories
      .map((t) => geom.get(t.id)?.points)
      .filter((p): p is readonly { x: number; y: number }[] => Boolean(p));
    const water: Array<{
      key: string;
      isSea: boolean;
      edgeFrozen: boolean;
      path: string;
      mx: number;
      my: number;
      start: { x: number; y: number };
      end: { x: number; y: number };
    }> = [];
    const seam: Array<{
      key: string;
      isSea: boolean;
      edgeFrozen: boolean;
      path: string;
      mx: number;
      my: number;
    }> = [];
    for (const edge of props.map.edges) {
      const isSea = edge.borderType === "sea_lane";
      const isRiver =
        edge.borderType === "river_bridge" || edge.borderType === "frozen_river";
      if (!isSea && !isRiver) continue;
      const ga = geom.get(edge.fromId);
      const gb = geom.get(edge.toId);
      if (!ga || !gb) continue;
      const key =
        edge.fromId < edge.toId ? `${edge.fromId}|${edge.toId}` : `${edge.toId}|${edge.fromId}`;
      const edgeFrozen = edge.borderType === "frozen_river";
      const channel = waterChannelRoute(ga.points, gb.points, allPolygons);
      if (channel) {
        water.push({
          key,
          isSea,
          edgeFrozen,
          path: channel.path,
          mx: channel.mx,
          my: channel.my,
          start: channel.start,
          end: channel.end,
        });
      } else {
        const shared = sharedBorderPath(ga.points, gb.points);
        if (shared) {
          seam.push({ key, isSea, edgeFrozen, path: shared.path, mx: shared.mx, my: shared.my });
        }
      }
    }
    return { water, seam };
  }, [props.map, geom]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [camera, setCamera] = useState({ x: 0, y: 0, scale: 1 });
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    cx: number;
    cy: number;
    dragging: boolean;
    captured: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ id: TerritoryId; at: number } | null>(null);
  const doubleTapEnabled = props.doubleTapEnabled !== false;

  useEffect(() => {
    setCamera({ x: 0, y: 0, scale: 1 });
  }, [props.map.id]);

  // Ease back to full-map framing (e.g. before Dispatch Replay).
  useEffect(() => {
    if (props.cameraHomeToken == null) return;
    const from = cameraRef.current;
    const alreadyHome =
      Math.abs(from.x) < 0.001 && Math.abs(from.y) < 0.001 && Math.abs(from.scale - 1) < 0.001;
    if (alreadyHome) return;
    let frameId = 0;
    const start = performance.now();
    const duration = 520;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Ease-out cubic — settles into the theater view.
      const e = 1 - (1 - t) ** 3;
      setCamera({
        x: from.x * (1 - e),
        y: from.y * (1 - e),
        scale: from.scale + (1 - from.scale) * e,
      });
      if (t < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [props.cameraHomeToken]);

  const reinforceById = new Map(
    (props.reinforcements ?? []).map((r) => [r.territoryId, r.troopCount] as const),
  );

  const forecastBlizzard = blizzardTerritorySet(props.state.forecastHazards);
  const activeBlizzard = blizzardTerritorySet(props.state.activeHazards);
  const activeLongWinter = longWinterTerritorySet(props.state.activeHazards);
  const longWinterBlanket =
    activeLongWinter.size > 0 &&
    activeLongWinter.size >= Math.ceil(props.map.territories.length * 0.6);
  const activeFreeze = edgeKeys(props.state.activeHazards, "deep_freeze");
  const forecastFreeze = edgeKeys(props.state.forecastHazards, "deep_freeze");
  const activeBlockade = edgeKeys(props.state.activeHazards, "sea_blockade");
  const forecastBlockade = edgeKeys(props.state.forecastHazards, "sea_blockade");

  const regionIndex = new Map(props.map.regions.map((r, i) => [r.id, i]));

  function pointerToMap(clientX: number, clientY: number): { x: number; y: number } | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const local = pt.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  }

  function territoryIdAtPoint(clientX: number, clientY: number): TerritoryId | null {
    const hit = document.elementFromPoint(clientX, clientY);
    let node: Element | null = hit;
    while (node) {
      const id = node.getAttribute("data-territory-id");
      if (id) return id as TerritoryId;
      node = node.parentElement;
    }
    const point = pointerToMap(clientX, clientY);
    if (!point) return null;
    return hitTestTerritory(props.map, point, geom);
  }

  function fireTap(id: TerritoryId) {
    const now = performance.now();
    const last = lastTapRef.current;
    if (doubleTapEnabled && last && last.id === id && now - last.at < 320) {
      lastTapRef.current = null;
      props.onTerritoryDoubleTap(id);
      return;
    }
    lastTapRef.current = { id, at: now };
    props.onTerritoryTap(id);
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    // Pan only while planning — replay keeps the theater locked wide.
    if (!props.interactive) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cx: camera.x,
      cy: camera.y,
      dragging: false,
      captured: false,
    };
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (!drag.dragging && dist > 8) {
      drag.dragging = true;
      svgRef.current?.setPointerCapture?.(e.pointerId);
      drag.captured = true;
    }
    if (!drag.dragging) return;
    const dx = (e.clientX - drag.startX) * (bounds.width / (svgRef.current?.clientWidth || 1));
    const dy = (e.clientY - drag.startY) * (bounds.height / (svgRef.current?.clientHeight || 1));
    setCamera((c) => ({ ...c, x: drag.cx - dx, y: drag.cy - dy }));
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.captured) {
      svgRef.current?.releasePointerCapture?.(e.pointerId);
    }
    if (!props.interactive || !drag || drag.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (drag.dragging || dist > 8) return;
    const id = territoryIdAtPoint(e.clientX, e.clientY);
    if (!id) return;
    fireTap(id);
  }

  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    e.preventDefault();
    if (!props.interactive) return;
    const delta = e.deltaY > 0 ? 0.92 : 1.08;
    setCamera((c) => ({
      ...c,
      scale: Math.min(2.2, Math.max(1, c.scale * delta)),
    }));
  }

  const cx = bounds.minX + bounds.width / 2;
  const cy = bounds.minY + bounds.height / 2;
  const cameraTransform =
    camera.scale === 1 && camera.x === 0 && camera.y === 0
      ? undefined
      : `translate(${cx + camera.x} ${cy + camera.y}) scale(${camera.scale}) translate(${-cx} ${-cy})`;

  return (
    <svg
      ref={svgRef}
      className="map-svg"
      viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
      preserveAspectRatio={preserve}
      role="img"
      aria-label={`${props.map.name} campaign map`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={(e) => {
        const drag = dragRef.current;
        if (drag?.captured) svgRef.current?.releasePointerCapture?.(e.pointerId);
        dragRef.current = null;
      }}
      onWheel={onWheel}
    >
      <defs>
        <pattern id="ocean-waves" width="0.85" height="0.55" patternUnits="userSpaceOnUse">
          <rect width="0.85" height="0.55" fill="#0b3a5c" />
          <path
            d="M0 0.18 Q0.21 0.08 0.42 0.18 T0.85 0.18"
            fill="none"
            stroke="#1a5a7e"
            strokeWidth="0.028"
          />
          <path
            d="M0 0.38 Q0.21 0.28 0.42 0.38 T0.85 0.38"
            fill="none"
            stroke="#164f70"
            strokeWidth="0.022"
          />
          <path
            d="M-0.1 0.08 Q0.11 -0.02 0.32 0.08 T0.75 0.08"
            fill="none"
            stroke="#246888"
            strokeWidth="0.016"
            opacity="0.7"
          />
        </pattern>
        <pattern id="parchment-grain" width="0.4" height="0.4" patternUnits="userSpaceOnUse">
          <circle cx="0.1" cy="0.1" r="0.02" fill="rgba(90,70,40,0.08)" />
          <circle cx="0.3" cy="0.25" r="0.015" fill="rgba(60,50,30,0.06)" />
        </pattern>
        <pattern id="blizzard-seal" width="0.55" height="0.55" patternUnits="userSpaceOnUse">
          <rect width="0.55" height="0.55" fill="rgba(210, 228, 245, 0.28)" />
          <path
            d="M-0.05 0.55 L0.55 -0.05 M0.2 0.55 L0.8 -0.05"
            fill="none"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth="0.03"
          />
        </pattern>
        <mask id="water-only" maskUnits="userSpaceOnUse" x={bounds.minX} y={bounds.minY} width={bounds.width} height={bounds.height}>
          <rect x={bounds.minX} y={bounds.minY} width={bounds.width} height={bounds.height} fill="white" />
          <path d={landUnionPath} fill="black" fillRule="nonzero" />
        </mask>
        <marker id="arrowhead" markerWidth="0.35" markerHeight="0.35" refX="0.28" refY="0.12" orient="auto">
          <path d="M0,0 L0.3,0.12 L0,0.24 Z" fill="var(--ink)" />
        </marker>
      </defs>

      <rect
        x={bounds.minX}
        y={bounds.minY}
        width={bounds.width}
        height={bounds.height}
        fill="url(#ocean-waves)"
      />

      <g
        className="compass-rose"
        transform={`translate(${bounds.minX + bounds.width * 0.08} ${bounds.minY + bounds.height * 0.08})`}
        opacity={0.55}
        pointerEvents="none"
      >
        <circle r={0.28} fill="none" stroke="#d8e6f0" strokeWidth={0.025} />
        <circle r={0.16} fill="none" stroke="#d8e6f0" strokeWidth={0.015} />
        <polygon points="0,-0.34 0.055,-0.03 0,0.02 -0.055,-0.03" fill="var(--seal-wax)" />
        <polygon points="0,0.34 0.055,0.03 0,-0.02 -0.055,0.03" fill="#d8e6f0" opacity={0.7} />
        <text y={-0.42} textAnchor="middle" fontSize={0.13} fill="#d8e6f0" fontFamily="Cormorant Garamond, Georgia, serif">
          N
        </text>
      </g>

      <g transform={cameraTransform}>
        {/* Open-water sea lanes & river crossings — rendered behind land so they never cut over territories. */}
        <g className="water-crossings" pointerEvents="none" mask="url(#water-only)">
          {crossings.water.map((c) => {
            const frozen = activeFreeze.has(c.key) || c.edgeFrozen;
            const forecastIce = forecastFreeze.has(c.key);
            const blocked = activeBlockade.has(c.key);
            const forecastBlock = forecastBlockade.has(c.key);
            const stroke = blocked
              ? "#ef5350"
              : c.isSea
                ? "#6ec6e6"
                : frozen
                  ? "#d6f0ff"
                  : "#7dd3fc";
            return (
              <g key={c.key} className={c.isSea ? "sea-lane" : "river-link"}>
                {/* Dark casing separates routes from the ocean texture and makes
                    overlapping lanes readable as distinct shore-to-shore links. */}
                <path
                  d={c.path}
                  fill="none"
                  stroke="#082f49"
                  strokeWidth={blocked ? 5.5 : 5}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  opacity={0.9}
                />
                <path
                  d={c.path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={blocked ? 2.8 : frozen ? 3 : 2.5}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={frozen ? undefined : c.isSea ? "6 4" : "5 3"}
                  strokeLinecap="round"
                  opacity={blocked ? 0.98 : 1}
                />
                {forecastIce && (
                  <circle
                    cx={c.mx}
                    cy={c.my}
                    r={0.09}
                    fill="none"
                    stroke="#cfe9f7"
                    strokeWidth={1.4}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray="2.5 2"
                    className="ice-forecast"
                  />
                )}
                {(blocked || forecastBlock) && (
                  <g
                    className="blockade-flag"
                    transform={`translate(${c.mx} ${c.my})`}
                    opacity={blocked ? 1 : 0.65}
                  >
                    <circle r={0.11} fill="#142333" stroke="#ef5350" strokeWidth={0.025} />
                    <path
                      d="M-0.05 -0.05 L0.05 0.05 M0.05 -0.05 L-0.05 0.05"
                      stroke="#ef5350"
                      strokeWidth={0.032}
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Coastline: thick dark stroke around every cell, then ONE merged land underlay
            painted over it. The union underlay covers all interior stroke ink, so only
            the outer 2px rim survives — a clean shoreline, never a ring per territory. */}
        <g className="coast-silhouette" pointerEvents="none">
          {props.map.territories.map((node) => {
            const g = geom.get(node.id);
            if (!g) return null;
            return (
              <path
                key={`coast-${node.id}`}
                d={g.path}
                fill="none"
                stroke="#1e293b"
                strokeWidth={5}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}
          <path
            d={landUnionPath}
            fill="#c9bda0"
            fillRule="nonzero"
            stroke="none"
          />
        </g>

        {/* Territory fills pass — drawn completely before borders so no fill ever covers a neighbor's border. */}
        <g className="territory-fills">
          {props.map.territories.map((node) => {
            const g = geom.get(node.id)!;
            const tile = props.state.territories.find((t) => t.territoryId === node.id);
            const faction = ownerFaction(props.state, tile?.ownerId ?? null);
            const regionFill =
              REGION_FILLS[(regionIndex.get(node.regionId) ?? 0) % REGION_FILLS.length];
            const landFill = faction ? FACTION_THEMES[faction].landFill : regionFill;
            const selected = props.selectedId === node.id;
            const localBlizzard = activeBlizzard.has(node.id);
            // Long Winter is map-scale — don't stripe every tile when it blankets the ridge.
            const longWinterTile =
              !longWinterBlanket && !localBlizzard && activeLongWinter.has(node.id);
            const forecast = !localBlizzard && forecastBlizzard.has(node.id);
            return (
              <g key={node.id} className="territory">
                <path
                  d={g.path}
                  data-territory-id={node.id}
                  fill={landFill}
                  fillRule="nonzero"
                  stroke="none"
                />
                <path d={g.path} fill="url(#parchment-grain)" pointerEvents="none" />
                {localBlizzard && (
                  <path
                    d={g.path}
                    fill="url(#blizzard-seal)"
                    className="blizzard-active"
                    pointerEvents="none"
                  />
                )}
                {longWinterTile && (
                  <path
                    d={g.path}
                    fill="rgba(200, 220, 235, 0.16)"
                    className="long-winter-tile"
                    pointerEvents="none"
                  />
                )}
                {forecast && (
                  <path
                    d={g.path}
                    fill="rgba(190, 215, 240, 0.18)"
                    className="blizzard-forecast"
                    pointerEvents="none"
                  />
                )}
                {selected && (
                  <path
                    d={g.path}
                    fill="rgba(255, 236, 180, 0.38)"
                    className="territory-selected-wash"
                    pointerEvents="none"
                  />
                )}
              </g>
            );
          })}
        </g>

        {/* Territory borders pass — crisp per-cell strokes above all fills. */}
        <g className="territory-borders" pointerEvents="none">
          {props.map.territories.map((node) => {
            const g = geom.get(node.id);
            if (!g) return null;
            return (
              <path
                key={`border-${node.id}`}
                d={g.path}
                fill="none"
                stroke="#1e293b"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            );
          })}
        </g>

        {/* Port badges sit just inside their owning coastal territory. Keeping
            these above land makes their ownership explicit and prevents a
            badge from appearing on a shared territory border. */}
        <g className="crossing-terminals" pointerEvents="none">
          {crossings.water.flatMap((c) => {
            const frozen = activeFreeze.has(c.key) || c.edgeFrozen;
            const blocked = activeBlockade.has(c.key);
            const fill = blocked
              ? "#ef5350"
              : c.isSea
                ? "#6ec6e6"
                : frozen
                  ? "#d6f0ff"
                  : "#7dd3fc";
            return [c.start, c.end].map((terminal, terminalIndex) => (
              <g
                key={`${c.key}-terminal-${terminalIndex}`}
                transform={`translate(${terminal.x} ${terminal.y})`}
                className="crossing-terminal"
              >
                <circle
                  r={0.105}
                  fill="#f7efd8"
                  stroke="#082f49"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
                <circle r={0.042} fill={fill} />
              </g>
            ));
          })}
        </g>

        {/* Shared-seam river borders (welded river frontiers traced cleanly along the border itself). */}
        <g className="shared-river-borders" pointerEvents="none">
          {crossings.seam.map((c) => {
            const frozen = activeFreeze.has(c.key) || c.edgeFrozen;
            const forecastIce = forecastFreeze.has(c.key);
            const blocked = activeBlockade.has(c.key);
            const stroke = blocked
              ? "#dc2626"
              : frozen
                ? "#7dd3fc"
                : "#2563eb";
            return (
              <g key={`seam-${c.key}`} className={c.isSea ? "sea-lane" : "river-link"}>
                <path
                  d={c.path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={frozen ? 2.6 : 2.4}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={frozen ? undefined : "4 3"}
                  strokeLinecap="round"
                />
                {forecastIce && (
                  <circle
                    cx={c.mx}
                    cy={c.my}
                    r={0.08}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.3}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray="2.5 2"
                    className="ice-forecast"
                  />
                )}
              </g>
            );
          })}
        </g>

        {longWinterBlanket && (
          <g
            className="long-winter-banner"
            transform={`translate(${cx} ${bounds.minY + bounds.height * 0.06})`}
            pointerEvents="none"
          >
            <rect
              x={-1.35}
              y={-0.22}
              width={2.7}
              height={0.44}
              rx={0.1}
              fill="rgba(232, 242, 250, 0.92)"
              stroke="#5a8fb8"
              strokeWidth={0.025}
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={0.16}
              fontWeight={650}
              fill="#2a4a66"
              fontFamily="Cormorant Garamond, Georgia, serif"
            >
              Long Winter — outer rings sealed
            </text>
          </g>
        )}

        {/* Selection / legal-target rings — above cartography so they stay readable. */}
        <g className="selection-layer" pointerEvents="none">
          {props.map.territories.map((node) => {
            const g = geom.get(node.id);
            if (!g) return null;
            const selected = props.selectedId === node.id;
            const highlighted = props.highlightIds.includes(node.id);
            if (!selected && !highlighted) return null;
            if (selected) {
              return (
                <g key={`sel-${node.id}`}>
                  <path
                    d={g.path}
                    fill="none"
                    stroke="#f3e2b0"
                    strokeWidth={6}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                    className="territory-selected-halo"
                  />
                  <path
                    d={g.path}
                    fill="none"
                    stroke="var(--seal-wax)"
                    strokeWidth={3}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                    className="territory-selected-ring"
                  />
                </g>
              );
            }
            return (
              <g key={`hot-${node.id}`}>
                <path
                  d={g.path}
                  fill="rgba(70, 140, 90, 0.22)"
                  className="territory-hot-wash"
                />
                <path
                  d={g.path}
                  fill="none"
                  stroke="#2f6b45"
                  strokeWidth={3.5}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  strokeDasharray="6 3"
                  className="territory-hot"
                />
              </g>
            );
          })}
        </g>

        {props.draftArrows.map((arrow, index) => {
          const from = geom.get(arrow.fromId)?.centroid;
          const to = geom.get(arrow.toId)?.centroid;
          if (!from || !to) return null;
          const mid = {
            x: (from.x + to.x) / 2,
            y: (from.y + to.y) / 2 - 0.2,
          };
          return (
            <g key={`${arrow.fromId}-${arrow.toId}-${index}`} pointerEvents="none">
              <path
                d={curvedArrowPath(from, to)}
                fill="none"
                stroke={arrow.committed ? "var(--ink)" : "var(--seal-wax)"}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                markerEnd="url(#arrowhead)"
                opacity={arrow.committed ? 0.85 : 1}
              />
              {arrow.previewLabel && (
                <g transform={`translate(${mid.x} ${mid.y})`}>
                  <rect x={-0.45} y={-0.16} width={0.9} height={0.32} rx={0.06} fill="var(--parchment-deep)" stroke="var(--ink)" strokeWidth={0.02} />
                  <text textAnchor="middle" dominantBaseline="middle" fontSize={0.12} fill="var(--ink)" className="preview-badge">
                    {arrow.previewLabel}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Troop medallions + contained landmark / blizzard marks (never on borders). */}
        {props.state.territories.map((tile) => {
          const g = geom.get(tile.territoryId);
          const node = props.map.territories.find((t) => t.id === tile.territoryId);
          const pending = reinforceById.get(tile.territoryId) ?? 0;
          const displayCount = tile.troopCount + pending;
          if (!g || displayCount <= 0) return null;
          const faction = ownerFaction(props.state, tile.ownerId);
          const theme = faction ? FACTION_THEMES[faction] : null;
          const localBlizzard = activeBlizzard.has(tile.territoryId);
          const selected = props.selectedId === tile.territoryId;
          const landmark =
            node && node.landmark !== "none"
              ? (node.landmark as "star_fort" | "harbor_port" | "command_arsenal")
              : null;
          const anchor = g.centroid;
          // Keep satellite badges inside this cell — fixed diagonal offsets were landing on borders.
          const reinforceAt = placeInsidePolygon(g.points, anchor, { x: 0.22, y: -0.22 }, 0.12);
          // Landmarks hug the medallion (south) so they cannot sit on a triple-point border.
          const landmarkAt = landmark
            ? placeInsidePolygon(g.points, anchor, { x: 0.02, y: 0.28 }, 0.12)
            : null;
          // Snowflake only for local blizzards — Long Winter uses the map banner instead.
          const sealAt = localBlizzard
            ? placeInsidePolygon(g.points, anchor, { x: -0.22, y: -0.2 }, 0.1)
            : null;
          return (
            <g key={`troop-${tile.territoryId}`} pointerEvents="none">
              <g transform={`translate(${anchor.x} ${anchor.y})`}>
                {selected && (
                  <circle
                    r={0.32}
                    fill="none"
                    stroke="#f3e2b0"
                    strokeWidth={0.06}
                    className="territory-selected-halo"
                  />
                )}
                <circle
                  r={selected ? 0.23 : 0.2}
                  fill={theme?.medallion ?? "#6a655c"}
                  stroke={
                    localBlizzard
                      ? "#9ec4d8"
                      : selected
                        ? "#f3e2b0"
                        : theme?.stroke ?? "#f4efe4"
                  }
                  strokeWidth={localBlizzard ? 0.05 : selected ? 0.055 : 0.035}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={0.18}
                  fontWeight={700}
                  fill="#fff"
                  className="troop-count"
                >
                  {displayCount}
                </text>
                {tile.isEntrenched && (
                  <path
                    d="M -0.12,-0.28 L 0,-0.38 L 0.12,-0.28 L 0.12,-0.18 L -0.12,-0.18 Z"
                    fill="var(--parchment)"
                    stroke="var(--ink)"
                    strokeWidth={0.02}
                  />
                )}
              </g>
              {pending > 0 && (
                <g
                  transform={`translate(${reinforceAt.x} ${reinforceAt.y})`}
                  className="reinforce-badge"
                >
                  <rect
                    x={-0.2}
                    y={-0.12}
                    width={0.4}
                    height={0.24}
                    rx={0.06}
                    fill="#1f7a3a"
                    stroke="#0d3d1c"
                    strokeWidth={0.02}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={0.14}
                    fontWeight={700}
                    fill="#e8ffe9"
                  >
                    +{pending}
                  </text>
                </g>
              )}
              {sealAt && (
                <g
                  transform={`translate(${sealAt.x} ${sealAt.y})`}
                  className="blizzard-seal-badge"
                >
                  <circle r={0.11} fill="#e8f4ff" stroke="#5a8fb8" strokeWidth={0.025} />
                  <path
                    d="M0 -0.06 V0.06 M-0.06 0 H0.06 M-0.04 -0.04 L0.04 0.04 M-0.04 0.04 L0.04 -0.04"
                    fill="none"
                    stroke="#3a6f96"
                    strokeWidth={0.022}
                    strokeLinecap="round"
                  />
                </g>
              )}
              {landmark && landmarkAt && (
                <LandmarkMark
                  x={landmarkAt.x}
                  y={landmarkAt.y}
                  landmark={landmark}
                />
              )}
            </g>
          );
        })}

        {props.mapPings.map((ping) => {
          const g = geom.get(ping.territoryId);
          if (!g) return null;
          const at = placeInsidePolygon(g.points, g.centroid, { x: 0.28, y: -0.28 }, 0.14);
          return (
            <g
              key={`ping-${ping.kind}-${ping.territoryId}`}
              transform={`translate(${at.x} ${at.y})`}
              className="map-ping-mark"
              pointerEvents="none"
            >
              <circle r={0.16} fill="var(--parchment-deep)" stroke="var(--ink)" strokeWidth={0.025} />
              <MapPingMark kind={ping.kind} />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function MapPingMark(props: { readonly kind: MapPingKind }) {
  if (props.kind === "target") {
    return (
      <g stroke="var(--seal-wax)" strokeWidth={0.035} fill="var(--seal-wax)">
        <path d="M -0.08 0.08 L 0.08 -0.08" />
        <path d="M -0.08 -0.08 L 0.08 0.08" />
      </g>
    );
  }
  if (props.kind === "truce") {
    return (
      <g fill="var(--sage)" stroke="var(--ink)" strokeWidth={0.02}>
        <path d="M -0.05 0.1 V -0.08" />
        <path d="M -0.05 -0.08 H 0.08 L 0.04 -0.02 L 0.08 0.04 H -0.05 Z" />
      </g>
    );
  }
  return (
    <g fill="none" stroke="var(--ink)" strokeWidth={0.03}>
      <ellipse cx={0} cy={0} rx={0.09} ry={0.055} />
      <circle cx={0} cy={0} r={0.035} fill="var(--ink)" />
    </g>
  );
}

function LandmarkMark(props: {
  x: number;
  y: number;
  landmark: "star_fort" | "harbor_port" | "command_arsenal";
}) {
  const { x, y, landmark } = props;
  const badge = (
    <circle r={0.14} fill="#f7efd8" stroke="var(--ink)" strokeWidth={0.03} />
  );
  if (landmark === "star_fort") {
    return (
      <g transform={`translate(${x} ${y})`} className="landmark-icon">
        {badge}
        <polygon
          points="0,-0.09 0.024,-0.024 0.1,-0.024 0.036,0.016 0.056,0.09 0,0.04 -0.056,0.09 -0.036,0.016 -0.1,-0.024 -0.024,-0.024"
          fill="var(--ink)"
        />
      </g>
    );
  }
  if (landmark === "harbor_port") {
    return (
      <g
        transform={`translate(${x} ${y})`}
        className="landmark-icon"
        fill="none"
        stroke="var(--ink)"
        strokeWidth={0.026}
      >
        {badge}
        <circle cx={0} cy={-0.04} r={0.03} />
        <path d="M0 -0.01 V0.07 M-0.065 0.015 Q0 0.1 0.065 0.015 M-0.055 0.07 H0.055" strokeLinecap="round" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x} ${y})`} className="landmark-icon">
      {badge}
      <path d="M-0.07 0.06 L0 -0.08 L0.07 0.06 Z" fill="none" stroke="var(--ink)" strokeWidth={0.024} />
      <path d="M-0.04 0.015 H0.04" stroke="var(--ink)" strokeWidth={0.024} />
      <path d="M-0.08 0.08 L0.08 -0.05 M-0.08 -0.05 L0.08 0.08" stroke="var(--ink)" strokeWidth={0.02} />
    </g>
  );
}
