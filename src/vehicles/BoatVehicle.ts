import * as THREE from 'three';
import { headingToCompass } from '../geo/projection.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';
import { buildBoatModel, type BoatRig } from './BoatModel.ts';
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

export const BOAT_SPEED_PRESETS: SpeedGearPreset[] = [
  {
    gear: 1,
    id: 'harbor12',
    label: 'Harbor 12',
    shortLabel: '10 kt',
    maxSpeedMph: 12,
    maxSpeedMps: 12 * MPH_TO_MPS,
    accelMps2: 3.6,
    description: 'Calm harbor no-wake cruising (12 mph / ~10 kt)',
  },
  {
    gear: 2,
    id: 'coastal30',
    label: 'Coastal 30',
    shortLabel: '26 kt',
    maxSpeedMph: 30,
    maxSpeedMps: 30 * MPH_TO_MPS,
    accelMps2: 7.5,
    description: 'Planing coastal runabout speed (30 mph / ~26 kt)',
  },
  {
    gear: 3,
    id: 'offshore55',
    label: 'Offshore 55',
    shortLabel: '48 kt',
    maxSpeedMph: 55,
    maxSpeedMps: 55 * MPH_TO_MPS,
    accelMps2: 12.8,
    description: 'Full-throttle open channel speed (55 mph / ~48 kt)',
  },
];

const MAX_REVERSE_MPS = 9 * MPH_TO_MPS;
const MIN_CAP_MPH = 5;
const MAX_CAP_MPH = 60;
const BOAT_JUMP_IMPULSE = 7.4;
const BOAT_GRAVITY = 17.5;

/**
 * Matches the dominant WNW swell wave frequencies in `OceanAndSky.ts` so the boat
 * bobs and rolls harmoniously with the rendered Pacific surface.
 */
function sampleWaveHeight(x: number, z: number, elapsed: number): number {
  const w1 = Math.sin((x * 0.94 + z * 0.34) * 0.105 - elapsed * 1.15) * 0.085;
  const w2 = Math.cos((x * 0.35 + z * 0.94) * 0.165 - elapsed * 0.92) * 0.055;
  const w3 = Math.sin((x * 0.75 - z * 0.66) * 0.25 + elapsed * 0.78) * 0.032;
  return w1 + w2 + w3;
}

export class BoatVehicle implements IVehicleController {
  readonly id = 'boat' as const;
  readonly name = 'Harbor Boat';
  readonly domain = 'sea' as const;
  readonly available = true;
  readonly statusTag = 'Active · v2';
  readonly plannedHub = 'Green Pleasure Pier & Cabrillo Mole';
  readonly description = '7.6m coastal sport cruiser with planing hull, V-wake, marine chartplotter, and pier/shoreline containment.';
  readonly speedPresets = BOAT_SPEED_PRESETS;

  readonly object3D: THREE.Object3D;
  readonly driverEyeLocalPos = new THREE.Vector3(-0.42, 1.78, -0.05);
  readonly hoodCamLocalPos = new THREE.Vector3(0, 1.32, -3.35);
  readonly chaseCamOffset = new THREE.Vector3(0, 3.1, 9.8);

  private readonly rig: BoatRig;
  private x = 0;
  private y = 0.05;
  private z = 0;
  private heading = 0.38;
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
  private lastHitShoreline = false;
  private elapsed = 0;
  private waveBaseY = 0.05;
  private jumpOffset = 0;
  private jumpVy = 0;
  private jumpCooldown = 0;
  private splashDip = 0;
  private splashBurst = 0;

