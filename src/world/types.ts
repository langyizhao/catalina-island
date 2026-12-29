export interface DemManifestEntry {
  file: string;
  zoom: number;
  txMin: number;
  txMax: number;
  tyMin: number;
  tyMax: number;
  width: number;
  height: number;
  minElev: number;
  maxElev: number;
}

export interface SatManifestEntry {
  file: string;
  zoom: number;
  txMin: number;
  txMax: number;
  tyMin: number;
  tyMax: number;
  width: number;
  height: number;
}

export interface WorldManifest {
  generatedAt: string;
  origin: { lat: number; lon: number };
  dems: {
    island: DemManifestEntry;
    avalon: DemManifestEntry;
  };
  imagery: {
    island: SatManifestEntry;
    avalon: SatManifestEntry;
    avalonCore: SatManifestEntry;
  };
  osm: {
    file: string;
    roads: number;
    drivableRoads: number;
    buildings: number;
    piers: number;
    helipads: number;
    trees: number;
    pois: number;
  };
}

export interface RawRoad {
  id: number;
  name: string;
  highway: string;
  surface: string;
  width: number;
  oneway: boolean;
  drivable: boolean;
  points: [number, number][]; // [lat, lon]
}

export interface RawBuilding {
  id: number;
  name: string;
  type: string;
  levels: number;
  height: number;
  amenity: string;
  tourism: string;
  shop: string;
  footprint: [number, number][]; // [lat, lon]
}

export interface RawPier {
  id: number;
  name: string;
  kind: string;
  isPolygon: boolean;
  width: number;
  points: [number, number][];
}

export interface RawHelipad {
  id: number;
  name: string;
  lat: number;
  lon: number;
}

export interface RawPoi {
  id: number;
  name: string;
  category: string;
  lat: number;
  lon: number;
}

export interface RawCatalinaWorld {
  roads: RawRoad[];
  buildings: RawBuilding[];
  piers: RawPier[];
  helipads: RawHelipad[];
  trees: [number, number][];
  pois: RawPoi[];
}

export interface RoadVertex {
  x: number;
  z: number;
  y: number;
}

export type RoadMaterialKind = 'brick' | 'asphalt' | 'dirt' | 'pier';

export interface ProcessedRoad {
  id: number;
  name: string;
  highway: string;
  surface: string;
  materialKind: RoadMaterialKind;
  width: number;
  halfWidth: number;
  oneway: boolean;
  drivable: boolean;
  points: RoadVertex[];
}

export interface ProcessedPier {
  id: number;
  name: string;
  kind: string;
  isPolygon: boolean;
  width: number;
  halfWidth: number;
  deckY: number;
  points: { x: number; z: number }[];
}

export interface ProcessedBuilding {
  id: number;
  name: string;
  type: string;
  levels: number;
  height: number;
  amenity: string;
  tourism: string;
  shop: string;
  points: { x: number; z: number }[];
  centroidX: number;
  centroidZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ProcessedPoi {
  id: number;
  name: string;
  category: string;
  x: number;
  z: number;
  lat: number;
  lon: number;
}

export interface ClosestRoadResult {
  road: ProcessedRoad;
  dist: number;
  roadY: number;
  halfWidth: number;
  closestX: number;
  closestZ: number;
  dirX: number;
  dirZ: number;
}

export interface CollisionResult {
  x: number;
  z: number;
  hit: boolean;
  normalX: number;
  normalZ: number;
}
