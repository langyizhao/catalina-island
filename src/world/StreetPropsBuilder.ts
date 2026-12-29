import * as THREE from 'three';
import { latLonToWorld } from '../geo/projection.ts';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import type { WorldQuery } from './WorldQuery.ts';

export interface StreetPropsResult {
  group: THREE.Group;
  lampBulbMaterial: THREE.MeshStandardMaterial;
  update: (elapsedTime: number) => void;
}

function makeStreetSignTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f5c3e';
  ctx.fillRect(0, 0, 512, 112);
  ctx.strokeStyle = '#f4f6f2';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 96);

  ctx.fillStyle = '#f8faf8';
  const fontSize = label.length > 18 ? 38 : label.length > 14 ? 44 : 52;
  ctx.font = `700 ${fontSize}px "Inter", system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 58);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function shortenStreetName(raw: string): string {
  return raw
    .replace(/\bAvenue\b/gi, 'Ave')
    .replace(/\bStreet\b/gi, 'St')
    .replace(/\bRoad\b/gi, 'Rd')
    .replace(/\bBoulevard\b/gi, 'Blvd')
    .replace(/\bDrive\b/gi, 'Dr')
    .replace(/\bCourt\b/gi, 'Ct')
    .trim();
}

/**
 * Curved tapered palm trunk (9 rings, slight graceful coastal lean).
 */
function buildCurvedPalmTrunkGeometry(): THREE.BufferGeometry {
  const rings = 9;
  const segs = 9;
  const height = 9.2;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const y = t * height;
    const bendX = Math.sin(t * Math.PI * 0.65) * 0.52;
    const radius = 0.31 * (1 - t) + 0.155 * t;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      pos.push(bendX + Math.cos(a) * radius, y, Math.sin(a) * radius);
      uv.push(s / segs, t * 2.5);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merged 16-frond 3D arched palm crown geometry with 3 layered whorls and slight V-fold.
 */
function buildPalmCrownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const crownX = Math.sin(Math.PI * 0.65) * 0.52;
  const crownY = 9.05;

  const whorls = [
    { count: 5, len: 2.8, width: 1.05, startPitch: 0.92, droop: 0.85, phase: 0.1 },
    { count: 6, len: 3.7, width: 1.32, startPitch: 0.42, droop: 1.25, phase: 0.55 },
    { count: 5, len: 4.1, width: 1.38, startPitch: 0.04, droop: 1.55, phase: 1.05 },
  ];

  const steps = 5;
  for (const w of whorls) {
    for (let f = 0; f < w.count; f++) {
      const yaw = (f / w.count) * Math.PI * 2 + w.phase + (f % 2) * 0.12;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      // Sideways vector for frond width
      const rx = -sinY;
      const rz = cosY;

      const baseVert = pos.length / 3;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const reach = t * w.len;
        const archY = Math.sin(t * Math.PI * 0.55) * w.startPitch * w.len * 0.55 - t * t * w.droop;
        const halfW = w.width * 0.5 * (0.4 + 0.6 * Math.sin(Math.pow(t, 0.7) * Math.PI));
        const vFold = -halfW * 0.18; // V-shaped crease gives realistic 3D sunlight shading

        const cx = crownX + cosY * reach;
        const cy = crownY + archY;
        const cz = sinY * reach;

        // 3 vertices across: left edge, center rachis, right edge
        pos.push(
          cx - rx * halfW, cy + vFold, cz - rz * halfW,
          cx, cy, cz,
          cx + rx * halfW, cy + vFold, cz + rz * halfW
        );
        uv.push(0, t, 0.5, t, 1, t);
      }
      for (let s = 0; s < steps; s++) {
        const r0 = baseVert + s * 3;
        const r1 = r0 + 3;
        idx.push(
          r0, r0 + 1, r1, r0 + 1, r1 + 1, r1,
          r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 5 intersecting angled foliage cards for lush coastal eucalyptus / island oak crowns.
 */
export function buildCanopyClusterGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const cards = [
    { rx: 0.15, ry: 0.0, y: 4.9, w: 5.4, h: 4.4 },
    { rx: -0.18, ry: 1.05, y: 5.2, w: 5.0, h: 4.2 },
    { rx: 0.22, ry: 2.15, y: 5.0, w: 5.2, h: 4.2 },
    { rx: 1.25, ry: 0.4, y: 6.1, w: 4.8, h: 4.6 },
    { rx: 1.38, ry: 1.9, y: 4.2, w: 5.1, h: 4.8 },
  ];

  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();

  for (const c of cards) {
    e.set(c.rx, c.ry, 0);
    q.setFromEuler(e);
    const hw = c.w * 0.5;
    const hh = c.h * 0.5;
    const corners = [
      [-hw, -hh, 0, 0, 0],
      [hw, -hh, 0, 1, 0],
      [hw, hh, 0, 1, 1],
      [-hw, hh, 0, 0, 1],
    ];
    const base = pos.length / 3;
    for (const [lx, ly, lz, u, vv] of corners) {
      v.set(lx, ly, lz).applyQuaternion(q);
      pos.push(v.x, v.y + c.y, v.z);
      uv.push(u, vv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildStreetProps(world: WorldQuery, textures: ProceduralTextureSet): StreetPropsResult {
  const group = new THREE.Group();
  group.name = 'CatalinaStreetProps';
  const dummy = new THREE.Object3D();
  const uTime = { value: 0 };

  // Hero landmark exclusion zones so street palms/trees never clip landmark walls
  const casinoCenter = latLonToWorld(33.348948, -118.325917);
  const chimesCenter = latLonToWorld(33.347614, -118.328363);
  const wrigleyCenter = latLonToWorld(33.323586, -118.342088);
  const inLandmarkExclusion = (x: number, z: number) =>
    Math.hypot(x - casinoCenter.x, z - casinoCenter.z) < 38 ||
    Math.hypot(x - chimesCenter.x, z - chimesCenter.z) < 16 ||
    Math.hypot(x - wrigleyCenter.x, z - wrigleyCenter.z) < 42;

  // 1. Collect palm placements along Avalon boulevards & mixed-species OSM tree nodes
  const palmCoords: { x: number; z: number; scale: number; rot: number }[] = [];
  const broadleafCoords: { x: number; y: number; z: number; scale: number; rot: number }[] = [];
  const usedTreeCells = new Set<string>();

  const tryPlaceTree = (x: number, z: number, scale: number, rot: number, asBroadleaf = false) => {
    if (Math.hypot(x, z) > 1900) return;
    if (inLandmarkExclusion(x, z)) return;
    const cellKey = `${Math.floor(x / 12)},${Math.floor(z / 12)}`;
    if (usedTreeCells.has(cellKey)) return;

    const info = world.getGroundInfo(x, z);
    if (info.y < 1.6 || info.onPier) return;
    const closest = world.roadIndex.findClosestRoad(x, z);
    if (closest && closest.dist < closest.halfWidth + 1.45) return;

    usedTreeCells.add(cellKey);
    if (asBroadleaf) {
      broadleafCoords.push({ x, y: info.y, z, scale, rot });
    } else {
      palmCoords.push({ x, z, scale, rot });
    }
  };

  // OSM tree nodes: ~40% palms, ~60% broadleaf coastal trees
  for (let i = 0; i < world.trees.length; i++) {
    const t = world.trees[i];
    const hash = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const asBroadleaf = frac >= 0.4;
    tryPlaceTree(t.x, t.z, 0.85 + (i % 5) * 0.14, (i * 1.7) % (Math.PI * 2), asBroadleaf);
  }

  for (const road of world.roads) {
    if (!road.name) continue;
    const lower = road.name.toLowerCase();
    const isPalmBoulevard =
      lower.includes('crescent') ||
      lower.includes('casino') ||
      lower.includes('sumner') ||
      lower.includes('catalina ave') ||
      lower.includes('avalon canyon') ||
      lower.includes('pebbly beach');
    if (!isPalmBoulevard) continue;

    const stride = lower.includes('crescent') ? 3 : 6;
    for (let i = 1; i < road.points.length - 1; i += stride) {
      const a = road.points[i - 1];
      const b = road.points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const side = (i % 2 === 0 ? 1 : -1) * (road.halfWidth + 2.35);
      tryPlaceTree(b.x + nx * side, b.z + nz * side, 0.88 + ((road.id + i) % 4) * 0.15, (road.id + i) * 0.9, false);
    }
  }

  const palms = palmCoords.slice(0, 420);
  if (palms.length > 0) {
    const trunkGeo = buildCurvedPalmTrunkGeometry();
    const trunkMat = new THREE.MeshStandardMaterial({
      map: textures.palmBarkColor,
      normalMap: textures.palmBarkNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.92,
    });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palms.length);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    const crownshaftGeo = new THREE.CylinderGeometry(0.24, 0.2, 0.95, 8);
    crownshaftGeo.translate(Math.sin(Math.PI * 0.65) * 0.52, 8.85, 0);
    const crownshaftMat = new THREE.MeshStandardMaterial({ color: 0x3b5830, roughness: 0.72 });
    const crownshaftInst = new THREE.InstancedMesh(crownshaftGeo, crownshaftMat, palms.length);

    const crownGeo = buildPalmCrownGeometry();
    const crownMat = new THREE.MeshStandardMaterial({
      map: textures.palmFrondTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.58,
      metalness: 0.02,
    });
    // Gentle coastal ocean breeze vertex sway
    crownMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float tipFactor = clamp((uv.y - 0.12) * 1.15, 0.0, 1.0);
           #ifdef USE_INSTANCING
             float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
           #else
             float phase = 0.0;
           #endif
           float sway = sin(uTime * 1.35 + phase) * 0.26 * tipFactor * tipFactor;
           transformed.x += sway;
           transformed.z += cos(uTime * 1.05 + phase * 1.3) * 0.16 * tipFactor * tipFactor;`
        );
    };

    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, palms.length);
    crownInst.castShadow = true;
    crownInst.receiveShadow = true;
    crownInst.userData.excludeFromAO = true;

    palms.forEach((p, idx) => {
      const y = world.getGroundHeight(p.x, p.z) - 0.12;
      dummy.position.set(p.x, y, p.z);
      dummy.rotation.set(0, p.rot, ((idx % 3) - 1) * 0.035);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
      crownshaftInst.setMatrixAt(idx, dummy.matrix);
      crownInst.setMatrixAt(idx, dummy.matrix);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownshaftInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    group.add(trunkInst, crownshaftInst, crownInst);
  }

  // 2. OSM Broadleaf coastal trees (~60% of OSM tree nodes; hillside trees now come from VegetationBuilder)
  if (broadleafCoords.length > 0) {
    const hTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 4.4, 6);
    hTrunkGeo.translate(0, 2.2, 0);
    const hTrunkMat = new THREE.MeshStandardMaterial({ color: 0x675240, roughness: 0.94 });
    const hTrunkInst = new THREE.InstancedMesh(hTrunkGeo, hTrunkMat, broadleafCoords.length);
    hTrunkInst.castShadow = true;

    const hCanopyGeo = buildCanopyClusterGeometry();
    const hCanopyMat = new THREE.MeshStandardMaterial({
      map: textures.foliageCanopyTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.82,
    });
    const hCanopyInst = new THREE.InstancedMesh(hCanopyGeo, hCanopyMat, broadleafCoords.length);
    hCanopyInst.castShadow = true;
    hCanopyInst.receiveShadow = true;
    hCanopyInst.userData.excludeFromAO = true;

    broadleafCoords.forEach((ht, i) => {
      dummy.position.set(ht.x, ht.y - 0.15, ht.z);
      dummy.rotation.set(0, ht.rot, 0);
      dummy.scale.setScalar(ht.scale);
      dummy.updateMatrix();
      hTrunkInst.setMatrixAt(i, dummy.matrix);
      hCanopyInst.setMatrixAt(i, dummy.matrix);
    });
    hTrunkInst.instanceMatrix.needsUpdate = true;
    hCanopyInst.instanceMatrix.needsUpdate = true;
    group.add(hTrunkInst, hCanopyInst);
  }

  // 3. Crescent Ave Terracotta Bougainvillea Planters & Waterfront Benches
  const planterCoords: { x: number; y: number; z: number; rot: number }[] = [];
  const benchCoords: { x: number; y: number; z: number; rot: number }[] = [];

  for (const road of world.roads) {
    if (!road.name.toLowerCase().includes('crescent') || road.materialKind !== 'brick') continue;
    for (let i = 1; i < road.points.length - 1; i += 3) {
      const a = road.points[i - 1];
      const b = road.points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const yaw = Math.atan2(dx, dz);

      const baySign = nx - nz >= 0 ? 1 : -1;
      // Planter alternating with bench along bay-side sidewalk
      if (i % 6 === 1) {
        const px = b.x + nx * baySign * (road.halfWidth + 0.72);
        const pz = b.z + nz * baySign * (road.halfWidth + 0.72);
        planterCoords.push({ x: px, y: b.y + 0.28, z: pz, rot: yaw });
      } else {
        const bx = b.x + nx * baySign * (road.halfWidth + 0.75);
        const bz = b.z + nz * baySign * (road.halfWidth + 0.75);
        benchCoords.push({ x: bx, y: b.y + 0.28, z: bz, rot: yaw });
      }

      // Storefront-side bougainvillea planter accent
      if (i % 6 === 4) {
        const px = b.x - nx * baySign * (road.halfWidth + 0.72);
        const pz = b.z - nz * baySign * (road.halfWidth + 0.72);
        planterCoords.push({ x: px, y: b.y + 0.28, z: pz, rot: yaw });
      }
    }
  }

  if (planterCoords.length > 0) {
    const potGeo = new THREE.CylinderGeometry(0.46, 0.34, 0.56, 12);
    potGeo.translate(0, 0.28, 0);
    const potMat = new THREE.MeshStandardMaterial({ color: 0xb85c3f, roughness: 0.78 });
    const potInst = new THREE.InstancedMesh(potGeo, potMat, planterCoords.length);
    potInst.castShadow = true;
    potInst.receiveShadow = true;

    const rimGeo = new THREE.TorusGeometry(0.46, 0.045, 6, 12);
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.translate(0, 0.55, 0);
    const rimInst = new THREE.InstancedMesh(rimGeo, potMat, planterCoords.length);

    // Crossed bougainvillea alpha-cutout blossom cluster dome
    const bGeo = new THREE.BufferGeometry();
    const bPos: number[] = [];
    const bUv: number[] = [];
    const bIdx: number[] = [];
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI;
      const c = Math.cos(ang) * 0.65;
      const s = Math.sin(ang) * 0.65;
      const base = bPos.length / 3;
      bPos.push(-c, 0.45, -s, c, 0.45, s, c, 1.55, s, -c, 1.55, -s);
      bUv.push(0, 0, 1, 0, 1, 1, 0, 1);
      bIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
    bGeo.setIndex(bIdx);
    bGeo.computeVertexNormals();

    const bMat = new THREE.MeshStandardMaterial({
      map: textures.bougainvilleaTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.72,
    });
    const bInst = new THREE.InstancedMesh(bGeo, bMat, planterCoords.length);
    bInst.castShadow = true;
    bInst.userData.excludeFromAO = true;

    planterCoords.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      potInst.setMatrixAt(i, dummy.matrix);
      rimInst.setMatrixAt(i, dummy.matrix);
      bInst.setMatrixAt(i, dummy.matrix);
    });
    potInst.instanceMatrix.needsUpdate = true;
    rimInst.instanceMatrix.needsUpdate = true;
    bInst.instanceMatrix.needsUpdate = true;
    group.add(potInst, rimInst, bInst);
  }

  if (benchCoords.length > 0) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8f5b34, roughness: 0.76 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e352e, roughness: 0.48, metalness: 0.6 });

    const seatGeo = new THREE.BoxGeometry(0.46, 0.07, 1.75);
    seatGeo.translate(0, 0.44, 0);
    const backGeo = new THREE.BoxGeometry(0.06, 0.44, 1.75);
    backGeo.translate(-0.2, 0.78, 0);
    const legGeo = new THREE.BoxGeometry(0.44, 0.44, 0.08);
    const seatInst = new THREE.InstancedMesh(seatGeo, woodMat, benchCoords.length);
    const backInst = new THREE.InstancedMesh(backGeo, woodMat, benchCoords.length);
    const legLInst = new THREE.InstancedMesh(legGeo, ironMat, benchCoords.length);
    const legRInst = new THREE.InstancedMesh(legGeo, ironMat, benchCoords.length);
    seatInst.castShadow = true;
    backInst.castShadow = true;

    benchCoords.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      seatInst.setMatrixAt(i, dummy.matrix);
      backInst.setMatrixAt(i, dummy.matrix);

      dummy.translateZ(-0.74);
      dummy.translateY(0.22);
      dummy.updateMatrix();
      legLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.translateZ(0.74);
      dummy.translateY(0.22);
      dummy.updateMatrix();
      legRInst.setMatrixAt(i, dummy.matrix);
    });
    seatInst.instanceMatrix.needsUpdate = true;
    backInst.instanceMatrix.needsUpdate = true;
    legLInst.instanceMatrix.needsUpdate = true;
    legRInst.instanceMatrix.needsUpdate = true;
    group.add(seatInst, backInst, legLInst, legRInst);
  }

  // 4. Refined Vintage Avalon Cast-Iron Acorn Globe Streetlamps
  const lampCoords: { x: number; y: number; z: number }[] = [];
  const lampCells = new Set<string>();
  for (const road of world.roads) {
    if (!road.drivable) continue;
    const stride = road.materialKind === 'brick' ? 4 : 8;
    for (let i = 0; i < road.points.length - 1; i += stride) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (Math.hypot(a.x, a.z) > 1100) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const side = (i % 2 === 0 ? 1 : -1) * (road.halfWidth + 0.95);
      const lx = a.x + nx * side;
      const lz = a.z + nz * side;
      const key = `${Math.floor(lx / 20)},${Math.floor(lz / 20)}`;
      if (lampCells.has(key)) continue;
      lampCells.add(key);
      lampCoords.push({ x: lx, y: world.getGroundHeight(lx, lz), z: lz });
    }
  }

  const lamps = lampCoords.slice(0, 180);
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffc66e,
    emissiveIntensity: 0.25,
    roughness: 0.16,
    metalness: 0.05,
  });

  if (lamps.length > 0) {
    const baseGeo = new THREE.CylinderGeometry(0.16, 0.24, 0.85, 8);
    baseGeo.translate(0, 0.425, 0);
    const postGeo = new THREE.CylinderGeometry(0.065, 0.105, 3.6, 8);
    postGeo.translate(0, 2.55, 0);
    const collarGeo = new THREE.CylinderGeometry(0.16, 0.11, 0.22, 8);
    collarGeo.translate(0, 4.35, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x16332c, roughness: 0.42, metalness: 0.65 });

    const baseInst = new THREE.InstancedMesh(baseGeo, postMat, lamps.length);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, lamps.length);
    const collarInst = new THREE.InstancedMesh(collarGeo, postMat, lamps.length);
    postInst.castShadow = true;

    const bulbGeo = new THREE.SphereGeometry(0.24, 12, 10);
    bulbGeo.scale(1, 1.28, 1);
    bulbGeo.translate(0, 4.66, 0);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, lampBulbMaterial, lamps.length);

    lamps.forEach((l, i) => {
      dummy.position.set(l.x, l.y - 0.04, l.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      baseInst.setMatrixAt(i, dummy.matrix);
      postInst.setMatrixAt(i, dummy.matrix);
      collarInst.setMatrixAt(i, dummy.matrix);
      bulbInst.setMatrixAt(i, dummy.matrix);
    });
    baseInst.instanceMatrix.needsUpdate = true;
    postInst.instanceMatrix.needsUpdate = true;
    collarInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    group.add(baseInst, postInst, collarInst, bulbInst);
  }

  // 5. Real 3D Intersection Street Name Signs from actual OSM street names
  const nodeBuckets = new Map<string, Set<string>>();
  const nodePos = new Map<string, { x: number; z: number }>();

  for (const road of world.roads) {
    if (!road.drivable || !road.name) continue;
    const shortName = shortenStreetName(road.name);
    if (!shortName) continue;
    for (let i = 0; i < road.points.length; i += 3) {
      const p = road.points[i];
      if (Math.hypot(p.x, p.z) > 1350) continue;
      const key = `${Math.round(p.x / 10)},${Math.round(p.z / 10)}`;
      let set = nodeBuckets.get(key);
      if (!set) {
        set = new Set();
        nodeBuckets.set(key, set);
        nodePos.set(key, { x: p.x, z: p.z });
      }
      set.add(shortName);
    }
  }

  const placedSigns: { x: number; z: number }[] = [];
  const signPostGeo = new THREE.CylinderGeometry(0.05, 0.055, 3.05, 8);
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x2d3a3e, roughness: 0.42, metalness: 0.65 });
  const bladeGeo = new THREE.BoxGeometry(1.68, 0.34, 0.05);

  for (const [key, names] of nodeBuckets.entries()) {
    if (placedSigns.length >= 65) break;
    if (names.size < 2) continue;
    const pos = nodePos.get(key)!;
    if (placedSigns.some((s) => Math.hypot(s.x - pos.x, s.z - pos.z) < 38)) continue;

    const closest = world.roadIndex.findClosestRoad(pos.x, pos.z);
    if (!closest) continue;
    const nx = -closest.dirZ;
    const nz = closest.dirX;
    const sx = closest.closestX + nx * (closest.halfWidth + 1.05);
    const sz = closest.closestZ + nz * (closest.halfWidth + 1.05);
    const sy = world.getGroundHeight(sx, sz);
    if (sy < 1.5) continue;

    placedSigns.push({ x: sx, z: sz });

    const arr = Array.from(names);
    const signGroup = new THREE.Group();
    signGroup.position.set(sx, sy, sz);

    const pole = new THREE.Mesh(signPostGeo, signPostMat);
    pole.position.y = 1.52;
    pole.castShadow = true;
    signGroup.add(pole);

    const blade1 = new THREE.Mesh(
      bladeGeo,
      new THREE.MeshStandardMaterial({ map: makeStreetSignTexture(arr[0]), roughness: 0.4 })
    );
    blade1.position.y = 2.98;
    signGroup.add(blade1);

    const blade2 = new THREE.Mesh(
      bladeGeo,
      new THREE.MeshStandardMaterial({ map: makeStreetSignTexture(arr[1]), roughness: 0.4 })
    );
    blade2.position.y = 2.6;
    blade2.rotation.y = Math.PI / 2;
    signGroup.add(blade2);

    group.add(signGroup);
  }

  return {
    group,
    lampBulbMaterial,
    update(elapsedTime: number) {
      uTime.value = elapsedTime;
    },
  };
}
