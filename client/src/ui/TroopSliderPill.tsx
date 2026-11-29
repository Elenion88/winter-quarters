interface TroopSliderPillProps {
  readonly troops: number;
  readonly maxTroops: number;
  readonly onChange: (next: number) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** When false, March is spent — cancel or undo an existing order first. */
  readonly canConfirm?: boolean;
  readonly confirmBlockedReason?: string;
}

export function TroopSliderPill(props: TroopSliderPillProps) {
  const {
    troops,
    maxTroops,
    onChange,
    onConfirm,
    onCancel,
    canConfirm = true,
    confirmBlockedReason,
  } = props;
  return (
    <div className="troop-pill" role="group" aria-label="Troop split">
      <button type="button" className="pill-btn" onClick={() => onChange(maxTroops)}>
        All
      </button>
      <button
        type="button"
        className="pill-btn"
        onClick={() => onChange(Math.max(1, Math.floor(maxTroops / 2)))}
      >
        Half
      </button>
      <button
        type="button"
        className="pill-btn"
        onClick={() => onChange(troops - 1)}
        disabled={troops <= 1}
      >
        −1
      </button>
      <span className="pill-count">{troops}</span>
      <button
        type="button"
        className="pill-btn"
        onClick={() => onChange(troops + 1)}
        disabled={troops >= maxTroops}
      >
        +1
      </button>
      <button
        type="button"
        className="pill-confirm"
        onClick={onConfirm}
        disabled={!canConfirm}
        title={!canConfirm ? confirmBlockedReason : undefined}
      >
        March
      </button>
      <button type="button" className="pill-cancel" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
