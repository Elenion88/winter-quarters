import { FACTION_THEMES } from "../theme/factions";
import type { SeatConfig } from "../game/matchSession";

interface PassCurtainProps {
  readonly seat: SeatConfig;
  readonly roundLabel: string;
  readonly onReveal: () => void;
}

export function PassCurtain(props: PassCurtainProps) {
  const theme = FACTION_THEMES[props.seat.faction];
  return (
    <div className="pass-curtain" style={{ ["--faction" as string]: theme.fill }}>
      <div className="curtain-card">
        <p className="curtain-kicker">{props.roundLabel}</p>
        <h2>Pass device to</h2>
        <p className="curtain-commander" style={{ color: theme.stroke }}>
          {props.seat.label}
        </p>
        <p className="curtain-hint">Privacy curtain — hand the phone across the table.</p>
        <button type="button" className="curtain-reveal" onClick={props.onReveal}>
          Tap to Reveal Map
        </button>
      </div>
    </div>
  );
}
