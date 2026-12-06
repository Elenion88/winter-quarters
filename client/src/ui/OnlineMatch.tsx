import {
  evaluateMarchPassability,
  findBorder,
  isTerritorySealed,
  LONG_WINTER_END_ROUND,
  LONG_WINTER_START_ROUND,
  playerHoldsCommandArsenal,
  previewMarchAttack,
  SCOUT_MARCH_MAX,
  tacticalOrderCap,
  type MapGraph,
  type Hazard,
  type MapPing,
  type MapPingKind,
  type MatchState,
  type PlayerId,
  type TerritoryId,
} from "@winter-quarters/core-sim";
import { useEffect, useRef, useState } from "react";
import { REPLAY_CAMERA_LEAD_IN_MS, type ReplayFrame } from "../game/dispatchReplay";
import { isMuted, playPingDrop, playPlanningTap, playSealStamp, playWoodClick, toggleMute } from "../game/feedback";
import {
  addEntrench,
  adjustPendingTroops,
  beginMarch,
  cancelPendingMarch,
  commitMarch,
  emptyDraft,
  placeMapPing,
  placeReinforcement,
  removeLastOrder,
  toPayload,
  troopsAvailable,
  type OrderDraft,
} from "../game/orderDraft";
import { boardAfterEvents } from "../game/replayBoard";
import type { FogBand, PlayerView } from "../net/messages";
import { finishOnlineReplay, leaveOnline, lockOnlineOrders, type OnlineSnapshot } from "../net/onlineTable";
import { factionLabel, presentTable } from "../net/tableState";
import { MapView, type DraftArrow } from "../map/MapView";
import type { ReplayFx } from "../map/ReplayFxLayer";
import { FACTION_THEMES, type FactionTheme } from "../theme/factions";
import { CoachBanner } from "./CoachBanner";
import { ConfirmDialog } from "./ConfirmDialog";
import { DispatchReplayOverlay } from "./DispatchReplayOverlay";
import { LongWinterWarning } from "./LongWinterWarning";
import { MapLegend } from "./MapLegend";
import { MapPingSelector } from "./MapPingSelector";
import { SeatChecks, TurnClock } from "./MatchStatus";
import { OrderPips } from "./OrderPips";
import { TroopSliderPill } from "./TroopSliderPill";
import { TutorialOverlay } from "./TutorialOverlay";

function marchCapOrReason(
  map: MapGraph,
  hazards: readonly Hazard[],
  fromId: TerritoryId,
  toId: TerritoryId,
  available: number,
): { ok: true; cap: number } | { ok: false; reason: string } {
  if (available < 1) return { ok: false, reason: "No troops available to march" };
  const full = evaluateMarchPassability(map, hazards, fromId, toId, available);
  if (full.ok) return { ok: true, cap: available };
  const scout = Math.min(available, SCOUT_MARCH_MAX);
  if (scout < available) {
    const scoutPass = evaluateMarchPassability(map, hazards, fromId, toId, scout);
    if (scoutPass.ok) return { ok: true, cap: scout };
  }
  return { ok: false, reason: full.reason ?? "That march is blocked by weather" };
}

export function OnlineMatch(props: { readonly snap: OnlineSnapshot }) {
  const table = props.snap.table;
  if (!table) return null;
  return <LiveTable snap={props.snap} view={table.view} />;
}

