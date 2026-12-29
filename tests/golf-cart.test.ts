import { describe, expect, it } from 'vitest';
import { GolfCartVehicle } from '../src/vehicles/GolfCartVehicle.ts';
import { VehicleManager } from '../src/vehicles/VehicleManager.ts';
import type { WorldQuery } from '../src/world/WorldQuery.ts';

function createFlatMockWorld(): WorldQuery {
  return {
    getGroundHeight: () => 3.0,
    getGroundInfo: () => ({ y: 3.0, onPier: false, onRoad: true, roadName: 'Crescent Ave' }),
    isWater: () => false,
    resolveBuildingCollision: (x: number, z: number) => ({ x, z, hit: false, normalX: 0, normalZ: 0 }),
  } as unknown as WorldQuery;
}

describe('GolfCartVehicle Multi-Speed & Extensible VehicleManager', () => {
  it('registers golf_cart (land, available) plus boat (sea) and helicopter (air)', () => {
    const cart = new GolfCartVehicle();
    const mgr = new VehicleManager(cart);
    const list = mgr.listAll();
    expect(list.map((v) => `${v.id}:${v.domain}:${v.available}`)).toEqual([
      'golf_cart:land:true',
      'boat:sea:false',
      'helicopter:air:false',
    ]);
    expect(mgr.switchTo('boat').switched).toBe(false);
    expect(mgr.switchTo('helicopter').switched).toBe(false);
    expect(mgr.getActive().id).toBe('golf_cart');
  });

  it('matches steady-state top speed across all 3 settings (20 / 40 / 80 mph)', () => {
    const world = createFlatMockWorld();
    const targets = [
      { gear: 1, mph: 20 },
      { gear: 2, mph: 40 },
      { gear: 3, mph: 80 },
    ];
    for (const { gear, mph } of targets) {
      const cart = new GolfCartVehicle();
      cart.spawnAt(0, 0, 0, world);
      cart.setSpeedGear(gear);
      for (let i = 0; i < 720; i++) {
        cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      }
      expect(cart.getTelemetry().speedMph).toBeCloseTo(mph, 0);
      expect(Math.abs(cart.getTelemetry().speedMph - mph)).toBeLessThanOrEqual(1.0);
    }
  });

  it('enforces custom max speed slider (14 mph and 38 mph)', () => {
    const world = createFlatMockWorld();
    for (const cap of [14, 38]) {
      const cart = new GolfCartVehicle();
      cart.spawnAt(0, 0, 0, world);
      cart.setCustomMaxSpeedMph(cap);
      for (let i = 0; i < 600; i++) {
        cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
      }
      expect(Math.abs(cart.getTelemetry().speedMph - cap)).toBeLessThanOrEqual(1.0);
    }
  });

  it('holds speed in Cruise Control and disengages on brake', () => {
    const world = createFlatMockWorld();
    const cart = new GolfCartVehicle();
    cart.spawnAt(0, 0, 0, world);
    cart.setSpeedGear(2);

    // Accelerate to ~15 mph
    for (let i = 0; i < 120; i++) {
      cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, world);
    }
    const target = cart.getTelemetry().speedMph;
    expect(target).toBeGreaterThan(10);

    expect(cart.toggleCruiseControl()).toBe(true);
    for (let i = 0; i < 180; i++) {
      cart.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false }, world);
    }
    expect(Math.abs(cart.getTelemetry().speedMph - target)).toBeLessThan(1.2);

    // Brake cancels cruise control
    cart.update(1 / 60, { throttle: 0, brake: 0.8, steer: 0, handbrake: false }, world);
    expect(cart.getTelemetry().cruiseEnabled).toBe(false);
  });

  it('engages Reverse from standstill and steers smoothly', () => {
    const world = createFlatMockWorld();
    const cart = new GolfCartVehicle();
    cart.spawnAt(0, 0, 0, world);
    for (let i = 0; i < 90; i++) {
      cart.update(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false }, world);
    }
    expect(cart.getTelemetry().driveMode).toBe('REV');
    expect(cart.getTelemetry().speedMps).toBeLessThan(-1.5);

    // Steer right while moving forward
    cart.spawnAt(0, 0, 0, world);
    for (let i = 0; i < 120; i++) {
      cart.update(1 / 60, { throttle: 1, brake: 0, steer: 0.8, handbrake: false }, world);
    }
    expect(cart.getTelemetry().headingRad).toBeGreaterThan(0.5);
  });
});
