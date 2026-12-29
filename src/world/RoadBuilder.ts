import * as THREE from 'three';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import type { RoadMaterialKind } from './types.ts';
import type { WorldQuery } from './WorldQuery.ts';

interface GeometryBuffers {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
}

function createBuffers(): GeometryBuffers {
  return { pos: [], norm: [], uv: [], idx: [] };
}

function buildMeshFromBuffers(
  buf: GeometryBuffers,
  mat: THREE.Material,
  name: string,
  receiveShadow = true,
  castShadow = false
): THREE.Mesh | null {
  if (buf.idx.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  geo.setIndex(buf.idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = castShadow;
  return mesh;
}

function computeOffsetVectors(points: { x: number; y: number; z: number }[]) {
  const normals: { nx: number; nz: number; miter: number }[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const next = points[Math.min(points.length - 1, i + 1)];

    let tx1 = curr.x - prev.x;
    let tz1 = curr.z - prev.z;
    const l1 = Math.hypot(tx1, tz1);
    if (l1 > 1e-4) {
      tx1 /= l1;
      tz1 /= l1;
    } else {
      tx1 = 0;
      tz1 = 0;
    }

    let tx2 = next.x - curr.x;
    let tz2 = next.z - curr.z;
    const l2 = Math.hypot(tx2, tz2);
    if (l2 > 1e-4) {
      tx2 /= l2;
      tz2 /= l2;
    } else {
      tx2 = tx1;
      tz2 = tz1;
    }
    if (l1 <= 1e-4) {
      tx1 = tx2;
      tz1 = tz2;
    }

    let tx = tx1 + tx2;
    let tz = tz1 + tz2;
    const tl = Math.hypot(tx, tz);
    if (tl > 1e-4) {
      tx /= tl;
      tz /= tl;
    } else {
      tx = tx2 || 1;
      tz = tz2 || 0;
    }

    const nx = -tz;
    const nz = tx;
    const segNx = -tz2;
    const segNz = tx2;
    const dot = Math.max(0.625, Math.abs(nx * segNx + nz * segNz));
    const miter = Math.min(1.55, 1 / dot);
    normals.push({ nx, nz, miter });
  }
  return normals;
}

function addRibbon(
  buf: GeometryBuffers,
  points: { x: number; y: number; z: number }[],
  halfWidth: number,
  yOffset: number,
  uvLengthScale: number
) {
  if (points.length < 2) return;
  const baseVert = buf.pos.length / 3;
  let accumDist = 0;
  const normals = computeOffsetVectors(points);

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const { nx, nz, miter } = normals[i];
    const hw = halfWidth * miter;

    if (i > 0) accumDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);

    buf.pos.push(
      curr.x - nx * hw, curr.y + yOffset, curr.z - nz * hw,
      curr.x + nx * hw, curr.y + yOffset, curr.z + nz * hw
    );
    buf.norm.push(0, 1, 0, 0, 1, 0);
    const vCoord = accumDist / uvLengthScale;
    buf.uv.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = baseVert + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // CCW winding when viewed from +Y so face normals point UP (+Y)
    buf.idx.push(a, b, c, b, d, c);
  }
}

/**
 * Adds a 3D raised concrete sidewalk + vertical curb step along one side of a road.
 */
function addSidewalkStrip(
  buf: GeometryBuffers,
  points: { x: number; y: number; z: number }[],
  roadHalfWidth: number,
  side: -1 | 1,
  stripWidth: number,
  curbHeight: number,
  roadYOffset: number
) {
  if (points.length < 2) return;
  const normals = computeOffsetVectors(points);
  let accumDist = 0;
  const baseTop = buf.pos.length / 3;

  // Top surface vertices (inner curb edge & outer back edge)
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const { nx, nz, miter } = normals[i];
    if (i > 0) accumDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);

    const innerOff = (roadHalfWidth - 0.05) * miter * side;
    const outerOff = (roadHalfWidth + stripWidth) * miter * side;
    const topY = curr.y + roadYOffset + curbHeight;

    buf.pos.push(
      curr.x + nx * innerOff, topY, curr.z + nz * innerOff,
      curr.x + nx * outerOff, topY, curr.z + nz * outerOff
    );
    buf.norm.push(0, 1, 0, 0, 1, 0);
    const vCoord = accumDist / 6.0;
    buf.uv.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = baseTop + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side > 0) buf.idx.push(a, b, c, b, d, c);
    else buf.idx.push(a, c, b, b, c, d);
  }

  // Vertical curb face facing the road
  const baseCurb = buf.pos.length / 3;
  accumDist = 0;
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const { nx, nz, miter } = normals[i];
    if (i > 0) accumDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    const innerOff = (roadHalfWidth - 0.05) * miter * side;
    const x = curr.x + nx * innerOff;
    const z = curr.z + nz * innerOff;
    const botY = curr.y + roadYOffset - 0.06;
    const topY = curr.y + roadYOffset + curbHeight;

    buf.pos.push(x, botY, z, x, topY, z);
    buf.norm.push(-nx * side, 0, -nz * side, -nx * side, 0, -nz * side);
    const vCoord = accumDist / 6.0;
    buf.uv.push(0, vCoord, 0.15, vCoord);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = baseCurb + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side > 0) buf.idx.push(a, c, b, b, c, d);
    else buf.idx.push(a, b, c, b, d, c);
  }
}

