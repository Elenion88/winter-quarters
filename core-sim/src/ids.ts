declare const mapIdBrand: unique symbol;
declare const regionIdBrand: unique symbol;
declare const territoryIdBrand: unique symbol;
declare const playerIdBrand: unique symbol;

export type MapId = string & { readonly [mapIdBrand]: "MapId" };
export type RegionId = string & { readonly [regionIdBrand]: "RegionId" };
export type TerritoryId = string & { readonly [territoryIdBrand]: "TerritoryId" };
export type PlayerId = string & { readonly [playerIdBrand]: "PlayerId" };

export function asMapId(value: string): MapId {
  return value as MapId;
}

export function asRegionId(value: string): RegionId {
  return value as RegionId;
}

export function asTerritoryId(value: string): TerritoryId {
  return value as TerritoryId;
}

export function asPlayerId(value: string): PlayerId {
  return value as PlayerId;
}
