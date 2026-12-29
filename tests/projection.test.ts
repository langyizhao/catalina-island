import { describe, expect, it } from 'vitest';
import {
  ORIGIN_LAT,
  ORIGIN_LON,
  latLonToWorld,
  tileBoundsToWorld,
  worldToLatLon,
} from '../src/geo/projection.ts';

describe('Scaled Web Mercator Projection', () => {
  it('maps origin to (0, 0)', () => {
    const p = latLonToWorld(ORIGIN_LAT, ORIGIN_LON);
    expect(Math.abs(p.x)).toBeLessThan(1e-6);
    expect(Math.abs(p.z)).toBeLessThan(1e-6);
  });

  it('round-trips lat/lon with sub-centimeter accuracy across Catalina', () => {
    const points = [
      [33.3428, -118.3278], // Avalon origin
      [33.34895, -118.3257], // Catalina Casino
      [33.3303, -118.3424], // Wrigley Memorial
      [33.4045, -118.4158], // Airport in the Sky
      [33.4418, -118.4978], // Two Harbors
    ];
    for (const [lat, lon] of points) {
      const w = latLonToWorld(lat, lon);
      const back = worldToLatLon(w.x, w.z);
      const latErrM = Math.abs(back.lat - lat) * 111320;
      const lonErrM = Math.abs(back.lon - lon) * 111320 * Math.cos((lat * Math.PI) / 180);
      expect(latErrM).toBeLessThan(0.005);
      expect(lonErrM).toBeLessThan(0.005);
    }
  });

  it('places Catalina Casino North (-Z) and slightly East (+X) of Avalon origin', () => {
    const casino = latLonToWorld(33.34895, -118.3257);
    expect(casino.z).toBeLessThan(-600);
    expect(casino.x).toBeGreaterThan(100);
  });

  it('produces positive tile bounds centered between min and max', () => {
    const b = tileBoundsToWorld(15, 5611, 5615, 13159, 13163);
    expect(b.width).toBeGreaterThan(3500);
    expect(b.depth).toBeGreaterThan(3500);
    expect(b.centerX).toBeCloseTo((b.xMin + b.xMax) * 0.5, 5);
    expect(b.centerZ).toBeCloseTo((b.zMin + b.zMax) * 0.5, 5);
  });
});
