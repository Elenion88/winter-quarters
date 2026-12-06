import type {
  DispatchEvent,
  MatchState,
  PlayerId,
  TerritoryId,
  TerritoryState,
} from "@winter-quarters/core-sim";

/**
 * Board shown during Dispatch Replay. Territory colors / army counts stay on the
 * pre-step snapshot until that step's animation finishes, then the event is applied.
 */
export function boardAfterEvents(
  base: MatchState,
  events: readonly DispatchEvent[],
  completedCount: number,
): MatchState {
  const limit = Math.max(0, Math.min(completedCount, events.length));
  if (limit === 0) return base;

  const tiles = new Map<string, TerritoryState>();
  for (const territory of base.territories) {
    tiles.set(territory.territoryId, { ...territory });
  }
  const departed = new Set<string>();
  let activeHazards = base.activeHazards;
  let forecastHazards = base.forecastHazards;

  for (let index = 0; index < limit; index += 1) {
    const event = events[index];
    if (!event) continue;
    applyEvent(tiles, departed, event);
    if (event.type === "EVENT_WEATHER_SHIFT") {
      activeHazards = event.activeHazards;
      forecastHazards = event.forecastHazards;
    }
  }

  const territories = [...tiles.values()].sort((a, b) =>
    a.territoryId < b.territoryId ? -1 : a.territoryId > b.territoryId ? 1 : 0,
  );
  return {
    ...base,
    territories,
    activeHazards,
    forecastHazards,
  };
}

function applyEvent(
  tiles: Map<string, TerritoryState>,
  departed: Set<string>,
  event: DispatchEvent,
): void {
  switch (event.type) {
    case "EVENT_ENTRENCH": {
      patch(tiles, event.territoryId, (tile) => ({ ...tile, isEntrenched: true }));
      return;
    }
    case "EVENT_REINFORCE": {
      patch(tiles, event.territoryId, (tile) => ({
        ...tile,
        troopCount: tile.troopCount + event.troopCount,
      }));
      return;
    }
    case "EVENT_BORDER_CLASH": {
      leaveOrigin(tiles, departed, event.sideA.playerId, event.territoryA, event.sideA.troopsIn);
      leaveOrigin(tiles, departed, event.sideB.playerId, event.territoryB, event.sideB.troopsIn);
      return;
    }
    case "EVENT_MARCH_ARRIVE": {
      leaveOrigin(tiles, departed, event.playerId, event.fromId, event.troopCount);
      patch(tiles, event.toId, (tile) => ({
        ...tile,
        troopCount: tile.troopCount + event.troopCount,
      }));
      return;
    }
    case "EVENT_BATTLE_RESULT": {
      for (const side of event.sides) {
        if (side.playerId === null || side.fromTerritoryId === null) continue;
        leaveOrigin(tiles, departed, side.playerId, side.fromTerritoryId, side.troopsIn);
      }
      patch(tiles, event.territoryId, (tile) => ({
        ...tile,
        ownerId: event.ownerId,
        troopCount: Math.max(1, event.garrison),
        isEntrenched: event.result === "capture" ? false : tile.isEntrenched,
      }));
      for (const side of event.sides) {
        if (side.playerId === null || side.fromTerritoryId === null) continue;
        if (event.result === "capture" && side.playerId === event.ownerId) continue;
        if (side.troopsOut <= 0) continue;
        patch(tiles, side.fromTerritoryId, (tile) => ({
          ...tile,
          troopCount: tile.troopCount + side.troopsOut,
        }));
      }
      return;
    }
    case "EVENT_WEATHER_SHIFT":
      return;
  }
}

function leaveOrigin(
  tiles: Map<string, TerritoryState>,
  departed: Set<string>,
  playerId: PlayerId,
  fromId: TerritoryId,
  troops: number,
): void {
  const key = `${playerId}|${fromId}`;
  if (departed.has(key)) return;
  departed.add(key);
  patch(tiles, fromId, (tile) => ({
    ...tile,
    troopCount: Math.max(1, tile.troopCount - troops),
  }));
}

function patch(
  tiles: Map<string, TerritoryState>,
  territoryId: TerritoryId,
  update: (tile: TerritoryState) => TerritoryState,
): void {
  const current = tiles.get(territoryId);
  if (!current) return;
  tiles.set(territoryId, update(current));
}
