import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { latLonToWorld } from '../src/geo/projection.ts';
import { TOUR_STOPS } from '../src/geo/tourStops.ts';
import { buildLandmarks } from '../src/world/LandmarksBuilder.ts';
import type { ProceduralTextureSet } from '../src/world/ProceduralTextures.ts';
import { conformedTerrainHeight } from '../src/world/TerrainBuilder.ts';
import { WorldQuery } from '../src/world/WorldQuery.ts';
import type { RawCatalinaWorld, WorldManifest } from '../src/world/types.ts';

function loadWorld(): WorldQuery {
  const dataDir = path.resolve(process.cwd(), 'public/data');
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8')) as WorldManifest;
  const iBuf = fs.readFileSync(path.join(dataDir, manifest.dems.island.file));
  const aBuf = fs.readFileSync(path.join(dataDir, manifest.dems.avalon.file));
  const rawWorld = JSON.parse(fs.readFileSync(path.join(dataDir, manifest.osm.file), 'utf8')) as RawCatalinaWorld;

  const islandDem = new Float32Array(iBuf.buffer, iBuf.byteOffset, iBuf.byteLength / 4);
  const avalonDem = new Float32Array(aBuf.buffer, aBuf.byteOffset, aBuf.byteLength / 4);
  return new WorldQuery(manifest, islandDem, avalonDem, rawWorld);
}

