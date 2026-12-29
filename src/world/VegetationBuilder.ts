import * as THREE from 'three';
import { latLonToWorld, tileBoundsToWorld, type WorldBounds } from '../geo/projection.ts';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import { buildCanopyClusterGeometry } from './StreetPropsBuilder.ts';
import { terrainSurfaceHeight } from './TerrainBuilder.ts';
import type { WorldQuery } from './WorldQuery.ts';

interface SatSampler {
  bounds: WorldBounds;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rot: number;
  r: number;
  g: number;
  b: number;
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

async function loadSatSampler(url: string, bounds: WorldBounds): Promise<SatSampler> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(`Could not create 2D context for ${url}`);
  }
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    bounds,
    width: canvas.width,
    height: canvas.height,
    data: imgData.data,
  };
}

function sampleSat3x3(
  s: SatSampler,
  x: number,
  z: number
): { r: number; g: number; b: number } | null {
  const u = (x - s.bounds.xMin) / s.bounds.width;
  const v = (z - s.bounds.zMin) / s.bounds.depth;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;

  const cx = Math.floor(u * (s.width - 1));
  const cy = Math.floor(v * (s.height - 1));
  let rr = 0;
  let gg = 0;
  let bb = 0;
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const py = Math.max(0, Math.min(s.height - 1, cy + dy));
    for (let dx = -1; dx <= 1; dx++) {
      const px = Math.max(0, Math.min(s.width - 1, cx + dx));
      const idx = (py * s.width + px) * 4;
      rr += s.data[idx];
      gg += s.data[idx + 1];
      bb += s.data[idx + 2];
      count++;
    }
  }
  const inv = 1 / (255 * count);
  return { r: rr * inv, g: gg * inv, b: bb * inv };
}

/**
 * Low-poly jittered coastal chaparral shrub (20 triangles) with baked bottom-hemisphere
 * self-occlusion so tens of thousands of hillside shrubs stay well under 1.5M triangles.
 */
function buildShrubGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const rand = mulberry32(90210);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Deterministic wobble based on quantized vertex direction so shared corners stay welded
    const key = Math.round(x * 100) * 73856093 ^ Math.round(y * 100) * 19349663 ^ Math.round(z * 100) * 83492791;
    const h = Math.sin(key * 0.0001) * 43758.5453;
    const wobble = 0.84 + (h - Math.floor(h)) * 0.34;
    x *= wobble;
    z *= wobble;
    y = y * 0.72 * (0.9 + (rand() - 0.5) * 0.08) + 0.52; // sit cleanly on ground
    if (y < 0.04) y = 0.04;
    pos.setXYZ(i, x, y, z);

    // Subtle baked bottom AO
    const ao = Math.max(0.56, Math.min(1.0, 0.56 + (y / 1.2) * 0.44));
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function insideBounds(x: number, z: number, b: WorldBounds): boolean {
  return x >= b.xMin && x <= b.xMax && z >= b.zMin && z <= b.zMax;
}

function boostAndVaryColor(
  r: number,
  g: number,
  b: number,
  rand: () => number,
  isTree: boolean
): { r: number; g: number; b: number } {
  // Nudge sampled Esri pixel slightly toward natural Catalina olive/sage chaparral greens
  const baseR = isTree ? 0.20 : 0.26;
  const baseG = isTree ? 0.27 : 0.31;
  const baseB = isTree ? 0.14 : 0.17;
  let cr = r * 0.55 + baseR * 0.45;
  let cg = g * 0.55 + baseG * 0.45;
  let cb = b * 0.55 + baseB * 0.45;

  // Mild saturation lift + ±10% instance variation
  const avg = (cr + cg + cb) / 3;
  const sat = 1.22;
  cr = avg + (cr - avg) * sat;
  cg = avg + (cg - avg) * sat;
  cb = avg + (cb - avg) * sat;
  const vary = 0.9 + rand() * 0.2;
  return {
    r: Math.max(0.06, Math.min(0.85, cr * vary)),
    g: Math.max(0.08, Math.min(0.85, cg * vary)),
    b: Math.max(0.05, Math.min(0.65, cb * vary)),
  };
}

/**
 * Generates satellite-driven coastal chaparral shrubs and canyon/hillside trees
 * from bundled Esri Z18 (`avalon-core-sat.jpg`) and Z16 (`avalon-sat.jpg`) imagery.
 * Chunked into 250m cells with bounding spheres for efficient frustum culling.
 */