  constructor() {
    this.rig = buildBoatModel();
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

  private isHullInWater(x: number, z: number, heading: number, world: WorldQuery): boolean {
    if (!world.isWater(x, z)) return false;
    const fwdX = Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = Math.sin(heading);
    return (
      world.isWater(x + fwdX * 3.5, z + fwdZ * 3.5) &&
      world.isWater(x - fwdX * 3.5, z - fwdZ * 3.5) &&
      world.isWater(x - rightX * 1.3, z - rightZ * 1.3) &&
      world.isWater(x + rightX * 1.3, z + rightZ * 1.3)
    );
  }

  spawnAt(x: number, z: number, headingRad: number, _world: WorldQuery): void {
    this.x = x;
    this.z = z;
    this.heading = headingRad;
    this.speedMps = 0;
    this.steerAngle = 0;
    this.cruiseEnabled = false;
    this.cruiseTargetMph = 0;
    this.driveMode = 'PARK';
    this.lastHitShoreline = false;
    this.waveBaseY = sampleWaveHeight(x, z, this.elapsed);
    this.y = this.waveBaseY;
    this.jumpOffset = 0;
    this.jumpVy = 0;
    this.jumpCooldown = 0;
    this.splashDip = 0;
    this.splashBurst = 0;
    this.pitch = 0;
    this.roll = 0;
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
      curMph >= 2.5 ? Math.min(maxMph, curMph) : Math.min(maxMph, Math.max(6, maxMph * 0.72));
    return true;
  }

  setLightsEnabled(on: boolean): void {
    this.lightsOn = on;
    for (const spot of this.rig.headlightSpots) {
      spot.intensity = on ? 32 : 0;
    }
    this.rig.headlightBulbs.emissiveIntensity = on ? 2.4 : 0.35;
    this.rig.navPortMat.emissiveIntensity = on ? 2.8 : 1.1;
    this.rig.navStbdMat.emissiveIntensity = on ? 2.8 : 1.1;
    this.rig.sternLightMat.emissiveIntensity = on ? 2.6 : 0.9;
  }

  update(dt: number, input: VehicleInput, world: WorldQuery): VehicleTelemetry {
    const clampedDt = Math.max(0.001, Math.min(dt, 1 / 20));
    const steps = Math.max(1, Math.ceil(clampedDt / (1 / 90)));
    const h = clampedDt / steps;

    this.lastHitShoreline = false;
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

    if (this.cruiseEnabled && (input.brake > 0.08 || input.handbrake)) {
      this.cruiseEnabled = false;
      this.cruiseTargetMph = 0;
    }

    const throttle = Math.max(0, Math.min(1, input.throttle));
    const brake = Math.max(0, Math.min(1, input.brake));

    // Wave-hop jump (Space) with slight speed bonus
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;
    if (input.jump && this.jumpOffset <= 0.03 && this.jumpCooldown <= 0) {
      this.jumpVy = BOAT_JUMP_IMPULSE + Math.min(1.6, absSpeed * 0.07);
      this.jumpCooldown = 0.14;
      this.splashBurst = 0.55;
    }
    const isAirborne = this.jumpOffset > 0 || this.jumpVy > 0;
    if (isAirborne) {
      this.jumpOffset += this.jumpVy * dt;
      this.jumpVy -= BOAT_GRAVITY * dt;
      if (this.jumpOffset <= 0 && this.jumpVy < 0) {
        const impact = Math.abs(this.jumpVy);
        this.splashDip = -Math.min(0.15, impact * 0.016);
        this.splashBurst = Math.min(0.7, impact * 0.08);
        this.jumpOffset = 0;
        this.jumpVy = 0;
      }
    }
    this.splashDip *= Math.exp(-9 * dt);
    this.splashBurst *= Math.exp(-2.8 * dt);

    // Smooth rudder deflection (slightly damped at high offshore speeds)
    const speedRatio = Math.min(1, absSpeed / (55 * MPH_TO_MPS));
    const maxSteer = 0.62 - speedRatio * 0.24;
    const targetSteer = input.steer * maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-6.5 * dt));

    const accelMag =
      preset.accelMps2 +
      (this.customSpeedLimitMph ? Math.max(0, (this.customSpeedLimitMph - 12) * 0.16) : 0);

    if (input.handbrake && !isAirborne) {
      this.driveMode = 'BRK';
      const decel = (6.8 + absSpeed * 0.35) * dt;
      if (absSpeed <= decel) this.speedMps = 0;
      else this.speedMps -= Math.sign(this.speedMps) * decel;
    } else if (brake > 0.05 && this.speedMps > 0.3 && !isAirborne) {
      this.driveMode = 'BRK';
      this.speedMps = Math.max(0, this.speedMps - brake * 8.2 * dt);
    } else if (brake > 0.05 && this.speedMps <= 0.3 && !isAirborne) {
      this.driveMode = 'REV';
      this.speedMps = Math.max(-MAX_REVERSE_MPS, this.speedMps - brake * 3.4 * dt);
    } else if (throttle > 0.05 && !isAirborne) {
      this.driveMode = 'FWD';
      if (this.speedMps < 0) {
        this.speedMps = Math.min(0, this.speedMps + 8.5 * dt);
      } else {
        this.speedMps = Math.min(maxSpeedMps, this.speedMps + throttle * accelMag * dt);
      }
    } else if (this.cruiseEnabled && !isAirborne) {
      this.driveMode = 'FWD';
      const targetMps = Math.min(maxSpeedMps, this.cruiseTargetMph * MPH_TO_MPS);
      const err = targetMps - this.speedMps;
      const cmd = Math.max(-5.2, Math.min(accelMag, err * 2.4));
      this.speedMps = Math.max(0, Math.min(maxSpeedMps, this.speedMps + cmd * dt));
    } else if (!isAirborne) {
      // Natural hydrodynamic drag
      const drag = (0.72 + absSpeed * 0.12) * dt;
      if (absSpeed <= drag) {
        this.speedMps = 0;
        this.driveMode = 'PARK';
      } else {
        this.speedMps -= Math.sign(this.speedMps) * drag;
        this.driveMode = this.speedMps > 0 ? 'FWD' : 'REV';
      }
    }

