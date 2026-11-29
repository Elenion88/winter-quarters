import type { Faction } from "@winter-quarters/core-sim";

export interface FactionTheme {
  readonly id: Faction;
  readonly label: string;
  readonly commander: string;
  readonly fill: string;
  readonly stroke: string;
  readonly medallion: string;
  /** Opaque warm parchment tinted with faction color — no ocean bleed-through. */
  readonly landFill: string;
}

export const FACTION_THEMES: Record<Faction, FactionTheme> = {
  continental_navy: {
    id: "continental_navy",
    label: "Continental Navy",
    commander: "Navy Commander",
    fill: "#1e3a5f",
    stroke: "#c9a227",
    medallion: "#243f66",
    landFill: "#9aabbc",
  },
  royal_crimson: {
    id: "royal_crimson",
    label: "Royal Crimson",
    commander: "Crimson Commander",
    fill: "#8b1e2d",
    stroke: "#f0d5a8",
    medallion: "#9c2434",
    landFill: "#c9a08e",
  },
  hessian_emerald: {
    id: "hessian_emerald",
    label: "Hessian Emerald",
    commander: "Emerald Commander",
    fill: "#2f5d3a",
    stroke: "#d4af37",
    medallion: "#356844",
    landFill: "#a3b89a",
  },
  bourbon_ivory: {
    id: "bourbon_ivory",
    label: "Bourbon Ivory",
    commander: "Ivory Commander",
    fill: "#6b5344",
    stroke: "#f7f1e6",
    medallion: "#7a6252",
    // Saturated mustard gold — must not read as navy gray, neutral parchment, or washed-out cream.
    landFill: "#d9ac45",
  },
  frontier_ochre: {
    id: "frontier_ochre",
    label: "Frontier Ochre",
    commander: "Ochre Commander",
    fill: "#a85a2a",
    stroke: "#2b2b2b",
    medallion: "#b86530",
    landFill: "#d0b08a",
  },
  burgundy_guard: {
    id: "burgundy_guard",
    label: "Burgundy Guard",
    commander: "Burgundy Commander",
    fill: "#6b1f33",
    stroke: "#c0c0c0",
    medallion: "#7a253c",
    landFill: "#c49aa3",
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

/** @deprecated use REGION_FILLS */
export const REGION_TINTS = REGION_FILLS;
