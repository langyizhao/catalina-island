import * as THREE from 'three';
import type { IVehicleController, VehicleTelemetry } from '../vehicles/types.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';

export type CameraMode = 'chase' | 'street' | 'hood' | 'drone';

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';

  private orbitYawOffset = 0;
  private orbitPitchOffset = 0;
  private chaseDistance = 5.1;
  private droneDistance = 42;
  private dronePitch = 0.56;
  private droneYaw = 0.35;

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastInteractionTime = -100;
  private lastVehicleId = '';

  private readonly currentPos = new THREE.Vector3();
  private readonly currentLookAt = new THREE.Vector3();
  private initialized = false;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;

    domElement.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.lastInteractionTime = performance.now() * 0.001;

      if (this.mode === 'drone') {
        this.droneYaw -= dx * 0.006;
        this.dronePitch = THREE.MathUtils.clamp(this.dronePitch + dy * 0.005, 0.16, 1.38);
      } else if (this.mode === 'street') {
        this.orbitYawOffset = THREE.MathUtils.clamp(this.orbitYawOffset - dx * 0.005, -2.35, 2.35);
        this.orbitPitchOffset = THREE.MathUtils.clamp(this.orbitPitchOffset - dy * 0.004, -0.75, 0.75);
      } else {
        this.orbitYawOffset -= dx * 0.006;
        this.orbitPitchOffset = THREE.MathUtils.clamp(this.orbitPitchOffset + dy * 0.004, -0.25, 0.9);
      }
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'chase') {
          this.chaseDistance = THREE.MathUtils.clamp(this.chaseDistance + e.deltaY * 0.008, 3.0, 24.0);
        } else if (this.mode === 'drone') {
          this.droneDistance = THREE.MathUtils.clamp(this.droneDistance + e.deltaY * 0.05, 15, 260);
        }
      },
      { passive: true }
    );
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.orbitYawOffset = 0;
    this.orbitPitchOffset = 0;
    if (mode === 'street' || mode === 'hood') {
      this.camera.fov = 68;
    } else if (mode === 'drone') {
      this.camera.fov = 58;
    } else {
      this.camera.fov = 62;
    }
    this.camera.updateProjectionMatrix();
    this.initialized = false;
  }

  cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'street', 'hood', 'drone'];
    const idx = (order.indexOf(this.mode) + 1) % order.length;
    this.setMode(order[idx]);
    return this.mode;
  }

  snapImmediate(vehicle: IVehicleController, telemetry: VehicleTelemetry, world: WorldQuery): void {
    this.initialized = false;
    this.update(0.016, vehicle, telemetry, world);
  }

  update(dt: number, vehicle: IVehicleController, telemetry: VehicleTelemetry, world: WorldQuery): void {
    dt = Math.max(0.001, Math.min(0.05, dt));
    if (this.lastVehicleId !== vehicle.id) {
      this.lastVehicleId = vehicle.id;
      this.chaseDistance = vehicle.chaseCamOffset.z;
      this.orbitYawOffset = 0;
      this.orbitPitchOffset = 0;
      this.initialized = false;
    }
    const now = performance.now() * 0.001;
    const obj = vehicle.object3D;
    obj.updateMatrixWorld(true);

    // Gently re-center orbit camera while driving after idle period
    if (
      !this.isDragging &&
      this.mode === 'chase' &&
      now - this.lastInteractionTime > 2.4 &&
      Math.abs(telemetry.speedMps) > 0.8
    ) {
      const recenter = 1 - Math.exp(-2.8 * dt);
      this.orbitYawOffset += (0 - this.orbitYawOffset) * recenter;
      this.orbitPitchOffset += (0 - this.orbitPitchOffset) * recenter;
    }

    if (this.mode === 'street') {
      const eyeWorld = vehicle.driverEyeLocalPos.clone().applyMatrix4(obj.matrixWorld);
      const pitch = this.orbitPitchOffset - 0.12;
      const localLook = new THREE.Vector3(
        -Math.sin(this.orbitYawOffset) * Math.cos(pitch) * 10,
        Math.sin(pitch) * 10,
        -Math.cos(this.orbitYawOffset) * Math.cos(pitch) * 10
      );
      const targetWorld = vehicle.driverEyeLocalPos.clone().add(localLook).applyMatrix4(obj.matrixWorld);

      this.camera.position.copy(eyeWorld);
      this.camera.lookAt(targetWorld);
      return;
    }

    if (this.mode === 'hood') {
      const hoodWorld = vehicle.hoodCamLocalPos.clone().applyMatrix4(obj.matrixWorld);
      const localTarget = vehicle.hoodCamLocalPos.clone().add(new THREE.Vector3(0, 0.25, -18));
      const targetWorld = localTarget.applyMatrix4(obj.matrixWorld);
      this.camera.position.copy(hoodWorld);
      this.camera.lookAt(targetWorld);
      return;
    }

    if (this.mode === 'drone') {
      const yaw = telemetry.headingRad + this.droneYaw;
      const horiz = Math.cos(this.dronePitch) * this.droneDistance;
      const vert = Math.sin(this.dronePitch) * this.droneDistance;
      const desiredPos = new THREE.Vector3(
        telemetry.x - Math.sin(yaw) * horiz,
        telemetry.y + vert,
        telemetry.z + Math.cos(yaw) * horiz
      );
      const minY = world.getGroundHeight(desiredPos.x, desiredPos.z) + 3.0;
      if (desiredPos.y < minY) desiredPos.y = minY;

      const lookAt = new THREE.Vector3(telemetry.x, telemetry.y + 1.5, telemetry.z);
      if (!this.initialized) {
        this.currentPos.copy(desiredPos);
        this.currentLookAt.copy(lookAt);
        this.initialized = true;
      } else {
        const blend = 1 - Math.exp(-6.5 * dt);
        this.currentPos.lerp(desiredPos, blend);
        this.currentLookAt.lerp(lookAt, blend);
      }
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLookAt);
      return;
    }

    // Default: Velocity-aligned smooth Chase camera
    const yaw = telemetry.headingRad + this.orbitYawOffset;
    const dist = this.chaseDistance;
    const height = vehicle.chaseCamOffset.y + this.orbitPitchOffset * 4.0;

    const desiredPos = new THREE.Vector3(
      telemetry.x - Math.sin(yaw) * dist,
      telemetry.y + Math.max(1.0, height),
      telemetry.z + Math.cos(yaw) * dist
    );

    const terrainFloor = world.getGroundHeight(desiredPos.x, desiredPos.z) + 1.05;
    desiredPos.y = Math.max(desiredPos.y, telemetry.y + 1.25, terrainFloor);

    const fwdX = Math.sin(telemetry.headingRad);
    const fwdZ = -Math.cos(telemetry.headingRad);
    const lookAhead = vehicle.domain === 'air' ? 9.0 : vehicle.domain === 'sea' ? 7.0 : 4.2;
    const desiredLookAt = new THREE.Vector3(
      telemetry.x + fwdX * lookAhead,
      telemetry.y + (vehicle.domain === 'air' ? 1.6 : 1.25),
      telemetry.z + fwdZ * lookAhead
    );

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLookAt);
      this.initialized = true;
    } else {
      const posBlend = 1 - Math.exp(-8.5 * dt);
      const lookBlend = 1 - Math.exp(-11.0 * dt);
      this.currentPos.lerp(desiredPos, posBlend);
      this.currentLookAt.lerp(desiredLookAt, lookBlend);
    }

    const currentFloor = world.getGroundHeight(this.currentPos.x, this.currentPos.z) + 1.0;
    this.currentPos.y = Math.max(this.currentPos.y, telemetry.y + 1.15, currentFloor);

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }
}
