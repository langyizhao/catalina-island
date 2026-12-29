import type * as THREE from 'three';
import type { WorldQuery } from '../world/WorldQuery.ts';

export type VehicleDomain = 'land' | 'sea' | 'air';
export type VehicleId = 'golf_cart' | 'boat' | 'helicopter';

export interface SpeedGearPreset {
  gear: number; // 1..4
  id: string;
  label: string;
  shortLabel: string;
  maxSpeedMph: number;
  maxSpeedMps: number;
  accelMps2: number;
  description: string;
}

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (also engages reverse from standstill)
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  jump?: boolean; // land/sea hop trigger (Space)
  ascend?: number; // 0..1 (air domain collective up)
  descend?: number; // 0..1 (air domain collective down)
}

export type DriveMode = 'FWD' | 'REV' | 'BRK' | 'PARK' | 'HVR' | 'FLY';

export interface VehicleTelemetry {
  vehicleId: VehicleId;
  domain: VehicleDomain;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  pitchRad: number;
  rollRad: number;
  speedMps: number;
  speedMph: number;
  speedKmh: number;
  activeGear: number;
  effectiveMaxSpeedMph: number;
  customSpeedLimitMph: number | null;
  cruiseEnabled: boolean;
  cruiseTargetMph: number;
  driveMode: DriveMode;
  steerAngleRad: number;
  slopePercent: number;
  hitShoreline: boolean;
  hitBuilding: boolean;
}

export interface VehicleDescriptor {
  id: VehicleId;
  name: string;
  domain: VehicleDomain;
  available: boolean;
  statusTag: string;
  plannedHub: string;
  description: string;
}

export interface IVehicleController extends VehicleDescriptor {
  readonly object3D: THREE.Object3D;
  readonly driverEyeLocalPos: THREE.Vector3;
  readonly hoodCamLocalPos: THREE.Vector3;
  readonly chaseCamOffset: THREE.Vector3;
  readonly speedPresets: SpeedGearPreset[];
  spawnAt(x: number, z: number, headingRad: number, world: WorldQuery): void;
  setSpeedGear(gear: number): void;
  shiftGear(delta: number): void;
  setCustomMaxSpeedMph(mph: number | null): void;
  toggleCruiseControl(): boolean;
  setLightsEnabled(on: boolean): void;
  update(dt: number, input: VehicleInput, world: WorldQuery): VehicleTelemetry;
  getTelemetry(): VehicleTelemetry;
}
