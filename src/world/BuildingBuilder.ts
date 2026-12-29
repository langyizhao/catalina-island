import * as THREE from 'three';
import { latLonToWorld } from '../geo/projection.ts';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import type { WorldQuery } from './WorldQuery.ts';

function signedArea(pts: { x: number; z: number }[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area * 0.5;
}

function hashId(id: number): number {
  let h = (id * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507) >>> 0;
  return (h >>> 0) / 4294967295;
}

// Warm coastal Catalina stucco/clapboard tints (kept light so atlas colors shine cleanly)
const WALL_PALETTE = [
  0xffffff, // pure sunlit ivory/atlas native
  0xfbf3e6, // warm cream
  0xf6e9d5, // sunlit sand
  0xf5ddd0, // soft coral blush
  0xe7f1f0, // coastal seafoam
  0xf8ecd8, // honey adobe
];

const ROOF_PALETTE = [
  0xd46a49, // classic terracotta
  0xc35c3e, // aged clay
  0xd97652, // sunlit barrel tile
  0xb24f36, // deep spanish red
];

const HERO_EXCLUSION_ZONES = [
  { lat: 33.348948, lon: -118.325917, radius: 42 }, // Catalina Casino
  { lat: 33.323586, lon: -118.342088, radius: 44 }, // Wrigley Memorial
  { lat: 33.347614, lon: -118.328363, radius: 10 }, // Chimes Tower
];

export interface BuildingsResult {
  group: THREE.Group;
  wallMaterial: THREE.MeshStandardMaterial;
}

function pushQuad(
  pos: number[],
  norm: number[],
  uv: number[],
  col: number[],
  idx: number[],
  ax: number,
  az: number,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  nx: number,
  nz: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  r: number,
  g: number,
  b: number,
  bottomShade = 1.0
) {
  const base = pos.length / 3;
  pos.push(
    ax, y0, az,
    cx, y0, cz,
    cx, y1, cz,
    ax, y1, az
  );
  norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
  uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  col.push(
    r * bottomShade, g * bottomShade, b * bottomShade,
    r * bottomShade, g * bottomShade, b * bottomShade,
    r, g, b,
    r, g, b
  );
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Offsets polygon vertices outward by `offsetMeters` along mitered edge bisectors
 * so pitched terracotta roofs overhang walls cleanly and cast real eaves shadows.
 */
function offsetPolygonOutward(pts: { x: number; z: number }[], offsetMeters: number): { x: number; z: number }[] {
  const n = pts.length;
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const e1x = curr.x - prev.x;
    const e1z = curr.z - prev.z;
    const l1 = Math.hypot(e1x, e1z) || 1;
    const n1x = e1z / l1;
    const n1z = -e1x / l1;

    const e2x = next.x - curr.x;
    const e2z = next.z - curr.z;
    const l2 = Math.hypot(e2x, e2z) || 1;
    const n2x = e2z / l2;
    const n2z = -e2x / l2;

    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-3) {
      out.push({ x: curr.x + n1x * offsetMeters, z: curr.z + n1z * offsetMeters });
    } else {
      bx /= bl;
      bz /= bl;
      const dot = Math.max(0.55, bx * n1x + bz * n1z);
      const dist = Math.min(offsetMeters * 1.6, offsetMeters / dot);
      out.push({ x: curr.x + bx * dist, z: curr.z + bz * dist });
    }
  }
  return out;
}

