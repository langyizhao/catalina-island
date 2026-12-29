import { describe, expect, it } from 'vitest';
import { ORIGIN_LAT, ORIGIN_LON } from '../src/geo/projection.ts';
import {
  avalonToday,
  findSolarEvent,
  formatAvalonTime,
  solarPosition,
  sunDirectionFromAngles,
} from '../src/geo/solar.ts';

describe('NOAA Solar Position for Avalon', () => {
  it('computes accurate summer solstice noon (~80 deg elev, due South)', () => {
    const noon = findSolarEvent(2026, 6, 21, 'noon');
    const pos = solarPosition(noon, ORIGIN_LAT, ORIGIN_LON);
    expect(pos.elevationDeg).toBeCloseTo(80.1, 0);
    expect(Math.abs(pos.elevationDeg - 80.1)).toBeLessThanOrEqual(1.0);
    expect(Math.abs(pos.azimuthDeg - 180)).toBeLessThanOrEqual(5.0);

    const dir = sunDirectionFromAngles(pos.elevationDeg, pos.azimuthDeg);
    expect(dir.z).toBeGreaterThan(0); // south (+Z)
    expect(dir.y).toBeGreaterThan(0.95);
  });

  it('computes accurate winter solstice noon (~33.2 deg elev, due South)', () => {
    const noon = findSolarEvent(2026, 12, 21, 'noon');
    const pos = solarPosition(noon, ORIGIN_LAT, ORIGIN_LON);
    expect(Math.abs(pos.elevationDeg - 33.2)).toBeLessThanOrEqual(1.0);
    expect(Math.abs(pos.azimuthDeg - 180)).toBeLessThanOrEqual(5.0);

    const dir = sunDirectionFromAngles(pos.elevationDeg, pos.azimuthDeg);
    expect(dir.z).toBeGreaterThan(0); // south (+Z)
  });

  it('places December morning in SE and golden hour in SW', () => {
    const morning = findSolarEvent(2026, 12, 21, 'morning');
    const mPos = solarPosition(morning, ORIGIN_LAT, ORIGIN_LON);
    expect(mPos.elevationDeg).toBeCloseTo(18, 0);
    expect(mPos.azimuthDeg).toBeGreaterThanOrEqual(110);
    expect(mPos.azimuthDeg).toBeLessThanOrEqual(150);

    const golden = findSolarEvent(2026, 12, 21, 'golden');
    const gPos = solarPosition(golden, ORIGIN_LAT, ORIGIN_LON);
    expect(gPos.elevationDeg).toBeCloseTo(6, 0);
    expect(gPos.azimuthDeg).toBeGreaterThanOrEqual(210);
    expect(gPos.azimuthDeg).toBeLessThanOrEqual(260);

    const mDir = sunDirectionFromAngles(mPos.elevationDeg, mPos.azimuthDeg);
    const gDir = sunDirectionFromAngles(gPos.elevationDeg, gPos.azimuthDeg);
    expect(mDir.x).toBeGreaterThan(0); // east (+X)
    expect(gDir.x).toBeLessThan(0); // west (-X)
  });

  it('finds twilight below horizon and parses date overrides cleanly', () => {
    const twilight = findSolarEvent(2026, 12, 21, 'twilight');
    const tPos = solarPosition(twilight, ORIGIN_LAT, ORIGIN_LON);
    expect(tPos.elevationDeg).toBeLessThan(0);
    expect(tPos.azimuthDeg).toBeGreaterThan(220);

    expect(avalonToday('2026-06-21')).toEqual({ y: 2026, m: 6, d: 21 });
    expect(formatAvalonTime(twilight)).toMatch(/\d{1,2}:\d{2}\s?(AM|PM)/);
  });
});
