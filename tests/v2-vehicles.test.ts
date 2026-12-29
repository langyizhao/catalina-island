import { describe, expect, it } from 'vitest';
import { BoatVehicle } from '../src/vehicles/BoatVehicle.ts';
import { GolfCartVehicle } from '../src/vehicles/GolfCartVehicle.ts';
import { HelicopterVehicle } from '../src/vehicles/HelicopterVehicle.ts';
import { VehicleManager } from '../src/vehicles/VehicleManager.ts';
import type { WorldQuery } from '../src/world/WorldQuery.ts';

function createOpenWaterMockWorld(): WorldQuery {
  return {
    getGroundHeight: () => -6.0,
    getGroundInfo: () => ({ y: -6.0, onPier: false, onRoad: false, roadName: '' }),
    isWater: () => true,
    resolveBuildingCollision: (x: number, z: number) => ({ x, z, hit: false, normalX: 0, normalZ: 0 }),
  } as unknown as WorldQuery;
}

function createShorelineMockWorld(landAtZLessThan: number): WorldQuery {
  return {
    getGroundHeight: (_x: number, z: number) => (z < landAtZLessThan ? 3.5 : -6.0),
    getGroundInfo: (_x: number, z: number) => ({
      y: z < landAtZLessThan ? 3.5 : -6.0,
      onPier: false,
      onRoad: false,
      roadName: '',
    }),
    isWater: (_x: number, z: number) => z >= landAtZLessThan,
    resolveBuildingCollision: (x: number, z: number) => ({ x, z, hit: false, normalX: 0, normalZ: 0 }),
  } as unknown as WorldQuery;
}

function createFlatLandMockWorld(groundY = 3.0): WorldQuery {
  return {
    getGroundHeight: () => groundY,
    getGroundInfo: () => ({ y: groundY, onPier: false, onRoad: true, roadName: 'Pebbly Beach Rd' }),
    isWater: () => false,
    resolveBuildingCollision: (x: number, z: number) => ({ x, z, hit: false, normalX: 0, normalZ: 0 }),
  } as unknown as WorldQuery;
}

