import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import {
  ORIGIN_LAT,
  ORIGIN_LON,
  lonLatToTileXY,
  tileBoundsToWorld,
} from '../geo/projection.ts';
import type { WorldQuery } from './WorldQuery.ts';

/**
 * Optional live-streaming map layers (OFF by default so startup is 100% offline/local).
 */
export class OptionalTileLayers {
  private readonly scene: THREE.Scene;
  private readonly world: WorldQuery;
  private readonly liveEsriGroup = new THREE.Group();
  private readonly loadedEsriKeys = new Set<string>();
  private esriEnabled = false;
  private tilesRenderer: TilesRenderer | null = null;
  private googleActive = false;

  constructor(scene: THREE.Scene, world: WorldQuery) {
    this.scene = scene;
    this.world = world;
    this.liveEsriGroup.name = 'OptionalLiveEsriZ18';
    this.liveEsriGroup.visible = false;
    this.scene.add(this.liveEsriGroup);
  }

  setLiveEsriEnabled(enabled: boolean) {
    this.esriEnabled = enabled;
    this.liveEsriGroup.visible = enabled;
  }

  isGoogleTilesActive(): boolean {
    return this.googleActive;
  }

  enableGoogle3DTiles(apiKey: string, camera: THREE.Camera, renderer: THREE.WebGLRenderer): boolean {
    this.disableGoogle3DTiles();
    const trimmed = apiKey.trim();
    if (!trimmed) return false;

    const url = `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(trimmed)}`;
    const tiles = new TilesRenderer(url);
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);

    // Transform WGS84 ECEF coordinates to Avalon local ENU (+X=East, +Y=Up, -Z=North)
    const latRad = THREE.MathUtils.degToRad(ORIGIN_LAT);
    const lonRad = THREE.MathUtils.degToRad(ORIGIN_LON);
    const a = 6378137.0;
    const e2 = 6.69437999014e-3;
    const N = a / Math.sqrt(1 - e2 * Math.sin(latRad) * Math.sin(latRad));
    const ox = N * Math.cos(latRad) * Math.cos(lonRad);
    const oy = N * Math.cos(latRad) * Math.sin(lonRad);
    const oz = N * (1 - e2) * Math.sin(latRad);

    const east = new THREE.Vector3(-Math.sin(lonRad), Math.cos(lonRad), 0);
    const north = new THREE.Vector3(
      -Math.sin(latRad) * Math.cos(lonRad),
      -Math.sin(latRad) * Math.sin(lonRad),
      Math.cos(latRad)
    );
    const up = new THREE.Vector3(
      Math.cos(latRad) * Math.cos(lonRad),
      Math.cos(latRad) * Math.sin(lonRad),
      Math.sin(latRad)
    );

    // Map ECEF basis into Three.js (+X=East, +Y=Up, -Z=North => +Z=-North)
    const south = north.clone().negate();
    const rot = new THREE.Matrix4().makeBasis(east, up, south).transpose();
    const trans = new THREE.Matrix4().makeTranslation(-ox, -oy, -oz);
    const full = new THREE.Matrix4().multiplyMatrices(rot, trans);

    tiles.group.matrixAutoUpdate = false;
    tiles.group.matrix.copy(full);
    tiles.group.matrixWorldNeedsUpdate = true;

    this.scene.add(tiles.group);
    this.tilesRenderer = tiles;
    this.googleActive = true;
    return true;
  }

  disableGoogle3DTiles() {
    if (this.tilesRenderer) {
      this.scene.remove(this.tilesRenderer.group);
      this.tilesRenderer.dispose();
      this.tilesRenderer = null;
    }
    this.googleActive = false;
  }

  update(playerLat: number, playerLon: number, camera: THREE.Camera) {
    if (this.tilesRenderer) {
      camera.updateMatrixWorld();
      this.tilesRenderer.update();
    }

    if (!this.esriEnabled) return;
    const z = 18;
    const center = lonLatToTileXY(playerLat, playerLon, z);
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = center.tx + dx;
        const ty = center.ty + dy;
        const key = `${z}/${tx}/${ty}`;
        if (this.loadedEsriKeys.has(key)) continue;
        this.loadedEsriKeys.add(key);

        const b = tileBoundsToWorld(z, tx, tx, ty, ty);
        const geo = new THREE.PlaneGeometry(b.width, b.depth, 10, 10);
        geo.rotateX(-Math.PI / 2);
        const posAttr = geo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < posAttr.count; i++) {
          const wx = b.centerX + posAttr.getX(i);
          const wz = b.centerZ + posAttr.getZ(i);
          posAttr.setY(i, this.world.getGroundHeight(wx, wz) + 0.03);
        }
        geo.computeVertexNormals();

        const url = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
        const tex = loader.load(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.92,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(b.centerX, 0, b.centerZ);
        mesh.receiveShadow = true;
        this.liveEsriGroup.add(mesh);
      }
    }
  }
}
