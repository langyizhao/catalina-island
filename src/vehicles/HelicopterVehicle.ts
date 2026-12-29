import * as THREE from 'three';
import { headingToCompass } from '../geo/projection.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';
import { buildHelicopterModel, type HelicopterRig } from './HelicopterModel.ts';
import type {
  DriveMode,
  IVehicleController,
  SpeedGearPreset,
  VehicleInput,
  VehicleTelemetry,
} from './types.ts';

const MPH_TO_MPS = 0.44704;
const MPS_TO_MPH = 1 / MPH_TO_MPS;
const MPS_TO_KMH = 3.6;

export const HELICOPTER_SPEED_PRESETS: SpeedGearPreset[] = [
  {
    gear: 1,
    id: 'scenic45',
    label: 'Scenic 45',
    shortLabel: '45 mph',
    maxSpeedMph: 45,
    maxSpeedMps: 45 * MPH_TO_MPS,
    accelMps2: 9.5,
    description: 'Harbor sightseeing & ridge hover cruise (45 mph)',
  },
  {
    gear: 2,
    id: 'cruise90',
    label: 'Cruise 90',
    shortLabel: '90 mph',
    maxSpeedMph: 90,
    maxSpeedMps: 90 * MPH_TO_MPS,
    accelMps2: 16.5,
    description: 'Island-wide touring airspeed (90 mph)',
  },
  {
    gear: 3,
    id: 'express140',
    label: 'Express 140',
    shortLabel: '140 mph',
    maxSpeedMph: 140,
    maxSpeedMps: 140 * MPH_TO_MPS,
    accelMps2: 25.0,
    description: 'Rapid coast-to-coast transit (140 mph)',
  },
];

const MAX_REVERSE_MPS = 18 * MPH_TO_MPS;
const MIN_CAP_MPH = 15;
const MAX_CAP_MPH = 140;
const CLIMB_BY_GEAR = [16.0, 24.0, 34.0];
const DESCENT_BY_GEAR = [11.0, 16.0, 22.0];
const MAX_CEILING_M = 850;
const BUILDING_CLEARANCE_AGL = 18;
const HELI_COLLISION_RADIUS = 2.6;

export class HelicopterVehicle implements IVehicleController {
  readonly id = 'helicopter' as const;
  readonly name = 'Island Helicopter';
  readonly domain = 'air' as const;
  readonly available = true;
  readonly statusTag = 'Active · v2';
  readonly plannedHub = 'Pebbly Beach Heliport & Airport in the Sky';
  readonly description = 'Panoramic Catalina sightseeing helicopter with collective climb/descend, altitude hold, and 3D Primary Flight Display.';
  readonly speedPresets = HELICOPTER_SPEED_PRESETS;

  readonly object3D: THREE.Object3D;
  readonly driverEyeLocalPos = new THREE.Vector3(0.34, 1.56, -0.82);
  readonly hoodCamLocalPos = new THREE.Vector3(0, 0.78, -2.55);
  readonly chaseCamOffset = new THREE.Vector3(0, 3.6, 11.8);

  private readonly rig: HelicopterRig;
  private x = 0;
  private y = 4.0;
  private z = 0;
  private vy = 0;
  private heading = -0.72;
  private pitch = 0;
  private roll = 0;
  private speedMps = 0;
  private steerAngle = 0;
  private activeGear = 1;
  private customSpeedLimitMph: number | null = null;
  private cruiseEnabled = false;
  private cruiseTargetMph = 0;
  private driveMode: DriveMode = 'PARK';
  private lightsOn = false;
  private lastHitBuilding = false;
  private mainRotorAngle = 0;
  private tailRotorAngle = 0;
  private elapsed = 0;
  private agl = 0;

  constructor() {
    this.rig = buildHelicopterModel();
    this.object3D = this.rig.root;
  }

  private getEffectiveMaxSpeedMph(): number {
    if (this.customSpeedLimitMph != null) {
      return Math.max(MIN_CAP_MPH, Math.min(MAX_CAP_MPH, this.customSpeedLimitMph));
    }
    return this.speedPresets[this.activeGear - 1].maxSpeedMph;
  }

  private getActivePreset(): SpeedGearPreset {
    return this.speedPresets[this.activeGear - 1];
  }

