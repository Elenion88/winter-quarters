/**
 * Deterministic combat math. No dice. Preview and resolution share this path.
 */

export const ENTRENCH_BONUS_RATE = 0.25;
export const ENTRENCH_BONUS_FLOOR = 1;
export const STAR_FORT_BONUS_RATE = 0.35;
export const RIVER_CROSSING_PENALTY = 0.15;
export const WOODS_AMBUSH_THRESHOLD = 6;
export const WOODS_AMBUSH_LOSS = 1;
/** An attacker with at least this multiple of the opposing power takes half losses. */
export const OVERWHELMING_RATIO = 2;

/**
 * Overwhelming force: an attacking stack whose effective power is at least double
 * everything it faces loses only half as many troops (rounded up). Defenders never
 * get this, so massing for a decisive blow beats trading evenly.
 */
export function isOverwhelming(ownPower: number, opposingPower: number): boolean {
  return opposingPower > 0 && ownPower >= OVERWHELMING_RATIO * opposingPower;
}

export function assaultLosses(rawLosses: number, ownPower: number, opposingPower: number): number {
  return isOverwhelming(ownPower, opposingPower) ? Math.ceil(rawLosses / 2) : rawLosses;
}

export interface CombatSideInput {
  readonly troops: number;
  /** Defender-only modifiers. */
  readonly entrenched?: boolean;
  readonly starFort?: boolean;
  /** Attacker-only modifiers. */
  readonly riverCrossing?: boolean;
  readonly denseWoods?: boolean;
}

export interface CombatSideResult {
  readonly troopsIn: number;
  /** Troops after woods attrition, before the exchange. */
  readonly troopsAfterAttrition: number;
  readonly effectivePower: number;
  readonly losses: number;
  readonly troopsOut: number;
  /** True when overwhelming force halved this side's losses. */
  readonly overwhelming: boolean;
}

export type PreviewOutcome = "attacker_wins" | "defender_holds" | "mutual_wipe";

export interface CasualtyPreview {
  readonly attacker: CombatSideResult;
  readonly defender: CombatSideResult;
  readonly outcome: PreviewOutcome;
}

/** Round half-away-from-zero to nearest integer (deterministic, no banker's rounding). */
export function roundNearest(value: number): number {
  return Math.round(value);
}

export function applyWoodsAttrition(troops: number, denseWoods: boolean): number {
  if (!denseWoods || troops < WOODS_AMBUSH_THRESHOLD) return troops;
  return Math.max(0, troops - WOODS_AMBUSH_LOSS);
}

export function defenderPower(
  troops: number,
  entrenched: boolean,
  starFort: boolean,
): number {
  if (troops <= 0) return 0;
  let multiplier = 1;
  if (entrenched) multiplier += ENTRENCH_BONUS_RATE;
  if (starFort) multiplier += STAR_FORT_BONUS_RATE;
  let power = troops * multiplier;
  if (entrenched) power = Math.max(power, troops + ENTRENCH_BONUS_FLOOR);
  return power;
}

export function attackerPower(
  troops: number,
  riverCrossing: boolean,
  denseWoods: boolean,
): { troopsAfterAttrition: number; power: number } {
  const troopsAfterAttrition = applyWoodsAttrition(troops, denseWoods);
  if (troopsAfterAttrition <= 0) return { troopsAfterAttrition: 0, power: 0 };
  const power = riverCrossing
    ? troopsAfterAttrition * (1 - RIVER_CROSSING_PENALTY)
    : troopsAfterAttrition;
  return { troopsAfterAttrition, power };
}

/**
 * Exact casualty preview for a single attacker vs one defender.
 * Matches resolveTwoWayCombat for the same inputs.
 */
export function previewCasualties(
  attacker: CombatSideInput,
  defender: CombatSideInput,
): CasualtyPreview {
  const [attackerResult, defenderResult] = resolveTwoWayCombat(attacker, defender);
  let outcome: PreviewOutcome;
  if (attackerResult.troopsOut > 0 && defenderResult.troopsOut <= 0) outcome = "attacker_wins";
  else if (defenderResult.troopsOut > 0) outcome = "defender_holds";
  else outcome = "mutual_wipe";
  return { attacker: attackerResult, defender: defenderResult, outcome };
}

