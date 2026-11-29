import type { MapPingKind } from "@winter-quarters/core-sim";
import { PING_CAP } from "../game/orderDraft";

export interface PingOption {
  readonly kind: MapPingKind;
  readonly label: string;
  readonly title: string;
}

export const PING_OPTIONS: readonly PingOption[] = [
  { kind: "target", label: "Swords", title: "Crossed Swords — Target Here" },
  { kind: "truce", label: "Truce", title: "Truce Flag — Olive Branch" },
  { kind: "watch", label: "Watch", title: "Warning Eye — Watch This Front" },
] as const;

interface MapPingSelectorProps {
  readonly activeKind: MapPingKind | null;
  readonly used: number;
  readonly onSelect: (kind: MapPingKind | null) => void;
}

export function MapPingSelector(props: MapPingSelectorProps) {
  const remaining = Math.max(0, PING_CAP - props.used);
  return (
    <div className="ping-selector" role="group" aria-label="Tactical map pings">
      <span className="ping-cap">
        Pings {props.used}/{PING_CAP}
      </span>
      {PING_OPTIONS.map((option) => {
        const active = props.activeKind === option.kind;
        return (
          <button
            key={option.kind}
            type="button"
            className={active ? "ping-btn active" : "ping-btn"}
            title={option.title}
            aria-pressed={active}
            disabled={!active && remaining === 0}
            onClick={() => props.onSelect(active ? null : option.kind)}
          >
            <PingGlyph kind={option.kind} />
            <span>{option.label}</span>
          </button>
        );
      })}
      {remaining === 0 && props.activeKind === null && (
        <span className="ping-hint">Cap reached</span>
      )}
      {props.activeKind !== null && (
        <span className="ping-hint">Tap map · tap again to cancel</span>
      )}
    </div>
  );
}

export function PingGlyph(props: { readonly kind: MapPingKind; readonly size?: number }) {
  const s = props.size ?? 16;
  if (props.kind === "target") {
    return (
      <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" className="ping-glyph">
        <path d="M3 13 L13 3" stroke="currentColor" strokeWidth="1.6" />
        <path d="M3 3 L13 13" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="3" cy="3" r="1.2" fill="currentColor" />
        <circle cx="13" cy="13" r="1.2" fill="currentColor" />
        <circle cx="3" cy="13" r="1.2" fill="currentColor" />
        <circle cx="13" cy="3" r="1.2" fill="currentColor" />
      </svg>
    );
  }
  if (props.kind === "truce") {
    return (
      <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" className="ping-glyph">
        <path d="M4 14 V3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M4 3 H11 L9.5 5.5 L11 8 H4" fill="currentColor" opacity="0.85" />
      </svg>
    );
  }
  return (
    <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" className="ping-glyph">
      <ellipse cx="8" cy="8" rx="6" ry="3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="8" r="2.2" fill="currentColor" />
      <circle cx="8.6" cy="7.4" r="0.6" fill="var(--parchment, #e6d8b8)" />
    </svg>
  );
}