describe('V2 Multi-Domain Vehicles (Harbor Boat & Island Helicopter)', () => {
  it('registers all 3 domains as available and switches seamlessly', () => {
    const cart = new GolfCartVehicle();
    const boat = new BoatVehicle();
    const heli = new HelicopterVehicle();
    const mgr = new VehicleManager(cart);
    mgr.registerController(boat);
    mgr.registerController(heli);

    expect(mgr.listAll().map((v) => `${v.id}:${v.domain}:${v.available}`)).toEqual([
      'golf_cart:land:true',
      'boat:sea:true',
      'helicopter:air:true',
    ]);

    expect(mgr.switchTo('boat').switched).toBe(true);
    expect(mgr.getActive().id).toBe('boat');

    expect(mgr.switchTo('helicopter').switched).toBe(true);
    expect(mgr.getActive().id).toBe('helicopter');

    expect(mgr.switchTo('golf_cart').switched).toBe(true);
    expect(mgr.getActive().id).toBe('golf_cart');
  });

  it('BoatVehicle hits steady-state speed presets (12 / 30 / 55 mph), custom cap, and reverse', () => {
    const world = createOpenWaterMockWorld();
    const targets = [
      { gear: 1, mph: 12 },
      { gear: 2, mph: 30 },
      { gear: 3, mph: 55 },
    ];
    for (const { gear, mph } of targets) {
      const boat = new BoatVehicle();
      boat.spawnAt(0, 0, 0, world);
      boat.setSpeedGear(gear);
      for (let i = 0; i < 600; i++) {
        boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      }
      expect(Math.abs(boat.getTelemetry().speedMph - mph)).toBeLessThanOrEqual(1.0);
    }

    // Custom speed cap
    const boat = new BoatVehicle();
    boat.spawnAt(0, 0, 0, world);
    boat.setCustomMaxSpeedMph(22);
    for (let i = 0; i < 500; i++) {
      boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
    }
    expect(Math.abs(boat.getTelemetry().speedMph - 22)).toBeLessThanOrEqual(1.0);

    // Reverse from standstill
    boat.spawnAt(0, 0, 0, world);
    for (let i = 0; i < 120; i++) {
      boat.update(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false }, world);
    }
    expect(boat.getTelemetry().driveMode).toBe('REV');
    expect(boat.getTelemetry().speedMps).toBeLessThan(-1.5);
  });

  it('BoatVehicle floats on waves, banks into turns, and stops at shoreline', () => {
    const openWater = createOpenWaterMockWorld();
    const boat = new BoatVehicle();
    boat.spawnAt(0, 0, 0, openWater);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 240; i++) {
      const t = boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0.7, handbrake: false }, openWater);
      if (t.y < minY) minY = t.y;
      if (t.y > maxY) maxY = t.y;
    }
    expect(maxY - minY).toBeGreaterThan(0.02); // wave buoyancy active
    expect(boat.getTelemetry().rollRad).toBeGreaterThan(0.04); // banks starboard into right turn

    // Sailing north (-Z) into shoreline at z = -10
    const shoreWorld = createShorelineMockWorld(-10);
    boat.spawnAt(0, 0, 0, shoreWorld);
    boat.setSpeedGear(2);
    let hitShore = false;
    for (let i = 0; i < 240; i++) {
      const t = boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, shoreWorld);
      if (t.hitShoreline) hitShore = true;
    }
    expect(hitShore).toBe(true);
    expect(boat.getTelemetry().z).toBeGreaterThanOrEqual(-6.8);
  });

  it('HelicopterVehicle climbs, holds hover altitude, and lands softly without clipping terrain', () => {
    const world = createFlatLandMockWorld(3.0);
    const heli = new HelicopterVehicle();
    heli.spawnAt(0, 0, 0, world);
    expect(heli.getTelemetry().driveMode).toBe('PARK');
    expect(heli.getTelemetry().y).toBeCloseTo(3.0, 2);

    // Ascend for 3 seconds
    for (let i = 0; i < 180; i++) {
      heli.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, ascend: 1 }, world);
    }
    const climbedY = heli.getTelemetry().y;
    expect(climbedY).toBeGreaterThan(25);
    expect(heli.getTelemetry().driveMode).toBe('HVR');

    // Altitude hold with zero collective input
    for (let i = 0; i < 120; i++) {
      heli.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false }, world);
    }
    expect(Math.abs(heli.getTelemetry().y - climbedY)).toBeLessThan(2.5);

    // Descend firmly to touchdown
    for (let i = 0; i < 600; i++) {
      heli.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, descend: 1 }, world);
    }
    expect(heli.getTelemetry().y).toBeGreaterThanOrEqual(3.0);
    expect(heli.getTelemetry().y).toBeLessThan(3.15);
    expect(heli.getTelemetry().driveMode).toBe('PARK');
  });

  it('HelicopterVehicle reaches speed presets (45 / 90 / 140 mph), pitches forward, banks, and holds cruise', () => {
    const world = createFlatLandMockWorld(3.0);
    const targets = [
      { gear: 1, mph: 45 },
      { gear: 2, mph: 90 },
      { gear: 3, mph: 140 },
    ];
    for (const { gear, mph } of targets) {
      const heli = new HelicopterVehicle();
      heli.spawnHoverAt(0, 0, 0, world, 45);
      heli.setSpeedGear(gear);
      for (let i = 0; i < 480; i++) {
        heli.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      }
      expect(Math.abs(heli.getTelemetry().speedMph - mph)).toBeLessThanOrEqual(1.2);
      expect(heli.getTelemetry().driveMode).toBe('FLY');
      expect(heli.getTelemetry().pitchRad).toBeLessThan(-0.04); // nose down in forward flight
    }

    // Banking right turn & cruise control hold
    const heli = new HelicopterVehicle();
    heli.spawnHoverAt(0, 0, 0, world, 50);
    heli.setCustomMaxSpeedMph(70);
    for (let i = 0; i < 300; i++) {
      heli.update(1 / 60, { throttle: 1, brake: 0, steer: 0.6, handbrake: false }, world);
    }
    expect(heli.getTelemetry().rollRad).toBeGreaterThan(0.08);
    expect(Math.abs(heli.getTelemetry().speedMph - 70)).toBeLessThanOrEqual(1.2);

    const target = heli.getTelemetry().speedMph;
    expect(heli.toggleCruiseControl()).toBe(true);
    for (let i = 0; i < 180; i++) {
      heli.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false }, world);
    }
    expect(Math.abs(heli.getTelemetry().speedMph - target)).toBeLessThan(2.0);
  });

  it('GolfCartVehicle jumps with jump: true while preserving forward speed and lands cleanly', () => {
    const world = createFlatLandMockWorld(3.0);
    const cart = new GolfCartVehicle();
    cart.spawnAt(0, 0, 0, world);
    for (let i = 0; i < 90; i++) {
      cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
    }
    const speedBefore = cart.getTelemetry().speedMph;
    expect(speedBefore).toBeGreaterThan(8);

    // Trigger jump while cruising forward
    cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, jump: true }, world);
    let maxY = 3.0;
    for (let i = 0; i < 90; i++) {
      const t = cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      if (t.y > maxY) maxY = t.y;
    }
    expect(maxY).toBeGreaterThan(3.8); // > 0.8m hop above groundY=3.0
    expect(cart.getTelemetry().speedMph).toBeGreaterThanOrEqual(speedBefore - 1.0);
    expect(cart.getTelemetry().y).toBeCloseTo(3.0, 1);
  });

  it('BoatVehicle wave-hops with jump: true, pitches bow up, keeps momentum, and settles', () => {
    const world = createOpenWaterMockWorld();
    const boat = new BoatVehicle();
    boat.spawnAt(0, 0, 0, world);
    boat.setSpeedGear(2);
    for (let i = 0; i < 120; i++) {
      boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
    }
    const speedBefore = boat.getTelemetry().speedMph;
    expect(speedBefore).toBeGreaterThan(15);

    boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, jump: true }, world);
    let maxY = 0;
    let maxPitch = -1;
    for (let i = 0; i < 120; i++) {
      const t = boat.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      if (t.y > maxY) maxY = t.y;
      if (t.pitchRad > maxPitch) maxPitch = t.pitchRad;
    }
    expect(maxY).toBeGreaterThan(0.9);
    expect(maxPitch).toBeGreaterThan(0.08);
    expect(boat.getTelemetry().speedMph).toBeGreaterThanOrEqual(speedBefore - 1.0);
    expect(Math.abs(boat.getTelemetry().y)).toBeLessThan(0.45);
  });

  it('HelicopterVehicle auto-lifts off on forward throttle and skims rising slopes safely', () => {
    // Rising canyon slope heading north (-Z)
    const slopeWorld = {
      getGroundHeight: (_x: number, z: number) => Math.max(3.0, 3.0 + Math.max(0, -z) * 0.28),
      getGroundInfo: (_x: number, z: number) => ({
        y: Math.max(3.0, 3.0 + Math.max(0, -z) * 0.28),
        onPier: false,
        onRoad: false,
        roadName: '',
      }),
      isWater: () => false,
      resolveBuildingCollision: (x: number, z: number) => ({ x, z, hit: false, normalX: 0, normalZ: 0 }),
    } as unknown as WorldQuery;

    const heli = new HelicopterVehicle();
    heli.spawnAt(0, 0, 0, slopeWorld);
    expect(heli.getTelemetry().driveMode).toBe('PARK');

    // Pressing forward throttle alone lifts off and climbs over the rising ridge
    for (let i = 0; i < 360; i++) {
      const t = heli.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, slopeWorld);
      const groundAtPos = slopeWorld.getGroundHeight(t.x, t.z);
      expect(t.y).toBeGreaterThanOrEqual(groundAtPos);
    }
    const endT = heli.getTelemetry();
    const endGround = slopeWorld.getGroundHeight(endT.x, endT.z);
    expect(endT.y).toBeGreaterThan(endGround + 3.0);
    expect(endT.driveMode).toBe('FLY');

    // Explicit descend overrides contour skimming and lands cleanly in PARK
    for (let i = 0; i < 420; i++) {
      heli.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, descend: 1 }, slopeWorld);
    }
    expect(heli.getTelemetry().driveMode).toBe('PARK');
  });
});
