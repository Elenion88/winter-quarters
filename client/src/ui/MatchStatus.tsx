import { useEffect, useState } from "react";
import type { PlayerId } from "@winter-quarters/core-sim";
import type { PublicSeat } from "../net/messages.js";
import { factionLabel } from "../net/tableState.js";

export function TurnClock(props: {
  readonly deadline: number | null;
  readonly graceUntil: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (props.deadline === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [props.deadline]);

  if (props.deadline === null) {
    return <span className="turn-clock async">Async</span>;
  }
  const remaining = props.deadline - now;
  if (remaining > 0) {
    const seconds = Math.ceil(remaining / 1000);
    return (
      <span className="turn-clock" aria-label={`${seconds} seconds left`}>
        {seconds}s
      </span>
    );
  }
  const grace = (props.graceUntil ?? props.deadline) - now;
  if (grace > 0) {
    const seconds = Math.ceil(grace / 1000);
    return (
      <span className="turn-clock grace" aria-label={`${seconds} seconds of grace`}>
        Grace {seconds}s
      </span>
    );
  }
  return <span className="turn-clock grace">Resolving</span>;
}

export function SeatChecks(props: { readonly you: PlayerId; readonly seats: readonly PublicSeat[] }) {
  const others = props.seats.filter((seat) => seat.playerId !== props.you);
  return (
    <ul className="seat-checks" aria-label="Opponent lock-in">
      {others.map((seat) => (
        <li key={seat.playerId} className={seat.locked ? "locked" : "waiting"} data-locked={seat.locked}>
          <span aria-hidden="true">{seat.locked ? "✓" : "○"}</span>
          {factionLabel(seat.faction)}
          {seat.controlledBy === "bot" ? " AI" : ""}
        </li>
      ))}
    </ul>
  );
}
