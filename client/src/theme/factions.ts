import type { Faction } from "@winter-quarters/core-sim";

export interface FactionTheme {
  readonly id: Faction;
  readonly label: string;
  /** One word, for tight spots: scoreboard rows, replay captions. */
  readonly short: string;
  readonly commander: string;
  readonly fill: string;
  readonly stroke: string;
  readonly medallion: string;
  /** Opaque warm parchment tinted with faction color — no ocean bleed-through. */
  readonly landFill: string;
  /** Saturated banner color that reads on both the dark chrome and parchment paper. */
  readonly banner: string;
}

export const FACTION_THEMES: Record<Faction, FactionTheme> = {
  continental_navy: {
    id: "continental_navy",
    label: "Continental Navy",
    short: "Navy",
    commander: "Navy Commander",
    fill: "#1e3a5f",
    stroke: "#c9a227",
    medallion: "#243f66",
    landFill: "#9aabbc",
    banner: "#4f7fc0",
  },
  royal_crimson: {
    id: "royal_crimson",
    label: "Royal Crimson",
    short: "Crimson",
    commander: "Crimson Commander",
    fill: "#8b1e2d",
    stroke: "#f0d5a8",
    medallion: "#9c2434",
    landFill: "#d8998b",
    banner: "#cf4257",
  },
  hessian_emerald: {
    id: "hessian_emerald",
    label: "Hessian Emerald",
    short: "Emerald",
    commander: "Emerald Commander",
    fill: "#2f5d3a",
    stroke: "#d4af37",
    medallion: "#356844",
    landFill: "#a3b89a",
    banner: "#4c9a63",
  },
  bourbon_ivory: {
    id: "bourbon_ivory",
    label: "Bourbon Ivory",
    short: "Ivory",
    commander: "Ivory Commander",
    fill: "#6b5344",
    stroke: "#f7f1e6",
    medallion: "#7a6252",
    // Saturated mustard gold — must not read as navy gray, neutral parchment, or washed-out cream.
    landFill: "#d9ac45",
    banner: "#dcae45",
  },
  frontier_ochre: {
    id: "frontier_ochre",
    label: "Frontier Ochre",
    short: "Ochre",
    commander: "Ochre Commander",
    fill: "#a85a2a",
    stroke: "#2b2b2b",
    medallion: "#b86530",
    // Clearly orange: must not be mistaken for neutral parchment or Ivory's mustard.
    landFill: "#e0995c",
    banner: "#d9803c",
  },
  burgundy_guard: {
    id: "burgundy_guard",
    label: "Burgundy Guard",
    short: "Burgundy",
    commander: "Burgundy Commander",
    // Pushed toward plum so it never reads as Royal Crimson on a six-player board.
    fill: "#5a2149",
    stroke: "#d4d4dc",
    medallion: "#642a55",
    landFill: "#b88cb2",
    banner: "#a8589c",
  },
};

/** Opaque parchment-region fills (neutral territories). */
export const REGION_FILLS = [
  "#d2c8a4",
  "#d6c29a",
  "#c9c5b0",
  "#d4bda4",
  "#c8c6a8",
  "#d5c7a0",
] as const;