function LiveTable(props: { readonly snap: OnlineSnapshot; readonly view: PlayerView }) {
  const table = props.snap.table!;
  const view = props.view;
  const presented = presentTable(view);
  const [draft, setDraft] = useState<OrderDraft>(() => emptyDraft(view.income));
  const [draftRound, setDraftRound] = useState(view.roundNumber);
  const [reinforceMode, setReinforceMode] = useState(false);
  const [pingKind, setPingKind] = useState<MapPingKind | null>(null);
  const [muted, setMuted] = useState(isMuted);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [replayBeat, setReplayBeat] = useState<{ key: number; frame: ReplayFrame } | null>(null);
  const [replayArmed, setReplayArmed] = useState(false);
  const beatCounter = useRef(0);
  const seenLock = useRef(false);

  if (table.screen === "planning" && view.yourOrders === null && draftRound !== view.roundNumber) {
    setDraftRound(view.roundNumber);
    setDraft(emptyDraft(view.income));
    setReinforceMode(false);
    setPingKind(null);
    setLocalError(null);
  }

  useEffect(() => {
    if (!seenLock.current) {
      seenLock.current = true;
      return;
    }
    if (view.yourOrders) playSealStamp();
  }, [view.yourOrders, view.roundNumber]);

  useEffect(() => {
    if (table.screen !== "replay") {
      setReplayArmed(false);
      return;
    }
    setReplayArmed(false);
    setReplayBeat(null);
    const arm = window.setTimeout(() => setReplayArmed(true), REPLAY_CAMERA_LEAD_IN_MS);
    return () => window.clearTimeout(arm);
  }, [table.screen, view.roundNumber, table.replayEvents]);

  const faction = presented.state.players.find((player) => player.playerId === view.you)?.faction ?? "continental_navy";
  const theme: FactionTheme = FACTION_THEMES[faction];
  const cap = tacticalOrderCap(playerHoldsCommandArsenal(presented.state, presented.map, view.you));
  const used = draft.tacticalOrders.length;
  const sealed = view.yourOrders !== null;
  const planning = table.screen === "planning" && !sealed;
  const error = localError ?? props.snap.error;

  const mapState = (() => {
    if (table.screen !== "replay" || !table.replayFromView) return presented.state;
    const base = presentTable(table.replayFromView).state;
    const completed =
      !replayBeat || replayBeat.frame.eventIndex < 0
        ? 0
        : replayBeat.frame.beatProgress >= 1
          ? replayBeat.frame.eventIndex + 1
          : replayBeat.frame.eventIndex;
    return boardAfterEvents(base, table.replayEvents, completed);
  })();

  const draftArrows: DraftArrow[] = [
    ...draft.tacticalOrders
      .filter((order) => order.type === "march")
      .map((order) => ({
        fromId: order.fromId,
        toId: order.toId,
        troopCount: order.troopCount,
        previewLabel: `${order.troopCount}`,
        committed: true,
      })),
    ...(draft.selectedFromId && draft.pendingMarchToId
      ? [
          {
            fromId: draft.selectedFromId,
            toId: draft.pendingMarchToId,
            troopCount: draft.pendingMarchTroops,
            previewLabel: marchPreview(
              presented.state,
              presented.map,
              presented.fogBands,
              view.you,
              draft.selectedFromId,
              draft.pendingMarchToId,
              draft.pendingMarchTroops,
            ),
            committed: false,
          },
        ]
      : []),
  ];
  const entrenchSource = view.yourOrders?.tacticalOrders ?? draft.tacticalOrders;
  const entrenchIds = entrenchSource
    .filter((order) => order.type === "entrench")
    .map((order) => order.territoryId);

  const pings: readonly MapPing[] = sealed
    ? view.publicPings.map((ping) => ({ kind: ping.kind, territoryId: ping.territoryId }))
    : [
        ...view.publicPings
          .filter((ping) => ping.playerId !== view.you)
          .map((ping) => ({ kind: ping.kind, territoryId: ping.territoryId })),
        ...draft.mapPings,
      ];

  function onTerritoryTap(id: TerritoryId): void {
    if (!planning) return;
    const tile = presented.state.territories.find((entry) => entry.territoryId === id);
    if (!tile) return;
    if (pingKind) {
      const next = placeMapPing(draft, pingKind, id);
      if (next.mapPings !== draft.mapPings) {
        playPingDrop();
        setDraft(next);
      }
      setPingKind(null);
      return;
    }
    if (reinforceMode) {
      if (tile.ownerId !== view.you) return;
      if (draft.reinforceRemaining <= 0) {
        setReinforceMode(false);
        return;
      }
      const next = placeReinforcement(draft, id, 1);
      if (next === draft) return;
      playPlanningTap();
      setDraft({ ...next, selectedFromId: null, pendingMarchToId: null, pendingMarchTroops: 0 });
      if (next.reinforceRemaining <= 0) setReinforceMode(false);
      return;
    }
    if (draft.selectedFromId && !draft.pendingMarchToId) {
      const from = draft.selectedFromId;
      if (from === id) {
        setDraft(cancelPendingMarch(draft));
        return;
      }
      if (!findBorder(presented.map, from, id)) return;
      const available = troopsAvailable(presented.state, from, draft);
      const route = marchCapOrReason(presented.map, presented.state.activeHazards, from, id, available);
      if (!route.ok) {
        setLocalError(route.reason);
        return;
      }
      playPlanningTap();
      setLocalError(null);
      setDraft(beginMarch(draft, from, id, route.cap));
      return;
    }
    if (tile.ownerId === view.you) {
      playPlanningTap();
      setDraft({ ...draft, selectedFromId: id, pendingMarchToId: null, pendingMarchTroops: 0 });
    }
  }

  const maxPending =
    draft.selectedFromId != null ? troopsAvailable(presented.state, draft.selectedFromId, draft) : 0;
  const originSealed =
    draft.selectedFromId != null && isTerritorySealed(draft.selectedFromId, presented.state.activeHazards);

  const highlightIds = (() => {
    if (table.screen === "replay") return replayBeat?.frame.highlightTerritoryIds ?? [];
    const from = draft.selectedFromId;
    if (!from || draft.pendingMarchToId) return draft.pendingMarchToId && from ? [from, draft.pendingMarchToId] : [];
    const available = troopsAvailable(presented.state, from, draft);
    if (available < 1) return [];
    const neighbors: TerritoryId[] = [];
    for (const edge of presented.map.edges) {
      const to = edge.fromId === from ? edge.toId : edge.toId === from ? edge.fromId : null;
      if (!to) continue;
      const route = marchCapOrReason(presented.map, presented.state.activeHazards, from, to, available);
      if (route.ok) neighbors.push(to);
    }
    return neighbors;
  })();

  const replayFx: ReplayFx | null =
    replayBeat && replayBeat.frame.event
      ? { key: replayBeat.key, event: replayBeat.frame.event, beatMs: replayBeat.frame.beatMs }
      : null;

  return (
    <div className="device-shell">
      <div className="device-frame" style={{ ["--faction" as string]: theme.fill }}>
        {table.screen === "victory" && (
          <div className="victory-screen" style={{ ["--faction" as string]: theme.fill }}>
            <p className="brand-mark">Winter Quarters</p>
            <h1>Campaign Decided</h1>
            <p>
              {factionLabel(
                view.seats.find((seat) => seat.playerId === view.winnerId)?.faction ?? faction,
              )}{" "}
              holds the field.
            </p>
            <button type="button" className="start-campaign" onClick={leaveOnline}>
              Return to Desk
            </button>
          </div>
        )}

        {table.screen !== "victory" && (
          <div className="match-playfield">
            <header className="match-hud">
              <div className="hud-nav">
                <button type="button" className="hud-btn" aria-label="Menu" onClick={() => setMenuOpen(true)}>
                  Menu
                </button>
                <button
                  type="button"
                  className="hud-btn hud-help"
                  aria-label="How to Play"
                  onClick={() => setTutorialOpen(true)}
                >
                  ?
                </button>
              </div>
              <div className="hud-title">
                <p className="brand-mark">Winter Quarters</p>
                <h1>{presented.map.name}</h1>
              </div>
              <div className="hud-meta">
                <button
                  type="button"
                  className={muted ? "mute-toggle muted" : "mute-toggle"}
                  aria-pressed={muted}
                  aria-label={muted ? "Unmute soundscape" : "Mute soundscape"}
                  onClick={() => {
                    const next = toggleMute();
                    setMuted(next);
                    if (!next) playWoodClick();
                  }}
                >
                  {muted ? "Muted" : "Sound"}
                </button>
                <TurnClock deadline={view.deadline} graceUntil={view.graceUntil} />
                <span>{formatRoundLabel(presented.state)}</span>
                <span style={{ color: theme.stroke }}>{factionLabel(faction)}</span>
                {props.snap.code && <span className="hud-code">{props.snap.code}</span>}
                {props.snap.link === "closed" && <span className="turn-clock grace">Reconnecting…</span>}
              </div>
            </header>
            <SeatChecks you={view.you} seats={view.seats} />
            {table.screen === "planning" && <LongWinterWarning state={presented.state} />}
            <div className="map-stage">
              <MapView
                map={presented.map}
                state={mapState}
                localPlayerId={view.you}
                selectedId={reinforceMode || !planning ? null : draft.selectedFromId}
                highlightIds={highlightIds}
                draftArrows={planning ? draftArrows : []}
                mapPings={pings}
                reinforcements={planning ? draft.reinforcements : []}
                entrenchIds={entrenchIds}
                fogBands={presented.fogBands}
                replayFx={table.screen === "replay" ? replayFx : null}
                interactive={planning}
                doubleTapEnabled={planning && !reinforceMode && !pingKind}
                cameraHomeToken={
                  table.screen === "replay" ? `replay-${view.roundNumber}-${table.replayEvents.length}` : null
                }
                onTerritoryTap={onTerritoryTap}
                onTerritoryDoubleTap={(id) => {
                  if (!planning || pingKind || reinforceMode) return;
                  const tile = presented.state.territories.find((entry) => entry.territoryId === id);
                  if (!tile || tile.ownerId !== view.you || used >= cap) return;
                  playPlanningTap();
                  setDraft(addEntrench(draft, id));
                }}
              />
              <MapLegend />
              {table.screen === "replay" && !replayArmed && (
                <div className="replay-overlay">
                  <div className="replay-banner">
                    <p className="replay-kicker">Dispatch Replay</p>
                    <p className="replay-caption">Pulling back to the full theater…</p>
                    <button type="button" className="replay-skip" onClick={finishOnlineReplay}>
                      Skip
                    </button>
                  </div>
                </div>
              )}
              {table.screen === "replay" && replayArmed && (
                <DispatchReplayOverlay
                  events={table.replayEvents}
                  map={presented.map}
                  ownedTerritoryIds={presented.state.territories
                    .filter((territory) => territory.ownerId === view.you)
                    .map((territory) => territory.territoryId)}
                  onComplete={finishOnlineReplay}
                  onBeat={(frame) => {
                    beatCounter.current += 1;
                    setReplayBeat({ key: beatCounter.current, frame });
                  }}
                />
              )}
              {table.screen === "holding" && (
                <div className="replay-overlay">
                  <div className="replay-banner">
                    <p className="replay-caption">Waiting for the next planning phase…</p>
                  </div>
                </div>
              )}
            </div>

            {table.screen === "planning" && sealed && (
              <footer className="thumb-zone">
                <p className="setup-lead">Orders sealed. Waiting for the rest of the table.</p>
              </footer>
            )}

            {planning && (
              <footer className="thumb-zone">
                <CoachBanner
                  draft={draft}
                  reinforceMode={reinforceMode}
                  pingKind={pingKind}
                  orderCap={cap}
                  originSealed={originSealed}
                />
                {error && <p className="error-banner">{error}</p>}
                <div className="reinforce-row">
                  <button
                    type="button"
                    className={reinforceMode ? "choice active" : "choice"}
                    disabled={draft.reinforceRemaining <= 0 && !reinforceMode}
                    onClick={() => {
                      setReinforceMode((value) => {
                        const next = !value;
                        if (next) {
                          setPingKind(null);
                          setDraft((current) => ({
                            ...current,
                            selectedFromId: null,
                            pendingMarchToId: null,
                            pendingMarchTroops: 0,
                          }));
                        }
                        return next;
                      });
                    }}
                  >
                    Reinforce ({draft.reinforceRemaining})
                  </button>
                </div>
                <MapPingSelector
                  activeKind={pingKind}
                  used={draft.mapPings.length}
                  onSelect={(kind) => {
                    setPingKind(kind);
                    if (kind) setReinforceMode(false);
                    playPlanningTap();
                  }}
                />
                {draft.pendingMarchToId && (
                  <TroopSliderPill
                    troops={draft.pendingMarchTroops}
                    maxTroops={maxPending}
                    canConfirm={used < cap}
                    confirmBlockedReason={
                      used >= cap ? `Order cap reached (${used}/${cap}). Undo a March or Entrench first.` : undefined
                    }
                    onChange={(troops) => setDraft(adjustPendingTroops(draft, troops, maxPending))}
                    onConfirm={() => {
                      if (used >= cap) {
                        setLocalError(`Order cap reached (${used}/${cap}). Undo a March or Entrench first.`);
                        return;
                      }
                      const from = draft.selectedFromId;
                      const to = draft.pendingMarchToId;
                      if (!from || !to) return;
                      const pass = evaluateMarchPassability(
                        presented.map,
                        presented.state.activeHazards,
                        from,
                        to,
                        draft.pendingMarchTroops,
                      );
                      if (!pass.ok) {
                        setLocalError(pass.reason ?? "That march is blocked by weather");
                        return;
                      }
                      playPlanningTap();
                      setDraft(commitMarch(draft));
                    }}
                    onCancel={() => setDraft(cancelPendingMarch(draft))}
                  />
                )}
                <OrderPips
                  used={used}
                  cap={cap}
                  canLock={
                    used > 0 || draft.reinforceRemaining < draft.reinforceBudget || draft.mapPings.length > 0
                  }
                  onLock={() => {
                    setLocalError(null);
                    lockOnlineOrders(toPayload(draft, view.you, view.roundNumber));
                  }}
                  onUndo={() => setDraft(removeLastOrder(draft))}
                />
              </footer>
            )}
          </div>
        )}
        <TutorialOverlay open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        <ConfirmDialog
          open={menuOpen}
          title="Leave the table?"
          body="Your garrison passes to the defensive AI. This device will not rejoin the table."
          confirmLabel="Leave"
          cancelLabel="Stay"
          onConfirm={() => {
            setMenuOpen(false);
            leaveOnline();
          }}
          onCancel={() => setMenuOpen(false)}
        />
      </div>
    </div>
  );
}

