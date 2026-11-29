# Winter Quarters — Client (Stage 5)

Vite + React + TypeScript portrait client that imports `@winter-quarters/core-sim` directly for validation, combat preview, weather, AI, and round resolution.

## Run

```bash
npm install
npm run dev:client
```

Open the local URL. The shell is framed at **390×844** (scales down on small phones).

## Modes

- **Solo Skirmish** — you vs AI personalities (Cautious Entrencher, Aggressive Raider, Weather Opportunist)
- **Pass & Play** — privacy curtain between human seats on one device

All 8 curated maps are selectable; table size options follow each map’s spawn layouts.

## Touch UX

- Tap owned territory → tap adjacent territory for a curved march arrow + live casualty badge
- Troop Slider Pill: All / Half / −1 / +1
- Double-tap owned territory to Entrench
- Wax-seal order pips + Lock In
- Dispatch Replay (~5s) driven by `DispatchEvent`s after resolution