export function buildRoadsAndPiers(world: WorldQuery, textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CatalinaRoadsAndPiers';

  const buffers: Record<RoadMaterialKind, GeometryBuffers> = {
    brick: createBuffers(),
    asphalt: createBuffers(),
    dirt: createBuffers(),
    pier: createBuffers(),
  };
  const sidewalkBuf = createBuffers();

  const guardRailMatrices: THREE.Matrix4[] = [];
  const pilingMatrices: THREE.Matrix4[] = [];
  const seawallMatrices: THREE.Matrix4[] = [];
  const seawallCapMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // Build roads (skip duplicate pier ways & unnamed beach footways)
  for (const road of world.roads) {
    if (!road.drivable) continue;
    if (road.materialKind === 'pier') continue;
    const yOff = road.materialKind === 'brick' ? 0.14 : road.materialKind === 'dirt' ? 0.26 : 0.12;
    const uvLen = road.materialKind === 'brick' ? 7.0 : road.materialKind === 'dirt' ? 12 : 14;
    addRibbon(buffers[road.materialKind], road.points, road.halfWidth, yOff, uvLen);

    // 3D raised concrete sidewalks along downtown Avalon streets
    const isDowntownStreet =
      road.materialKind === 'brick' ||
      road.highway === 'residential' ||
      road.highway === 'tertiary' ||
      road.highway === 'secondary' ||
      road.highway === 'pedestrian';

    const midPt = road.points[Math.floor(road.points.length / 2)];
    if (isDowntownStreet && Math.hypot(midPt.x, midPt.z) < 1450) {
      addSidewalkStrip(sidewalkBuf, road.points, road.halfWidth, -1, 1.4, 0.14, yOff);
      addSidewalkStrip(sidewalkBuf, road.points, road.halfWidth, 1, 1.4, 0.14, yOff);
    }

    // Crescent Ave iconic whitewashed seawall along harbor side (with periodic beach-access gaps)
    if (road.name.toLowerCase().includes('crescent') && road.materialKind === 'brick') {
      let runDist = 0;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.8) continue;
        runDist += segLen;
        // Leave 4m pedestrian access opening every ~36m
        if (runDist % 36 > 31.5) continue;

        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const my = (a.y + b.y) * 0.5 + yOff + 0.14;
        const nx = -dz / segLen;
        const nz = dx / segLen;

        // Pick NE (harbor/beach) side reliably (+x East, -z North)
        const baySign = nx - nz >= 0 ? 1 : -1;
        const wx = mx + nx * baySign * (road.halfWidth + 1.32);
        const wz = mz + nz * baySign * (road.halfWidth + 1.32);
        const yaw = Math.atan2(dx, dz);

        dummy.position.set(wx, my + 0.26, wz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.36, 0.52, segLen + 0.08);
        dummy.updateMatrix();
        seawallMatrices.push(dummy.matrix.clone());

        dummy.position.set(wx, my + 0.555, wz);
        dummy.scale.set(0.46, 0.08, segLen + 0.12);
        dummy.updateMatrix();
        seawallCapMatrices.push(dummy.matrix.clone());
      }
    }

    // Coastal guardrails along steep cliffside roads (grounded posts + slope-aligned beam)
    if (road.points.length >= 3 && road.width >= 4.2) {
      for (let i = 1; i < road.points.length - 1; i += 2) {
        const prev = road.points[i - 1];
        const curr = road.points[i];
        const next = road.points[i + 1];
        if (Math.hypot(curr.x, curr.z) > 2200) continue;

        const dx = next.x - prev.x;
        const dz = next.z - prev.z;
        const dy = next.y - prev.y;
        const horizLen = Math.hypot(dx, dz) || 1;
        const nx = -dz / horizLen;
        const nz = dx / horizLen;
        const segLen = Math.hypot(next.x - curr.x, next.z - curr.z);
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, horizLen);

        for (const side of [-1, 1]) {
          const edgeX = curr.x + nx * side * (road.halfWidth + 0.35);
          const edgeZ = curr.z + nz * side * (road.halfWidth + 0.35);
          const dropX = curr.x + nx * side * (road.halfWidth + 4.4);
          const dropZ = curr.z + nz * side * (road.halfWidth + 4.4);
          const dropH = world.sampleRawElevation(dropX, dropZ);
          if (curr.y - dropH > 2.8 && dropH > -5) {
            const baseY = curr.y;
            dummy.position.set(edgeX, baseY + 0.72, edgeZ);
            dummy.rotation.order = 'YXZ';
            dummy.rotation.set(pitch, yaw, 0);
            dummy.scale.set(0.14, 0.22, Math.max(1.8, Math.min(8.5, segLen * 2.0)));
            dummy.updateMatrix();
            guardRailMatrices.push(dummy.matrix.clone());

            dummy.position.set(edgeX, baseY + 0.3, edgeZ);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.14, 1.0, 0.14);
            dummy.updateMatrix();
            guardRailMatrices.push(dummy.matrix.clone());
          }
        }
      }
    }
  }

  // Build pier decks + timber pilings
  for (const pier of world.piers) {
    if (pier.kind === 'breakwater') continue;
    const pts3 = pier.points.map((p) => ({ x: p.x, y: pier.deckY, z: p.z }));
    addRibbon(buffers.pier, pts3, pier.halfWidth, 0.08, 10);

    let acc = 0;
    for (let i = 0; i < pier.points.length - 1; i++) {
      const a = pier.points[i];
      const b = pier.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / (segLen || 1);
      const dz = (b.z - a.z) / (segLen || 1);
      const nx = -dz;
      const nz = dx;
      const steps = Math.max(1, Math.floor(segLen / 12));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        if (s > 0 || acc === 0) {
          for (const side of [-1, 1]) {
            const pilX = px + nx * side * Math.max(1.5, pier.halfWidth - 0.8);
            const pilZ = pz + nz * side * Math.max(1.5, pier.halfWidth - 0.8);
            const h = pier.deckY + 6.0;
            dummy.position.set(pilX, pier.deckY - h * 0.5, pilZ);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.45, h, 0.45);
            dummy.updateMatrix();
            pilingMatrices.push(dummy.matrix.clone());
          }
        }
        acc += 1;
      }
    }
  }

  const mats: Record<RoadMaterialKind, THREE.Material> = {
    brick: new THREE.MeshStandardMaterial({
      map: textures.brickRoad,
      normalMap: textures.brickNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.brickRoughness,
      roughness: 1.0,
      metalness: 0.04,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      map: textures.asphaltRoad,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: textures.asphaltRoughness,
      roughness: 1.0,
      metalness: 0.06,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    dirt: new THREE.MeshStandardMaterial({
      map: textures.dirtRoad,
      normalMap: textures.dirtNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    pier: new THREE.MeshStandardMaterial({
      map: textures.pierDeck,
      normalMap: textures.pierNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  };

  for (const kind of ['dirt', 'asphalt', 'brick', 'pier'] as RoadMaterialKind[]) {
    const mesh = buildMeshFromBuffers(buffers[kind], mats[kind], `Roads_${kind}`, true, false);
    if (mesh) group.add(mesh);
  }

  // Raised concrete sidewalks
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkColor,
    normalMap: textures.sidewalkNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const sidewalkMesh = buildMeshFromBuffers(sidewalkBuf, sidewalkMat, 'SidewalksMesh', true, true);
  if (sidewalkMesh) group.add(sidewalkMesh);

  // Crescent Ave whitewashed seawall + terracotta coping cap
  if (seawallMatrices.length > 0) {
    const swGeo = new THREE.BoxGeometry(1, 1, 1);
    const swMat = new THREE.MeshStandardMaterial({
      map: textures.stuccoColor,
      normalMap: textures.stuccoNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: 0xf6f0e6,
      roughness: 0.78,
    });
    const swMesh = new THREE.InstancedMesh(swGeo, swMat, seawallMatrices.length);
    swMesh.name = 'CrescentSeawall';
    seawallMatrices.forEach((m, i) => swMesh.setMatrixAt(i, m));
    swMesh.instanceMatrix.needsUpdate = true;
    swMesh.castShadow = true;
    swMesh.receiveShadow = true;
    group.add(swMesh);

    const capMat = new THREE.MeshStandardMaterial({ color: 0xb95c3f, roughness: 0.7 });
    const capMesh = new THREE.InstancedMesh(swGeo, capMat, seawallCapMatrices.length);
    capMesh.name = 'CrescentSeawallCoping';
    seawallCapMatrices.forEach((m, i) => capMesh.setMatrixAt(i, m));
    capMesh.instanceMatrix.needsUpdate = true;
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    group.add(capMesh);
  }

  if (guardRailMatrices.length > 0) {
    const grGeo = new THREE.BoxGeometry(1, 1, 1);
    const grMat = new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.58, metalness: 0.12 });
    const grMesh = new THREE.InstancedMesh(grGeo, grMat, guardRailMatrices.length);
    grMesh.name = 'CoastalGuardrails';
    guardRailMatrices.forEach((m, i) => grMesh.setMatrixAt(i, m));
    grMesh.instanceMatrix.needsUpdate = true;
    grMesh.receiveShadow = true;
    grMesh.castShadow = true;
    group.add(grMesh);
  }

  if (pilingMatrices.length > 0) {
    const pilGeo = new THREE.CylinderGeometry(0.5, 0.52, 1, 8);
    const pilMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2d, roughness: 0.95 });
    const pilMesh = new THREE.InstancedMesh(pilGeo, pilMat, pilingMatrices.length);
    pilMesh.name = 'PierPilings';
    pilingMatrices.forEach((m, i) => pilMesh.setMatrixAt(i, m));
    pilMesh.instanceMatrix.needsUpdate = true;
    group.add(pilMesh);
  }

  return group;
}