  spawnAt(x: number, z: number, headingRad: number, world: WorldQuery): void {
    this.x = x;
    this.z = z;
    this.heading = headingRad;
    this.speedMps = 0;
    this.vy = 0;
    this.steerAngle = 0;
    this.cruiseEnabled = false;
    this.cruiseTargetMph = 0;
    this.pitch = 0;
    this.roll = 0;
    this.lastHitBuilding = false;
    this.y = Math.max(0.25, world.getGroundHeight(x, z));
    this.agl = 0;
    this.driveMode = 'PARK';
    this.syncTransform();
  }

  /**
   * Spawns the helicopter airborne in a level hover at `aglMeters` above terrain (or water).
   */
  spawnHoverAt(x: number, z: number, headingRad: number, world: WorldQuery, aglMeters = 38): void {
    this.spawnAt(x, z, headingRad, world);
    const groundY = Math.max(0.25, world.getGroundHeight(x, z));
    this.y = Math.min(MAX_CEILING_M, groundY + Math.max(2, aglMeters));
    this.agl = this.y - groundY;
    this.driveMode = 'HVR';
    this.syncTransform();
  }

  setSpeedGear(gear: number): void {
    const clamped = Math.max(1, Math.min(this.speedPresets.length, Math.round(gear)));
    this.activeGear = clamped;
    this.customSpeedLimitMph = null;
    if (this.cruiseEnabled) {
      this.cruiseTargetMph = Math.min(this.cruiseTargetMph, this.getEffectiveMaxSpeedMph());
    }
  }

  shiftGear(delta: number): void {
    this.setSpeedGear(this.activeGear + delta);
  }

  setCustomMaxSpeedMph(mph: number | null): void {
    if (mph == null) {
      this.customSpeedLimitMph = null;
      return;
    }
    this.customSpeedLimitMph = Math.max(MIN_CAP_MPH, Math.min(MAX_CAP_MPH, Math.round(mph)));
    if (this.cruiseEnabled) {
      this.cruiseTargetMph = Math.min(this.cruiseTargetMph, this.customSpeedLimitMph);
    }
  }

  toggleCruiseControl(): boolean {
    if (this.cruiseEnabled) {
      this.cruiseEnabled = false;
      this.cruiseTargetMph = 0;
      return false;
    }
    const maxMph = this.getEffectiveMaxSpeedMph();
    const curMph = Math.max(0, this.speedMps * MPS_TO_MPH);
    this.cruiseEnabled = true;
    this.cruiseTargetMph =
      curMph >= 4.0 ? Math.min(maxMph, curMph) : Math.min(maxMph, Math.max(20, maxMph * 0.72));
    return true;
  }

  setLightsEnabled(on: boolean): void {
    this.lightsOn = on;
    for (const spot of this.rig.headlightSpots) {
      spot.intensity = on ? 42 : 0;
    }
    this.rig.landingLightBulb.emissiveIntensity = on ? 2.8 : 0.6;
  }

  update(dt: number, input: VehicleInput, world: WorldQuery): VehicleTelemetry {
    const clampedDt = Math.max(0.001, Math.min(dt, 1 / 20));
    const steps = Math.max(1, Math.ceil(clampedDt / (1 / 90)));
    const h = clampedDt / steps;

    this.lastHitBuilding = false;
    for (let s = 0; s < steps; s++) {
      this.elapsed += h;
      this.stepPhysics(h, input, world);
    }

    this.syncTransform();
    return this.getTelemetry();
  }

