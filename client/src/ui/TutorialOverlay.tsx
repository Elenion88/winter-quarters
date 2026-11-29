import { useState } from "react";

const TUTORIAL_KEY = "wq-tutorial-seen";

export function hasSeenTutorial(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === "1";
  } catch {
    return false;
  }
}

export function markTutorialSeen(): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, "1");
  } catch {
    /* ignore */
  }
}

export interface TutorialStep {
  readonly title: string;
  readonly body: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    title: "Reinforce (up to 2 territories)",
    body: "Each round you receive militia. Tap Reinforce, then tap up to two owned territories to place them. A tile that received reinforcements cannot March that same round — it holds the line while fresh troops dig in.",
  },
  {
    title: "Three tactical orders (March or Entrench)",
    body: "Each round you get 3 tactical orders — any mix of Marches and Entrenches — shown as the wax seals (3/3). Holding the Command Arsenal raises that to 4. Each territory may only act once; a tile that received reinforcements cannot March the same round.",
  },
  {
    title: "Two-tap March & casualty badges",
    body: "Tap an owned territory, then tap an adjacent tile to draw a curved march arrow. The badge shows the exact deterministic outcome from visible troops (Win / Hold / Wipe) — no hidden dice. Use All / Half / −1 / +1 under your thumb to split the stack, always leaving 1 garrison behind.",
  },
  {
    title: "Double-tap to Entrench",
    body: "Double-tap an owned territory to raise earthworks. Entrenched defenders gain +25% combat power (minimum +1) and ignore blizzard attrition this round. Entrench spends one of your tactical-order slots, same as a March.",
  },
  {
    title: "Read the Weather Forecast",
    body: "Active hazards are solid: blizzard seals freeze tiles shut, ice bridges open frozen rivers, red marks block sea lanes. Forecast telegraphs pulse one round ahead — stage on a riverbank before the freeze, or evacuate before the storm lands.",
  },
  {
    title: "Simultaneous Resolution & Victory",
    body: "Everyone locks orders, then the Dispatch Replay resolves entrench → reinforce → border clashes → marches → battles → weather. Win by Conquest Threshold (≈65% of the map), Landmark Dominion (hold 3 landmarks), or last commander standing. After Round 12, The Long Winter seals outer rings inward on Rounds 12, 14, and 16 — the central Landmark ring stays playable. Round 16 is the hard sudden-death cap: Winter Armistice ends the match and awards victory to the highest Control Point score (1 per territory + 3 per Landmark; troop-count tie-breaker).",
  },
] as const;

interface TutorialOverlayProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function TutorialOverlay(props: TutorialOverlayProps) {
  const [step, setStep] = useState(0);
  if (!props.open) return null;

  const current = TUTORIAL_STEPS[step]!;
  const last = step >= TUTORIAL_STEPS.length - 1;

  function finish() {
    markTutorialSeen();
    setStep(0);
    props.onClose();
  }

  return (
    <div className="tutorial-overlay" role="dialog" aria-modal="true" aria-label="How to Play">
      <div className="tutorial-card">
        <p className="tutorial-kicker">
          How to Play · {step + 1}/{TUTORIAL_STEPS.length}
        </p>
        <h2>{current.title}</h2>
        <p className="tutorial-body">{current.body}</p>
        <div className="tutorial-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((_, i) => (
            <span key={i} className={i === step ? "dot active" : "dot"} />
          ))}
        </div>
        <div className="tutorial-actions">
          {step > 0 ? (
            <button type="button" className="choice" onClick={() => setStep((s) => s - 1)}>
              Back
            </button>
          ) : (
            <button type="button" className="choice" onClick={finish}>
              Skip
            </button>
          )}
          {last ? (
            <button type="button" className="start-campaign" onClick={finish}>
              To the Map
            </button>
          ) : (
            <button type="button" className="start-campaign" onClick={() => setStep((s) => s + 1)}>
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
