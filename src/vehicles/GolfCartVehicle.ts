import * as THREE from 'three';
import { headingToCompass } from '../geo/projection.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';
import { buildGolfCartModel, type GolfCartRig } from './GolfCartModel.ts';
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

export const GOLF_CART_SPEED_PRESETS: SpeedGearPreset[] = [
  {
    gear: 1,
    id: 'speed20',
    label: 'Cruiser 20',
    shortLabel: '20 mph',
    maxSpeedMph: 20,
    maxSpeedMps: 20 * MPH_TO_MPS,
    accelMps2: 6.5,
    description: 'Town & waterfront cruising (20 mph)',
  },
  {
    gear: 2,
    id: 'speed40',
    label: 'Touring 40',
    shortLabel: '40 mph',
    maxSpeedMph: 40,
    maxSpeedMps: 40 * MPH_TO_MPS,
    accelMps2: 11.5,
    description: 'Brisk canyon & coastal road touring (40 mph)',
  },
  {
    gear: 3,
    id: 'speed80',
    label: 'Turbo 80',
    shortLabel: '80 mph',
    maxSpeedMph: 80,
    maxSpeedMps: 80 * MPH_TO_MPS,
    accelMps2: 19.5,
    description: 'High-speed island express mode (80 mph)',
  },
];

const MAX_REVERSE_MPS = 8 * MPH_TO_MPS;
const WHEELBASE = 1.62;
const HALF_TRACK = 0.56;
const CART_COLLISION_RADIUS = 1.15;
const CART_JUMP_IMPULSE = 6.8;
const CART_GRAVITY = 18.0;

export class GolfCartVehicle implements IVehicleController {
  readonly id = 'golf_cart' as const;
  readonly name = 'Golf Cart';
  readonly domain = 'land' as const;
  readonly available = true;
  readonly statusTag = 'Active · v1';
  readonly plannedHub = 'Avalon Streets & Canyon Roads';
  readonly description = '4-seater coastal electric golf cart with 4 speed gears, custom speed cap, and cruise control.';
  readonly speedPresets = GOLF_CART_SPEED_PRESETS;

  readonly object3D: THREE.Object3D;
  readonly driverEyeLocalPos = new THREE.Vector3(-0.28, 1.44, -0.02);
  readonly hoodCamLocalPos = new THREE.Vector3(0, 1.05, -1.25);
  readonly chaseCamOffset = new THREE.Vector3(0, 2.05, 4.9);

  private readonly rig: GolfCartRig;
  private x = 0;
  private y = 2.5;
  private z = 0;
  private heading = 0; // 0 = North (-Z), +PI/2 = East (+X)
  private pitch = 0;
  private roll = 0;
  private speedMps = 0; // signed (+forward, -reverse)
  private steerAngle = 0;
  private wheelSpinAngle = 0;
  private activeGear = 1; // Default: Cruiser 20 mph
  private customSpeedLimitMph: number | null = null;
  private cruiseEnabled = false;
  private cruiseTargetMph = 0;
  private slopePercent = 0;
  private driveMode: DriveMode = 'PARK';
  private lightsOn = false;
  private lastHitShoreline = false;
  private lastHitBuilding = false;
  private bodyBounce = 0;
  private baseGroundY = 2.5;
  private jumpOffset = 0;
  private jumpVy = 0;
  private jumpCooldown = 0;
  private landingSquash = 0;

  constructor() {
    this.rig = buildGolfCartModel();
    this.object3D = this.rig.root;
  }

