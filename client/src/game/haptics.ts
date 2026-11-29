/**
 * Mobile vibration mapper.
 *
 * The browser surface is the Vibration API (`navigator.vibrate`). Chrome on
 * Android turns a millisecond pattern into VibrationEffect.createWaveform.
 * iOS Safari does not expose Core Haptics to the web, so the same call
 * no-ops there instead of throwing.
 *
 * Patterns are the three moments from the design: locking orders, a blizzard
 * freezing one of your borders, and a major battle resolving.
 */

export type HapticCue = "lockIn" | "blizzardFreeze" | "majorBattle";

/** On/off milliseconds, the shape VibrationEffect.createWaveform expects. */
const PATTERNS: Record<HapticCue, readonly number[]> = {
  lockIn: [16],
  blizzardFreeze: [12, 40, 26],
  majorBattle: [22, 32, 18],
};

export function pulse(cue: HapticCue): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  navigator.vibrate([...PATTERNS[cue]]);
}
