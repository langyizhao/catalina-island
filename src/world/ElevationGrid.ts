import { latLonToWorld, tileBoundsToWorld, type WorldBounds } from '../geo/projection.ts';
import type { DemManifestEntry } from './types.ts';

// Flat Avalon waterfront / Green Pleasure Pier beach corridor where Terrarium DSM captures
// building rooftops & pier pilings (+10..+26m) instead of actual sandy beach height (~2.4m).
const WATERFRONT_A = latLonToWorld(33.3425, -118.3238);
const WATERFRONT_B = latLonToWorld(33.3447, -118.3265);
const WF_ABX = WATERFRONT_B.x - WATERFRONT_A.x;
const WF_ABZ = WATERFRONT_B.z - WATERFRONT_A.z;
const WF_LEN_SQ = WF_ABX * WF_ABX + WF_ABZ * WF_ABZ;

function flattenWaterfrontDsmSpike(x: number, z: number, elev: number): number {
  if (elev <= 2.75) return elev;
  const t = Math.max(0, Math.min(1, ((x - WATERFRONT_A.x) * WF_ABX + (z - WATERFRONT_A.z) * WF_ABZ) / WF_LEN_SQ));
  const cx = WATERFRONT_A.x + t * WF_ABX;
  const cz = WATERFRONT_A.z + t * WF_ABZ;
  const dx = x - cx;
  const dz = z - cz;
  const dist = Math.hypot(dx, dz);
  const len = Math.sqrt(WF_LEN_SQ) || 1;
  // Signed perpendicular distance toward NE (Avalon Harbor / Green Pleasure Pier)
  const baySigned = (dx * (-WF_ABZ) + dz * WF_ABX) / len;
  if (baySigned > -45 && dist < 95) {
    const blend = smoothstep(95, 52, dist);
    return elev + (Math.min(elev, 2.5) - elev) * blend;
  }
  return elev;
}

interface DemLayer {
  data: Float32Array;
  width: number;
  height: number;
  bounds: WorldBounds;
}

function sampleLayerBilinear(layer: DemLayer, x: number, z: number): number {
  const { bounds, width, height, data } = layer;
  const u = (x - bounds.xMin) / bounds.width;
  const v = (z - bounds.zMin) / bounds.depth;

  const fx = Math.max(0, Math.min(width - 1.0001, u * (width - 1)));
  const fy = Math.max(0, Math.min(height - 1.0001, v * (height - 1)));

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;

  const i00 = y0 * width + x0;
  const h00 = data[i00];
  const h10 = data[i00 + 1];
  const h01 = data[i00 + width];
  const h11 = data[i00 + width + 1];

  const top = h00 + (h10 - h00) * tx;
  const bot = h01 + (h11 - h01) * tx;
  const val = top + (bot - top) * ty;
  // Clamp deep bathymetry & Terrarium NoData edge pixels to clean seabed floor
  if (!Number.isFinite(val) || val < -25) return -25;
  return val;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class ElevationGrid {
  readonly islandLayer: DemLayer;
  readonly avalonLayer: DemLayer;

  constructor(
    islandMeta: DemManifestEntry,
    islandData: Float32Array,
    avalonMeta: DemManifestEntry,
    avalonData: Float32Array
  ) {
    this.islandLayer = {
      data: islandData,
      width: islandMeta.width,
      height: islandMeta.height,
      bounds: tileBoundsToWorld(
        islandMeta.zoom,
        islandMeta.txMin,
        islandMeta.txMax,
        islandMeta.tyMin,
        islandMeta.tyMax
      ),
    };
    this.avalonLayer = {
      data: avalonData,
      width: avalonMeta.width,
      height: avalonMeta.height,
      bounds: tileBoundsToWorld(
        avalonMeta.zoom,
        avalonMeta.txMin,
        avalonMeta.txMax,
        avalonMeta.tyMin,
        avalonMeta.tyMax
      ),
    };
  }

  sampleRawElevation(x: number, z: number): number {
    const ib = this.islandLayer.bounds;
    if (x < ib.xMin || x > ib.xMax || z < ib.zMin || z > ib.zMax) {
      return -40;
    }

    const islandElev = sampleLayerBilinear(this.islandLayer, x, z);
    const ab = this.avalonLayer.bounds;

    if (x >= ab.xMin && x <= ab.xMax && z >= ab.zMin && z <= ab.zMax) {
      const avalonElev = sampleLayerBilinear(this.avalonLayer, x, z);
      const distEdge = Math.min(x - ab.xMin, ab.xMax - x, z - ab.zMin, ab.zMax - z);
      const blend = smoothstep(0, 150, distEdge);
      return flattenWaterfrontDsmSpike(x, z, islandElev + (avalonElev - islandElev) * blend);
    }

    return islandElev;
  }
}