  private getEffectiveMaxSpeedMph(): number {
    if (this.customSpeedLimitMph != null) {
      return Math.max(5, Math.min(80, this.customSpeedLimitMph));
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
    this.steerAngle = 0;
    this.cruiseEnabled = false;
    this.cruiseTargetMph = 0;
    this.driveMode = 'PARK';
    this.lastHitShoreline = false;
    this.lastHitBuilding = false;

    const gy = Math.max(0.25, world.getGroundHeight(x, z));
    this.baseGroundY = gy;
    this.y = gy;
    this.jumpOffset = 0;
    this.jumpVy = 0;
    this.jumpCooldown = 0;
    this.landingSquash = 0;
    this.pitch = 0;
    this.roll = 0;
    this.syncTransform(0);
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
    this.customSpeedLimitMph = Math.max(5, Math.min(80, Math.round(mph)));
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
    this.cruiseTargetMph = curMph >= 2.5 ? Math.min(maxMph, curMph) : Math.min(maxMph, Math.max(8, maxMph * 0.75));
    return true;
  }

  setLightsEnabled(on: boolean): void {
    this.lightsOn = on;
    for (const spot of this.rig.headlightSpots) {
      spot.intensity = on ? 26 : 0;
    }
    this.rig.headlightBulbs.emissiveIntensity = on ? 2.2 : 0.35;
  }

  update(dt: number, input: VehicleInput, world: WorldQuery): VehicleTelemetry {
    const clampedDt = Math.max(0.001, Math.min(dt, 1 / 20));
    const steps = Math.max(1, Math.ceil(clampedDt / (1 / 90)));
    const h = clampedDt / steps;

    this.lastHitShoreline = false;
    this.lastHitBuilding = false;

    for (let s = 0; s < steps; s++) {
      this.stepPhysics(h, input, world);
    }

    this.syncTransform(clampedDt);
    this.rig.taillightMat.emissiveIntensity =
      input.brake > 0.1 || input.handbrake || this.speedMps < -0.1 ? 2.1 : this.lightsOn ? 0.85 : 0.25;

    return this.getTelemetry();
  }

  private stepPhysics(dt: number, input: VehicleInput, world: WorldQuery): void {
    const preset = this.getActivePreset();
    const maxSpeedMps = this.getEffectiveMaxSpeedMph() * MPH_TO_MPS;
    const absSpeed = Math.abs(this.speedMps);

    // Cancel cruise control if driver brakes or pulls handbrake
    if (this.cruiseEnabled && (input.brake > 0.08 || input.handbrake)) {
      this.cruiseEnabled = false;
      this.cruiseTargetMph = 0;
    }

    // Effective forward throttle & brake/reverse
    let throttle = Math.max(0, Math.min(1, input.throttle));
    let brake = Math.max(0, Math.min(1, input.brake));

    // Jump trigger (Space) & vertical arc
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;
    if (input.jump && this.jumpOffset <= 0.02 && this.jumpCooldown <= 0) {
      this.jumpVy = CART_JUMP_IMPULSE;
      this.jumpCooldown = 0.12;
    }
    const isAirborne = this.jumpOffset > 0 || this.jumpVy > 0;
    if (isAirborne) {
      this.jumpOffset += this.jumpVy * dt;
      this.jumpVy -= CART_GRAVITY * dt;
      if (this.jumpOffset <= 0 && this.jumpVy < 0) {
        this.landingSquash = -Math.min(0.085, Math.abs(this.jumpVy) * 0.011);
        this.jumpOffset = 0;
        this.jumpVy = 0;
      }
    }
    this.landingSquash *= Math.exp(-14 * dt);

    // Steering response tapers smoothly with speed (and softens while airborne)
    const speedRatio = Math.min(1, absSpeed / (80 * MPH_TO_MPS));
    const maxSteer = 0.58 - speedRatio * 0.36;
    const airSteerScale = this.jumpOffset > 0.05 ? 0.45 : 1.0;
    const targetSteer = input.steer * maxSteer * airSteerScale;
    const steerRate = 1 - Math.exp(-10.5 * dt);
    this.steerAngle += (targetSteer - this.steerAngle) * steerRate;

    // Acceleration / braking / cruise control
    const accelMag = preset.accelMps2 + (this.customSpeedLimitMph ? Math.max(0, (this.customSpeedLimitMph - 18) * 0.11) : 0);
    // Gentle slope effect (strong electric torque easily climbs steep 18% Catalina hills)
    const gradeForce = -Math.sin(this.pitch) * 1.4;

    if (input.handbrake && !isAirborne) {
      this.driveMode = 'BRK';
      const decel = 14.5 * dt;
      if (absSpeed <= decel) this.speedMps = 0;
      else this.speedMps -= Math.sign(this.speedMps) * decel;
    } else if (brake > 0.05 && this.speedMps > 0.35 && !isAirborne) {
      // Braking while rolling forward
      this.driveMode = 'BRK';
      this.speedMps = Math.max(0, this.speedMps - brake * 12.5 * dt);
    } else if (brake > 0.05 && this.speedMps <= 0.35 && !isAirborne) {
      // Reverse gear
      this.driveMode = 'REV';
      this.speedMps = Math.max(-MAX_REVERSE_MPS, this.speedMps - brake * 4.2 * dt);
    } else if (throttle > 0.05 && !isAirborne) {
      this.driveMode = 'FWD';
      if (this.speedMps < 0) {
        this.speedMps = Math.min(0, this.speedMps + 12.0 * dt);
      } else {
        const netAccel = throttle * accelMag + Math.max(-1.0, gradeForce);
        this.speedMps = Math.min(maxSpeedMps, this.speedMps + netAccel * dt);
      }
    } else if (this.cruiseEnabled && !isAirborne) {
      this.driveMode = 'FWD';
      const targetMps = Math.min(maxSpeedMps, this.cruiseTargetMph * MPH_TO_MPS);
      const err = targetMps - this.speedMps;
      const cmd = Math.max(-6.5, Math.min(accelMag, err * 3.0));
      this.speedMps = Math.max(0, Math.min(maxSpeedMps, this.speedMps + cmd * dt));
    } else if (!isAirborne) {
      // Natural electric regenerative coasting drag
      const drag = (1.65 + absSpeed * 0.085) * dt;
      if (absSpeed <= drag) {
        this.speedMps = 0;
        this.driveMode = 'PARK';
      } else {
        this.speedMps -= Math.sign(this.speedMps) * drag;
        this.driveMode = this.speedMps > 0 ? 'FWD' : 'REV';
      }
    }

    // Gentle speed trim if player lowered speed cap while moving faster
    if (this.speedMps > maxSpeedMps && !input.handbrake) {
      this.speedMps = Math.max(maxSpeedMps, this.speedMps - 8.0 * dt);
    }

    // Bicycle model heading update (steer > 0 turns right => +heading)
    if (Math.abs(this.speedMps) > 0.02) {
      const turnRadiusFactor = Math.tan(this.steerAngle) / WHEELBASE;
      this.heading += this.speedMps * turnRadiusFactor * dt;
    }

    // Forward direction (+heading clockwise from North -Z)
    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    let nextX = this.x + fwdX * this.speedMps * dt;
    let nextZ = this.z + fwdZ * this.speedMps * dt;

    // Prevent driving into open water (piers are allowed!)
    if (world.isWater(nextX, nextZ)) {
      this.lastHitShoreline = true;
      nextX = this.x;
      nextZ = this.z;
      this.speedMps *= -0.1;
      if (Math.abs(this.speedMps) < 0.25) this.speedMps = 0;
    }

    // Building footprint sliding collision
    const col = world.resolveBuildingCollision(nextX, nextZ, CART_COLLISION_RADIUS);
    if (col.hit) {
      this.lastHitBuilding = true;
      nextX = col.x;
      nextZ = col.z;
      // Remove inward normal velocity component smoothly
      const vn = fwdX * this.speedMps * col.normalX + fwdZ * this.speedMps * col.normalZ;
      if (vn < 0) {
        this.speedMps *= 0.65;
      }
    }

    this.x = nextX;
    this.z = nextZ;

    // 4-wheel terrain contact sampling (never let a wheel edge dip into deep ocean water)
    const rightX = Math.cos(this.heading);
    const rightZ = Math.sin(this.heading);
    const centerY = Math.max(0.25, world.getGroundHeight(this.x, this.z));
    const sampleWheelY = (wx: number, wz: number) => {
      const h = world.getGroundHeight(wx, wz);
      return h < 0.2 ? centerY : h;
    };

    const hFL = sampleWheelY(this.x + fwdX * 0.82 - rightX * HALF_TRACK, this.z + fwdZ * 0.82 - rightZ * HALF_TRACK);
    const hFR = sampleWheelY(this.x + fwdX * 0.82 + rightX * HALF_TRACK, this.z + fwdZ * 0.82 + rightZ * HALF_TRACK);
    const hRL = sampleWheelY(this.x - fwdX * 0.8 - rightX * HALF_TRACK, this.z - fwdZ * 0.8 - rightZ * HALF_TRACK);
    const hRR = sampleWheelY(this.x - fwdX * 0.8 + rightX * HALF_TRACK, this.z - fwdZ * 0.8 + rightZ * HALF_TRACK);

    const targetY = Math.max(0.25, (hFL + hFR + hRL + hRR) * 0.25);
    const frontAvg = (hFL + hFR) * 0.5;
    const rearAvg = (hRL + hRR) * 0.5;
    const leftAvg = (hFL + hRL) * 0.5;
    const rightAvg = (hFR + hRR) * 0.5;

    const targetPitch =
      Math.atan2(frontAvg - rearAvg, WHEELBASE) +
      (this.jumpOffset > 0.02 ? THREE.MathUtils.clamp(this.jumpVy * 0.015, -0.08, 0.11) : 0);
    const targetRoll = Math.atan2(leftAvg - rightAvg, HALF_TRACK * 2);

    const suspBlend = 1 - Math.exp(-16 * dt);
    this.baseGroundY += (targetY - this.baseGroundY) * suspBlend;
    this.y = this.baseGroundY + this.jumpOffset;
    this.pitch += (THREE.MathUtils.clamp(targetPitch, -0.45, 0.45) - this.pitch) * suspBlend;
    this.roll += (THREE.MathUtils.clamp(targetRoll, -0.35, 0.35) - this.roll) * suspBlend;
    this.slopePercent = Math.tan(this.pitch) * 100;

    // Spin wheels proportionally to distance traveled
    this.wheelSpinAngle -= (this.speedMps * dt) / 0.245;

    // Subtle body bounce while driving (suppressed in mid-air)
    this.bodyBounce =
      this.jumpOffset > 0.02
        ? 0
        : Math.sin(this.wheelSpinAngle * 0.5) * Math.min(0.014, absSpeed * 0.0012);
  }

  private syncTransform(_dt: number): void {
    this.rig.root.position.set(this.x, this.y, this.z);
    // Heading rotates around Y (-heading so +heading rotates clockwise from -Z toward +X)
    this.rig.root.rotation.order = 'YXZ';
    this.rig.root.rotation.set(this.pitch, -this.heading, -this.roll);

    this.rig.bodyGroup.position.y = this.bodyBounce + this.landingSquash;
    this.rig.updateGroundContact(this.jumpOffset);

    // Steering pivots & wheel rotation
    this.rig.wheelFLPivot.rotation.y = -this.steerAngle;
    this.rig.wheelFRPivot.rotation.y = -this.steerAngle;
    this.rig.wheelFLSpin.rotation.x = this.wheelSpinAngle;
    this.rig.wheelFRSpin.rotation.x = this.wheelSpinAngle;
    this.rig.wheelRLSpin.rotation.x = this.wheelSpinAngle;
    this.rig.wheelRRSpin.rotation.x = this.wheelSpinAngle;

    // Animated steering wheel & live 3D cockpit OLED speedometer
    this.rig.steeringWheel.rotation.z = -this.steerAngle * 2.4;
    this.rig.updateDashboard(
      Math.abs(this.speedMps) * MPS_TO_MPH,
      this.activeGear,
      this.driveMode,
      headingToCompass(this.heading)
    );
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
      slopePercent: this.slopePercent,
      hitShoreline: this.lastHitShoreline,
      hitBuilding: this.lastHitBuilding,
    };
  }
}
