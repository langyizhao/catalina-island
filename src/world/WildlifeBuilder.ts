import * as THREE from 'three';
import { latLonToWorld } from '../geo/projection.ts';
import { conformedTerrainHeight, terrainSurfaceHeight } from './TerrainBuilder.ts';
import type { WorldQuery } from './WorldQuery.ts';

export interface WildlifeCounts {
  bison: number;
  seagullsBeach: number;
  pelicansBeach: number;
  seagullsSea: number;
  pelicansSea: number;
  seagullsFlying: number;
  pelicansFlying: number;
}

export interface WildlifeSamplePoint {
  x: number;
  y: number;
  z: number;
}

export interface WildlifeResult {
  group: THREE.Group;
  counts: WildlifeCounts;
  samplePositions: {
    bison: WildlifeSamplePoint[];
    beachBirds: WildlifeSamplePoint[];
    seaBirds: WildlifeSamplePoint[];
    flyingBirds: WildlifeSamplePoint[];
  };
  update: (elapsedTime: number, dt: number, playerX?: number, playerZ?: number) => void;
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: number;
  anim?: number | ((x: number, y: number, z: number) => number);
}

interface BisonAgent {
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  heading: number;
  targetHeading: number;
  scale: number;
  wanderSpeed: number; // 0 = stationary grazer
  turnTimer: number;
  pitch: number;
  roll: number;
}

interface BeachBirdAgent {
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  phase: number;
  onPier: boolean;
}

interface SeaBirdAgent {
  x: number;
  z: number;
  heading: number;
  scale: number;
  phase: number;
  driftSpeed: number;
  turnRate: number;
}

interface FlyingBirdAgent {
  centerX: number;
  centerZ: number;
  radius: number;
  altitude: number;
  angle: number;
  angularSpeed: number;
  bobAmp: number;
  bobFreq: number;
  phase: number;
  scale: number;
  isSquadron: boolean;
  offsetAlong: number;
  offsetAcross: number;
  offsetAlt: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Matches the dominant WNW swell wave frequencies in `OceanAndSky.ts` so sea birds
 * float and tilt cleanly on the rendered ocean surface.
 */
function sampleOceanWaveY(x: number, z: number, elapsed: number): number {
  const w1 = Math.sin((x * 0.94 + z * 0.34) * 0.105 - elapsed * 1.15) * 0.085;
  const w2 = Math.cos((x * 0.35 + z * 0.94) * 0.165 - elapsed * 0.92) * 0.055;
  const w3 = Math.sin((x * 0.75 - z * 0.66) * 0.25 + elapsed * 0.78) * 0.032;
  return w1 + w2 + w3;
}

function transformGeo(
  geo: THREE.BufferGeometry,
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(tx, ty, tz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(sx, sy, sz)
  );
  geo.applyMatrix4(m);
  return geo;
}

function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const anims: number[] = [];
  const col = new THREE.Color();

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    g.computeVertexNormals();
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const normAttr = g.attributes.normal as THREE.BufferAttribute;
    col.setHex(part.color); // converts sRGB hex -> linear in Three r172

    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      positions.push(px, py, pz);
      normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      colors.push(col.r, col.g, col.b);
      const a = typeof part.anim === 'function' ? part.anim(px, py, pz) : (part.anim ?? 0);
      anims.push(a);
    }
    if (g !== part.geo) g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  out.setAttribute('aAnim', new THREE.Float32BufferAttribute(anims, 1));
  return out;
}

/**
 * American Bison (~3.1m long, ~1.82m shoulder hump, hooves at y = 0, facing local -Z).
 */
function buildBisonGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    // Leaner russet-brown hindquarters
    {
      geo: transformGeo(new THREE.SphereGeometry(0.62, 10, 8), 0, 1.06, 0.56, 0, 0, 0, 0.88, 0.94, 1.25),
      color: 0x593c26,
    },
    // Massive dark chocolate shaggy forequarters & chest
    {
      geo: transformGeo(new THREE.SphereGeometry(0.76, 10, 8), 0, 1.18, -0.34, 0, 0, 0, 0.92, 1.06, 1.18),
      color: 0x362114,
    },
    // Prominent high shoulder hump
    {
      geo: transformGeo(new THREE.SphereGeometry(0.6, 10, 8), 0, 1.54, -0.45, 0.25, 0, 0, 0.82, 0.88, 1.16),
      color: 0x2b1a0f,
    },
    // Thick woolly neck cape
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.42, 0.56, 0.72, 8), 0, 1.14, -1.02, Math.PI * 0.44, 0, 0),
      color: 0x24150c,
      anim: 0.4,
    },
    // Lowered woolly head (grazing bob)
    {
      geo: transformGeo(new THREE.SphereGeometry(0.38, 8, 7), 0, 1.02, -1.36, 0.32, 0, 0, 0.96, 1.02, 1.12),
      color: 0x26160c,
      anim: 1.0,
    },
    // Muzzle / snout
    {
      geo: transformGeo(new THREE.BoxGeometry(0.32, 0.24, 0.28), 0, 0.84, -1.62, 0.45, 0, 0),
      color: 0x1b120c,
      anim: 1.0,
    },
    // Shaggy chin beard
    {
      geo: transformGeo(new THREE.ConeGeometry(0.2, 0.48, 6), 0, 0.62, -1.32, Math.PI, 0, 0),
      color: 0x1c1109,
      anim: 1.0,
    },
    // Curved ivory horns
    {
      geo: transformGeo(new THREE.ConeGeometry(0.055, 0.34, 6), -0.34, 1.28, -1.34, -0.3, 0, 0.62),
      color: 0xd8ceb8,
      anim: 1.0,
    },
    {
      geo: transformGeo(new THREE.ConeGeometry(0.055, 0.34, 6), 0.34, 1.28, -1.34, -0.3, 0, -0.62),
      color: 0xd8ceb8,
      anim: 1.0,
    },
    // Tufted tail
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.04, 0.06, 0.62, 5), 0, 0.82, 1.32, 0.28, 0, 0),
      color: 0x26160d,
    },
  ];

  // 4 sturdy legs + dark hooves anchored at y = 0
  const legSpecs = [
    [-0.34, -0.58, 0.17, 0x2e1c11], // front left (shaggy upper)
    [0.34, -0.58, 0.17, 0x2e1c11],  // front right
    [-0.3, 0.68, 0.14, 0x4d3320],   // rear left
    [0.3, 0.68, 0.14, 0x4d3320],    // rear right
  ];
  for (const [lx, lz, topR, legColor] of legSpecs) {
    parts.push({
      geo: transformGeo(new THREE.CylinderGeometry(topR, 0.085, 0.78, 6), lx, 0.49, lz),
      color: legColor,
    });
    parts.push({
      geo: transformGeo(new THREE.CylinderGeometry(0.095, 0.105, 0.14, 6), lx, 0.07, lz),
      color: 0x1b1410,
    });
  }

  return mergeColoredParts(parts);
}

