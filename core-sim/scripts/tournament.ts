/**
 * Headless AI-vs-AI tournament CLI.
 * Pure simulation lives in src/tournament; this file only parses argv and prints.
 *
 * Usage:
 *   npx tsx scripts/tournament.ts [--matches 50] [--max-rounds 40] [--players 2] [--seed 123]
 *   npx tsx scripts/tournament.ts --json
 */
import { DEFAULT_AI_MUTATORS, TOURNAMENT_MUTATORS } from "../src/ai/bootstrap.js";
import {
  DEFAULT_MATCHES_PER_MAP,
  DEFAULT_TOURNAMENT_MAX_ROUNDS,
  DEFAULT_TOURNAMENT_SEED,
  formatTournamentReport,
  runTournament,
} from "../src/tournament/simulate.js";

interface CliOptions {
  matches: number;
  maxRounds: number;
  players: number | undefined;
  seed: number;
  json: boolean;
  longWinter: boolean;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    matches: DEFAULT_MATCHES_PER_MAP,
    maxRounds: DEFAULT_TOURNAMENT_MAX_ROUNDS,
    players: 2,
    seed: DEFAULT_TOURNAMENT_SEED,
    json: false,
    longWinter: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    const next = argv[index + 1];
    if (arg === "--matches" && next !== undefined) {
      options.matches = Number.parseInt(next, 10);
      index += 1;
    } else if (arg === "--max-rounds" && next !== undefined) {
      options.maxRounds = Number.parseInt(next, 10);
      index += 1;
    } else if (arg === "--players" && next !== undefined) {
      options.players = Number.parseInt(next, 10);
      index += 1;
    } else if (arg === "--seed" && next !== undefined) {
      options.seed = Number.parseInt(next, 10) >>> 0;
      index += 1;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--long-winter") {
      options.longWinter = true;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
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

function printHelp(): void {
  process.stdout.write(`Winter Quarters — AI-vs-AI tournament

Options:
  --matches <n>      Matches per curated map (default ${DEFAULT_MATCHES_PER_MAP})
  --max-rounds <n>   Round cap before draw (default ${DEFAULT_TOURNAMENT_MAX_ROUNDS})
  --players <n>      Prefer spawn layout player count (default 2)
  --seed <n>         Deterministic tournament seed (default ${DEFAULT_TOURNAMENT_SEED})
  --long-winter      Enable Long Winter (default off for decisive balance runs)
  --json             Emit machine-readable JSON instead of text
  -h, --help         Show this help
`);
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const report = runTournament({
    matchesPerMap: options.matches,
    maxRounds: options.maxRounds,
    playerCount: options.players,
    seed: options.seed,
    mutators: options.longWinter ? DEFAULT_AI_MUTATORS : TOURNAMENT_MUTATORS,
  });
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatTournamentReport(report)}\n`);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
