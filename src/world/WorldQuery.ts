import { latLonToWorld } from '../geo/projection.ts';
import { ElevationGrid } from './ElevationGrid.ts';
import { buildPlaceCatalog, type CatalinaPlace } from './PlaceCatalog.ts';
import { BuildingSpatialIndex, RoadSpatialIndex } from './SpatialIndex.ts';
import type {
  ClosestRoadResult,
  CollisionResult,
  ProcessedBuilding,
  ProcessedPier,
  ProcessedPoi,
  ProcessedRoad,
  RawCatalinaWorld,
  RoadMaterialKind,
  RoadVertex,
  WorldManifest,
} from './types.ts';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function classifyRoadMaterial(name: string, highway: string, surface: string): RoadMaterialKind {
  const lower = name.toLowerCase();
  const sLower = surface.toLowerCase();
  if (lower.includes('pleasure pier') || lower.includes('cabrillo mole')) return 'pier';
  if (
    lower.includes('crescent ave') ||
    lower.includes('crescent avenue') ||
    lower.includes('metropole') && highway === 'pedestrian' ||
    highway === 'pedestrian' ||
    sLower.includes('brick') ||
    sLower.includes('paver') ||
    sLower.includes('cobblestone')
  ) {
    return 'brick';
  }
  if (
    highway === 'track' ||
    highway === 'path' ||
    sLower === 'unpaved' ||
    sLower === 'gravel' ||
    sLower === 'dirt' ||
    sLower === 'ground' ||
    sLower === 'earth' ||
    sLower === 'sand'
  ) {
    return 'dirt';
  }
  return 'asphalt';
}