/**
 * Western Seagull perched/floating (~0.56m body, feet at y = 0, facing local -Z).
 */
function buildPerchedSeagullGeometry(): THREE.BufferGeometry {
  return mergeColoredParts([
    // Crisp white torso
    {
      geo: transformGeo(new THREE.SphereGeometry(0.14, 8, 6), 0, 0.24, 0.0, -0.1, 0, 0, 0.9, 0.82, 1.85),
      color: 0xf5f7fa,
    },
    // Folded slate-grey mantle/wings
    {
      geo: transformGeo(new THREE.SphereGeometry(0.125, 8, 6), 0, 0.28, 0.04, -0.16, 0, 0, 1.05, 0.68, 1.75),
      color: 0x758393,
    },
    // Black primary wing tips overlapping tail
    {
      geo: transformGeo(new THREE.BoxGeometry(0.11, 0.04, 0.2), 0, 0.23, 0.29, -0.1, 0, 0),
      color: 0x1e242b,
    },
    // Fanned white tail
    {
      geo: transformGeo(new THREE.BoxGeometry(0.15, 0.025, 0.16), 0, 0.21, 0.28, -0.05, 0, 0),
      color: 0xf5f7fa,
    },
    // White head & neck (animated head-bob)
    {
      geo: transformGeo(new THREE.SphereGeometry(0.088, 7, 6), 0, 0.39, -0.2, 0, 0, 0, 0.95, 1.05, 1.05),
      color: 0xf5f7fa,
      anim: 1.0,
    },
    // Hooked yellow bill
    {
      geo: transformGeo(new THREE.ConeGeometry(0.026, 0.11, 5), 0, 0.38, -0.32, -Math.PI * 0.5, 0, 0),
      color: 0xf4b728,
      anim: 1.0,
    },
    // Yellow legs planted at y = 0 (submerged cleanly when floating in sea)
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.17, 5), -0.05, 0.085, 0.02),
      color: 0xe5a528,
    },
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.17, 5), 0.05, 0.085, 0.02),
      color: 0xe5a528,
    },
  ]);
}

/**
 * Western Seagull in flight (~1.38m wingspan, facing local -Z, aAnim = abs(x) for flapping).
 */
function buildFlyingSeagullGeometry(): THREE.BufferGeometry {
  const wingAnim = (x: number) => Math.abs(x);
  return mergeColoredParts([
    // White body
    {
      geo: transformGeo(new THREE.SphereGeometry(0.11, 7, 5), 0, 0, 0, 0, 0, 0, 0.9, 0.72, 2.2),
      color: 0xf5f7fa,
      anim: 0,
    },
    // White head + tail
    {
      geo: transformGeo(new THREE.SphereGeometry(0.07, 6, 5), 0, 0.03, -0.26),
      color: 0xf5f7fa,
      anim: 0,
    },
    {
      geo: transformGeo(new THREE.ConeGeometry(0.022, 0.09, 5), 0, 0.02, -0.35, -Math.PI * 0.5, 0, 0),
      color: 0xf4b728,
      anim: 0,
    },
    {
      geo: transformGeo(new THREE.BoxGeometry(0.18, 0.02, 0.18), 0, 0.0, 0.28),
      color: 0xf5f7fa,
      anim: 0,
    },
    // Inner slate-grey wings
    {
      geo: transformGeo(new THREE.BoxGeometry(0.42, 0.024, 0.22), -0.22, 0.04, -0.02, 0, 0.08, 0.18),
      color: 0x7a8898,
      anim: wingAnim,
    },
    {
      geo: transformGeo(new THREE.BoxGeometry(0.42, 0.024, 0.22), 0.22, 0.04, -0.02, 0, -0.08, -0.18),
      color: 0x7a8898,
      anim: wingAnim,
    },
    // Outer black-tipped gull primaries
    {
      geo: transformGeo(new THREE.BoxGeometry(0.32, 0.018, 0.14), -0.54, 0.04, 0.04, 0, -0.22, -0.22),
      color: 0x1e242b,
      anim: wingAnim,
    },
    {
      geo: transformGeo(new THREE.BoxGeometry(0.32, 0.018, 0.14), 0.54, 0.04, 0.04, 0, 0.22, 0.22),
      color: 0x1e242b,
      anim: wingAnim,
    },
  ]);
}

/**
 * California Brown Pelican perched/floating (~1.12m body, legs at y = 0, facing local -Z).
 */
