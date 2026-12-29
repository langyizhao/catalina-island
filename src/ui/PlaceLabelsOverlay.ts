import * as THREE from 'three';
import type { CameraMode } from '../camera/CameraRig.ts';
import type { VehicleTelemetry } from '../vehicles/types.ts';
import type { CatalinaPlace } from '../world/PlaceCatalog.ts';

interface PillSlot {
  btn: HTMLButtonElement;
  iconEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  distEl: HTMLSpanElement;
  boundPlace: CatalinaPlace | null;
  lastKey: string;
}

interface AcceptedBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const POOL_SIZE = 18;
const MAX_VISIBLE = 16;

function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)}km`;
  }
  return `${Math.max(1, Math.round(meters))}m`;
}

export class PlaceLabelsOverlay {
  readonly beaconGroup: THREE.Group;

  private readonly places: CatalinaPlace[];
  private readonly layerEl: HTMLDivElement;
  private readonly pool: PillSlot[] = [];
  private readonly onClickLabel: (place: CatalinaPlace) => void;

  private readonly diamondMesh: THREE.Mesh;
  private readonly haloMesh: THREE.Mesh;
  private readonly pillarMesh: THREE.Mesh;
  private readonly corePillarMesh: THREE.Mesh;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly pillarMat: THREE.MeshBasicMaterial;
  private readonly corePillarMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial;

  private readonly tempVec = new THREE.Vector3();
  private pinnedPlace: CatalinaPlace | null = null;
  private labelsEnabled = true;

  constructor(
    hudRoot: HTMLElement,
    places: CatalinaPlace[],
    onClickLabel: (place: CatalinaPlace) => void
  ) {
    this.places = places;
    this.onClickLabel = onClickLabel;

    // 1. Floating HTML labels container & reusable pool
    this.layerEl = document.createElement('div');
    this.layerEl.id = 'place-labels-layer';
    this.layerEl.className = 'place-labels-layer';
    hudRoot.insertBefore(this.layerEl, hudRoot.firstChild);

    for (let i = 0; i < POOL_SIZE; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'place-label-pill hidden';

      const iconEl = document.createElement('span');
      iconEl.className = 'pl-icon';
      const nameEl = document.createElement('span');
      nameEl.className = 'pl-name';
      const distEl = document.createElement('span');
      distEl.className = 'pl-dist';

      btn.append(iconEl, nameEl, distEl);

      const slot: PillSlot = {
        btn,
        iconEl,
        nameEl,
        distEl,
        boundPlace: null,
        lastKey: '',
      };

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (slot.boundPlace) {
          this.onClickLabel(slot.boundPlace);
        }
      });

      this.layerEl.appendChild(btn);
      this.pool.push(slot);
    }

    // 2. Glowing 3D Pin Beacon (excluded from GTAO so alpha column never darkens)
    this.beaconGroup = new THREE.Group();
    this.beaconGroup.name = 'PlacePinBeacon';
    this.beaconGroup.visible = false;
    this.beaconGroup.userData.excludeFromAO = true;

    const pillarHeight = 76;
    const pillarGeo = new THREE.CylinderGeometry(0.55, 1.35, pillarHeight, 16, 1, true);
    pillarGeo.translate(0, pillarHeight * 0.5, 0);
    this.pillarMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.pillarMesh = new THREE.Mesh(pillarGeo, this.pillarMat);
    this.pillarMesh.userData.excludeFromAO = true;
    this.beaconGroup.add(this.pillarMesh);

    const coreHeight = 85;
    const coreGeo = new THREE.CylinderGeometry(0.28, 0.55, coreHeight, 12, 1, true);
    coreGeo.translate(0, coreHeight * 0.5, 0);
    this.corePillarMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.corePillarMesh = new THREE.Mesh(coreGeo, this.corePillarMat);
    this.corePillarMesh.userData.excludeFromAO = true;
    this.beaconGroup.add(this.corePillarMesh);

    const diamondGeo = new THREE.OctahedronGeometry(2.3, 0);
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.96,
    });
    this.diamondMesh = new THREE.Mesh(diamondGeo, this.beaconMat);
    this.diamondMesh.position.y = 5.0;
    this.diamondMesh.userData.excludeFromAO = true;
    this.beaconGroup.add(this.diamondMesh);

    const haloGeo = new THREE.RingGeometry(2.6, 3.8, 32);
    haloGeo.rotateX(-Math.PI * 0.5);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.position.y = 0.35;
    this.haloMesh.userData.excludeFromAO = true;
    this.beaconGroup.add(this.haloMesh);
  }

  setLabelsEnabled(enabled: boolean): void {
    this.labelsEnabled = enabled;
    if (!enabled && !this.pinnedPlace) {
      this.hideAll();
    }
  }

  isLabelsEnabled(): boolean {
    return this.labelsEnabled;
  }

  setPinnedPlace(place: CatalinaPlace | null): void {
    this.pinnedPlace = place;
    if (place) {
      this.beaconGroup.position.set(place.x, Math.max(place.y + 1, place.labelY - 2.2), place.z);
      this.beaconGroup.visible = true;
    } else {
      this.beaconGroup.visible = false;
    }
  }

  getPinnedPlace(): CatalinaPlace | null {
    return this.pinnedPlace;
  }

  private hideAll(): void {
    for (const slot of this.pool) {
      slot.boundPlace = null;
      slot.btn.classList.add('hidden');
    }
  }

  update(
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    cameraMode: CameraMode,
    telemetry: VehicleTelemetry
  ): void {
    // Animate 3D beacon if visible
    if (this.pinnedPlace && this.beaconGroup.visible) {
      const bob = Math.sin(elapsed * 2.6) * 1.1;
      this.diamondMesh.position.y = 5.0 + bob;
      this.diamondMesh.rotation.y = elapsed * 1.55;

      const pulse = 0.9 + 0.42 * (0.5 + 0.5 * Math.sin(elapsed * 3.1));
      this.haloMesh.scale.set(pulse, 1, pulse);
      this.haloMat.opacity = 0.32 + 0.42 * (1 - (pulse - 0.9) / 0.42);
      this.pillarMat.opacity = 0.22 + 0.08 * Math.sin(elapsed * 2.0);
      this.corePillarMat.opacity = 0.48 + 0.14 * Math.sin(elapsed * 2.4);
    }

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    if (viewW <= 0 || viewH <= 0) {
      this.hideAll();
      return;
    }

    if (!this.labelsEnabled && !this.pinnedPlace) {
      this.hideAll();
      return;
    }

    const baseRadius =
      cameraMode === 'drone' || telemetry.domain === 'air'
        ? 700
        : telemetry.domain === 'sea'
        ? 420
        : 340;

    const candidates: {
      place: CatalinaPlace;
      dist: number;
      score: number;
      sx: number;
      sy: number;
      maxDist: number;
      isPinned: boolean;
    }[] = [];

    for (const place of this.places) {
      const isPinned = this.pinnedPlace !== null && place.id === this.pinnedPlace.id;
      if (!this.labelsEnabled && !isPinned) continue;

      const dx = place.x - telemetry.x;
      const dz = place.z - telemetry.z;
      const dist = Math.hypot(dx, dz);

      const prioScale = place.priority >= 4.5 ? 1.55 : place.priority >= 2.5 ? 1.0 : 0.68;
      const maxDist = baseRadius * prioScale;
      if (!isPinned && dist > maxDist) continue;

      const anchorY = isPinned ? place.labelY + 6.8 : place.labelY;
      this.tempVec.set(place.x, anchorY, place.z);
      this.tempVec.project(camera);

      // Behind camera or beyond far clip
      if (this.tempVec.z > 0.995 || this.tempVec.z < -1) continue;

      let sx = (this.tempVec.x * 0.5 + 0.5) * viewW;
      let sy = (-this.tempVec.y * 0.5 + 0.5) * viewH;

      if (isPinned) {
        sx = Math.max(84, Math.min(viewW - 84, sx));
        sy = Math.max(88, Math.min(viewH - 64, sy));
      } else {
        if (sx < 72 || sx > viewW - 72 || sy < 78 || sy > viewH - 54) continue;
      }

      const score = isPinned ? -1e9 : dist - place.priority * 28;
      candidates.push({ place, dist, score, sx, sy, maxDist, isPinned });
    }

    candidates.sort((a, b) => a.score - b.score);

    const acceptedBoxes: AcceptedBox[] = [];
    let used = 0;

    for (const c of candidates) {
      if (used >= MAX_VISIBLE || used >= this.pool.length) break;

      const halfW = Math.min(118, 36 + c.place.name.length * 3.5);
      const boxH = 29;
      const box: AcceptedBox = {
        left: c.sx - halfW,
        right: c.sx + halfW,
        top: c.sy - boxH,
        bottom: c.sy,
      };

      let overlaps = false;
      if (!c.isPinned) {
        for (const prev of acceptedBoxes) {
          if (
            box.left < prev.right &&
            box.right > prev.left &&
            box.top < prev.bottom &&
            box.bottom > prev.top
          ) {
            overlaps = true;
            break;
          }
        }
      }
      if (overlaps) continue;
      acceptedBoxes.push(box);

      const slot = this.pool[used++];
      slot.boundPlace = c.place;

      const distLabel = formatDistance(c.dist);
      const stateKey = `${c.place.id}|${distLabel}|${c.isPinned ? '1' : '0'}`;
      if (slot.lastKey !== stateKey) {
        slot.lastKey = stateKey;
        slot.iconEl.textContent = c.place.icon;
        slot.nameEl.textContent = c.place.name;
        slot.distEl.textContent = distLabel;
        slot.btn.className = `place-label-pill cat-${c.place.category}${c.isPinned ? ' is-pinned' : ''}`;
        slot.btn.title = c.isPinned
          ? `Click to jump to ${c.place.name}`
          : `Click to pin ${c.place.name}`;
      }

      slot.btn.classList.remove('hidden');
      slot.btn.style.transform = `translate3d(${c.sx.toFixed(1)}px, ${c.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;

      if (c.isPinned) {
        slot.btn.style.opacity = '1';
      } else {
        const t = Math.max(0, Math.min(1, (c.dist - c.maxDist * 0.55) / (c.maxDist * 0.45)));
        slot.btn.style.opacity = (1 - t * 0.62).toFixed(2);
      }
    }

    for (let i = used; i < this.pool.length; i++) {
      const slot = this.pool[i];
      if (slot.boundPlace !== null) {
        slot.boundPlace = null;
        slot.btn.classList.add('hidden');
      }
    }
  }
}
