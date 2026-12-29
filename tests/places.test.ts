import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizePlaceKey, searchPlaces } from '../src/world/PlaceCatalog.ts';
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

describe('Catalina Place Catalog & Search', () => {
  const world = loadWorld();

  it('builds a rich unified catalog without noisy camp pitches, TC codes, or utility labels', () => {
    expect(world.places.length).toBeGreaterThanOrEqual(60);

    for (const p of world.places) {
      expect(p.name.trim().length).toBeGreaterThan(0);
      expect(/^\d+$/.test(p.name.trim())).toBe(false);
      expect(/^TC[-\s]?[A-Z0-9]+$/i.test(p.name.trim())).toBe(false);
      expect(/^(propane|pump|water tank)$/i.test(p.name.trim())).toBe(false);
      expect(Number.isFinite(p.labelY)).toBe(true);
    }
  });

  it('includes Hotel Mac Rae exactly once as a hotel with elevated rooftop anchor', () => {
    const matches = world.places.filter(
      (p) => normalizePlaceKey(p.name) === normalizePlaceKey('Hotel Mac Rae')
    );
    expect(matches).toHaveLength(1);
    const macRae = matches[0];
    expect(macRae.name).toBe('Hotel Mac Rae');
    expect(macRae.category).toBe('hotel');
    expect(macRae.icon).toBe('🏨');
    expect(macRae.labelY).toBeGreaterThan(10);
  });

  it('deduplicates building/POI pairs and Pavillion/Pavillon spelling variants', () => {
    const pavillon = world.places.filter((p) => normalizePlaceKey(p.name).includes('pavillon hotel'));
    expect(pavillon.length).toBeLessThanOrEqual(1);

    const vista = world.places.filter((p) => normalizePlaceKey(p.name) === 'hotel vista del mar');
    expect(vista).toHaveLength(1);

    const casino = world.places.filter((p) => normalizePlaceKey(p.name) === 'catalina casino');
    expect(casino).toHaveLength(1);
    expect(casino[0].priority).toBe(5.0);
  });

  it('ranks Hotel Mac Rae first for exact and partial searches', () => {
    expect(searchPlaces(world.places, 'Hotel Mac Rae')[0]?.name).toBe('Hotel Mac Rae');
    expect(searchPlaces(world.places, 'mac rae')[0]?.name).toBe('Hotel Mac Rae');
    const featured = searchPlaces(world.places, '', 8);
    expect(featured.length).toBe(8);
    expect(featured.some((p) => p.name === 'Hotel Mac Rae')).toBe(true);
  });

  it('returns Hotel Mac Rae from findNearestLandmark when standing outside it', () => {
    const macRae = world.places.find((p) => p.name === 'Hotel Mac Rae')!;
    const nearest = world.findNearestLandmark(macRae.x, macRae.z);
    expect(nearest.name).toBe('Hotel Mac Rae');
    expect(nearest.distance).toBeLessThan(1);
  });
});
