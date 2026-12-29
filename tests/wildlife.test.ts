import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { terrainSurfaceHeight } from '../src/world/TerrainBuilder.ts';
import { buildWildlife } from '../src/world/WildlifeBuilder.ts';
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

describe('Catalina Wildlife (Bison, Seagulls & Brown Pelicans)', () => {
  const world = loadWorld();
  const wildlife = buildWildlife(world);

  it('spawns wild bison herds strictly in the backcountry off roads and water', () => {
    expect(wildlife.counts.bison).toBeGreaterThanOrEqual(100);
    for (const b of wildlife.samplePositions.bison) {
      expect(Math.hypot(b.x, b.z)).toBeGreaterThan(550);
      expect(b.y).toBeGreaterThan(20);
      expect(world.isWater(b.x, b.z)).toBe(false);
      expect(world.roadIndex.getPierAt(b.x, b.z)).toBeNull();
      const near = world.roadIndex.findClosestRoad(b.x, b.z);
      if (near) {
        expect(near.dist).toBeGreaterThan(near.halfWidth + 2.5);
      }
    }
  });

  it('places seagulls and pelicans safely above water on beaches and piers', () => {
    expect(wildlife.counts.seagullsBeach).toBeGreaterThanOrEqual(50);
    expect(wildlife.counts.pelicansBeach).toBeGreaterThanOrEqual(25);
    for (const bird of wildlife.samplePositions.beachBirds) {
      expect(bird.y).toBeGreaterThanOrEqual(0.35);
    }
  });

  it('places floating seagulls and rafting pelicans in true coastal water', () => {
    expect(wildlife.counts.seagullsSea).toBeGreaterThanOrEqual(50);
    expect(wildlife.counts.pelicansSea).toBeGreaterThanOrEqual(30);
    for (const sb of wildlife.samplePositions.seaBirds) {
      expect(world.roadIndex.getPierAt(sb.x, sb.z)).toBeNull();
      expect(terrainSurfaceHeight(world, sb.x, sb.z)).toBeLessThan(-0.6);
      expect(Math.abs(sb.y)).toBeLessThan(0.45);
    }
  });

  it('populates flying seagulls and wave-skimming pelican squadrons overhead', () => {
    expect(wildlife.counts.seagullsFlying).toBeGreaterThanOrEqual(40);
    expect(wildlife.counts.pelicansFlying).toBeGreaterThanOrEqual(20);
    for (const fb of wildlife.samplePositions.flyingBirds) {
      expect(fb.y).toBeGreaterThan(1.2);
    }
  });

  it('updates smoothly in headless Node without errors', () => {
    expect(() => {
      for (let i = 1; i <= 10; i++) {
        wildlife.update(i * 0.25, 1 / 60, 0, 0);
      }
    }).not.toThrow();
  });
});
