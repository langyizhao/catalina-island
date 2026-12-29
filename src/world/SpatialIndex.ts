import type { ClosestRoadResult, CollisionResult, ProcessedBuilding, ProcessedPier, ProcessedRoad } from './types.ts';

interface RoadSeg {
  road: ProcessedRoad;
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  dirX: number;
  dirZ: number;
  lenSq: number;
}

interface PierEntry {
  pier: ProcessedPier;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function pointToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  }
  const cx = ax + t * abx;
  const cz = az + t * abz;
  const dx = px - cx;
  const dz = pz - cz;
  return { t, cx, cz, distSq: dx * dx + dz * dz };
}

function pointInPolygon(px: number, pz: number, pts: { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export class RoadSpatialIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<string, RoadSeg[]>();
  private readonly pierEntries: PierEntry[] = [];

  constructor(roads: ProcessedRoad[], piers: ProcessedPier[], cellSize = 16) {
    this.cellSize = cellSize;

    for (const road of roads) {
      if (!road.drivable) continue;
      const pts = road.points;
      const pad = road.halfWidth + 9.5;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const lenSq = abx * abx + abz * abz;
        const len = Math.sqrt(lenSq) || 1;
        const seg: RoadSeg = {
          road,
          ax: a.x,
          az: a.z,
          ay: a.y,
          bx: b.x,
          bz: b.z,
          by: b.y,
          dirX: abx / len,
          dirZ: abz / len,
          lenSq,
        };
        const minCx = Math.floor((Math.min(a.x, b.x) - pad) / cellSize);
        const maxCx = Math.floor((Math.max(a.x, b.x) + pad) / cellSize);
        const minCz = Math.floor((Math.min(a.z, b.z) - pad) / cellSize);
        const maxCz = Math.floor((Math.max(a.z, b.z) + pad) / cellSize);
        for (let cz = minCz; cz <= maxCz; cz++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            const key = `${cx},${cz}`;
            let list = this.cells.get(key);
            if (!list) {
              list = [];
              this.cells.set(key, list);
            }
            list.push(seg);
          }
        }
      }
    }

    for (const pier of piers) {
      if (pier.kind === 'breakwater') continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      const pad = pier.halfWidth + 2;
      for (const p of pier.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      this.pierEntries.push({
        pier,
        minX: minX - pad,
        maxX: maxX + pad,
        minZ: minZ - pad,
        maxZ: maxZ + pad,
      });
    }
  }

  getPierAt(x: number, z: number): ProcessedPier | null {
    for (const entry of this.pierEntries) {
      if (x < entry.minX || x > entry.maxX || z < entry.minZ || z > entry.maxZ) continue;
      const p = entry.pier;
      if (p.isPolygon) {
        if (pointInPolygon(x, z, p.points)) return p;
      }
      const hwSq = p.halfWidth * p.halfWidth;
      for (let i = 0; i < p.points.length - 1; i++) {
        const a = p.points[i];
        const b = p.points[i + 1];
        const { distSq } = pointToSegment(x, z, a.x, a.z, b.x, b.z);
        if (distSq <= hwSq) return p;
      }
    }
    return null;
  }

  findClosestRoad(x: number, z: number): ClosestRoadResult | null {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const list = this.cells.get(`${cx},${cz}`);
    if (!list || list.length === 0) return null;

    let bestDistSq = Infinity;
    let bestSeg: RoadSeg | null = null;
    let bestT = 0;
    let bestCx = 0;
    let bestCz = 0;

    for (let i = 0; i < list.length; i++) {
      const seg = list[i];
      const { t, cx: scx, cz: scz, distSq } = pointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSeg = seg;
        bestT = t;
        bestCx = scx;
        bestCz = scz;
      }
    }

    if (!bestSeg) return null;
    const roadY = bestSeg.ay + (bestSeg.by - bestSeg.ay) * bestT;
    return {
      road: bestSeg.road,
      dist: Math.sqrt(bestDistSq),
      roadY,
      halfWidth: bestSeg.road.halfWidth,
      closestX: bestCx,
      closestZ: bestCz,
      dirX: bestSeg.dirX,
      dirZ: bestSeg.dirZ,
    };
  }

  findClosestRoadExpanded(x: number, z: number, maxRadius = 250): ClosestRoadResult | null {
    const cellRadius = Math.ceil(maxRadius / this.cellSize);
    const ccx = Math.floor(x / this.cellSize);
    const ccz = Math.floor(z / this.cellSize);

    let bestDistSq = maxRadius * maxRadius;
    let bestSeg: RoadSeg | null = null;
    let bestT = 0;
    let bestCx = 0;
    let bestCz = 0;

    // Fast path: expand rings until hit
    for (let r = 0; r <= cellRadius; r++) {
      let foundInRing = false;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const list = this.cells.get(`${ccx + dx},${ccz + dz}`);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const seg = list[i];
            const { t, cx: scx, cz: scz, distSq } = pointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);
            if (distSq < bestDistSq) {
              bestDistSq = distSq;
              bestSeg = seg;
              bestT = t;
              bestCx = scx;
              bestCz = scz;
              foundInRing = true;
            }
          }
        }
      }
      if (bestSeg && !foundInRing && r * this.cellSize > Math.sqrt(bestDistSq) + this.cellSize) {
        break;
      }
    }

    const foundSeg = bestSeg as RoadSeg | null;
    if (!foundSeg) return null;
    const roadY = foundSeg.ay + (foundSeg.by - foundSeg.ay) * bestT;
    return {
      road: foundSeg.road,
      dist: Math.sqrt(bestDistSq),
      roadY,
      halfWidth: foundSeg.road.halfWidth,
      closestX: bestCx,
      closestZ: bestCz,
      dirX: foundSeg.dirX,
      dirZ: foundSeg.dirZ,
    };
  }
}