function buildPerchedPelicanGeometry(): THREE.BufferGeometry {
  return mergeColoredParts([
    // Stout dark grey-brown torso
    {
      geo: transformGeo(new THREE.SphereGeometry(0.24, 9, 7), 0, 0.42, 0.04, -0.22, 0, 0, 0.92, 0.88, 1.85),
      color: 0x473f38,
    },
    // Silvery-ash folded wings
    {
      geo: transformGeo(new THREE.SphereGeometry(0.21, 8, 6), 0, 0.47, 0.1, -0.25, 0, 0, 1.12, 0.72, 1.72),
      color: 0x747a80,
    },
    // Dark wing tips & tail
    {
      geo: transformGeo(new THREE.BoxGeometry(0.2, 0.07, 0.28), 0, 0.34, 0.48, -0.2, 0, 0),
      color: 0x292624,
    },
    // S-curved dark hindneck
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.068, 0.095, 0.34, 7), 0, 0.68, -0.26, -0.22, 0, 0),
      color: 0x3b2c22,
      anim: 0.6,
    },
    // Cream head & pale-yellow breeding crown
    {
      geo: transformGeo(new THREE.SphereGeometry(0.11, 8, 6), 0, 0.86, -0.32, 0, 0, 0, 0.92, 0.96, 1.12),
      color: 0xebe3cc,
      anim: 1.0,
    },
    {
      geo: transformGeo(new THREE.SphereGeometry(0.085, 7, 5), 0, 0.92, -0.33, 0, 0, 0, 0.95, 0.55, 1.0),
      color: 0xd8c278,
      anim: 1.0,
    },
    // Long 0.38m flat pelican bill
    {
      geo: transformGeo(new THREE.BoxGeometry(0.07, 0.045, 0.38), 0, 0.82, -0.58, 0.16, 0, 0),
      color: 0x8e745c,
      anim: 1.0,
    },
    // Deep gular throat pouch
    {
      geo: transformGeo(new THREE.SphereGeometry(0.06, 6, 5), 0, 0.77, -0.54, 0.18, 0, 0, 0.65, 1.05, 2.5),
      color: 0x4c3a30,
      anim: 1.0,
    },
    // Dark sturdy legs planted at y = 0
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 5), -0.09, 0.12, 0.04),
      color: 0x2f2d2b,
    },
    {
      geo: transformGeo(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 5), 0.09, 0.12, 0.04),
      color: 0x2f2d2b,
    },
  ]);
}

/**
 * California Brown Pelican in flight (~2.15m wingspan, facing local -Z, aAnim = abs(x)).
 */
function buildFlyingPelicanGeometry(): THREE.BufferGeometry {
  const wingAnim = (x: number) => Math.abs(x);
  return mergeColoredParts([
    // Dark brown streamlined body
    {
      geo: transformGeo(new THREE.SphereGeometry(0.18, 8, 6), 0, 0, 0, 0, 0, 0, 0.92, 0.75, 2.2),
      color: 0x473f38,
      anim: 0,
    },
    // Tucked S-neck & cream head
    {
      geo: transformGeo(new THREE.SphereGeometry(0.1, 7, 5), 0, 0.06, -0.34),
      color: 0xebe3cc,
      anim: 0,
    },
    // Long projecting bill + throat pouch
    {
      geo: transformGeo(new THREE.BoxGeometry(0.065, 0.04, 0.42), 0, 0.04, -0.58),
      color: 0x8e745c,
      anim: 0,
    },
    {
      geo: transformGeo(new THREE.SphereGeometry(0.05, 6, 4), 0, 0.0, -0.52, 0, 0, 0, 0.6, 0.9, 2.8),
      color: 0x4c3a30,
      anim: 0,
    },
    // Dark fanned tail
    {
      geo: transformGeo(new THREE.BoxGeometry(0.24, 0.025, 0.26), 0, 0, 0.44),
      color: 0x292624,
      anim: 0,
    },
    // Broad silvery-brown inner wings
    {
      geo: transformGeo(new THREE.BoxGeometry(0.64, 0.035, 0.34), -0.36, 0.04, -0.02, 0, 0.05, 0.1),
      color: 0x747a80,
      anim: wingAnim,
    },
    {
      geo: transformGeo(new THREE.BoxGeometry(0.64, 0.035, 0.34), 0.36, 0.04, -0.02, 0, -0.05, -0.1),
      color: 0x747a80,
      anim: wingAnim,
    },
    // Broad dark outer flight feathers
    {
      geo: transformGeo(new THREE.BoxGeometry(0.46, 0.026, 0.24), -0.86, 0.02, 0.06, 0, -0.16, -0.12),
      color: 0x292624,
      anim: wingAnim,
    },
    {
      geo: transformGeo(new THREE.BoxGeometry(0.46, 0.026, 0.24), 0.86, 0.02, 0.06, 0, 0.16, 0.12),
      color: 0x292624,
      anim: wingAnim,
    },
  ]);
}

function attachGrazingShader(mat: THREE.MeshStandardMaterial, uTime: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aAnim;
         uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         if (aAnim > 0.01) {
           #ifdef USE_INSTANCING
             float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.53;
           #else
             float ph = 0.0;
           #endif
           float graze = sin(uTime * 1.15 + ph) * 0.5 + 0.5;
           transformed.y -= aAnim * graze * 0.22;
           transformed.z -= aAnim * graze * 0.05;
         }`
      );
  };
}

function attachHeadBobShader(mat: THREE.MeshStandardMaterial, uTime: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aAnim;
         uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         if (aAnim > 0.01) {
           #ifdef USE_INSTANCING
             float ph = instanceMatrix[3][0] * 0.91 + instanceMatrix[3][2] * 0.67;
           #else
             float ph = 0.0;
           #endif
           float bob = sin(uTime * 2.4 + ph) * 0.025;
           transformed.y += aAnim * bob;
         }`
      );
  };
}

