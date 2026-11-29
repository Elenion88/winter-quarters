/**
 * Headless spawn-balance report.
 *
 * Simulates AI-vs-AI matches on every curated map for 2-player and 4-player
 * layouts and prints win rate by starting spawn slot plus average match length.
 * A layout is imbalanced when any slot's win rate misses an equal share
 * (50% / 25%) by more than 3 percentage points.
 *
 * Long Winter is off so matches can end by conquest instead of the round-16
 * armistice. If the round cap hits with a unique territory leader, that spawn
 * gets the win; exact ties stay draws.
 *
 * Usage:
 *   npx tsx scripts/spawn-balance.ts
 *   npx tsx scripts/spawn-balance.ts --matches 1000 --max-rounds 60
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TOURNAMENT_MUTATORS } from "../src/ai/bootstrap.js";
import { mixSeeds } from "../src/prng.js";
import { runTournament } from "../src/tournament/simulate.js";
import type { MapTournamentStats } from "../src/tournament/simulate.js";

const DEFAULT_MATCHES = 1000;
const DEFAULT_MAX_ROUNDS = 60;
const DEFAULT_SEED = 0x5175_b411;
/** Flag a spawn when |win rate − 1/players| is greater than this. */
export const SPAWN_IMBALANCE_THRESHOLD = 0.03;

interface CliOptions {
  matches: number;
  maxRounds: number;
  seed: number;
  players: readonly number[];
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    matches: DEFAULT_MATCHES,
    maxRounds: DEFAULT_MAX_ROUNDS,
    seed: DEFAULT_SEED,
    players: [2, 4],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--matches" && next !== undefined) {
      options.matches = Number.parseInt(next, 10);
      index += 1;
    } else if (arg === "--max-rounds" && next !== undefined) {
      options.maxRounds = Number.parseInt(next, 10);
      index += 1;
    } else if (arg === "--seed" && next !== undefined) {
      options.seed = Number.parseInt(next, 10) >>> 0;
      index += 1;
    } else if (arg === "--players" && next !== undefined) {
      options.players = next.split(",").map((value) => Number.parseInt(value, 10));
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        `Usage: tsx scripts/spawn-balance.ts [--matches 1000] [--max-rounds 60] [--players 2,4] [--seed N]\n`,
      );
      process.exit(0);
    }
  }
  if (!Number.isFinite(options.matches) || options.matches < 1) {
    throw new Error("--matches must be a positive integer");
  }
  if (!Number.isFinite(options.maxRounds) || options.maxRounds < 1) {
    throw new Error("--max-rounds must be a positive integer");
  }
  return options;
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function formatTable(rows: readonly MapTournamentStats[], threshold: number): string {
  const header = [
    "Map".padEnd(22),
    "P",
    "Avg rnd",
    "Draws",
    "Slot 0",
    "Slot 1",
    "Slot 2",
    "Slot 3",
    "Max |Δ|",
    "Status",
  ].join("  ");
  const lines = [
    `Winter Quarters spawn balance — ${rows[0]?.matches ?? 0} AI-vs-AI matches per map`,
    "Conquest victory, Long Winter off, round-cap leader wins unique timeouts.",
    `Imbalanced when any spawn misses an equal share by more than ${pct(threshold)}.`,
    "",
    header,
    "-".repeat(header.length),
  ];

  for (const row of rows) {
    const slots = [0, 1, 2, 3].map((slot) => {
      const stats = row.spawnWinRates.find((entry) => entry.slot === slot);
      return stats ? pct(stats.winRate).padStart(6) : "     —";
    });
    const imbalanced = row.maxSpawnDelta > threshold;
    lines.push(
      [
        row.mapId.padEnd(22),
        String(row.playerCount).padStart(1),
        row.avgRounds.toFixed(1).padStart(7),
        pct(row.drawRate).padStart(6),
        ...slots,
        pct(row.maxSpawnDelta).padStart(7),
        imbalanced ? "IMBALANCED" : "ok",
      ].join("  "),
    );
  }

  const flagged = rows.filter((row) => row.maxSpawnDelta > threshold);
  lines.push("");
  lines.push(
    flagged.length === 0
      ? "All spawn layouts are within 3 percentage points of an equal share."
      : `Over threshold: ${flagged.map((row) => `${row.mapId} ${row.playerCount}p (${pct(row.maxSpawnDelta)})`).join(", ")}`,
  );
  return lines.join("\n");
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const rows: MapTournamentStats[] = [];
  for (const players of options.players) {
    process.stderr.write(
      `Simulating ${players}-player — ${options.matches} matches × 8 maps, cap ${options.maxRounds}\n`,
    );
    const report = runTournament({
      matchesPerMap: options.matches,
      maxRounds: options.maxRounds,
      playerCount: players,
      seed: mixSeeds(options.seed, players),
      mutators: TOURNAMENT_MUTATORS,
      victoryMode: "conquest_threshold",
      awardLeaderOnTimeout: true,
    });
    rows.push(...report.maps);
  }

  const text = formatTable(rows, SPAWN_IMBALANCE_THRESHOLD);
  process.stdout.write(`${text}\n`);

  const outDir = join(dirname(fileURLToPath(import.meta.url)), "out");
  mkdirSync(outDir, { recursive: true });
  const payload = {
    threshold: SPAWN_IMBALANCE_THRESHOLD,
    matchesPerMap: options.matches,
    maxRounds: options.maxRounds,
    seed: options.seed,
    maps: rows.map((row) => ({
      mapId: row.mapId,
      playerCount: row.playerCount,
      matches: row.matches,
      avgRounds: row.avgRounds,
      drawRate: row.drawRate,
      maxSpawnDelta: row.maxSpawnDelta,
      equalShare: row.equalShare,
      imbalanced: row.maxSpawnDelta > SPAWN_IMBALANCE_THRESHOLD,
      slots: row.spawnWinRates.map((slot) => ({
        slot: slot.slot,
        wins: slot.wins,
        winRate: slot.winRate,
        deltaFromEqual: slot.deltaFromEqual,
      })),
    })),
  };
  writeFileSync(join(outDir, "spawn-balance.json"), JSON.stringify(payload, null, 2));
  writeFileSync(join(outDir, "spawn-balance.txt"), `${text}\n`);

  const imbalanced = rows.filter((row) => row.maxSpawnDelta > SPAWN_IMBALANCE_THRESHOLD);
  if (imbalanced.length > 0) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