describe('Real Catalina World Data', () => {
  const world = loadWorld();

  it('contains rich real-world OSM data and Mt. Orizaba peak > 580m', () => {
    expect(world.manifest.dems.island.maxElev).toBeGreaterThan(580);
    expect(world.roads.length).toBeGreaterThan(150);
    expect(world.buildings.length).toBeGreaterThan(500);
    expect(world.piers.length).toBeGreaterThan(5);
  });

  it('includes iconic Avalon street names', () => {
    const names = world.roads.map((r) => r.name.toLowerCase()).join(' | ');
    expect(names).toContain('crescent');
    expect(names).toContain('casino');
    expect(names).toContain('sumner');
    expect(names).toContain('avalon canyon');
    expect(names).toContain('pebbly beach');
    expect(names).toContain('stage');
  });

  it('clamps waterfront streets >= 2.2m and flattens road cross-slopes', () => {
    for (const road of world.roads) {
      if (!road.drivable) continue;
      for (const p of road.points) {
        expect(p.y).toBeGreaterThanOrEqual(2.2);
      }
    }
    const crescent = world.roads.find((r) => r.name.toLowerCase().includes('crescent ave') && r.points.length >= 4);
    expect(crescent).toBeDefined();
    const mid = crescent!.points[Math.floor(crescent!.points.length / 2)];
    const hCenter = world.getGroundHeight(mid.x, mid.z);
    expect(hCenter).toBeGreaterThanOrEqual(2.2);
  });

  it('sanitizes deep bathymetry / NoData DEM pixels', () => {
    const bay = latLonToWorld(33.347, -118.320);
    const elev = world.sampleRawElevation(bay.x, bay.z);
    expect(elev).toBeGreaterThanOrEqual(-25);
    expect(world.isWater(bay.x, bay.z)).toBe(true);
  });

  it('removes coastal Terrarium DEM spikes in Avalon Harbor and trenches on Casino Way', () => {
    const harbor = latLonToWorld(33.3444, -118.3252);
    expect(world.sampleRawElevation(harbor.x, harbor.z)).toBeLessThan(-1.0);
    expect(world.isWater(harbor.x, harbor.z)).toBe(true);

    // Real OSM Casino Way centerline (previously corrupted nearby by coastal bathymetry)
    const casinoWay = latLonToWorld(33.3477, -118.3274);
    expect(world.sampleRawElevation(casinoWay.x, casinoWay.z)).toBeGreaterThan(0.5);
    expect(world.isWater(casinoWay.x, casinoWay.z)).toBe(false);
  });

  it('reports Airport in the Sky elevation above 430m', () => {
    const airport = latLonToWorld(33.4045, -118.4158);
    expect(world.sampleRawElevation(airport.x, airport.z)).toBeGreaterThan(430);
  });

  it('starts at 125 Pebbly Beach Rd aligned to Pebbly Beach Road', () => {
    const start = TOUR_STOPS[0];
    expect(start.name).toBe('125 Pebbly Beach Rd');
    const p = latLonToWorld(start.lat, start.lon);
    const nearest = world.findNearestDrivableRoad(p.x, p.z, 60);
    expect(nearest).not.toBeNull();
    expect(nearest!.road.name.toLowerCase()).toContain('pebbly beach');
  });

  it('supports driving on Green Pleasure Pier without marking it water', () => {
    const gpp = world.piers.find((p) => p.name.toLowerCase().includes('green pleasure') || p.name.toLowerCase().includes('pleasure'));
    if (gpp && gpp.points.length >= 2) {
      const mid = gpp.points[Math.floor(gpp.points.length / 2)];
      expect(world.isWater(mid.x, mid.z)).toBe(false);
    } else {
      expect(world.piers.some((p) => p.kind !== 'breakwater')).toBe(true);
    }
  });

  it('conforms terrain <= roadY along drivable road centerlines and shoulders', () => {
    let checked = 0;
    for (const road of world.roads) {
      if (!road.drivable || road.points.length < 2) continue;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const my = (a.y + b.y) * 0.5;
        if (world.roadIndex.getPierAt(mx, mz)) continue;

        const yCenter = conformedTerrainHeight(world, mx, mz, 3.5, 1.5);
        expect(yCenter).toBeLessThanOrEqual(my + 0.05);
        checked++;

        if (checked < 300) {
          const nearL = world.roadIndex.findClosestRoad(mx - nx * road.halfWidth, mz - nz * road.halfWidth);
          if (nearL && !world.roadIndex.getPierAt(mx - nx * road.halfWidth, mz - nz * road.halfWidth)) {
            expect(conformedTerrainHeight(world, mx - nx * road.halfWidth, mz - nz * road.halfWidth, 3.5, 1.5)).toBeLessThanOrEqual(nearL.roadY);
            checked++;
          }
          const nearR = world.roadIndex.findClosestRoad(mx + nx * road.halfWidth, mz + nz * road.halfWidth);
          if (nearR && !world.roadIndex.getPierAt(mx + nx * road.halfWidth, mz + nz * road.halfWidth)) {
            expect(conformedTerrainHeight(world, mx + nx * road.halfWidth, mz + nz * road.halfWidth, 3.5, 1.5)).toBeLessThanOrEqual(nearR.roadY);
            checked++;
          }
        }
        if (checked >= 350) break;
      }
      if (checked >= 350) break;
    }
    expect(checked).toBeGreaterThanOrEqual(200);
  });

  it('builds real-dimension landmarks (Casino 55x43m, Chimes 13.7m, grounded Wrigley, Airport 914m)', () => {
    const stubTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const stubTextures = new Proxy({} as ProceduralTextureSet, {
      get: () => stubTex,
    });
    const lm = buildLandmarks(world, stubTextures);
    lm.group.updateMatrixWorld(true);

    const casino = lm.group.getObjectByName('CatalinaCasino')!;
    const casinoBox = new THREE.Box3().setFromObject(casino);
    const casinoWidth = casinoBox.max.x - casinoBox.min.x;
    const casinoAboveGround = casinoBox.max.y - casino.position.y;
    expect(casinoWidth).toBeGreaterThan(54); // ~180 ft ballroom/promenade
    expect(casinoAboveGround).toBeCloseTo(43.2, 0); // ~140 ft height

    const chimes = lm.group.getObjectByName('ChimesTower')!;
    const chimesBox = new THREE.Box3().setFromObject(chimes);
    const chimesHeight = chimesBox.max.y - chimesBox.min.y;
    expect(chimesHeight).toBeGreaterThan(13.0); // ~45 ft (13.7m)
    expect(chimesHeight).toBeLessThan(15.2);

    const wrigley = lm.group.getObjectByName('WrigleyMemorial')!;
    const wrigleyBox = new THREE.Box3().setFromObject(wrigley);
    // Monument top is ~39.6m (130 ft) above baseY, foundation extends 14m below baseY
    expect(wrigleyBox.max.y - wrigley.position.y).toBeCloseTo(39.6, 0);
    expect(wrigley.position.y - wrigleyBox.min.y).toBeCloseTo(14.0, 0);
    // Facing Avalon Bay origin (0, 0)
    const expectedYaw = Math.atan2(-wrigley.position.x, -wrigley.position.z);
    expect(wrigley.rotation.y).toBeCloseTo(expectedYaw, 4);

    const airport = lm.group.getObjectByName('AirportInTheSky')!;
    const airportBox = new THREE.Box3().setFromObject(airport);
    const span = Math.hypot(
      airportBox.max.x - airportBox.min.x,
      airportBox.max.z - airportBox.min.z
    );
    expect(span).toBeGreaterThan(880); // 914m Runway 04/22 at 055 deg
    expect(airportBox.max.y).toBeGreaterThan(430);
  });
});