export function buildBuildingsGroup(world: WorldQuery, textures: ProceduralTextureSet): BuildingsResult {
  const group = new THREE.Group();
  group.name = 'CatalinaBuildings';

  const heroZones = HERO_EXCLUSION_ZONES.map((h) => {
    const p = latLonToWorld(h.lat, h.lon);
    return { x: p.x, z: p.z, rSq: h.radius * h.radius };
  });

  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];
  const wallCol: number[] = [];
  const wallLit: number[] = [];
  const wallIdx: number[] = [];

  const plinthPos: number[] = [];
  const plinthNorm: number[] = [];
  const plinthUv: number[] = [];
  const plinthCol: number[] = [];
  const plinthIdx: number[] = [];

  const roofPos: number[] = [];
  const roofNorm: number[] = [];
  const roofUv: number[] = [];
  const roofCol: number[] = [];
  const roofIdx: number[] = [];

  const tempColor = new THREE.Color();

  for (const b of world.buildings) {
    const lowerName = b.name.toLowerCase();
    if (lowerName.includes('catalina casino') || lowerName.includes('wrigley memorial')) continue;
    let inHero = false;
    for (const hz of heroZones) {
      const dx = b.centroidX - hz.x;
      const dz = b.centroidZ - hz.z;
      if (dx * dx + dz * dz < hz.rSq) {
        inHero = true;
        break;
      }
    }
    if (inHero) continue;

    // Ensure CCW winding in XZ (viewed from +Y looking down, area < 0 is CCW)
    const pts = b.points.slice();
    if (signedArea(pts) > 0) pts.reverse();
    if (pts.length < 3) continue;

    // Detect buildings sitting on piers (e.g. Green Pleasure Pier kiosks)
    const centerInfo = world.getGroundInfo(b.centroidX, b.centroidZ);
    let onPier = centerInfo.onPier;
    let pierDeckY = centerInfo.y;
    if (!onPier) {
      for (const p of pts) {
        const pi = world.getGroundInfo(p.x, p.z);
        if (pi.onPier) {
          onPier = true;
          pierDeckY = pi.y;
          break;
        }
      }
    }

    const r = hashId(b.id);
    const isCommercial =
      b.type === 'commercial' ||
      b.type === 'retail' ||
      b.type === 'hotel' ||
      b.type === 'apartments' ||
      b.type === 'public' ||
      b.type === 'civic' ||
      b.shop !== '' ||
      b.tourism === 'hotel' ||
      b.amenity !== '';

    let plinthBotY: number;
    let floor0Y: number;
    let roofY: number;
    let styleCol: number;

    if (onPier) {
      plinthBotY = pierDeckY - 0.15;
      floor0Y = pierDeckY - 0.1;
      roofY = pierDeckY + Math.min(b.height, 4.3);
      styleCol = b.id % 2 === 0 ? 0 : 2;
      tempColor.setHex(b.id % 2 === 0 ? 0x8cc2a6 : 0xffffff);
    } else {
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        const gy = world.getGroundHeight(p.x, p.z);
        if (gy < minY) minY = gy;
        if (gy > maxY) maxY = gy;
      }
      plinthBotY = minY - 3.0;
      // Street-level ground floor starts cleanly at ground level (no sunken doorways!)
      floor0Y = Math.max(minY, maxY - 1.4) + 0.05;
      roofY = Math.max(floor0Y + 3.6, minY + b.height);

      // Select one of the 4 atlas architectural styles deterministically
      if (isCommercial) {
        styleCol = r > 0.36 ? 0 : 3; // Boutique with awning OR Historic Art Deco
      } else {
        styleCol = r > 0.42 ? 1 : 2; // Mediterranean Stucco Villa OR Coastal Clapboard
      }
      tempColor.setHex(styleCol === 2 ? 0xffffff : WALL_PALETTE[Math.floor(r * WALL_PALETTE.length)]);
    }

    const wr = tempColor.r;
    const wg = tempColor.g;
    const wb = tempColor.b;

    const uMin = styleCol * 0.25 + 0.004;
    const uMax = (styleCol + 1) * 0.25 - 0.004;
    const uSpan = uMax - uMin;
    const floor1Y = Math.min(roofY, floor0Y + 3.4);

    // Emit walls split horizontally into <=6.4m chunks (1-2 window bays) to prevent UV bleed
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const ex = c.x - a.x;
      const ez = c.z - a.z;
      const edgeLen = Math.hypot(ex, ez);
      if (edgeLen < 0.15) continue;

      const nx = ez / edgeLen;
      const nz = -ex / edgeLen;

      // Travertine/stone foundation plinth below street-level floor0Y (non-pier buildings)
      if (!onPier && floor0Y > plinthBotY + 0.1) {
        pushQuad(
          plinthPos, plinthNorm, plinthUv, plinthCol, plinthIdx,
          a.x, a.z, c.x, c.z,
          plinthBotY, floor0Y,
          nx, nz,
          0, edgeLen / 4, 0, (floor0Y - plinthBotY) / 4,
          0.78, 0.75, 0.69,
          0.72
        );
      }

      const chunks = Math.max(1, Math.ceil(edgeLen / 6.4));
      for (let k = 0; k < chunks; k++) {
        const t0 = k / chunks;
        const t1 = (k + 1) / chunks;
        const ax = a.x + ex * t0;
        const az = a.z + ez * t0;
        const cx = a.x + ex * t1;
        const cz = a.z + ez * t1;
        const chunkLen = edgeLen / chunks;
        const chunkU = uMin + Math.min(1, chunkLen / 6.4) * uSpan;

        // Deterministic per-bay night window glow factor (~50% lit, varied brightness)
        const baySeed0 = hashId(b.id * 977 + i * 131 + k * 37);
        const lit0 = isCommercial
          ? baySeed0 < 0.25 ? 0.12 : baySeed0 < 0.55 ? 0.62 : 1.05
          : baySeed0 < 0.48 ? 0.06 : baySeed0 < 0.78 ? 0.55 : 1.0;

        // Ground-floor row: UV V ∈ [0.005, 0.245] (with subtle baked base AO)
        pushQuad(
          wallPos, wallNorm, wallUv, wallCol, wallIdx,
          ax, az, cx, cz,
          floor0Y, floor1Y,
          nx, nz,
          uMin, chunkU, 0.005, 0.245,
          wr, wg, wb,
          0.72
        );
        wallLit.push(lit0, lit0, lit0, lit0);

        // Upper stories in integer bands (each 3.2m = 1 row in V ∈ [0.255, 0.995])
        let curY = floor1Y;
        let bandIdx = 1;
        while (roofY > curY + 0.65) {
          const storiesLeft = Math.max(1, Math.min(3, Math.round((roofY - curY) / 3.2)));
          const bandTop = Math.min(roofY, curY + storiesLeft * 3.2);
          const vTop = 0.255 + (storiesLeft / 3) * (0.995 - 0.255);
          const baySeedU = hashId(b.id * 1301 + i * 173 + k * 53 + bandIdx * 29);
          const litU = baySeedU < 0.46 ? 0.06 : baySeedU < 0.76 ? 0.52 : 1.0;
          pushQuad(
            wallPos, wallNorm, wallUv, wallCol, wallIdx,
            ax, az, cx, cz,
            curY, bandTop,
            nx, nz,
            uMin, chunkU, 0.255, vTop,
            wr, wg, wb
          );
          wallLit.push(litU, litU, litU, litU);
          curY = bandTop;
          bandIdx++;
        }
      }
    }

    // Build roofs: projecting overhanging Spanish tile eaves (residential) OR raised parapet rim (commercial)
    const rColor = new THREE.Color(ROOF_PALETTE[Math.floor(((r * 17) % 1) * ROOF_PALETTE.length)]);

    if (!isCommercial && pts.length <= 6) {
      const eavePts = offsetPolygonOutward(pts, 0.34);
      const ridgeH = Math.min(2.7, Math.max(1.3, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) * 0.13));
      const peakY = roofY + ridgeH;

      for (let i = 0; i < eavePts.length; i++) {
        const a = eavePts[i];
        const c = eavePts[(i + 1) % eavePts.length];
        const ux = c.x - a.x;
        const uz = c.z - a.z;
        const vx = b.centroidX - a.x;
        const vy = peakY - roofY;
        const vz = b.centroidZ - a.z;
        let nx = uz * vy;
        let ny = vz * ux - vx * uz;
        let nz = -ux * vy;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        const base = roofPos.length / 3;
        roofPos.push(a.x, roofY, a.z, c.x, roofY, c.z, b.centroidX, peakY, b.centroidZ);
        roofNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
        roofUv.push(a.x * 0.26, a.z * 0.26, c.x * 0.26, c.z * 0.26, b.centroidX * 0.26, b.centroidZ * 0.26);
        roofCol.push(rColor.r, rColor.g, rColor.b, rColor.r, rColor.g, rColor.b, rColor.r, rColor.g, rColor.b);
        roofIdx.push(base, base + 2, base + 1);
      }
    } else {
      const contour = pts.map((p) => new THREE.Vector2(p.x, p.z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const base = roofPos.length / 3;
      const flatTint = isCommercial ? 0xd2c7b8 : 0xc26546;
      tempColor.setHex(flatTint);
      for (const p of pts) {
        roofPos.push(p.x, roofY, p.z);
        roofNorm.push(0, 1, 0);
        roofUv.push(p.x * 0.16, p.z * 0.16);
        roofCol.push(tempColor.r, tempColor.g, tempColor.b);
      }
      for (const [i0, i1, i2] of tris) {
        const p0 = pts[i0];
        const p1 = pts[i1];
        const p2 = pts[i2];
        const crossY = (p1.z - p0.z) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.z - p0.z);
        if (crossY >= 0) roofIdx.push(base + i0, base + i1, base + i2);
        else roofIdx.push(base + i0, base + i2, base + i1);
      }

      // 0.42m raised commercial parapet rim with terracotta coping lip
      const parapetTop = roofY + 0.42;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const c = pts[(i + 1) % pts.length];
        const ex = c.x - a.x;
        const ez = c.z - a.z;
        const edgeLen = Math.hypot(ex, ez);
        if (edgeLen < 0.2) continue;
        const nx = ez / edgeLen;
        const nz = -ex / edgeLen;
        pushQuad(
          plinthPos, plinthNorm, plinthUv, plinthCol, plinthIdx,
          a.x, a.z, c.x, c.z,
          roofY, parapetTop,
          nx, nz,
          0, edgeLen / 4, 0, 0.25,
          0.76, 0.40, 0.28 // warm terracotta parapet cap
        );
      }
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
  wallGeo.setAttribute('aLitFactor', new THREE.Float32BufferAttribute(wallLit, 1));
  wallGeo.setIndex(wallIdx);

  const wallMaterial = new THREE.MeshStandardMaterial({
    map: textures.facadeColor,
    normalMap: textures.facadeNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.facadeRoughness,
    roughness: 1.0,
    metalness: 0.08,
    emissive: new THREE.Color(0xffca7a),
    emissiveMap: textures.facadeEmissive,
    emissiveIntensity: 0.0,
    vertexColors: true,
  });

  wallMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aLitFactor;
         varying float vLitFactor;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vLitFactor = aLitFactor;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying float vLitFactor;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance *= vLitFactor;`
      );
  };

  const wallMesh = new THREE.Mesh(wallGeo, wallMaterial);
  wallMesh.name = 'BuildingWalls';
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  const plinthGeo = new THREE.BufferGeometry();
  plinthGeo.setAttribute('position', new THREE.Float32BufferAttribute(plinthPos, 3));
  plinthGeo.setAttribute('normal', new THREE.Float32BufferAttribute(plinthNorm, 3));
  plinthGeo.setAttribute('uv', new THREE.Float32BufferAttribute(plinthUv, 2));
  plinthGeo.setAttribute('color', new THREE.Float32BufferAttribute(plinthCol, 3));
  plinthGeo.setIndex(plinthIdx);

  const plinthMesh = new THREE.Mesh(
    plinthGeo,
    new THREE.MeshStandardMaterial({
      map: textures.stuccoColor,
      normalMap: textures.stuccoNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );
  plinthMesh.name = 'BuildingPlinthsAndParapets';
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roofUv, 2));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roofCol, 3));
  roofGeo.setIndex(roofIdx);

  const roofMaterial = new THREE.MeshStandardMaterial({
    map: textures.tileRoof,
    normalMap: textures.tileRoofNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const roofMesh = new THREE.Mesh(roofGeo, roofMaterial);
  roofMesh.name = 'BuildingRoofs';
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;

  group.add(plinthMesh, wallMesh, roofMesh);
  return { group, wallMaterial };
}
