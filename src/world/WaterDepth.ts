import * as THREE from 'three';
import { tileBoundsToWorld } from '../geo/projection.ts';
import { terrainSurfaceHeight } from './TerrainBuilder.ts';
import type { WorldQuery } from './WorldQuery.ts';

export interface WaterDepthTextures {
  nearTex: THREE.DataTexture;
  nearBounds: THREE.Vector4; // (xMin, zMin, width, depth)
  farTex: THREE.DataTexture;
  farBounds: THREE.Vector4; // (xMin, zMin, width, depth)
}

const MIN_H = -60.0;
const MAX_H = 8.0;
const RANGE_H = MAX_H - MIN_H;

function encodeHeightByte(h: number): number {
  const t = (h - MIN_H) / RANGE_H;
  return Math.max(0, Math.min(255, Math.round(t * 255)));
}

function makeDepthTexture(
  width: number,
  height: number,
  data: Uint8Array
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.unpackAlignment = 1;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates two signed-elevation R8 DataTextures (range [-60m, +8m]) from the real DEM
 * and rendered terrain surface so the ocean shader can compute true Beer-Lambert depth,
 * shallow seabed visibility, shoreline foam, and harbor wave calming.
 */
export function buildWaterDepthTextures(world: WorldQuery): WaterDepthTextures {
  const im = world.manifest.imagery;

  // NEAR: 768x768 over Avalon imagery bounds using rendered terrain surface height
  const avalonBounds = tileBoundsToWorld(
    im.avalon.zoom,
    im.avalon.txMin,
    im.avalon.txMax,
    im.avalon.tyMin,
    im.avalon.tyMax
  );
  const nearW = 768;
  const nearH = 768;
  const nearData = new Uint8Array(nearW * nearH);
  for (let iz = 0; iz < nearH; iz++) {
    const z = avalonBounds.zMin + ((iz + 0.5) / nearH) * avalonBounds.depth;
    const row = iz * nearW;
    for (let ix = 0; ix < nearW; ix++) {
      const x = avalonBounds.xMin + ((ix + 0.5) / nearW) * avalonBounds.width;
      const h = terrainSurfaceHeight(world, x, z);
      nearData[row + ix] = encodeHeightByte(h);
    }
  }

  // FAR: 512x384 over full island bounds using raw DEM elevation
  const islandBounds = tileBoundsToWorld(
    im.island.zoom,
    im.island.txMin,
    im.island.txMax,
    im.island.tyMin,
    im.island.tyMax
  );
  const farW = 512;
  const farH = 384;
  const farData = new Uint8Array(farW * farH);
  for (let iz = 0; iz < farH; iz++) {
    const z = islandBounds.zMin + ((iz + 0.5) / farH) * islandBounds.depth;
    const row = iz * farW;
    for (let ix = 0; ix < farW; ix++) {
      const x = islandBounds.xMin + ((ix + 0.5) / farW) * islandBounds.width;
      const h = world.sampleRawElevation(x, z);
      farData[row + ix] = encodeHeightByte(h);
    }
  }

  return {
    nearTex: makeDepthTexture(nearW, nearH, nearData),
    nearBounds: new THREE.Vector4(
      avalonBounds.xMin,
      avalonBounds.zMin,
      avalonBounds.width,
      avalonBounds.depth
    ),
    farTex: makeDepthTexture(farW, farH, farData),
    farBounds: new THREE.Vector4(
      islandBounds.xMin,
      islandBounds.zMin,
      islandBounds.width,
      islandBounds.depth
    ),
  };
}