function marchPreview(
  state: MatchState,
  map: MapGraph,
  fogBands: Readonly<Record<string, FogBand>>,
  you: PlayerId,
  fromId: TerritoryId,
  toId: TerritoryId,
  troops: number,
): string | null {
  const fog = fogBands[toId];
  if (fog) return `Fog ${fog === "low" ? "Low" : fog === "med" ? "Med" : "High"}`;
  const dest = state.territories.find((territory) => territory.territoryId === toId);
  if (!dest) return null;
  if (dest.ownerId === you) return `Transfer ${troops}`;
  if (dest.ownerId === null && dest.troopCount <= 0) return `Claim ${troops}`;
  const preview = previewMarchAttack({ map, state, fromId, toId, attackerTroops: troops });
  if ("ok" in preview && preview.ok === false) return preview.reason;
  if (!("outcome" in preview)) return null;
  if (preview.outcome === "attacker_wins") return `Win: +${preview.attacker.troopsOut}`;
  if (preview.outcome === "mutual_wipe") return "Mutual wipe";
  return `Hold: ${preview.defender.troopsOut}`;
}

function formatRoundLabel(state: MatchState): string {
  if (!state.mutators.longWinter) return `Round ${state.roundNumber}`;
  const shown = Math.min(state.roundNumber, LONG_WINTER_END_ROUND);
  const base = `Round ${shown} / ${LONG_WINTER_END_ROUND}`;
  if (shown >= LONG_WINTER_START_ROUND) return `${base} • Long Winter`;
  return base;
}
