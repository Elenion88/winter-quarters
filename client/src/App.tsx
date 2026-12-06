import {
  evaluateMarchPassability,
  findBorder,
  isTerritorySealed,
  LONG_WINTER_END_ROUND,
  LONG_WINTER_START_ROUND,
  previewMarchAttack,
  SCOUT_MARCH_MAX,
  type MapGraph,
  type Hazard,
  type MapPingKind,
  type TerritoryId,
} from "@winter-quarters/core-sim";

/** Largest legal troop count for a from→to march this round, or a player-facing block reason. */
function marchCapOrReason(
  map: MapGraph,
  hazards: readonly Hazard[],
  fromId: TerritoryId,
  toId: TerritoryId,
  available: number,
): { ok: true; cap: number } | { ok: false; reason: string } {
  if (available < 1) {
    return { ok: false, reason: "No troops available to march" };
  }
  const full = evaluateMarchPassability(map, hazards, fromId, toId, available);
  if (full.ok) return { ok: true, cap: available };
  const scout = Math.min(available, SCOUT_MARCH_MAX);
  if (scout < available) {
    const scoutPass = evaluateMarchPassability(map, hazards, fromId, toId, scout);
    if (scoutPass.ok) return { ok: true, cap: scout };
  }
  return { ok: false, reason: full.reason ?? "That march is blocked by weather" };
}
import { useCallback, useEffect, useRef, useState } from "react";
import { REPLAY_CAMERA_LEAD_IN_MS, type ReplayFrame } from "./game/dispatchReplay";
import {
  isMuted,
  playPingDrop,
  playPlanningTap,
  playSealStamp,
  playWoodClick,
  toggleMute,
} from "./game/feedback";
import {
  createMatchSession,
  currentHumanId,
  currentSeat,
  finishReplay,
  lockInOrders,
  orderCapFor,
  revealPassCurtain,
  setDraft,
  type MatchSession,
  type SetupOptions,
} from "./game/matchSession";
import { boardAfterEvents } from "./game/replayBoard";
import {
  addEntrench,
  adjustPendingTroops,
  beginMarch,
  cancelPendingMarch,
  commitMarch,
  placeMapPing,
  placeReinforcement,
  removeLastOrder,
  troopsAvailable,
} from "./game/orderDraft";
import { bootOnline, createRoom, joinRoom, leaveOnline, quickPlay, useOnlineTable } from "./net/onlineTable";
import { MapView, type DraftArrow } from "./map/MapView";
import type { ReplayFx } from "./map/ReplayFxLayer";
import { FACTION_THEMES } from "./theme/factions";
import { CoachBanner } from "./ui/CoachBanner";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { DispatchReplayOverlay } from "./ui/DispatchReplayOverlay";
import { LongWinterWarning } from "./ui/LongWinterWarning";
import { MapLegend } from "./ui/MapLegend";
import { MapPingSelector } from "./ui/MapPingSelector";
import { OrderPips } from "./ui/OrderPips";
import { PassCurtain } from "./ui/PassCurtain";
import { OnlineLobby } from "./ui/OnlineLobby";
import { OnlineMatch } from "./ui/OnlineMatch";
import { SetupScreen } from "./ui/SetupScreen";
import { TroopSliderPill } from "./ui/TroopSliderPill";
import {
  hasSeenTutorial,
  TutorialOverlay,
} from "./ui/TutorialOverlay";

function previewLabel(
  session: MatchSession,
  fromId: TerritoryId,
  toId: TerritoryId,
  troops: number,
): string | null {
  const dest = session.state.territories.find((t) => t.territoryId === toId);
  if (!dest) return null;
  if (dest.ownerId === currentHumanId(session)) return `Transfer ${troops}`;
  if (dest.ownerId === null && dest.troopCount <= 0) return `Claim ${troops}`;
  const preview = previewMarchAttack({
    map: session.map,
    state: session.state,
    fromId,
    toId,
    attackerTroops: troops,
  });
  if ("ok" in preview && preview.ok === false) return preview.reason;
  if (!("outcome" in preview)) return null;
  if (preview.outcome === "attacker_wins") {
    return `Win: +${preview.attacker.troopsOut}`;
  }
  if (preview.outcome === "mutual_wipe") return "Mutual wipe";
  return `Hold: ${preview.defender.troopsOut}`;
}

