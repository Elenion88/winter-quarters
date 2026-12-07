import { loadCuratedMap, type CuratedMapId } from "@winter-quarters/core-sim";
import { useState } from "react";
import type { OnlineSnapshot } from "../net/onlineTable";
import { Icon } from "./icons";
import { MapThumb } from "./MapThumb";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((char) => CODE_ALPHABET.includes(char))
    .slice(0, 4)
    .join("");
}

function safeMap(mapId: string | undefined) {
  if (!mapId) return null;
  try {
    return loadCuratedMap(mapId as CuratedMapId);
  } catch {
    return null;
  }
}

/** The waiting room: connecting, queued for a live table, or holding seats for friends. */
export function OnlineLobby(props: { readonly snap: OnlineSnapshot; readonly onLeave: () => void }) {
  const { snap } = props;
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const map = safeMap(snap.room?.mapId ?? snap.queued?.mapId);
  const code = snap.room?.code ?? snap.code;
  const inviteUrl = code ? `${window.location.origin}/?join=${code}` : "";

  const copy = async (text: string, what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Frost", text: `Join my Frost table: room ${code}`, url: inviteUrl });
        return;
      } catch {
        /* cancelled: fall through to copying the link */
      }
    }
    void copy(inviteUrl, "link");
  };

  const seated = snap.room?.seated ?? snap.queued?.waiting ?? 0;
  const needed = snap.room?.playerCount ?? snap.queued?.needed ?? 0;
  const title =
    snap.phase === "room"
      ? "Friends table"
      : snap.phase === "queued"
        ? "Finding a live table"
        : snap.resuming
          ? "Rejoining your table"
          : "Connecting";

  return (
    <div className="lobby">
      <div className="lobby-card paper">
        <p className="kicker">Frost</p>
        <h1>{title}</h1>
        {map && (
          <div className="lobby-map">
            <MapThumb map={map} />
            <strong>{map.name}</strong>
          </div>
        )}

        {snap.phase === "room" && code && (
          <>
            <p className="lobby-lead">Share this code. The first round opens as soon as every seat is taken.</p>
            <p className="room-code" aria-label={`Room code ${code.split("").join(" ")}`}>
              {code}
            </p>
            <div className="lobby-actions">
              <button type="button" className="btn on-paper" onClick={() => void copy(code, "code")}>
                <Icon name={copied === "code" ? "check" : "copy"} /> {copied === "code" ? "Copied" : "Copy code"}
              </button>
              <button type="button" className="btn on-paper" onClick={() => void share()}>
                <Icon name={copied === "link" ? "check" : "share"} /> {copied === "link" ? "Link copied" : "Share invite link"}
              </button>
            </div>
          </>
        )}

        {needed > 0 && (
          <div className="seat-row" aria-live="polite" aria-label={`${seated} of ${needed} commanders seated`}>
            {Array.from({ length: needed }, (_, i) => (
              <span key={i} className={i < seated ? "seat on" : "seat"}>
                <Icon name="soldier" />
              </span>
            ))}
            <span className="seat-count">
              {seated} of {needed} seated
            </span>
          </div>
        )}

        {snap.phase === "queued" && (
          <p className="lobby-lead">
            Waiting for {Math.max(0, needed - seated)} more on this map. Keep this screen open; the match starts by itself.
          </p>
        )}
        {snap.phase === "connecting" && (
          <p className="lobby-lead">
            <span className="spinner" aria-hidden="true" /> {snap.statusLine || "Reaching the game server…"}
          </p>
        )}
        {snap.link === "closed" && snap.phase !== "connecting" && (
          <p className="banner error">
            <Icon name="wifiOff" /> Connection lost. Trying again…
          </p>
        )}
        {snap.error && (
          <p className="banner error" role="alert">
            {snap.error}
          </p>
        )}

        <button type="button" className="btn ghost on-paper" onClick={props.onLeave}>
          <Icon name="chevronLeft" /> {snap.phase === "room" ? "Close this room" : "Cancel"}
        </button>
      </div>
    </div>
  );
}