  private stepPhysics(dt: number, input: VehicleInput, world: WorldQuery): void {
    const preset = this.getActivePreset();
    const maxSpeedMps = this.getEffectiveMaxSpeedMph() * MPH_TO_MPS;
    const absSpeed = Math.abs(this.speedMps);

    // Continuous spinning rotors with subtle motion-blur disc
    this.mainRotorAngle -= 38.0 * dt;
    this.tailRotorAngle -= 95.0 * dt;

    // Vertical collective (gear-scaled climb/descend, smooth <14m ground taper, crisp altitude hold)
    const ascend = Math.max(0, Math.min(1, input.ascend ?? (input.handbrake ? 1 : 0)));
    const descend = Math.max(0, Math.min(1, input.descend ?? 0));
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const brake = Math.max(0, Math.min(1, input.brake));

    const gearIdx = Math.max(0, Math.min(CLIMB_BY_GEAR.length - 1, this.activeGear - 1));
    const maxClimbMps = CLIMB_BY_GEAR[gearIdx];
    const maxDescentMps = DESCENT_BY_GEAR[gearIdx];

    const groundYBefore = Math.max(0.25, world.getGroundHeight(this.x, this.z));
    const aglBefore = Math.max(0, this.y - groundYBefore);
    const nearGroundScale = THREE.MathUtils.clamp(0.32 + (aglBefore / 14.0) * 0.68, 0.32, 1.0);

    if (ascend > 0.05 && descend <= 0.05) {
      const targetVy = ascend * maxClimbMps;
      this.vy += (targetVy - this.vy) * (1 - Math.exp(-11.0 * dt));
    } else if (descend > 0.05 && ascend <= 0.05) {
      // Smoothly taper descent within 14m of ground/pad for effortless touchdowns
      const targetVy = -descend * maxDescentMps * nearGroundScale;
      this.vy += (targetVy - this.vy) * (1 - Math.exp(-11.0 * dt));
    } else {
      // Crisp barometric altitude hold
      this.vy *= Math.exp(-11.5 * dt);
      if (Math.abs(this.vy) < 0.03) this.vy = 0;

      // Auto-liftoff from helipad/runway when pressing forward throttle
      if (aglBefore < 3.5 && throttle > 0.05 && descend <= 0.05) {
        const hoverCue = Math.max(0, (4.0 - aglBefore) * 2.8);
        this.vy = Math.max(this.vy, hoverCue);
      }

      // Terrain-contour skimming assist in forward flight (disabled while descending)
      if (absSpeed > 2.5 && descend <= 0.05) {
        const lookDist = absSpeed * 1.1;
        const lookX = this.x + Math.sin(this.heading) * lookDist;
        const lookZ = this.z - Math.cos(this.heading) * lookDist;
        const groundAhead = Math.max(0.25, world.getGroundHeight(lookX, lookZ));
        const clearanceTarget = Math.max(groundYBefore, groundAhead) + 8.5;
        if (this.y < clearanceTarget) {
          const skimVy = Math.min(maxClimbMps, (clearanceTarget - this.y) * 3.2);
          this.vy = Math.max(this.vy, skimVy);
        }
      }
    }

    this.y = Math.min(MAX_CEILING_M, this.y + this.vy * dt);

    // Cruise cancellation on explicit brake input
    if (this.cruiseEnabled && input.brake > 0.08) {
      this.cruiseEnabled = false;
      this.cruiseTargetMph = 0;
    }

    // Yaw control (nimble in hover, graceful banking turns at cruise)
    const speedNorm = Math.min(1, absSpeed / (90 * MPH_TO_MPS));
    const targetSteer = input.steer;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-7.5 * dt));
    const yawRate = 1.3 - speedNorm * 0.35;
    this.heading += this.steerAngle * yawRate * dt;

    // Horizontal cyclic acceleration / braking / hover damping
    const accelMag =
      preset.accelMps2 +
      (this.customSpeedLimitMph ? Math.max(0, (this.customSpeedLimitMph - 45) * 0.14) : 0);

    let targetPitch = 0;
    if (brake > 0.05 && this.speedMps > 0.6) {
      this.speedMps = Math.max(0, this.speedMps - brake * 16.5 * dt);
      targetPitch = 0.12 * brake; // flare nose up to arrest speed
    } else if (brake > 0.05 && this.speedMps <= 0.6) {
      this.speedMps = Math.max(-MAX_REVERSE_MPS, this.speedMps - brake * 5.2 * dt);
      targetPitch = 0.08 * brake;
    } else if (throttle > 0.05) {
      if (this.speedMps < 0) {
        this.speedMps = Math.min(0, this.speedMps + 14.0 * dt);
      } else {
        this.speedMps = Math.min(maxSpeedMps, this.speedMps + throttle * accelMag * dt);
      }
      targetPitch = -Math.min(0.17, 0.065 * throttle + (this.speedMps / (120 * MPH_TO_MPS)) * 0.11);
    } else if (this.cruiseEnabled) {
      const targetMps = Math.min(maxSpeedMps, this.cruiseTargetMph * MPH_TO_MPS);
      const err = targetMps - this.speedMps;
      const cmd = Math.max(-10.0, Math.min(accelMag, err * 2.5));
      this.speedMps = Math.max(0, Math.min(maxSpeedMps, this.speedMps + cmd * dt));
      targetPitch = -Math.min(0.14, (this.speedMps / (120 * MPH_TO_MPS)) * 0.12);
    } else {
      // Gentle aerodynamic drag settles into hover
      const drag = (1.35 + absSpeed * 0.14) * dt;
      if (absSpeed <= drag) this.speedMps = 0;
      else this.speedMps -= Math.sign(this.speedMps) * drag;
      targetPitch = -Math.min(0.08, Math.max(-0.06, (this.speedMps / (120 * MPH_TO_MPS)) * 0.08));
    }

    if (this.speedMps > maxSpeedMps) {
      this.speedMps = Math.max(maxSpeedMps, this.speedMps - 8.5 * dt);
    }

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    let nextX = this.x + fwdX * this.speedMps * dt;
    let nextZ = this.z + fwdZ * this.speedMps * dt;

    // Terrain safety clamp & low-altitude building collision (< 18m AGL)
    const groundYNext = Math.max(0.25, world.getGroundHeight(nextX, nextZ));
    if (this.y < groundYNext + BUILDING_CLEARANCE_AGL) {
      const col = world.resolveBuildingCollision(nextX, nextZ, HELI_COLLISION_RADIUS);
      if (col.hit) {
        this.lastHitBuilding = true;
        nextX = col.x;
        nextZ = col.z;
        this.speedMps *= 0.5;
      }
    }

    this.x = nextX;
    this.z = nextZ;

    const finalGroundY = Math.max(0.25, world.getGroundHeight(this.x, this.z));
    if (this.y <= finalGroundY + 0.02 && this.vy <= 0) {
      this.y = finalGroundY;
      this.vy = 0;
    }
    this.agl = Math.max(0, this.y - finalGroundY);

    if (this.agl < 0.08) {
      this.driveMode = 'PARK';
      this.pitch *= Math.exp(-12 * dt);
      this.roll *= Math.exp(-12 * dt);
      if (Math.abs(this.speedMps) > 0.01 && ascend <= 0.05) {
        this.speedMps *= Math.exp(-5 * dt);
      }
    } else {
      this.driveMode = Math.abs(this.speedMps) < 1.2 ? 'HVR' : 'FLY';
      const targetRoll = this.steerAngle * (0.14 + speedNorm * 0.21); // up to ~0.35 rad bank
      const attBlend = 1 - Math.exp(-6.0 * dt);
      this.pitch += (THREE.MathUtils.clamp(targetPitch, -0.22, 0.18) - this.pitch) * attBlend;
      this.roll += (THREE.MathUtils.clamp(targetRoll, -0.35, 0.35) - this.roll) * attBlend;
    }
  }

  private syncTransform(): void {
    this.rig.root.position.set(this.x, this.y, this.z);
    this.rig.root.rotation.order = 'YXZ';
    this.rig.root.rotation.set(this.pitch, -this.heading, -this.roll);

    this.rig.mainRotorSpin.rotation.y = this.mainRotorAngle;
    this.rig.tailRotorSpin.rotation.x = this.tailRotorAngle;
    this.rig.beaconMat.emissiveIntensity = Math.sin(this.elapsed * 5.2) > 0.65 ? 3.2 : 0.35;

    this.rig.updateDashboard(
      Math.abs(this.speedMps) * MPS_TO_MPH,
      this.y * 3.28084,
      this.activeGear,
      this.driveMode,
      headingToCompass(this.heading)
    );

    void this.lightsOn;
    void this.agl;
  }

  getTelemetry(): VehicleTelemetry {
    const absMps = Math.abs(this.speedMps);
    return {
      vehicleId: this.id,
      domain: this.domain,
      x: this.x,
      y: this.y,
      z: this.z,
      headingRad: this.heading,
      pitchRad: this.pitch,
      rollRad: this.roll,
      speedMps: this.speedMps,
      speedMph: absMps * MPS_TO_MPH,
      speedKmh: absMps * MPS_TO_KMH,
      activeGear: this.activeGear,
      effectiveMaxSpeedMph: this.getEffectiveMaxSpeedMph(),
      customSpeedLimitMph: this.customSpeedLimitMph,
      cruiseEnabled: this.cruiseEnabled,
      cruiseTargetMph: this.cruiseTargetMph,
      driveMode: this.driveMode,
      steerAngleRad: this.steerAngle,
      slopePercent: 0,
      hitShoreline: false,
      hitBuilding: this.lastHitBuilding,
    };
  }
}