export class BuildingSpatialIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<string, ProcessedBuilding[]>();

  constructor(buildings: ProcessedBuilding[], cellSize = 16) {
    this.cellSize = cellSize;
    for (const b of buildings) {
      const minCx = Math.floor((b.minX - 2) / cellSize);
      const maxCx = Math.floor((b.maxX + 2) / cellSize);
      const minCz = Math.floor((b.minZ - 2) / cellSize);
      const maxCz = Math.floor((b.maxZ + 2) / cellSize);
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = `${cx},${cz}`;
          let list = this.cells.get(key);
          if (!list) {
            list = [];
            this.cells.set(key, list);
          }
          list.push(b);
        }
      }
    }
  }

  resolveCollision(x: number, z: number, radius: number): CollisionResult {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const candidates = this.cells.get(`${cx},${cz}`);
    if (!candidates || candidates.length === 0) {
      return { x, z, hit: false, normalX: 0, normalZ: 0 };
    }

    let rx = x;
    let rz = z;
    let hit = false;
    let nx = 0;
    let nz = 0;
    const seen = new Set<number>();

    for (const b of candidates) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      if (rx < b.minX - radius || rx > b.maxX + radius || rz < b.minZ - radius || rz > b.maxZ + radius) {
        continue;
      }

      const pts = b.points;
      const inside = pointInPolygon(rx, rz, pts);

      let minDistSq = Infinity;
      let bestCx = rx;
      let bestCz = rz;

      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const c = pts[(i + 1) % pts.length];
        const { cx: scx, cz: scz, distSq } = pointToSegment(rx, rz, a.x, a.z, c.x, c.z);
        if (distSq < minDistSq) {
          minDistSq = distSq;
          bestCx = scx;
          bestCz = scz;
        }
      }

      const dist = Math.sqrt(minDistSq);
      if (inside) {
        hit = true;
        let dx = bestCx - rx;
        let dz = bestCz - rz;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len;
        dz /= len;
        rx = bestCx + dx * radius;
        rz = bestCz + dz * radius;
        nx = dx;
        nz = dz;
      } else if (dist < radius && dist > 1e-6) {
        hit = true;
        const dx = (rx - bestCx) / dist;
        const dz = (rz - bestCz) / dist;
        const push = radius - dist;
        rx += dx * push;
        rz += dz * push;
        nx = dx;
        nz = dz;
      }
    }

    return { x: rx, z: rz, hit, normalX: nx, normalZ: nz };
  }
}