function resamplePolyline(points: { x: number; z: number }[], maxStep = 5.5, minStep = 1.2): { x: number; z: number }[] {
  if (points.length < 2) return points;
  const out: { x: number; z: number }[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < minStep && i < points.length - 2) continue;
    const steps = Math.max(1, Math.ceil(dist / maxStep));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

export class WorldQuery {
  readonly manifest: WorldManifest;
  readonly elevation: ElevationGrid;
  readonly roads: ProcessedRoad[] = [];
  readonly buildings: ProcessedBuilding[] = [];
  readonly piers: ProcessedPier[] = [];
  readonly helipads: { id: number; name: string; x: number; z: number; lat: number; lon: number }[] = [];
  readonly trees: { x: number; z: number }[] = [];
  readonly pois: ProcessedPoi[] = [];
  readonly roadIndex: RoadSpatialIndex;
  readonly buildingIndex: BuildingSpatialIndex;
  readonly places: CatalinaPlace[];

  constructor(
    manifest: WorldManifest,
    islandDem: Float32Array,
    avalonDem: Float32Array,
    rawWorld: RawCatalinaWorld
  ) {
    this.manifest = manifest;
    this.elevation = new ElevationGrid(manifest.dems.island, islandDem, manifest.dems.avalon, avalonDem);

    // 1. Process piers first so deck heights exist
    for (const raw of rawWorld.piers) {
      const pts = raw.points.map(([lat, lon]) => latLonToWorld(lat, lon));
      if (pts.length < 2) continue;
      let sumElev = 0;
      for (const p of pts) {
        sumElev += Math.max(0, this.elevation.sampleRawElevation(p.x, p.z));
      }
      const avgElev = sumElev / pts.length;
      const isBreakwater = raw.kind === 'breakwater';
      const deckY = isBreakwater ? Math.max(2.0, avgElev) : 2.55;
      this.piers.push({
        id: raw.id,
        name: raw.name,
        kind: raw.kind,
        isPolygon: raw.isPolygon,
        width: raw.width,
        halfWidth: raw.width * 0.5,
        deckY,
        points: pts,
      });
    }

    // 2. Process roads: resample, smooth longitudinal elevation, clamp waterfront >= 2.2m
    for (const raw of rawWorld.roads) {
      const rawPts = raw.points.map(([lat, lon]) => latLonToWorld(lat, lon));
      const resampled = resamplePolyline(rawPts, 5.5, 1.2);
      if (resampled.length < 2) continue;

      const materialKind = classifyRoadMaterial(raw.name, raw.highway, raw.surface);
      const rawY = resampled.map((p) => this.elevation.sampleRawElevation(p.x, p.z));
      const vertices: RoadVertex[] = [];
      for (let i = 0; i < resampled.length; i++) {
        let y: number;
        if (materialKind === 'pier') {
          y = 2.55;
        } else {
          let sum = 0;
          let count = 0;
          for (let k = -2; k <= 2; k++) {
            const j = Math.max(0, Math.min(resampled.length - 1, i + k));
            sum += rawY[j];
            count++;
          }
          y = Math.max(2.2, sum / count);
          // Prevent unnamed dock footways or waterfront roads from spiking upward over coastal water
          if (raw.highway === 'footway' && rawY[i] < 0.5) {
            y = 2.5;
          }
        }
        vertices.push({ x: resampled[i].x, z: resampled[i].z, y });
      }

      this.roads.push({
        id: raw.id,
        name: raw.name,
        highway: raw.highway,
        surface: raw.surface,
        materialKind,
        width: raw.width,
        halfWidth: raw.width * 0.5,
        oneway: raw.oneway,
        drivable: raw.drivable,
        points: vertices,
      });
    }

    // 3. Process buildings
    for (const raw of rawWorld.buildings) {
      const pts = raw.footprint.map(([lat, lon]) => latLonToWorld(lat, lon));
      // Remove duplicate closing vertex
      if (pts.length >= 2) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (Math.hypot(first.x - last.x, first.z - last.z) < 0.15) {
          pts.pop();
        }
      }
      // Deduplicate tiny adjacent edges
      const clean: { x: number; z: number }[] = [];
      for (const p of pts) {
        if (clean.length === 0 || Math.hypot(p.x - clean[clean.length - 1].x, p.z - clean[clean.length - 1].z) >= 0.15) {
          clean.push(p);
        }
      }
      if (clean.length < 3) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let sumX = 0;
      let sumZ = 0;
      for (const p of clean) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
        sumX += p.x;
        sumZ += p.z;
      }

      this.buildings.push({
        id: raw.id,
        name: raw.name,
        type: raw.type,
        levels: raw.levels,
        height: raw.height,
        amenity: raw.amenity,
        tourism: raw.tourism,
        shop: raw.shop,
        points: clean,
        centroidX: sumX / clean.length,
        centroidZ: sumZ / clean.length,
        minX,
        maxX,
        minZ,
        maxZ,
      });
    }

    // 4. Helipads, trees, POIs
    for (const h of rawWorld.helipads) {
      const p = latLonToWorld(h.lat, h.lon);
      this.helipads.push({ id: h.id, name: h.name, x: p.x, z: p.z, lat: h.lat, lon: h.lon });
    }
    for (const [lat, lon] of rawWorld.trees) {
      this.trees.push(latLonToWorld(lat, lon));
    }
    for (const poi of rawWorld.pois) {
      const p = latLonToWorld(poi.lat, poi.lon);
      this.pois.push({ ...poi, x: p.x, z: p.z });
    }

    // 5. Spatial indices & unified place catalog
    this.roadIndex = new RoadSpatialIndex(this.roads, this.piers, 16);
    this.buildingIndex = new BuildingSpatialIndex(this.buildings, 16);
    this.places = buildPlaceCatalog(this);
  }

  sampleRawElevation(x: number, z: number): number {
    return this.elevation.sampleRawElevation(x, z);
  }

  getGroundInfo(x: number, z: number): { y: number; onPier: boolean; onRoad: boolean; roadName: string } {
    const pier = this.roadIndex.getPierAt(x, z);
    if (pier) {
      return { y: pier.deckY, onPier: true, onRoad: true, roadName: pier.name };
    }

    const rawElev = this.elevation.sampleRawElevation(x, z);
    const closest = this.roadIndex.findClosestRoad(x, z);
    if (closest) {
      const flatR = closest.halfWidth + 0.6;
      const blendR = closest.halfWidth + 8.5;
      if (closest.dist <= flatR) {
        return {
          y: closest.roadY,
          onPier: false,
          onRoad: true,
          roadName: closest.road.name || '',
        };
      }
      if (closest.dist < blendR) {
        const t = smoothstep(flatR, blendR, closest.dist);
        return {
          y: closest.roadY + (rawElev - closest.roadY) * t,
          onPier: false,
          onRoad: false,
          roadName: closest.road.name || '',
        };
      }
    }

    return { y: rawElev, onPier: false, onRoad: false, roadName: '' };
  }

  getGroundHeight(x: number, z: number): number {
    return this.getGroundInfo(x, z).y;
  }

  getSurfaceNormal(x: number, z: number): { x: number; y: number; z: number } {
    const eps = 0.6;
    const hL = this.getGroundHeight(x - eps, z);
    const hR = this.getGroundHeight(x + eps, z);
    const hD = this.getGroundHeight(x, z - eps);
    const hU = this.getGroundHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  isWater(x: number, z: number): boolean {
    const info = this.getGroundInfo(x, z);
    return !info.onPier && info.y < 0.15;
  }

  resolveBuildingCollision(x: number, z: number, radius: number): CollisionResult {
    return this.buildingIndex.resolveCollision(x, z, radius);
  }

  findNearestDrivableRoad(x: number, z: number, maxRadius = 250): ClosestRoadResult | null {
    return this.roadIndex.findClosestRoadExpanded(x, z, maxRadius);
  }

  findNearestNamedRoad(x: number, z: number, maxRadius = 60): string {
    const closest = this.roadIndex.findClosestRoadExpanded(x, z, maxRadius);
    if (closest && closest.road.name) return closest.road.name;
    return 'Catalina Island';
  }

  findNearestLandmark(x: number, z: number): { name: string; distance: number; place?: CatalinaPlace } {
    if (this.places.length === 0) {
      return { name: 'Avalon Bay', distance: 0 };
    }

    let best: CatalinaPlace = this.places[0];
    let bestScore = Infinity;
    let bestDist = Infinity;

    for (const p of this.places) {
      const d = Math.hypot(p.x - x, p.z - z);
      const score = d < 75 ? d - p.priority * 2.5 : d / (0.5 + p.priority * 0.16);
      if (score < bestScore) {
        bestScore = score;
        best = p;
        bestDist = d;
      }
    }

    return { name: best.name, distance: bestDist, place: best };
  }
}
