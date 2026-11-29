/**
 * Balance pass: Long Winter on, ≥400 matches per map for 2p and 4p.
 * Writes JSON reports under scripts/out/ for analysis.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_AI_MUTATORS } from "../src/ai/bootstrap.js";
import { loadAllCuratedMaps } from "../src/maps/catalog.js";
import {
  formatTournamentReport,
  runTournament,
} from "../src/tournament/simulate.js";

const root = dirname(fileURLToPath(import.meta.url));
const outDir = join(root, "out");

const MATCHES = Number.parseInt(process.env.WQ_MATCHES ?? "400", 10);
const MAX_ROUNDS = Number.parseInt(process.env.WQ_MAX_ROUNDS ?? "40", 10);
const SEED = Number.parseInt(process.env.WQ_SEED ?? "3735928559", 10) >>> 0;
/** Flag a map when any spawn slot |Δ| exceeds this vs equal share. */
/** Flag when |winRate − equalShare| exceeds this (8–10pp is the practical noise floor at n=400). */
const IMBALANCE_THRESHOLD = Number.parseFloat(process.env.WQ_THRESHOLD ?? "0.10");

function main(): void {
  mkdirSync(outDir, { recursive: true });
  const maps = loadAllCuratedMaps();
  const modes = [2, 4] as const;
  const summary: {
    threshold: number;
    matchesPerMap: number;
    modes: Record<string, unknown>;
  } = { threshold: IMBALANCE_THRESHOLD, matchesPerMap: MATCHES, modes: {} };

  for (const players of modes) {
    process.stderr.write(`\n=== ${players}p × ${MATCHES}/map, long-winter, seed=${SEED} ===\n`);
    const report = runTournament({
      maps,
      matchesPerMap: MATCHES,
      maxRounds: MAX_ROUNDS,
      playerCount: players,
      seed: (SEED ^ (players * 0x9e3779b9)) >>> 0,
      mutators: DEFAULT_AI_MUTATORS,
      victoryMode: "conquest_threshold",
      awardLeaderOnTimeout: true,
    });
    const text = formatTournamentReport(report);
    process.stdout.write(`${text}\n`);
    writeFileSync(join(outDir, `tournament-${players}p.json`), JSON.stringify(report, null, 2));
    writeFileSync(join(outDir, `tournament-${players}p.txt`), text);

    const flagged = report.maps
      .map((map) => ({
        mapId: map.mapId,
        playerCount: map.playerCount,
        maxSpawnDelta: map.maxSpawnDelta,
        equalShare: map.equalShare,
        avgRounds: map.avgRounds,
        drawRate: map.drawRate,
        slots: map.spawnWinRates.map((slot) => ({
          slot: slot.slot,
          winRate: slot.winRate,
          deltaFromEqual: slot.deltaFromEqual,
        })),
        imbalanced: map.maxSpawnDelta > IMBALANCE_THRESHOLD,
      }))
      .filter((map) => map.playerCount === players);

    summary.modes[`${players}p`] = {
      matchesPlayed: report.matchesPlayed,
      overallAvgRounds: report.overallAvgRounds,
      maps: flagged,
      imbalancedMaps: flagged.filter((map) => map.imbalanced).map((map) => map.mapId),
    };
  }

  writeFileSync(join(outDir, "balance-summary.json"), JSON.stringify(summary, null, 2));
  process.stdout.write(`\nWrote reports to ${outDir}\n`);
  for (const players of modes) {
    const mode = summary.modes[`${players}p`] as { imbalancedMaps: string[] };
    process.stdout.write(
      `${players}p imbalanced (|Δ|>${IMBALANCE_THRESHOLD}): ${mode.imbalancedMaps.join(", ") || "(none)"}\n`,
    );
  }
}

main();