function attachWingFlapShader(
  mat: THREE.MeshStandardMaterial,
  uTime: { value: number },
  flapFreq: number,
  flapAmp: number,
  envFreq: number
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aAnim;
         uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         if (aAnim > 0.01) {
           #ifdef USE_INSTANCING
             float ph = instanceMatrix[3][0] * 0.23 + instanceMatrix[3][2] * 0.19;
           #else
             float ph = 0.0;
           #endif
           float env = smoothstep(-0.2, 0.5, sin(uTime * ${envFreq.toFixed(2)} + ph));
           float flap = sin(uTime * ${flapFreq.toFixed(2)} + ph * 3.1) * ${flapAmp.toFixed(2)} * env;
           transformed.y += aAnim * flap;
         }`
      );
  };
}

/**
 * Populates Catalina Island with wild American Bison herds (interior hills & meadows)
 * plus Western Seagulls and California Brown Pelicans on beaches, piers, sea, and air.
 * Uses only 5 InstancedMeshes and is fully headless-Node compatible.
 */
export function buildWildlife(world: WorldQuery): WildlifeResult {
  const group = new THREE.Group();
  group.name = 'CatalinaWildlife';

  const rand = mulberry32(19242026);
  const uTime = { value: 0 };

  // Airport Runway 04/22 exclusion box
  const avxCenter = latLonToWorld(33.4053, -118.4161);
  const avxAz = (55 * Math.PI) / 180;
  const avxUx = Math.sin(avxAz);
  const avxUz = -Math.cos(avxAz);
  const avxRx = -avxUz;
  const avxRz = avxUx;

  const isOnRunway = (x: number, z: number): boolean => {
    const dx = x - avxCenter.x;
    const dz = z - avxCenter.z;
    const along = dx * avxUx + dz * avxUz;
    const across = dx * avxRx + dz * avxRz;
    return Math.abs(along) < 485 && Math.abs(across) < 26;
  };

  const isValidBisonGround = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) <= 580) return false;
    if (isOnRunway(x, z)) return false;
    if (world.roadIndex.getPierAt(x, z)) return false;
    if (world.isWater(x, z)) return false;
    const gy = world.getGroundHeight(x, z);
    if (gy <= 22) return false;
    const nearRoad = world.roadIndex.findClosestRoad(x, z);
    if (nearRoad && nearRoad.dist <= nearRoad.halfWidth + 3.0) return false;
    if (world.resolveBuildingCollision(x, z, 3.2).hit) return false;
    if (world.getSurfaceNormal(x, z).y < 0.76) return false;
    return true;
  };

  // --- 1. Wild American Bison Herds (~140–160) ---
  const bisonAgents: BisonAgent[] = [];
  const trySpawnHerd = (cx: number, cz: number, minSize: number, maxSize: number): number => {
    if (bisonAgents.length >= 160) return 0;
    const count = minSize + Math.floor(rand() * (maxSize - minSize + 1));
    let placed = 0;
    for (let i = 0; i < count * 8 && placed < count && bisonAgents.length < 160; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = placed === 0 ? rand() * 5 : 4 + rand() * 24;
      const x = cx + Math.cos(ang) * dist;
      const z = cz + Math.sin(ang) * dist;
      if (!isValidBisonGround(x, z)) continue;

      let tooClose = false;
      for (let j = 0; j < bisonAgents.length; j++) {
        const b = bisonAgents[j];
        const dx = b.x - x;
        const dz = b.z - z;
        if (dx * dx + dz * dz < 11.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const isCalf = placed >= 2 && rand() < 0.24;
      const heading = rand() * Math.PI * 2;
      const gy = world.getGroundHeight(x, z);
      bisonAgents.push({
        x,
        y: gy,
        z,
        homeX: cx,
        homeZ: cz,
        heading,
        targetHeading: heading,
        scale: isCalf ? 0.64 : 0.92 + rand() * 0.16,
        wanderSpeed: rand() < 0.35 ? 0.9 + rand() * 0.5 : 0,
        turnTimer: 3 + rand() * 9,
        pitch: 0,
        roll: 0,
      });
      placed++;
    }
    return placed;
  };

  // Seed herds near scenic backcountry roads (Wrigley Canyon, Airport, Stage Rd, Middle Ranch, Divide, Two Harbors)
  const wildRoads = world.roads.filter((r) =>
    /stage|airport|divide|middle ranch|renton|cape|el rancho|avalon canyon/i.test(r.name)
  );
  let roadHerdsPlaced = 0;
  for (let attempt = 0; attempt < 180 && roadHerdsPlaced < 14 && wildRoads.length > 0; attempt++) {
    const road = wildRoads[Math.floor(rand() * wildRoads.length)];
    if (road.points.length < 2) continue;
    const pt = road.points[Math.floor(rand() * road.points.length)];
    const offAng = rand() * Math.PI * 2;
    const offDist = 18 + rand() * 75;
    if (trySpawnHerd(pt.x + Math.cos(offAng) * offDist, pt.z + Math.sin(offAng) * offDist, 4, 8) >= 3) {
      roadHerdsPlaced++;
    }
  }

  // Dedicated iconic spots: near Airport meadows, upper Avalon Canyon / Wrigley hills, Two Harbors ridges
  const scenicCenters = [
    latLonToWorld(33.402, -118.419),
    latLonToWorld(33.407, -118.412),
    latLonToWorld(33.326, -118.348),
    latLonToWorld(33.438, -118.504),
  ];
  for (const sc of scenicCenters) {
    for (let t = 0; t < 20; t++) {
      const ox = sc.x + (rand() - 0.5) * 420;
      const oz = sc.z + (rand() - 0.5) * 420;
      if (trySpawnHerd(ox, oz, 5, 9) >= 3) break;
    }
  }

  // Random wild interior valley & ridge herds across Catalina
  let interiorHerds = 0;
  for (let attempt = 0; attempt < 400 && interiorHerds < 10 && bisonAgents.length < 150; attempt++) {
    const x = -15500 + rand() * 18700;
    const z = -11000 + rand() * 14000;
    if (trySpawnHerd(x, z, 4, 8) >= 3) {
      interiorHerds++;
    }
  }

  // --- 2. Beach & Pier Seagulls (~90) and Brown Pelicans (~45) ---
  const beachGulls: BeachBirdAgent[] = [];
  const beachPelicans: BeachBirdAgent[] = [];

  const isNearWater = (x: number, z: number): boolean => {
    for (const r of [10, 20, 32, 44]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (terrainSurfaceHeight(world, x + Math.cos(a) * r, z + Math.sin(a) * r) < -0.25) {
          return true;
        }
      }
    }
    return false;
  };

  const coastalAnchors = [
    { ...latLonToWorld(33.3435, -118.3258), rad: 260 }, // Crescent Ave Beach
    { ...latLonToWorld(33.3485, -118.3264), rad: 200 }, // Casino Point
    { ...latLonToWorld(33.3504, -118.3282), rad: 240 }, // Descanso Beach
    { ...latLonToWorld(33.3422, -118.3198), rad: 260 }, // Lovers Cove
    { ...latLonToWorld(33.3372, -118.3122), rad: 320 }, // Pebbly Beach
    { ...latLonToWorld(33.4416, -118.4978), rad: 440 }, // Two Harbors Isthmus
  ];

  const isValidBeachSpot = (x: number, z: number): number | null => {
    if (world.isWater(x, z)) return null;
    if (world.roadIndex.getPierAt(x, z)) return null;
    const beachY = conformedTerrainHeight(world, x, z, 3.5, 1.5);
    if (beachY < 0.35 || beachY > 4.2) return null;
    const nearRoad = world.roadIndex.findClosestRoad(x, z);
    if (nearRoad && nearRoad.dist <= nearRoad.halfWidth + 1.4) return null;
    if (world.resolveBuildingCollision(x, z, 1.2).hit) return null;
    if (!isNearWater(x, z)) return null;
    return beachY;
  };

  const tryPlaceBeachBird = (
    target: BeachBirdAgent[],
    maxCount: number,
    x: number,
    z: number,
    isPelican: boolean
  ): boolean => {
    if (target.length >= maxCount) return false;
    const y = isValidBeachSpot(x, z);
    if (y === null) return false;
    target.push({
      x,
      y,
      z,
      heading: rand() * Math.PI * 2,
      scale: isPelican ? 1.15 + rand() * 0.22 : 1.12 + rand() * 0.24,
      phase: rand() * Math.PI * 2,
      onPier: false,
    });
    return true;
  };

  // Seed along pier outer edges first so Green Pleasure Pier & docks look alive
  for (const pier of world.piers) {
    if (pier.kind === 'breakwater' || pier.points.length < 2) continue;
    for (let i = 1; i < pier.points.length; i++) {
      const a = pier.points[i - 1];
      const b = pier.points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 3.0) continue;
      const nx = -dz / len;
      const nz = dx / len;
      if (beachGulls.length < 22 && rand() < 0.55) {
        const side = rand() < 0.5 ? -1 : 1;
        const px = (a.x + b.x) * 0.5 + nx * side * Math.max(0.8, pier.halfWidth - 0.45);
        const pz = (a.z + b.z) * 0.5 + nz * side * Math.max(0.8, pier.halfWidth - 0.45);
        beachGulls.push({
          x: px,
          y: pier.deckY + 0.08,
          z: pz,
          heading: Math.atan2(nx * side, -nz * side) + (rand() - 0.5) * 0.6,
          scale: 0.95 + rand() * 0.16,
          phase: rand() * Math.PI * 2,
          onPier: true,
        });
      }
      if (beachPelicans.length < 12 && rand() < 0.35) {
        const side = rand() < 0.5 ? -1 : 1;
        const px = (a.x + b.x) * 0.5 + nx * side * Math.max(0.8, pier.halfWidth - 0.5);
        const pz = (a.z + b.z) * 0.5 + nz * side * Math.max(0.8, pier.halfWidth - 0.5);
        beachPelicans.push({
          x: px,
          y: pier.deckY + 0.08,
          z: pz,
          heading: Math.atan2(nx * side, -nz * side) + (rand() - 0.5) * 0.4,
          scale: 0.95 + rand() * 0.18,
          phase: rand() * Math.PI * 2,
          onPier: true,
        });
      }
    }
  }

  // Coastal anchor beaches
  for (let pass = 0; pass < 2400 && (beachGulls.length < 90 || beachPelicans.length < 45); pass++) {
    const anchor = coastalAnchors[pass % coastalAnchors.length];
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * anchor.rad;
    const x = anchor.x + Math.cos(ang) * dist;
    const z = anchor.z + Math.sin(ang) * dist;
    if (beachGulls.length < 90 && (pass % 3 !== 0 || beachPelicans.length >= 45)) {
      tryPlaceBeachBird(beachGulls, 90, x, z, false);
    } else if (beachPelicans.length < 45) {
      tryPlaceBeachBird(beachPelicans, 45, x, z, true);
    }
  }

  // Broad fallback coastline scan so quotas are always hit
  for (let pass = 0; pass < 4500 && (beachGulls.length < 90 || beachPelicans.length < 45); pass++) {
    const x = -2200 + rand() * 4400;
    const z = -2200 + rand() * 4400;
    if (beachGulls.length < 90) tryPlaceBeachBird(beachGulls, 90, x, z, false);
    if (beachPelicans.length < 45) tryPlaceBeachBird(beachPelicans, 45, x + 2.5, z + 1.5, true);
  }

  // --- 3. Sea-Floating Seagulls (~90) & Rafting Brown Pelicans (~55) ---
  const seaGulls: SeaBirdAgent[] = [];
  const seaPelicans: SeaBirdAgent[] = [];

  const seaAnchors = [
    { ...latLonToWorld(33.346, -118.3235), rad: 340 },   // Avalon Bay
    { ...latLonToWorld(33.3512, -118.3268), rad: 280 },  // Descanso Cove
    { ...latLonToWorld(33.3438, -118.3168), rad: 280 },  // Lovers Cove
    { ...latLonToWorld(33.3385, -118.3085), rad: 320 },  // Pebbly Beach offshore
    { ...latLonToWorld(33.445, -118.4945), rad: 420 },   // Two Harbors Isthmus Cove
  ];

  const isValidSeaPoint = (x: number, z: number): boolean => {
    if (world.roadIndex.getPierAt(x, z)) return false;
    const h = terrainSurfaceHeight(world, x, z);
    return h >= -24 && h <= -0.75;
  };

  // Guarantee visible foreground seabirds floating near Boat spawn & Pebbly Beach shoreline
  const boatHubPos = latLonToWorld(33.34445, -118.32425);
  const pebblyShorePos = latLonToWorld(33.34374, -118.32235);
  for (const spot of [boatHubPos, pebblyShorePos]) {
    for (let i = 0; i < 8; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 12 + rand() * 44;
      const gx = spot.x + Math.cos(ang) * dist;
      const gz = spot.z + Math.sin(ang) * dist;
      if (!isValidSeaPoint(gx, gz)) continue;
      if (i % 3 === 0) {
        seaPelicans.push({
          x: gx,
          z: gz,
          heading: rand() * Math.PI * 2,
          scale: 1.16 + rand() * 0.18,
          phase: rand() * Math.PI * 2,
          driftSpeed: 0.12 + rand() * 0.2,
          turnRate: (rand() - 0.5) * 0.08,
        });
      } else {
        seaGulls.push({
          x: gx,
          z: gz,
          heading: rand() * Math.PI * 2,
          scale: 1.15 + rand() * 0.2,
          phase: rand() * Math.PI * 2,
          driftSpeed: 0.16 + rand() * 0.25,
          turnRate: (rand() - 0.5) * 0.1,
        });
      }
    }
  }

  for (let attempt = 0; attempt < 900 && seaGulls.length < 105; attempt++) {
    const anchor = seaAnchors[attempt % seaAnchors.length];
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * anchor.rad;
    const cx = anchor.x + Math.cos(ang) * dist;
    const cz = anchor.z + Math.sin(ang) * dist;
    const flockSize = 2 + Math.floor(rand() * 4);
    for (let k = 0; k < flockSize && seaGulls.length < 105; k++) {
      const gx = cx + (rand() - 0.5) * 16;
      const gz = cz + (rand() - 0.5) * 16;
      if (!isValidSeaPoint(gx, gz)) continue;
      seaGulls.push({
        x: gx,
        z: gz,
        heading: rand() * Math.PI * 2,
        scale: 1.15 + rand() * 0.24,
        phase: rand() * Math.PI * 2,
        driftSpeed: 0.15 + rand() * 0.3,
        turnRate: (rand() - 0.5) * 0.12,
      });
    }
  }

  for (let attempt = 0; attempt < 800 && seaPelicans.length < 65; attempt++) {
    const anchor = seaAnchors[attempt % seaAnchors.length];
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * anchor.rad;
    const cx = anchor.x + Math.cos(ang) * dist;
    const cz = anchor.z + Math.sin(ang) * dist;
    const raftSize = 2 + Math.floor(rand() * 3);
    for (let k = 0; k < raftSize && seaPelicans.length < 65; k++) {
      const px = cx + (rand() - 0.5) * 18;
      const pz = cz + (rand() - 0.5) * 18;
      if (!isValidSeaPoint(px, pz)) continue;
      seaPelicans.push({
        x: px,
        z: pz,
        heading: rand() * Math.PI * 2,
        scale: 1.18 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
        driftSpeed: 0.12 + rand() * 0.22,
        turnRate: (rand() - 0.5) * 0.08,
      });
    }
  }

  // --- 4. Flying Seagulls (~70) & Wave-Skimming Pelican Squadrons (~36) ---
  const flyingGulls: FlyingBirdAgent[] = [];
  for (let i = 0; i < 70; i++) {
    const anchor = seaAnchors[i % seaAnchors.length];
    const radius = 18 + rand() * 47;
    const dir = rand() < 0.5 ? 1 : -1;
    flyingGulls.push({
      centerX: anchor.x + (rand() - 0.5) * 160,
      centerZ: anchor.z + (rand() - 0.5) * 160,
      radius,
      altitude: 6 + rand() * 20,
      angle: rand() * Math.PI * 2,
      angularSpeed: dir * ((7 + rand() * 4) / radius),
      bobAmp: 0.45 + rand() * 0.8,
      bobFreq: 0.55 + rand() * 0.45,
      phase: rand() * Math.PI * 2,
      scale: 1.15 + rand() * 0.28,
      isSquadron: false,
      offsetAlong: 0,
      offsetAcross: 0,
      offsetAlt: 0,
    });
  }

  const flyingPelicans: FlyingBirdAgent[] = [];
  const squadronCenters = [
    ...seaAnchors,
    { ...latLonToWorld(33.3475, -118.3185), rad: 260 },
    { ...latLonToWorld(33.334, -118.304), rad: 280 },
  ];
  for (let s = 0; s < 7; s++) {
    const anchor = squadronCenters[s % squadronCenters.length];
    const radius = 95 + rand() * 90;
    const dir = s % 2 === 0 ? 1 : -1;
    const baseAngle = rand() * Math.PI * 2;
    const baseAlt = 1.8 + rand() * 2.4;
    const angSpeed = dir * ((10 + rand() * 3) / radius);
    const birdCount = s < 1 ? 6 : 5;
    for (let k = 0; k < birdCount && flyingPelicans.length < 36; k++) {
      const side = k === 0 ? 0 : k % 2 === 1 ? -1 : 1;
      const rank = Math.ceil(k / 2);
      flyingPelicans.push({
        centerX: anchor.x,
        centerZ: anchor.z,
        radius,
        altitude: baseAlt,
        angle: baseAngle,
        angularSpeed: angSpeed,
        bobAmp: 0.28,
        bobFreq: 0.45,
        phase: s * 1.3 + k * 0.35,
        scale: 1.18 + rand() * 0.18,
        isSquadron: true,
        offsetAlong: -rank * 3.8,
        offsetAcross: side * rank * 3.2,
        offsetAlt: (rank % 2) * 0.35,
      });
    }
  }

  // --- 5. Build 5 InstancedMeshes ---
  const bisonMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });
  attachGrazingShader(bisonMat, uTime);
  const bisonMesh = new THREE.InstancedMesh(buildBisonGeometry(), bisonMat, Math.max(1, bisonAgents.length));
  bisonMesh.name = 'WildBison';
  bisonMesh.count = bisonAgents.length;
  bisonMesh.castShadow = true;
  bisonMesh.receiveShadow = true;
  bisonMesh.frustumCulled = false;

  const gullPerchedMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  attachHeadBobShader(gullPerchedMat, uTime);
  const gullStaticTotal = beachGulls.length + seaGulls.length;
  const gullStaticMesh = new THREE.InstancedMesh(
    buildPerchedSeagullGeometry(),
    gullPerchedMat,
    Math.max(1, gullStaticTotal)
  );
  gullStaticMesh.name = 'SeagullsBeachAndSea';
  gullStaticMesh.count = gullStaticTotal;
  gullStaticMesh.castShadow = false;
  gullStaticMesh.receiveShadow = true;
  gullStaticMesh.frustumCulled = false;

  const gullFlyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.0,
    envMapIntensity: 0.3,
  });
  attachWingFlapShader(gullFlyMat, uTime, 9.2, 0.42, 0.75);
  const gullFlyMesh = new THREE.InstancedMesh(
    buildFlyingSeagullGeometry(),
    gullFlyMat,
    Math.max(1, flyingGulls.length)
  );
  gullFlyMesh.name = 'SeagullsFlying';
  gullFlyMesh.count = flyingGulls.length;
  gullFlyMesh.frustumCulled = false;
  gullFlyMesh.userData.excludeFromAO = true;

  const pelicanPerchedMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });
  attachHeadBobShader(pelicanPerchedMat, uTime);
  const pelicanStaticTotal = beachPelicans.length + seaPelicans.length;
  const pelicanStaticMesh = new THREE.InstancedMesh(
    buildPerchedPelicanGeometry(),
    pelicanPerchedMat,
    Math.max(1, pelicanStaticTotal)
  );
  pelicanStaticMesh.name = 'PelicansBeachAndSea';
  pelicanStaticMesh.count = pelicanStaticTotal;
  pelicanStaticMesh.castShadow = false;
  pelicanStaticMesh.receiveShadow = true;
  pelicanStaticMesh.frustumCulled = false;

  const pelicanFlyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  attachWingFlapShader(pelicanFlyMat, uTime, 5.4, 0.34, 0.55);
  const pelicanFlyMesh = new THREE.InstancedMesh(
    buildFlyingPelicanGeometry(),
    pelicanFlyMat,
    Math.max(1, flyingPelicans.length)
  );
  pelicanFlyMesh.name = 'PelicansFlying';
  pelicanFlyMesh.count = flyingPelicans.length;
  pelicanFlyMesh.frustumCulled = false;
  pelicanFlyMesh.userData.excludeFromAO = true;

  group.add(bisonMesh, gullStaticMesh, gullFlyMesh, pelicanStaticMesh, pelicanFlyMesh);

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';

  // Initialize static beach bird matrices once
  for (let i = 0; i < beachGulls.length; i++) {
    const b = beachGulls[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, -b.heading, 0);
    dummy.scale.setScalar(b.scale);
    dummy.updateMatrix();
    gullStaticMesh.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < beachPelicans.length; i++) {
    const p = beachPelicans[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, -p.heading, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    pelicanStaticMesh.setMatrixAt(i, dummy.matrix);
  }

  const syncBison = (elapsedTime: number, dt: number, playerX?: number, playerZ?: number) => {
    for (let i = 0; i < bisonAgents.length; i++) {
      const b = bisonAgents[i];
      if (dt > 0) {
        let speed = b.wanderSpeed;
        let fleeing = false;
        if (playerX !== undefined && playerZ !== undefined) {
          const dx = b.x - playerX;
          const dz = b.z - playerZ;
          const d = Math.hypot(dx, dz);
          if (d < 14 && d > 0.1) {
            b.targetHeading = Math.atan2(dx, -dz);
            speed = 2.3;
            fleeing = true;
          }
        }
        if (speed > 0) {
          if (!fleeing) {
            b.turnTimer -= dt;
            if (b.turnTimer <= 0) {
              b.turnTimer = 4 + (Math.sin(elapsedTime + i * 2.1) * 0.5 + 0.5) * 7;
              const distHome = Math.hypot(b.x - b.homeX, b.z - b.homeZ);
              if (distHome > 38) {
                b.targetHeading = Math.atan2(b.homeX - b.x, -(b.homeZ - b.z));
              } else {
                b.targetHeading += (Math.sin(elapsedTime * 3.7 + i * 4.3)) * 1.2;
              }
            }
          }
          let diff = b.targetHeading - b.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          b.heading += diff * Math.min(1, dt * 1.8);

          const nx = b.x + Math.sin(b.heading) * speed * dt;
          const nz = b.z - Math.cos(b.heading) * speed * dt;
          if (isValidBisonGround(nx, nz)) {
            b.x = nx;
            b.z = nz;
            b.y = world.getGroundHeight(nx, nz);
          } else {
            b.targetHeading += Math.PI * 0.75;
            b.heading = b.targetHeading;
          }
        }
        const nrm = world.getSurfaceNormal(b.x, b.z);
        const fwdX = Math.sin(b.heading);
        const fwdZ = -Math.cos(b.heading);
        const rightX = Math.cos(b.heading);
        const rightZ = Math.sin(b.heading);
        b.pitch = Math.asin(Math.max(-0.35, Math.min(0.35, -(nrm.x * fwdX + nrm.z * fwdZ))));
        b.roll = Math.asin(Math.max(-0.3, Math.min(0.3, nrm.x * rightX + nrm.z * rightZ)));
      }
      dummy.position.set(b.x, b.y - 0.04, b.z);
      dummy.rotation.set(b.pitch, -b.heading, -b.roll);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      bisonMesh.setMatrixAt(i, dummy.matrix);
    }
    bisonMesh.instanceMatrix.needsUpdate = true;
  };

  const syncSeaBirds = (
    list: SeaBirdAgent[],
    mesh: THREE.InstancedMesh,
    startIdx: number,
    elapsedTime: number,
    dt: number
  ) => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (dt > 0) {
        s.heading += s.turnRate * dt;
        const nx = s.x + Math.sin(s.heading) * s.driftSpeed * dt;
        const nz = s.z - Math.cos(s.heading) * s.driftSpeed * dt;
        if (isValidSeaPoint(nx, nz)) {
          s.x = nx;
          s.z = nz;
        } else {
          s.heading += Math.PI * 0.8;
        }
      }
      const wy = sampleOceanWaveY(s.x, s.z, elapsedTime);
      const bobPitch = Math.sin(elapsedTime * 1.3 + s.phase) * 0.06;
      const bobRoll = Math.cos(elapsedTime * 1.1 + s.phase * 1.2) * 0.07;
      dummy.position.set(s.x, wy - 0.05, s.z);
      dummy.rotation.set(bobPitch, -s.heading, bobRoll);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(startIdx + i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const syncFlying = (
    list: FlyingBirdAgent[],
    mesh: THREE.InstancedMesh,
    elapsedTime: number
  ) => {
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const ang = f.angle + f.angularSpeed * elapsedTime;
      const dir = f.angularSpeed >= 0 ? 1 : -1;
      const baseX = f.centerX + Math.cos(ang) * f.radius;
      const baseZ = f.centerZ + Math.sin(ang) * f.radius;

      // Tangent heading along circular orbit
      const tx = -Math.sin(ang) * dir;
      const tz = Math.cos(ang) * dir;
      const heading = Math.atan2(tx, -tz);
      const rx = -tz;
      const rz = tx;

      const x = baseX + tx * f.offsetAlong + rx * f.offsetAcross;
      const z = baseZ + tz * f.offsetAlong + rz * f.offsetAcross;
      const y = f.altitude + f.offsetAlt + Math.sin(elapsedTime * f.bobFreq + f.phase) * f.bobAmp;
      const bank = dir * (f.isSquadron ? 0.14 : 0.24);

      dummy.position.set(x, y, z);
      dummy.rotation.set(0, -heading, bank);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const update = (elapsedTime: number, dt: number, playerX?: number, playerZ?: number) => {
    uTime.value = elapsedTime;
    const safeDt = Math.max(0, Math.min(0.05, dt));
    syncBison(elapsedTime, safeDt, playerX, playerZ);
    syncSeaBirds(seaGulls, gullStaticMesh, beachGulls.length, elapsedTime, safeDt);
    syncSeaBirds(seaPelicans, pelicanStaticMesh, beachPelicans.length, elapsedTime, safeDt);
    syncFlying(flyingGulls, gullFlyMesh, elapsedTime);
    syncFlying(flyingPelicans, pelicanFlyMesh, elapsedTime);
  };

  // Prime matrices at t = 0
  update(0, 0);

  return {
    group,
    counts: {
      bison: bisonAgents.length,
      seagullsBeach: beachGulls.length,
      pelicansBeach: beachPelicans.length,
      seagullsSea: seaGulls.length,
      pelicansSea: seaPelicans.length,
      seagullsFlying: flyingGulls.length,
      pelicansFlying: flyingPelicans.length,
    },
    samplePositions: {
      bison: bisonAgents.map((b) => ({ x: b.x, y: b.y, z: b.z })),
      beachBirds: [
        ...beachGulls.map((b) => ({ x: b.x, y: b.y, z: b.z })),
        ...beachPelicans.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      ],
      seaBirds: [
        ...seaGulls.map((s) => ({ x: s.x, y: sampleOceanWaveY(s.x, s.z, 0), z: s.z })),
        ...seaPelicans.map((p) => ({ x: p.x, y: sampleOceanWaveY(p.x, p.z, 0), z: p.z })),
      ],
      flyingBirds: [
        ...flyingGulls.map((f) => ({
          x: f.centerX + Math.cos(f.angle) * f.radius,
          y: f.altitude,
          z: f.centerZ + Math.sin(f.angle) * f.radius,
        })),
        ...flyingPelicans.map((f) => ({
          x: f.centerX + Math.cos(f.angle) * f.radius,
          y: f.altitude + f.offsetAlt,
          z: f.centerZ + Math.sin(f.angle) * f.radius,
        })),
      ],
    },
    update,
  };
}