    if (this.speedMps > maxSpeedMps && !input.handbrake) {
      this.speedMps = Math.max(maxSpeedMps, this.speedMps - 5.5 * dt);
    }

    // Outboards provide nimble thrust-vectored turning even at low dock speeds
    const dirSign = this.speedMps < -0.15 ? -1 : 1;
    const airTurnScale = isAirborne ? 0.45 : 1.0;
    const turnAuthority = (0.28 + 0.92 * Math.min(1, absSpeed / 6.0)) * airTurnScale;
    this.heading += this.steerAngle * dirSign * turnAuthority * 1.15 * dt;

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const dx = fwdX * this.speedMps * dt;
    const dz = fwdZ * this.speedMps * dt;
    let nextX = this.x + dx;
    let nextZ = this.z + dz;

    // 4-corner hull containment against dry land and piers with tangential slide
    if (!this.isHullInWater(nextX, nextZ, this.heading, world)) {
      this.lastHitShoreline = true;
      if (this.isHullInWater(this.x + dx, this.z, this.heading, world)) {
        nextX = this.x + dx;
        nextZ = this.z;
        this.speedMps *= 0.85;
      } else if (this.isHullInWater(this.x, this.z + dz, this.heading, world)) {
        nextX = this.x;
        nextZ = this.z + dz;
        this.speedMps *= 0.85;
      } else {
        nextX = this.x;
        nextZ = this.z;
        this.speedMps *= -0.12;
        if (Math.abs(this.speedMps) < 0.25) this.speedMps = 0;
      }
    }

    this.x = nextX;
    this.z = nextZ;

    // Wave buoyancy & hydrodynamic attitude (planing bow lift + inward turn banking)
    const rightX = Math.cos(this.heading);
    const rightZ = Math.sin(this.heading);
    const hCenter = sampleWaveHeight(this.x, this.z, this.elapsed);
    const hBow = sampleWaveHeight(this.x + fwdX * 3.0, this.z + fwdZ * 3.0, this.elapsed);
    const hStern = sampleWaveHeight(this.x - fwdX * 3.0, this.z - fwdZ * 3.0, this.elapsed);
    const hPort = sampleWaveHeight(this.x - rightX * 1.2, this.z - rightZ * 1.2, this.elapsed);
    const hStbd = sampleWaveHeight(this.x + rightX * 1.2, this.z + rightZ * 1.2, this.elapsed);

    const wavePitch = Math.atan2(hBow - hStern, 6.0);
    const waveRoll = Math.atan2(hPort - hStbd, 2.4);

    // Bow lifts up smoothly entering plane (~8–24 mph), settles slightly at top speed
    const mph = Math.max(0, this.speedMps * MPS_TO_MPH);
    const planeBell = Math.sin(Math.min(1, mph / 34) * Math.PI);
    const planingPitch = this.speedMps > 0.2 ? planeBell * 0.082 + Math.min(0.032, mph * 0.00055) : -0.015 * Math.min(1, absSpeed / 4);

    const airPitch = isAirborne ? THREE.MathUtils.clamp(this.jumpVy * 0.022, -0.1, 0.18) : 0;

    // Positive roll leans starboard down into a right turn (steerAngle > 0)
    const bankRoll = this.steerAngle * dirSign * Math.min(1, absSpeed / 12) * 0.32;

    const blend = 1 - Math.exp(-8.5 * dt);
    this.waveBaseY += (hCenter - this.waveBaseY) * blend;
    this.y = this.waveBaseY + this.jumpOffset + this.splashDip;
    this.pitch += (THREE.MathUtils.clamp(wavePitch + planingPitch + airPitch, -0.26, 0.28) - this.pitch) * blend;
    this.roll += (THREE.MathUtils.clamp(waveRoll + bankRoll, -0.38, 0.38) - this.roll) * blend;
  }

  private syncTransform(): void {
    this.rig.root.position.set(this.x, this.y, this.z);
    this.rig.root.rotation.order = 'YXZ';
    this.rig.root.rotation.set(this.pitch, -this.heading, -this.roll);

    this.rig.steeringWheel.rotation.z = -this.steerAngle * 2.2;
    this.rig.outboardPivot.rotation.y = this.steerAngle * 0.58;

    const wakeRatio = Math.max(0, this.speedMps * MPS_TO_MPH) / 38;
    this.rig.updateWake(wakeRatio, this.elapsed, this.jumpOffset + Math.max(0, this.splashDip), this.splashBurst);

    this.rig.updateDashboard(
      Math.abs(this.speedMps) * MPS_TO_MPH,
      this.activeGear,
      this.driveMode,
      headingToCompass(this.heading)
    );

    void this.lightsOn;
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
      hitShoreline: this.lastHitShoreline,
      hitBuilding: false,
    };
  }
}