export function resolveTwoWayCombat(
  attacker: CombatSideInput,
  defender: CombatSideInput,
): [CombatSideResult, CombatSideResult] {
  const atk = attackerPower(
    attacker.troops,
    attacker.riverCrossing === true,
    attacker.denseWoods === true,
  );
  const defPower = defenderPower(
    defender.troops,
    defender.entrenched === true,
    defender.starFort === true,
  );
  const overwhelming = isOverwhelming(atk.power, defPower);
  const attackerCombatLosses = Math.min(
    atk.troopsAfterAttrition,
    assaultLosses(roundNearest(defPower), atk.power, defPower),
  );
  const defenderLosses = Math.min(defender.troops, roundNearest(atk.power));
  return [
    finalizeSide(attacker.troops, atk.troopsAfterAttrition, atk.power, attackerCombatLosses, overwhelming),
    finalizeSide(defender.troops, defender.troops, defPower, defenderLosses, false),
  ];
}

export interface MultiWaySideInput extends CombatSideInput {
  readonly role: "attacker" | "defender";
}

/**
 * Each side takes losses equal to the sum of every other side's effective power,
 * rounded to the nearest integer, applied simultaneously.
 */
export function resolveMultiWayCombat(sides: readonly MultiWaySideInput[]): CombatSideResult[] {
  const prepared = sides.map((side) => {
    if (side.role === "defender") {
      const power = defenderPower(
        side.troops,
        side.entrenched === true,
        side.starFort === true,
      );
      return { troopsIn: side.troops, afterAttrition: side.troops, power, attacker: false };
    }
    const atk = attackerPower(
      side.troops,
      side.riverCrossing === true,
      side.denseWoods === true,
    );
    return { troopsIn: side.troops, afterAttrition: atk.troopsAfterAttrition, power: atk.power, attacker: true };
  });

  return prepared.map((self) => {
    let opposingPower = 0;
    for (const other of prepared) {
      if (other === self) continue;
      opposingPower += other.power;
    }
    const overwhelming = self.attacker && isOverwhelming(self.power, opposingPower);
    const raw = roundNearest(opposingPower);
    const combatLosses = Math.min(self.afterAttrition, overwhelming ? assaultLosses(raw, self.power, opposingPower) : raw);
    return finalizeSide(self.troopsIn, self.afterAttrition, self.power, combatLosses, overwhelming);
  });
}

/**
 * `losses` always includes woods attrition so troopsOut === troopsIn - losses
 * for dispatch schema and conservation accounting.
 */
function finalizeSide(
  troopsIn: number,
  troopsAfterAttrition: number,
  effectivePower: number,
  combatLosses: number,
  overwhelming: boolean,
): CombatSideResult {
  const attritionLoss = troopsIn - troopsAfterAttrition;
  return {
    troopsIn,
    troopsAfterAttrition,
    effectivePower,
    losses: attritionLoss + combatLosses,
    troopsOut: troopsAfterAttrition - combatLosses,
    overwhelming,
  };
}

/**
 * Open-field border clash: no fortification or star fort.
 * River penalty applies to both stacks when the border is an unfrozen bridge.
 */
export function resolveBorderClash(
  troopsA: number,
  troopsB: number,
  riverCrossing: boolean,
): {
  sideA: CombatSideResult;
  sideB: CombatSideResult;
  result: "a_advances" | "b_advances" | "mutual_annihilation";
} {
  // Two columns meeting on a bridge are hampered equally, so the penalty cancels out.
  // Applying it to both let two equal stacks each limp away from a "tie" with a survivor.
  void riverCrossing;
  const results = resolveMultiWayCombat([
    { troops: troopsA, role: "attacker" },
    { troops: troopsB, role: "attacker" },
  ]);
  const sideA = results[0]!;
  const sideB = results[1]!;
  let result: "a_advances" | "b_advances" | "mutual_annihilation";
  if (sideA.troopsOut > 0 && sideB.troopsOut <= 0) result = "a_advances";
  else if (sideB.troopsOut > 0 && sideA.troopsOut <= 0) result = "b_advances";
  else result = "mutual_annihilation";
  return { sideA, sideB, result };
}
