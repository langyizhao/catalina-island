import * as THREE from 'three';
import { tileBoundsToWorld, type WorldBounds } from '../geo/projection.ts';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import type { WorldQuery } from './WorldQuery.ts';

export interface TerrainResult {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
}

function isStrictlyInside(x: number, z: number, bounds: WorldBounds | null, margin: number): boolean {
  if (!bounds) return false;
  return (
    x > bounds.xMin + margin &&
    x < bounds.xMax - margin &&
    z > bounds.zMin + margin &&
    z < bounds.zMax - margin
  );
}

export function terrainSurfaceHeight(world: WorldQuery, x: number, z: number): number {
  const info = world.getGroundInfo(x, z);
  if (info.onPier) {
    return -2.2;
  }
  if (!info.onRoad && info.y < 1.2) {
    return -0.8 - (1.2 - info.y) * 0.9;
  }
  return info.y;
}

/**
 * Computes terrain height clamped safely below nearby drivable road ribbons so
 * steep hillside vertices never bulge through asphalt or bury canyon roads.
 */
export function conformedTerrainHeight(
  world: WorldQuery,
  x: number,
  z: number,
  cellSize: number,
  k: number
): number {
  if (world.roadIndex.getPierAt(x, z)) {
    return -2.2;
  }
  const near = world.roadIndex.findClosestRoad(x, z);
  let y = terrainSurfaceHeight(world, x, z);
  if (near && near.dist < near.halfWidth + 1.5 + k * cellSize) {
    y = Math.min(y, near.roadY - 0.08);
  }
  return y;
}

