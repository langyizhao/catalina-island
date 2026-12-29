export const ORIGIN_LAT = 33.3428;
export const ORIGIN_LON = -118.3278;
export const EARTH_RADIUS = 6378137;
export const COS_ORIGIN = Math.cos((ORIGIN_LAT * Math.PI) / 180);
export const WORLD_SPAN = 2 * Math.PI * EARTH_RADIUS * COS_ORIGIN;

export function lonToMercatorNorm(lon: number): number {
  return (lon + 180) / 360;
}

export function latToMercatorNorm(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return 0.5 - Math.log((1 + Math.sin(rad)) / (1 - Math.sin(rad))) / (4 * Math.PI);
}

const MX0 = lonToMercatorNorm(ORIGIN_LON);
const MY0 = latToMercatorNorm(ORIGIN_LAT);

export interface WorldPoint2D {
  x: number;
  z: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface WorldBounds {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  width: number;
  depth: number;
  centerX: number;
  centerZ: number;
}

/**
 * Scaled Web Mercator anchored at Avalon waterfront.
 * +X = East (m), -X = West (m), +Y = Up (m), -Z = North (m), +Z = South (m).
 */
export function latLonToWorld(lat: number, lon: number): WorldPoint2D {
  return {
    x: (lonToMercatorNorm(lon) - MX0) * WORLD_SPAN,
    z: (latToMercatorNorm(lat) - MY0) * WORLD_SPAN,
  };
}

export function worldToLatLon(x: number, z: number): LatLon {
  const mx = MX0 + x / WORLD_SPAN;
  const my = MY0 + z / WORLD_SPAN;
  const lon = mx * 360 - 180;
  const n = Math.PI - 2 * Math.PI * my;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lon };
}

export function tileBoundsToWorld(
  zoom: number,
  txMin: number,
  txMax: number,
  tyMin: number,
  tyMax: number
): WorldBounds {
  const n = 2 ** zoom;
  const mxMin = txMin / n;
  const mxMax = (txMax + 1) / n;
  const myMin = tyMin / n;
  const myMax = (tyMax + 1) / n;

  const xMin = (mxMin - MX0) * WORLD_SPAN;
  const xMax = (mxMax - MX0) * WORLD_SPAN;
  const zMin = (myMin - MY0) * WORLD_SPAN;
  const zMax = (myMax - MY0) * WORLD_SPAN;

  return {
    xMin,
    xMax,
    zMin,
    zMax,
    width: xMax - xMin,
    depth: zMax - zMin,
    centerX: (xMin + xMax) * 0.5,
    centerZ: (zMin + zMax) * 0.5,
  };
}

export function lonLatToTileXY(lat: number, lon: number, zoom: number): { tx: number; ty: number } {
  const n = 2 ** zoom;
  const tx = Math.floor(lonToMercatorNorm(lon) * n);
  const ty = Math.floor(latToMercatorNorm(lat) * n);
  return { tx, ty };
}

const COMPASS_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * Heading convention: 0 = North (-Z), +PI/2 = East (+X).
 */
export function headingToCompass(headingRad: number): string {
  const deg = (((headingRad * 180) / Math.PI) % 360 + 360) % 360;
  const idx = Math.round(deg / 45) % 8;
  return COMPASS_DIRS[idx];
}

export function headingToDegrees(headingRad: number): number {
  return (((headingRad * 180) / Math.PI) % 360 + 360) % 360;
}

export function distanceMeters(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x2 - x1, z2 - z1);
}