export default function App() {
  const net = useOnlineTable();
  const [session, setSession] = useState<MatchSession | null>(null);
  const [reinforceMode, setReinforceMode] = useState(false);
  const [pingKind, setPingKind] = useState<MapPingKind | null>(null);
  const [muted, setMutedState] = useState(isMuted);
  // The beat the replay is currently on (null before it starts and once it ends).
  const [replayBeat, setReplayBeat] = useState<{ key: number; frame: ReplayFrame } | null>(null);
  const replayBeatCounter = useRef(0);
  const onReplayBeat = useCallback((frame: ReplayFrame) => {
    replayBeatCounter.current += 1;
    setReplayBeat({ key: replayBeatCounter.current, frame });
  }, []);
  const replayHighlights: readonly TerritoryId[] = replayBeat?.frame.highlightTerritoryIds ?? [];
  const replayFx: ReplayFx | null =
    replayBeat && replayBeat.frame.event
      ? { key: replayBeat.key, event: replayBeat.frame.event, beatMs: replayBeat.frame.beatMs }
      : null;
  const [replayArmed, setReplayArmed] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => !hasSeenTutorial());
  const [menuConfirmOpen, setMenuConfirmOpen] = useState(false);

  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    bootOnline();
  }, []);

  const onStart = (options: SetupOptions) => {
    setSession(createMatchSession(options));
    setReinforceMode(false);
    setPingKind(null);
  };

  const onReplayComplete = useCallback(() => {
    setReplayBeat(null);
    setReplayArmed(false);
    setPingKind(null);
    setReinforceMode(false);
    setSession((s) => (s ? finishReplay(s) : s));
  }, []);

  // Zoom the map home first; only then start dispatch highlights / overlay clock.
  useEffect(() => {
    if (!session || session.screen !== "replay") {
      setReplayArmed(false);
      return;
    }
    setReplayArmed(false);
    setReplayBeat(null);
    const arm = window.setTimeout(() => setReplayArmed(true), REPLAY_CAMERA_LEAD_IN_MS);
    return () => window.clearTimeout(arm);
  }, [session?.screen, session?.state.roundNumber, session?.lastEvents]);

  // Clear ping mode whenever a new planning seat begins.
  useEffect(() => {
    if (session?.screen === "planning") {
      setPingKind(null);
    }
  }, [session?.screen, session?.currentHumanIndex, session?.state.roundNumber]);

  // DEV playtest bridge — drives rounds from CDP without SVG coordinate fights.
  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

    function dumpDraft(s: MatchSession): MatchSession {
      const humanId = currentHumanId(s);
      let draft = s.draft;
      const owned = s.state.territories
        .filter((t) => t.ownerId === humanId)
        .map((t) => t.territoryId)
        .sort();
      let targetIdx = 0;
      while (draft.reinforceRemaining > 0 && owned.length > 0) {
        const id = owned[Math.min(targetIdx, owned.length - 1)]!;
        const next = placeReinforcement(draft, id, 1);
        if (next === draft) {
          targetIdx += 1;
          if (targetIdx >= Math.min(2, owned.length)) break;
          continue;
        }
        draft = next;
        if (draft.reinforcements.length >= 2) targetIdx = 1;
      }
      return setDraft(s, draft);
    }

    const api = {
      snapshot() {
        const live = sessionRef.current;
        if (!live) return { screen: "setup" as const };
        const humanId = currentHumanId(live);
        const owned = live.state.territories
          .filter((t) => t.ownerId === humanId)
          .map((t) => t.territoryId);
        return {
          screen: live.screen,
          round: live.state.roundNumber,
          winnerId: live.state.winnerId,
          error: live.error,
          reinforceRemaining: live.draft.reinforceRemaining,
          reinforceBudget: live.draft.reinforceBudget,
          orders: live.draft.tacticalOrders.length,
          owned,
          longWinter: live.state.mutators.longWinter,
          sealed: live.state.activeHazards
            .filter((h) => h.kind === "long_winter" || h.kind === "blizzard")
            .flatMap((h) => ("territoryIds" in h ? [...h.territoryIds] : [])),
          hud: formatRoundLabel(live.state),
        };
      },
      start(options: SetupOptions) {
        setReinforceMode(false);
        setPingKind(null);
        setReplayBeat(null);
        setReplayArmed(false);
        setSession(createMatchSession(options));
      },
      reveal() {
        setSession((s) => (s && s.screen === "pass_curtain" ? revealPassCurtain(s) : s));
      },
      dumpReinforcements() {
        setSession((s) => {
          if (!s || s.screen !== "planning") return s;
          setReinforceMode(false);
          return dumpDraft(s);
        });
      },
      lock() {
        setReinforceMode(false);
        setPingKind(null);
        setSession((s) => (s ? lockInOrders(s) : s));
      },
      skipReplay() {
        setReplayBeat(null);
        setReplayArmed(false);
        setSession((s) => (s ? finishReplay(s) : s));
      },
      /** Spend all militia and lock in one state update, then skip replay. */
      autoRound() {
        setReinforceMode(false);
        setPingKind(null);
        setSession((s) => {
          if (!s || s.screen !== "planning") return s;
          return lockInOrders(dumpDraft(s));
        });
        window.setTimeout(() => {
          setReplayBeat(null);
          setReplayArmed(false);
          setSession((s) => (s && s.screen === "replay" ? finishReplay(s) : s));
        }, 80);
      },
      /** Advance through curtains / planning / replay until victory or maxSteps. */
      async playUntil(maxSteps = 120) {
        for (let i = 0; i < maxSteps; i++) {
          await wait(0);
          const live = sessionRef.current;
          if (!live) return api.snapshot();
          if (live.screen === "victory" || live.state.winnerId) return api.snapshot();
          if (live.screen === "pass_curtain") {
            setSession(revealPassCurtain(live));
            await wait(40);
            continue;
          }
          if (live.screen === "replay") {
            setReplayBeat(null);
            setReplayArmed(false);
            setSession(finishReplay(live));
            await wait(40);
            continue;
          }
          if (live.screen === "planning") {
            setReinforceMode(false);
            setPingKind(null);
            setSession(lockInOrders(dumpDraft(live)));
            await wait(100);
            const after = sessionRef.current;
            if (after?.screen === "replay") {
              setReplayBeat(null);
              setReplayArmed(false);
              setSession(finishReplay(after));
              await wait(40);
            }
            continue;
          }
          break;
        }
        return api.snapshot();
      },
    };
    (window as unknown as { __wqPlaytest?: typeof api }).__wqPlaytest = api;
    return () => {
      delete (window as unknown as { __wqPlaytest?: typeof api }).__wqPlaytest;
    };
  }, [onReplayComplete]);

  if (net.phase === "connecting" || net.phase === "queued" || net.phase === "room") {
    return <OnlineLobby snap={net} onLeave={leaveOnline} />;
  }
  if (net.phase === "table") {
    return <OnlineMatch snap={net} />;
  }

  if (!session || session.screen === "setup") {
    return (
      <div className="device-shell">
        <div className="device-frame">
          <SetupScreen
            onStart={onStart}
            onQuickPlay={quickPlay}
            onCreateRoom={createRoom}
            onJoinRoom={joinRoom}
            notice={net.error}
          />
          <TutorialOverlay open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
          <button
            type="button"
            className="setup-help"
            aria-label="How to Play"
            onClick={() => setTutorialOpen(true)}
          >
            ?
          </button>
        </div>
      </div>
    );
  }

  const active = session;
  const seat = currentSeat(active);
  const theme = FACTION_THEMES[seat.faction];
  const humanId = currentHumanId(active);
  const cap = orderCapFor(active, humanId);
  const used = active.draft.tacticalOrders.length;

  const draftArrows: DraftArrow[] = [
    ...active.draft.tacticalOrders
      .filter((o) => o.type === "march")
      .map((o) => ({
        fromId: o.fromId,
        toId: o.toId,
        troopCount: o.troopCount,
        previewLabel: `${o.troopCount}`,
        committed: true,
      })),
    ...(active.draft.selectedFromId && active.draft.pendingMarchToId
      ? [
          {
            fromId: active.draft.selectedFromId,
            toId: active.draft.pendingMarchToId,
            troopCount: active.draft.pendingMarchTroops,
            previewLabel: previewLabel(
              active,
              active.draft.selectedFromId,
              active.draft.pendingMarchToId,
              active.draft.pendingMarchTroops,
            ),
            committed: false,
          },
        ]
      : []),
  ];
  const entrenchIds = active.draft.tacticalOrders
    .filter((o) => o.type === "entrench")
    .map((o) => o.territoryId);

  function clearModes(): void {
    setReinforceMode(false);
    setPingKind(null);
  }

  function leaveToMenu(): void {
    setMenuConfirmOpen(false);
    clearModes();
    setSession(null);
  }

  function onTerritoryTap(id: TerritoryId) {
    if (active.screen !== "planning") return;
    const tile = active.state.territories.find((t) => t.territoryId === id);
    if (!tile) return;

    if (pingKind) {
      const next = placeMapPing(active.draft, pingKind, id);
      if (next.mapPings !== active.draft.mapPings) {
        playPingDrop();
        setSession(setDraft(active, next));
      }
      // Always deselect ping tool after an attempt — defaults stay OFF.
      setPingKind(null);
      return;
    }

    if (reinforceMode) {
      if (tile.ownerId !== humanId) return;
      if (active.draft.reinforceRemaining <= 0) {
        setReinforceMode(false);
        return;
      }
      const next = placeReinforcement(active.draft, id, 1);
      if (next === active.draft) return;
      playPlanningTap();
      // Clear march selection so reinforce taps never look like March picks.
      setSession(
        setDraft(active, {
          ...next,
          selectedFromId: null,
          pendingMarchToId: null,
          pendingMarchTroops: 0,
        }),
      );
      if (next.reinforceRemaining <= 0) setReinforceMode(false);
      return;
    }

    if (active.draft.selectedFromId && !active.draft.pendingMarchToId) {
      const from = active.draft.selectedFromId;
      if (from === id) {
        setSession(setDraft(active, cancelPendingMarch(active.draft)));
        return;
      }
      const border = findBorder(active.map, from, id);
      if (!border) return;
      const available = troopsAvailable(active.state, from, active.draft);
      const route = marchCapOrReason(
        active.map,
        active.state.activeHazards,
        from,
        id,
        available,
      );
      if (!route.ok) {
        setSession({ ...active, error: route.reason });
        return;
      }
      playPlanningTap();
      setSession(setDraft(active, beginMarch(active.draft, from, id, route.cap)));
      return;
    }

    if (tile.ownerId === humanId) {
      playPlanningTap();
      setSession(
        setDraft(active, {
          ...active.draft,
          selectedFromId: id,
          pendingMarchToId: null,
          pendingMarchTroops: 0,
        }),
      );
    }
  }

  function onTerritoryDoubleTap(id: TerritoryId) {
    if (active.screen !== "planning") return;
    if (pingKind || reinforceMode) return;
    const tile = active.state.territories.find((t) => t.territoryId === id);
    if (!tile || tile.ownerId !== humanId) return;
    if (used >= cap) return;
    playPlanningTap();
    setSession(setDraft(active, addEntrench(active.draft, id)));
  }

  const maxPending =
    active.draft.selectedFromId != null
      ? troopsAvailable(active.state, active.draft.selectedFromId, active.draft)
      : 0;

  const originSealed =
    active.draft.selectedFromId != null &&
    isTerritorySealed(active.draft.selectedFromId, active.state.activeHazards);

  const highlightIds = (() => {
    if (active.screen === "replay") return replayHighlights;
    const from = active.draft.selectedFromId;
    if (!from) return [];
    if (active.draft.pendingMarchToId) {
      return [from, active.draft.pendingMarchToId];
    }
    // Only pulse neighbors you can actually march into this round.
    const available = troopsAvailable(active.state, from, active.draft);
    if (available < 1) return [];
    const neighbors: TerritoryId[] = [];
    for (const edge of active.map.edges) {
      const to = edge.fromId === from ? edge.toId : edge.toId === from ? edge.fromId : null;
      if (!to) continue;
      const route = marchCapOrReason(
        active.map,
        active.state.activeHazards,
        from,
        to,
        available,
      );
      if (route.ok) neighbors.push(to);
    }
    return neighbors;
  })();

  const mapState = (() => {
    if (active.screen !== "replay" || !active.replayFromState) return active.state;
    const completed =
      !replayBeat || replayBeat.frame.eventIndex < 0
        ? 0
        : replayBeat.frame.beatProgress >= 1
          ? replayBeat.frame.eventIndex + 1
          : replayBeat.frame.eventIndex;
    return boardAfterEvents(active.replayFromState, active.lastEvents, completed);
  })();

  return (
    <div className="device-shell">
      <div className="device-frame" style={{ ["--faction" as string]: theme.fill }}>
        {session.screen === "pass_curtain" && session.passToPlayerId && (
          <PassCurtain
            seat={session.seats.find((s) => s.playerId === session.passToPlayerId) ?? seat}
            roundLabel={formatRoundLabel(session.state)}
            onReveal={() => {
              setPingKind(null);
              setReinforceMode(false);
              setSession(revealPassCurtain(session));
            }}
          />
        )}

        {session.screen === "victory" && (
          <div
            className="victory-screen"
            style={{
              ["--faction" as string]:
                FACTION_THEMES[
                  session.seats.find((s) => s.playerId === session.state.winnerId)?.faction ??
                    currentSeat(session).faction
                ].fill,
            }}
          >
            <p className="brand-mark">Winter Quarters</p>
            <h1>Campaign Decided</h1>
            <p>
              {session.seats.find((s) => s.playerId === session.state.winnerId)?.label ?? "A commander"}{" "}
              holds the field.
            </p>
            {session.state.mutators.longWinter &&
              session.state.roundNumber > LONG_WINTER_END_ROUND && (
                <p className="victory-sub">
                  Winter Armistice — highest Control Points take the campaign.
                </p>
              )}
            <button type="button" className="start-campaign" onClick={() => setSession(null)}>
              Return to Desk
            </button>
          </div>
        )}

        {(session.screen === "planning" ||
          session.screen === "replay" ||
          session.screen === "pass_curtain") && (
          <div
            className="match-playfield"
            inert={session.screen === "pass_curtain" ? true : undefined}
            aria-hidden={session.screen === "pass_curtain" ? true : undefined}
          >
            <header className="match-hud">
              <div className="hud-nav">
                <button
                  type="button"
                  className="hud-btn"
                  aria-label="Menu"
                  onClick={() => setMenuConfirmOpen(true)}
                >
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
                <h1>{session.map.name}</h1>
              </div>
              <div className="hud-meta">
                <button
                  type="button"
                  className={muted ? "mute-toggle muted" : "mute-toggle"}
                  aria-pressed={muted}
                  aria-label={muted ? "Unmute soundscape" : "Mute soundscape"}
                  title={muted ? "Sound off" : "Sound on"}
                  onClick={() => {
                    const next = toggleMute();
                    setMutedState(next);
                    if (!next) playWoodClick();
                  }}
                >
                  {muted ? "Muted" : "Sound"}
                </button>
                <span>{formatRoundLabel(session.state)}</span>
                <span style={{ color: theme.stroke }}>{seat.label}</span>
              </div>
            </header>

            {session.screen === "planning" && <LongWinterWarning state={session.state} />}

            <div className="map-stage">
              <MapView
                map={session.map}
                state={mapState}
                localPlayerId={humanId}
                selectedId={reinforceMode ? null : session.draft.selectedFromId}
                highlightIds={highlightIds}
                draftArrows={draftArrows}
                mapPings={session.draft.mapPings}
                reinforcements={session.draft.reinforcements}
                entrenchIds={entrenchIds}
                replayFx={session.screen === "replay" ? replayFx : null}
                interactive={session.screen === "planning"}
                doubleTapEnabled={!reinforceMode && !pingKind}
                cameraHomeToken={
                  session.screen === "replay"
                    ? `replay-${session.state.roundNumber}-${session.lastEvents.length}`
                    : null
                }
                onTerritoryTap={onTerritoryTap}
                onTerritoryDoubleTap={onTerritoryDoubleTap}
              />
              <MapLegend />
              {session.screen === "replay" && !replayArmed && (
                <div className="replay-overlay">
                  <div className="replay-banner">
                    <p className="replay-kicker">Dispatch Replay</p>
                    <p className="replay-caption">Pulling back to the full theater…</p>
                    <button type="button" className="replay-skip" onClick={onReplayComplete}>
                      Skip
                    </button>
                  </div>
                </div>
              )}
              {session.screen === "replay" && replayArmed && (
                <DispatchReplayOverlay
                  events={session.lastEvents}
                  map={session.map}
                  ownedTerritoryIds={session.state.territories
                    .filter((territory) => territory.ownerId === humanId)
                    .map((territory) => territory.territoryId)}
                  onComplete={onReplayComplete}
                  onBeat={onReplayBeat}
                />
              )}
            </div>

            {session.screen === "planning" && (
              <footer className="thumb-zone">
                <CoachBanner
                  draft={session.draft}
                  reinforceMode={reinforceMode}
                  pingKind={pingKind}
                  orderCap={cap}
                  originSealed={originSealed}
                />
                {session.error && <p className="error-banner">{session.error}</p>}
                <div className="reinforce-row">
                  <button
                    type="button"
                    className={reinforceMode ? "choice active" : "choice"}
                    disabled={session.draft.reinforceRemaining <= 0 && !reinforceMode}
                    onClick={() => {
                      if (session.draft.reinforceRemaining <= 0 && !reinforceMode) return;
                      setReinforceMode((v) => {
                        const next = !v;
                        if (next) {
                          setPingKind(null);
                          setSession(
                            setDraft(session, {
                              ...session.draft,
                              selectedFromId: null,
                              pendingMarchToId: null,
                              pendingMarchTroops: 0,
                            }),
                          );
                        }
                        return next;
                      });
                    }}
                  >
                    Reinforce ({session.draft.reinforceRemaining})
                  </button>
                </div>

                <MapPingSelector
                  activeKind={pingKind}
                  used={session.draft.mapPings.length}
                  onSelect={(kind) => {
                    // Tap active again → OFF; otherwise arm that ping kind.
                    setPingKind(kind);
                    if (kind) setReinforceMode(false);
                    playPlanningTap();
                  }}
                />

                {session.draft.pendingMarchToId && (
                  <TroopSliderPill
                    troops={session.draft.pendingMarchTroops}
                    maxTroops={maxPending}
                    canConfirm={used < cap}
                    confirmBlockedReason={
                      used >= cap
                        ? `Order cap reached (${used}/${cap}). Undo a March or Entrench first.`
                        : undefined
                    }
                    onChange={(n) =>
                      setSession(
                        setDraft(session, adjustPendingTroops(session.draft, n, maxPending)),
                      )
                    }
                    onConfirm={() => {
                      if (used >= cap) {
                        setSession({
                          ...session,
                          error: `Order cap reached (${used}/${cap}). Undo a March or Entrench first.`,
                        });
                        return;
                      }
                      const from = session.draft.selectedFromId;
                      const to = session.draft.pendingMarchToId;
                      if (!from || !to) return;
                      const pass = evaluateMarchPassability(
                        session.map,
                        session.state.activeHazards,
                        from,
                        to,
                        session.draft.pendingMarchTroops,
                      );
                      if (!pass.ok) {
                        setSession({
                          ...session,
                          error: pass.reason ?? "That march is blocked by weather",
                        });
                        return;
                      }
                      playPlanningTap();
                      setSession(setDraft(session, commitMarch(session.draft)));
                    }}
                    onCancel={() =>
                      setSession(setDraft(session, cancelPendingMarch(session.draft)))
                    }
                  />
                )}

                <OrderPips
                  used={used}
                  cap={cap}
                  canLock={
                    used > 0 ||
                    session.draft.reinforceRemaining < session.draft.reinforceBudget ||
                    session.draft.mapPings.length > 0
                  }
                  onLock={() => {
                    const next = lockInOrders(session);
                    const rejected = next.screen === "planning" && next.error != null;
                    if (!rejected) {
                      playSealStamp();
                      clearModes();
                    }
                    setSession(next);
                  }}
                  onUndo={() => setSession(setDraft(session, removeLastOrder(session.draft)))}
                />
              </footer>
            )}
          </div>
        )}

        <TutorialOverlay open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        <ConfirmDialog
          open={menuConfirmOpen}
          title="Leave the campaign?"
          body="Unsent orders for this round will be discarded. Return to the campaign desk?"
          confirmLabel="Leave"
          cancelLabel="Stay"
          onConfirm={leaveToMenu}
          onCancel={() => setMenuConfirmOpen(false)}
        />
      </div>
    </div>
  );
}

function formatRoundLabel(state: {
  readonly roundNumber: number;
  readonly mutators: { readonly longWinter: boolean };
}): string {
  if (!state.mutators.longWinter) {
    return `Round ${state.roundNumber}`;
  }
  // Resolution advances roundNumber past the cap when Winter Armistice fires.
  const shown = Math.min(state.roundNumber, LONG_WINTER_END_ROUND);
  const base = `Round ${shown} / ${LONG_WINTER_END_ROUND}`;
  if (shown >= LONG_WINTER_START_ROUND) {
    return `${base} • Long Winter`;
  }
  return base;
}