export async function buildVegetation(
  world: WorldQuery,
  textures: ProceduralTextureSet
): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'CatalinaVegetation';
  if (typeof document === 'undefined') return group;

  const im = world.manifest.imagery;
  const coreBounds = tileBoundsToWorld(
    im.avalonCore.zoom,
    im.avalonCore.txMin,
    im.avalonCore.txMax,
    im.avalonCore.tyMin,
    im.avalonCore.tyMax
  );
  const avalonBounds = tileBoundsToWorld(
    im.avalon.zoom,
    im.avalon.txMin,
    im.avalon.txMax,
    im.avalon.tyMin,
    im.avalon.tyMax
  );

  const [coreSat, avalonSat] = await Promise.all([
    loadSatSampler(`${import.meta.env.BASE_URL}data/${im.avalonCore.file}`, coreBounds),
    loadSatSampler(`${import.meta.env.BASE_URL}data/${im.avalon.file}`, avalonBounds),
  ]);

  const exclusions = [
    { ...latLonToWorld(33.348948, -118.325917), rSq: 42 * 42 }, // Casino
    { ...latLonToWorld(33.323586, -118.342088), rSq: 48 * 48 }, // Wrigley Memorial
    { ...latLonToWorld(33.347614, -118.328363), rSq: 15 * 15 }, // Chimes Tower
    { ...latLonToWorld(33.336687, -118.311451), rSq: 22 * 22 }, // Heliport
  ];

  const isExcluded = (x: number, z: number): boolean => {
    for (let i = 0; i < exclusions.length; i++) {
      const ex = exclusions[i];
      const dx = x - ex.x;
      const dz = z - ex.z;
      if (dx * dx + dz * dz < ex.rSq) return true;
    }
    return false;
  };

  const rand = mulberry32(421929);
  const CORE_MAX_SHRUBS = 14000;
  const CORE_MAX_TREES = 1800;
  const TOTAL_MAX_SHRUBS = 40000;
  const TOTAL_MAX_TREES = 5000;
  const CHUNK_SIZE = 250;

  const shrubChunks = new Map<string, Placement[]>();
  const treeChunks = new Map<string, Placement[]>();
  const usedTreeCells = new Set<string>();
  let totalShrubs = 0;
  let totalTrees = 0;

  const pushPlacement = (map: Map<string, Placement[]>, p: Placement) => {
    const key = `${Math.floor(p.x / CHUNK_SIZE)},${Math.floor(p.z / CHUNK_SIZE)}`;
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(p);
  };

  const considerPoint = (
    x: number,
    z: number,
    sampler: SatSampler,
    inCore: boolean,
    maxShrubs: number,
    maxTrees: number
  ) => {
    if (totalShrubs >= maxShrubs && totalTrees >= maxTrees) return;
    if (isExcluded(x, z)) return;
    if (world.roadIndex.getPierAt(x, z)) return;

    const nearRoad = world.roadIndex.findClosestRoad(x, z);
    if (nearRoad && nearRoad.dist < nearRoad.halfWidth + 2.0) return;

    const y = terrainSurfaceHeight(world, x, z);
    if (y < 1.8) return;

    // Fast slope reject (> ~56 deg) so steep coastal slopes still get clinging scrub
    const eps = 1.6;
    const hL = world.sampleRawElevation(x - eps, z);
    const hR = world.sampleRawElevation(x + eps, z);
    const hD = world.sampleRawElevation(x, z - eps);
    const hU = world.sampleRawElevation(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const nyNorm = ny / (Math.hypot(nx, ny, nz) || 1);
    if (nyNorm < 0.56) return;

    const col = world.resolveBuildingCollision(x, z, 1.8);
    if (col.hit) return;

    const rgb = sampleSat3x3(sampler, x, z);
    if (!rgb) return;
    const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    const exg = 2 * rgb.g - rgb.r - rgb.b;
    const greenRatio = rgb.g / Math.max(rgb.r + rgb.g + rgb.b, 1e-3);

    // Tree candidate: darker, strongly green canopy patch (max 1 per 16m outer / 12m core cell)
    const isTreeCandidate =
      (exg > 0.032 && lum < 0.24) || (greenRatio > 0.352 && lum < 0.22);
    if (isTreeCandidate && totalTrees < maxTrees && nyNorm >= 0.68) {
      const cellSz = inCore ? 14 : 20;
      const tCell = `${Math.floor(x / cellSz)},${Math.floor(z / cellSz)}`;
      if (!usedTreeCells.has(tCell) && rand() < (inCore ? 0.42 : 0.32)) {
        usedTreeCells.add(tCell);
        const s = 0.78 + rand() * 0.58;
        const c = boostAndVaryColor(rgb.r, rgb.g, rgb.b, rand, true);
        pushPlacement(treeChunks, {
          x,
          y: y - 0.18,
          z,
          sx: s,
          sy: s * (0.9 + rand() * 0.25),
          sz: s,
          rot: rand() * Math.PI * 2,
          ...c,
        });
        totalTrees++;
        return;
      }
    }

    // Coastal chaparral shrub: olive/green hillside pixels
    const isShrubPixel =
      (exg > 0.014 && lum < 0.46) || (rgb.g > rgb.b * 1.1 && lum > 0.08 && lum < 0.38);
    if (isShrubPixel && totalShrubs < maxShrubs) {
      const prob = Math.min(0.75, 0.22 + Math.max(0, exg) * 5.2) * (inCore ? 0.58 : 0.52);
      if (rand() < prob) {
        const rad = 0.8 + rand() * 1.15;
        const h = 0.6 + rand() * 1.05;
        const c = boostAndVaryColor(rgb.r, rgb.g, rgb.b, rand, false);
        pushPlacement(shrubChunks, {
          x,
          y: y - 0.12,
          z,
          sx: rad,
          sy: h,
          sz: rad * (0.85 + rand() * 0.3),
          rot: rand() * Math.PI * 2,
          ...c,
        });
        totalShrubs++;
      }
    }
  };

  // Pass 1: Dense Z18 core grid (7m step) with dedicated cap so southern canyons aren't starved
  const coreStep = 7.0;
  for (let z = coreBounds.zMin + coreStep; z < coreBounds.zMax - coreStep; z += coreStep) {
    for (let x = coreBounds.xMin + coreStep; x < coreBounds.xMax - coreStep; x += coreStep) {
      const jx = x + (rand() - 0.5) * coreStep * 0.85;
      const jz = z + (rand() - 0.5) * coreStep * 0.85;
      considerPoint(jx, jz, coreSat, true, CORE_MAX_SHRUBS, CORE_MAX_TREES);
    }
  }

  // Pass 2: Avalon Z16 surrounding hills & Wrigley Canyon outside core (12m step, full coverage)
  const outerStep = 12.0;
  for (let z = avalonBounds.zMin + outerStep; z < avalonBounds.zMax - outerStep; z += outerStep) {
    for (let x = avalonBounds.xMin + outerStep; x < avalonBounds.xMax - outerStep; x += outerStep) {
      if (insideBounds(x, z, coreBounds)) continue;
      const jx = x + (rand() - 0.5) * outerStep * 0.85;
      const jz = z + (rand() - 0.5) * outerStep * 0.85;
      if (insideBounds(jx, jz, coreBounds)) continue;
      considerPoint(jx, jz, avalonSat, false, TOTAL_MAX_SHRUBS, TOTAL_MAX_TREES);
    }
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Build chunked shrub InstancedMeshes
  const shrubGeo = buildShrubGeometry();
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });

  shrubChunks.forEach((list, key) => {
    const inst = new THREE.InstancedMesh(shrubGeo, shrubMat, list.length);
    inst.name = `Shrubs_${key}`;
    inst.receiveShadow = true;
    inst.castShadow = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setRGB(p.r, p.g, p.b);
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });

  // Build chunked tree InstancedMeshes (low-poly trunk + alphaTest canopy cluster)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.32, 4.4, 5);
  trunkGeo.translate(0, 2.2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x675240,
    roughness: 0.94,
    envMapIntensity: 0.15,
  });

  const canopyGeo = buildCanopyClusterGeometry();
  const canopyMat = new THREE.MeshStandardMaterial({
    map: textures.foliageCanopyTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.85,
    envMapIntensity: 0.25,
  });

  treeChunks.forEach((list, key) => {
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    trunkInst.name = `TreeTrunks_${key}`;
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, list.length);
    canopyInst.name = `TreeCanopies_${key}`;
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;
    canopyInst.userData.excludeFromAO = true;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      canopyInst.setMatrixAt(i, dummy.matrix);
      color.setRGB(
        Math.min(1, p.r * 1.45 + 0.32),
        Math.min(1, p.g * 1.45 + 0.35),
        Math.min(1, p.b * 1.35 + 0.28)
      );
      canopyInst.setColorAt(i, color);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    group.add(trunkInst, canopyInst);
  });

  return group;
}