function buildTerrainTier(
  bounds: WorldBounds,
  segX: number,
  segZ: number,
  roadClampK: number,
  textureUrl: string,
  world: WorldQuery,
  holeBounds: WorldBounds | null,
  depressOffset: number,
  addSkirt: boolean,
  textures: ProceduralTextureSet,
  maxAnisotropy: number,
  loader: THREE.TextureLoader,
  timeUniforms: { value: number }[]
): THREE.Mesh {
  const cols = segX + 1;
  const rows = segZ + 1;
  const numVerts = cols * rows;

  const positions = new Float32Array(numVerts * 3);
  const uvs = new Float32Array(numVerts * 2);
  const insideFlags = new Uint8Array(numVerts);

  const cellSizeX = bounds.width / segX;
  const cellSizeZ = bounds.depth / segZ;
  const cellSize = Math.max(cellSizeX, cellSizeZ);
  const holeMargin = cellSize * 1.1;

  for (let iz = 0; iz < rows; iz++) {
    const vz = iz / segZ;
    const z = bounds.zMin + vz * bounds.depth;
    for (let ix = 0; ix < cols; ix++) {
      const ux = ix / segX;
      const x = bounds.xMin + ux * bounds.width;
      const idx = iz * cols + ix;

      let y = -2.2;
      if (!world.roadIndex.getPierAt(x, z)) {
        const rawElev = world.elevation.sampleRawElevation(x, z);
        const near = world.roadIndex.findClosestRoad(x, z);
        let onRoad = false;
        y = rawElev;
        if (near) {
          const flatR = near.halfWidth + 0.6;
          const blendR = near.halfWidth + 8.5;
          if (near.dist <= flatR) {
            y = near.roadY;
            onRoad = true;
          } else if (near.dist < blendR) {
            const t = (near.dist - flatR) / (blendR - flatR);
            const st = t * t * (3 - 2 * t);
            y = near.roadY + (rawElev - near.roadY) * st;
          }
        }
        if (!onRoad && y < 1.2) {
          y = -0.8 - (1.2 - y) * 0.9;
        }
        if (near && near.dist < near.halfWidth + 1.5 + roadClampK * cellSize) {
          y = Math.min(y, near.roadY - 0.08);
        }
      }
      const insideHole = isStrictlyInside(x, z, holeBounds, holeMargin);
      if (insideHole) {
        insideFlags[idx] = 1;
        y -= depressOffset;
      }

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = ux;
      uvs[idx * 2 + 1] = 1 - vz;
    }
  }

  if (addSkirt) {
    for (let ix = 0; ix < cols; ix++) {
      positions[ix * 3 + 1] -= 0.4;
      positions[((rows - 1) * cols + ix) * 3 + 1] -= 0.4;
    }
    for (let iz = 0; iz < rows; iz++) {
      positions[iz * cols * 3 + 1] -= 0.4;
      positions[(iz * cols + (cols - 1)) * 3 + 1] -= 0.4;
    }
  }

  const indices: number[] = [];
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;

      if (!(insideFlags[a] && insideFlags[b] && insideFlags[c])) {
        indices.push(a, c, b);
      }
      if (!(insideFlags[b] && insideFlags[c] && insideFlags[d])) {
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const satTex = loader.load(textureUrl);
  satTex.colorSpace = THREE.SRGBColorSpace;
  satTex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  satTex.wrapS = THREE.ClampToEdgeWrapping;
  satTex.wrapT = THREE.ClampToEdgeWrapping;

  const tileRepeatX = Math.max(1, bounds.width / 18);
  const tileRepeatZ = Math.max(1, bounds.depth / 18);
  const tierRockNormal = textures.cliffNormal.clone();
  tierRockNormal.needsUpdate = true;
  tierRockNormal.repeat.set(tileRepeatX, tileRepeatZ);

  const uTime = { value: 0 };
  timeUniforms.push(uTime);

  const mat = new THREE.MeshStandardMaterial({
    map: satTex,
    normalMap: tierRockNormal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });

  // HD triplanar close-range splat shader: de-shadowed Esri imagery, sandstone cliff strata,
  // coastal scrub/grass/soil classification, golden sand, wet shoreline & foam swash
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSandDetail = { value: textures.sandDetail };
    shader.uniforms.uGrassRockDetail = { value: textures.grassRockDetail };
    shader.uniforms.uTime = uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 tWp = modelMatrix * vec4(transformed, 1.0);
         vTerrainWorldPos = tWp.xyz;
         vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uSandDetail;
         uniform sampler2D uGrassRockDetail;
         uniform float uTime;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec3 wp = vTerrainWorldPos;
         vec2 wpXZ = wp.xz;
         float hY = wp.y;
         vec3 wn = normalize(vTerrainWorldNorm);
         float slope = 1.0 - clamp(wn.y, 0.0, 1.0);

         // De-shadow baked dark satellite hillsides (evaluated in approx sRGB space)
         vec3 satSrgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
         float lum = dot(satSrgb, vec3(0.299, 0.587, 0.114));
         float shadowMask = (1.0 - smoothstep(0.03, 0.34, lum)) * 0.82;
         float targetLum = mix(lum, 0.38, shadowMask);
         float lumScale = min(targetLum / max(lum, 0.045), 3.6);
         satSrgb = mix(satSrgb * lumScale, vec3(0.38, 0.34, 0.28), shadowMask * 0.42);
         diffuseColor.rgb = pow(max(satSrgb, vec3(0.0)), vec3(2.2));

         // Triplanar detail sampling eliminates vertical stretching on steep slopes
         vec3 triW = pow(abs(wn), vec3(4.0));
         triW /= max(triW.x + triW.y + triW.z, 1e-4);
         float dNearX = texture2D(uGrassRockDetail, wp.yz * 0.14).r;
         float dNearY = texture2D(uGrassRockDetail, wp.xz * 0.14).r;
         float dNearZ = texture2D(uGrassRockDetail, wp.xy * 0.14).r;
         float dNear = dNearX * triW.x + dNearY * triW.y + dNearZ * triW.z;

         float dMidX = texture2D(uGrassRockDetail, wp.yz * 0.032).r;
         float dMidY = texture2D(uGrassRockDetail, wp.xz * 0.032).r;
         float dMidZ = texture2D(uGrassRockDetail, wp.xy * 0.032).r;
         float dMid = dMidX * triW.x + dMidY * triW.y + dMidZ * triW.z;
         float detailMix = mix(dMid, dNear, 0.62);
         float dContrast = clamp((detailMix - 0.5) * 3.4 + 0.5, 0.0, 1.0);

         // Golden Avalon beach sand near sea level on flat slopes
         float sandMask = (1.0 - smoothstep(1.3, 2.75, hY)) * (1.0 - smoothstep(0.10, 0.24, slope));

         // Near-camera coastal scrub / dry grass / soil classification from satellite ExG
         float camDist = length(cameraPosition - wp);
         float nearT = (1.0 - smoothstep(70.0, 290.0, camDist)) * (1.0 - sandMask);
         float exg = 2.0 * satSrgb.g - satSrgb.r - satSrgb.b;
         vec3 scrubCol = vec3(0.073, 0.098, 0.034);    // linear of sRGB (0.30, 0.35, 0.20)
         vec3 dryGrassCol = vec3(0.262, 0.214, 0.095); // linear of sRGB (0.55, 0.50, 0.34)
         vec3 soilCol = vec3(0.165, 0.132, 0.074);     // linear of sRGB (0.44, 0.40, 0.30)
         float vegW = smoothstep(-0.01, 0.08, exg);
         vec3 bioCol = mix(mix(soilCol, dryGrassCol, smoothstep(0.28, 0.48, lum)), scrubCol, vegW);
         bioCol *= mix(0.68, 1.32, dContrast);
         diffuseColor.rgb = mix(diffuseColor.rgb, bioCol, nearT * 0.48);

         // Multi-scale micro-detail breaks up aerial satellite blur up close
         diffuseColor.rgb *= mix(0.74, 1.28, dContrast);

         // Steep coastal cliffs & canyon walls blend warm layered sandstone strata (triplanar)
         float cliffMask = smoothstep(0.09, 0.32, slope);
         float strataBand = 0.72 + 0.28 * sin(hY * 1.15 + dMid * 6.5);
         vec3 strataBase = vec3(0.295, 0.220, 0.138); // linear of sRGB (0.58, 0.51, 0.41)
         vec3 strataCol = strataBase * strataBand * mix(0.62, 1.34, dContrast);
         diffuseColor.rgb = mix(diffuseColor.rgb, strataCol, cliffMask * 0.72);

         // Blend beach sand
         vec3 sandCol = texture2D(uSandDetail, wpXZ * 0.18).rgb * vec3(1.02, 0.99, 0.94);
         diffuseColor.rgb = mix(diffuseColor.rgb, sandCol, sandMask * 0.72);

         // Darken wet sand along the shoreline
         float wetMask = (1.0 - smoothstep(0.12, 0.85, hY)) * (1.0 - smoothstep(0.18, 0.35, slope));
         diffuseColor.rgb *= mix(1.0, 0.64, wetMask);

         // Subtle white foaming wave swash line oscillating on the wet beach
         float swashWave = sin(uTime * 1.45 + wpXZ.x * 0.08 + wpXZ.y * 0.06) * 0.06;
         float foamBand = (1.0 - smoothstep(0.02, 0.16, abs(hY - (0.14 + swashWave)))) * (1.0 - smoothstep(0.12, 0.28, slope));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.98, 1.0), foamBand * 0.68);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float wetSpec = (1.0 - smoothstep(0.10, 0.82, vTerrainWorldPos.y)) * (1.0 - smoothstep(0.18, 0.35, 1.0 - clamp(vTerrainWorldNorm.y, 0.0, 1.0)));
         roughnessFactor = mix(1.0, 0.18, wetSpec * 0.88);`
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

export function buildTerrainGroup(
  world: WorldQuery,
  textures: ProceduralTextureSet,
  maxAnisotropy: number
): TerrainResult {
  const group = new THREE.Group();
  group.name = 'CatalinaTerrain';
  const loader = new THREE.TextureLoader();
  const timeUniforms: { value: number }[] = [];

  const im = world.manifest.imagery;
  const islandBounds = tileBoundsToWorld(im.island.zoom, im.island.txMin, im.island.txMax, im.island.tyMin, im.island.tyMax);
  const avalonBounds = tileBoundsToWorld(im.avalon.zoom, im.avalon.txMin, im.avalon.txMax, im.avalon.tyMin, im.avalon.tyMax);
  const coreBounds = tileBoundsToWorld(
    im.avalonCore.zoom,
    im.avalonCore.txMin,
    im.avalonCore.txMax,
    im.avalonCore.tyMin,
    im.avalonCore.tyMax
  );

  const coreMesh = buildTerrainTier(
    coreBounds,
    480,
    480,
    1.5,
    `${import.meta.env.BASE_URL}data/${im.avalonCore.file}`,
    world,
    null,
    0,
    true,
    textures,
    maxAnisotropy,
    loader,
    timeUniforms
  );
  coreMesh.name = 'TerrainCoreZ18';

  const avalonMesh = buildTerrainTier(
    avalonBounds,
    480,
    480,
    1.5,
    `${import.meta.env.BASE_URL}data/${im.avalon.file}`,
    world,
    coreBounds,
    6,
    true,
    textures,
    maxAnisotropy,
    loader,
    timeUniforms
  );
  avalonMesh.name = 'TerrainAvalonZ16';

  const islandMesh = buildTerrainTier(
    islandBounds,
    576,
    384,
    0.75,
    `${import.meta.env.BASE_URL}data/${im.island.file}`,
    world,
    avalonBounds,
    10,
    false,
    textures,
    maxAnisotropy,
    loader,
    timeUniforms
  );
  islandMesh.name = 'TerrainIslandZ13';

  group.add(islandMesh, avalonMesh, coreMesh);

  return {
    group,
    update(elapsedTime: number) {
      for (const u of timeUniforms) {
        u.value = elapsedTime;
      }
    },
  };
}
