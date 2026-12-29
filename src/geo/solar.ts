import { ORIGIN_LAT, ORIGIN_LON } from './projection.ts';

export type SolarEventKind = 'morning' | 'noon' | 'golden' | 'twilight';

export interface SolarPosition {
  elevationDeg: number;
  azimuthDeg: number; // Clockwise from true North: 0=N, 90=E, 180=S, 270=W
}

export interface AvalonDateParts {
  y: number;
  m: number; // 1..12
  d: number; // 1..31
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const AVALON_TZ = 'America/Los_Angeles';

function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * NOAA General Solar Position Calculations.
 * Returns solar elevation (deg above horizon) and azimuth (deg clockwise from true North).
 */
export function solarPosition(
  date: Date,
  latDeg: number = ORIGIN_LAT,
  lonDeg: number = ORIGIN_LON
): SolarPosition {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525.0;

  const l0 = wrap360(280.46646 + t * (36000.76983 + 0.0003032 * t));
  const mDeg = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const mRad = mDeg * DEG2RAD;
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);

  const sunEqCtr =
    Math.sin(mRad) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mRad) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mRad) * 0.000289;

  const sunTrueLong = l0 + sunEqCtr;
  const omega = 125.04 - 1934.136 * t;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG2RAD);

  const meanObliq =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliq + 0.00256 * Math.cos(omega * DEG2RAD);

  const declRad = Math.asin(
    clamp(Math.sin(obliqCorr * DEG2RAD) * Math.sin(sunAppLong * DEG2RAD), -1, 1)
  );

  const y = Math.tan((obliqCorr / 2) * DEG2RAD) ** 2;
  const l0Rad = l0 * DEG2RAD;
  const eqTimeMin =
    4 *
    RAD2DEG *
    (y * Math.sin(2 * l0Rad) -
      2 * e * Math.sin(mRad) +
      4 * e * y * Math.sin(mRad) * Math.cos(2 * l0Rad) -
      0.5 * y * y * Math.sin(4 * l0Rad) -
      1.25 * e * e * Math.sin(2 * mRad));

  const utcMin =
    date.getUTCHours() * 60 +
    date.getUTCMinutes() +
    date.getUTCSeconds() / 60 +
    date.getUTCMilliseconds() / 60000;

  const trueSolarTimeMin = (((utcMin + eqTimeMin + 4 * lonDeg) % 1440) + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 < 0 ? trueSolarTimeMin / 4 + 180 : trueSolarTimeMin / 4 - 180;

  const latRad = latDeg * DEG2RAD;
  const haRad = hourAngleDeg * DEG2RAD;
  const cosZenith = clamp(
    Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad),
    -1,
    1
  );
  const zenithRad = Math.acos(cosZenith);
  const elevationDeg = 90 - zenithRad * RAD2DEG;

  const denom = Math.cos(latRad) * Math.sin(zenithRad);
  let azimuthDeg = 180;
  if (Math.abs(denom) > 1e-7) {
    const cosAz = clamp((Math.sin(latRad) * cosZenith - Math.sin(declRad)) / denom, -1, 1);
    const azAngle = Math.acos(cosAz) * RAD2DEG;
    azimuthDeg = hourAngleDeg > 0 ? wrap360(azAngle + 180) : wrap360(540 - azAngle);
  }

  return { elevationDeg, azimuthDeg };
}

/**
 * Convert solar elevation & azimuth (deg clockwise from true North) into world direction
 * (+X East, +Y Up, -Z North).
 */
export function sunDirectionFromAngles(elevationDeg: number, azimuthDeg: number): {
  x: number;
  y: number;
  z: number;
} {
  const el = elevationDeg * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  return {
    x: cosEl * Math.sin(az),
    y: Math.sin(el),
    z: -cosEl * Math.cos(az),
  };
}

/**
 * Current local calendar date (y, m, d) in Avalon (America/Los_Angeles).
 * Supports an optional `YYYY-MM-DD` override string (e.g. `?date=2026-06-21`).
 */
export function avalonToday(dateOverride?: string | null): AvalonDateParts {
  if (dateOverride) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOverride.trim());
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return { y, m, d };
      }
    }
  }

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: AVALON_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? 2026);
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? 6);
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? 21);
  return { y, m, d };
}

/**
 * Scans 1-minute steps over 24 hours starting at Date.UTC(y, m-1, d, 7, 0)
 * to locate the requested solar event for Avalon.
 */
export function findSolarEvent(
  y: number,
  m: number,
  d: number,
  kind: SolarEventKind,
  latDeg: number = ORIGIN_LAT,
  lonDeg: number = ORIGIN_LON
): Date {
  const startMs = Date.UTC(y, m - 1, d, 7, 0, 0);
  const totalSteps = 24 * 60;

  let maxEl = -90;
  let maxMs = startMs;
  let prevEl = solarPosition(new Date(startMs), latDeg, lonDeg).elevationDeg;

  let morningMs: number | null = null;
  let goldenMs: number | null = null;
  let twilightMs: number | null = null;

  for (let i = 1; i <= totalSteps; i++) {
    const ms = startMs + i * 60000;
    const el = solarPosition(new Date(ms), latDeg, lonDeg).elevationDeg;
    if (el > maxEl) {
      maxEl = el;
      maxMs = ms;
    }
    if (morningMs === null && prevEl < 18 && el >= 18) {
      morningMs = ms;
    }
    prevEl = el;
  }

  // Second pass for afternoon downward crossings strictly after solar noon
  prevEl = solarPosition(new Date(maxMs), latDeg, lonDeg).elevationDeg;
  for (let ms = maxMs + 60000; ms <= startMs + totalSteps * 60000; ms += 60000) {
    const el = solarPosition(new Date(ms), latDeg, lonDeg).elevationDeg;
    if (goldenMs === null && prevEl >= 6 && el < 6) {
      goldenMs = ms;
    }
    if (twilightMs === null && prevEl >= -1.5 && el < -1.5) {
      twilightMs = ms;
    }
    prevEl = el;
  }

  if (kind === 'noon') return new Date(maxMs);
  if (kind === 'morning') return new Date(morningMs ?? maxMs - 3 * 3600000);
  if (kind === 'golden') return new Date(goldenMs ?? maxMs + 3 * 3600000);
  return new Date(twilightMs ?? maxMs + 4 * 3600000);
}

export function formatAvalonTime(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    timeZone: AVALON_TZ,
    hour: 'numeric',
    minute: '2-digit',
  });
}
