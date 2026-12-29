import './styles.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * GTAOPass subclass that excludes alpha-tested foliage, ocean, and sky meshes from the
 * MeshNormalMaterial override pass so cutout leaves never render as opaque AO quads.
 */
class FoliageSafeGTAOPass extends GTAOPass {
  override setSize(width: number, height: number): void {
    super.setSize(
      Math.max(1, Math.floor(width * 0.5)),
      Math.max(1, Math.floor(height * 0.5))
    );
  }

  override overrideVisibility(): void {
    const cache = (this as unknown as { _visibilityCache: Map<THREE.Object3D, boolean> })._visibilityCache;
    this.scene.traverse((object) => {
      cache.set(object, object.visible);
      if (
        (object as THREE.Points).isPoints ||
        (object as THREE.Line).isLine ||
        object.userData?.excludeFromAO === true
      ) {
        object.visible = false;
      }
    });
  }
}
import { SoundEngine } from './audio/SoundEngine.ts';
import { CameraRig } from './camera/CameraRig.ts';
import { latLonToWorld, worldToLatLon } from './geo/projection.ts';
import { avalonToday } from './geo/solar.ts';
import { TOUR_STOPS, type TourStop } from './geo/tourStops.ts';
import { HudController } from './ui/HudController.ts';
import { PlaceLabelsOverlay } from './ui/PlaceLabelsOverlay.ts';
import { BoatVehicle } from './vehicles/BoatVehicle.ts';
import { GolfCartVehicle } from './vehicles/GolfCartVehicle.ts';
import { HelicopterVehicle } from './vehicles/HelicopterVehicle.ts';
import { VehicleManager } from './vehicles/VehicleManager.ts';
import type { VehicleId, VehicleInput } from './vehicles/types.ts';
import { buildBuildingsGroup } from './world/BuildingBuilder.ts';
import { buildLandmarks } from './world/LandmarksBuilder.ts';
import { TIME_PRESETS, createOceanAndSky } from './world/OceanAndSky.ts';
import { OptionalTileLayers } from './world/OptionalTileLayers.ts';
import { createProceduralTextures } from './world/ProceduralTextures.ts';
import { buildRoadsAndPiers } from './world/RoadBuilder.ts';
import { buildStreetProps } from './world/StreetPropsBuilder.ts';
import { buildTerrainGroup } from './world/TerrainBuilder.ts';
import { buildVegetation } from './world/VegetationBuilder.ts';
import { buildWaterDepthTextures } from './world/WaterDepth.ts';
import { buildWildlife } from './world/WildlifeBuilder.ts';
import { searchPlaces, type CatalinaPlace } from './world/PlaceCatalog.ts';
import { WorldQuery } from './world/WorldQuery.ts';
import type { RawCatalinaWorld, WorldManifest } from './world/types.ts';

function setLoadingProgress(pct: number, text: string) {
  const fill = document.getElementById('loading-bar-fill');
  const status = document.getElementById('loading-status');
  if (fill) fill.style.width = `${pct}%`;
  if (status) status.textContent = text;
}

async function fetchWorldData() {
  setLoadingProgress(18, 'Loading Catalina manifest…');
  const manifestRes = await fetch(`${import.meta.env.BASE_URL}data/manifest.json`);
  if (!manifestRes.ok) throw new Error('Missing public/data/manifest.json — run npm run fetch-data');
  const manifest = (await manifestRes.json()) as WorldManifest;

  setLoadingProgress(38, 'Loading real elevation DEMs & OpenStreetMap streets…');
  const [islandDemBuf, avalonDemBuf, worldRes] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL}data/${manifest.dems.island.file}`).then((r) => r.arrayBuffer()),
    fetch(`${import.meta.env.BASE_URL}data/${manifest.dems.avalon.file}`).then((r) => r.arrayBuffer()),
    fetch(`${import.meta.env.BASE_URL}data/${manifest.osm.file}`),
  ]);

  const rawWorld = (await worldRes.json()) as RawCatalinaWorld;
  const islandDem = new Float32Array(islandDemBuf);
  const avalonDem = new Float32Array(avalonDemBuf);

  setLoadingProgress(62, 'Indexing roads, piers, and building footprints…');
  const world = new WorldQuery(manifest, islandDem, avalonDem, rawWorld);
  return world;
}

function alignToNearestRoad(world: WorldQuery, stop: TourStop): { x: number; z: number; heading: number } {
  const raw = latLonToWorld(stop.lat, stop.lon);
  const nearest = world.findNearestDrivableRoad(raw.x, raw.z, 120);
  if (nearest && nearest.dist < 60) {
    return {
      x: nearest.closestX,
      z: nearest.closestZ,
      heading: stop.headingRad,
    };
  }
  return { x: raw.x, z: raw.z, heading: stop.headingRad };
}

function pointInPoly2D(px: number, pz: number, pts: { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findBestRoadViewpoint(
  world: WorldQuery,
  place: CatalinaPlace
): { x: number; z: number; dirX: number; dirZ: number } | null {
  const maxR = 220;
  const nearbyBuildings = world.buildings.filter((b) => {
    if (
      b.maxX < place.x - maxR ||
      b.minX > place.x + maxR ||
      b.maxZ < place.z - maxR ||
      b.minZ > place.z + maxR
    ) {
      return false;
    }
    // Exclude the target building itself
    if (Math.hypot(b.centroidX - place.x, b.centroidZ - place.z) < 8) return false;
    if (
      place.x >= b.minX &&
      place.x <= b.maxX &&
      place.z >= b.minZ &&
      place.z <= b.maxZ &&
      pointInPoly2D(place.x, place.z, b.points)
    ) {
      return false;
    }
    return true;
  });

  const isObstructed = (sx: number, sz: number): boolean => {
    const ts = [0.22, 0.42, 0.62, 0.8];
    for (const t of ts) {
      const px = sx + (place.x - sx) * t;
      const pz = sz + (place.z - sz) * t;
      for (let i = 0; i < nearbyBuildings.length; i++) {
        const b = nearbyBuildings[i];
        if (px < b.minX || px > b.maxX || pz < b.minZ || pz > b.maxZ) continue;
        if (pointInPoly2D(px, pz, b.points)) return true;
      }
    }
    return false;
  };

  let bestScore = Infinity;
  let best: { x: number; z: number; dirX: number; dirZ: number } | null = null;

  for (const road of world.roads) {
    if (!road.drivable || road.points.length < 2) continue;
    const roadPenalty = road.highway === 'service' || !road.name ? 35 : 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t =
        lenSq > 1e-8
          ? Math.max(0, Math.min(1, ((place.x - a.x) * abx + (place.z - a.z) * abz) / lenSq))
          : 0;
      const cx = a.x + t * abx;
      const cz = a.z + t * abz;
      const dist = Math.hypot(place.x - cx, place.z - cz);
      if (dist > maxR) continue;

      let score = dist + roadPenalty;
      if (dist < 16) score += (16 - dist) * 2.0;
      if (score >= bestScore) continue;
      if (isObstructed(cx, cz)) {
        score += 95;
      }
      if (score < bestScore) {
        bestScore = score;
        const len = Math.sqrt(lenSq) || 1;
        best = { x: cx, z: cz, dirX: abx / len, dirZ: abz / len };
      }
    }
  }

  return best;
}

function alignToNearestWater(world: WorldQuery, x: number, z: number): { x: number; z: number } {
  const isDeepWater = (px: number, pz: number) =>
    world.isWater(px, pz) && world.sampleRawElevation(px, pz) < -1.4;
  if (isDeepWater(x, z)) return { x, z };
  for (let r = 18; r <= 6500; r += 36) {
    const steps = Math.max(12, Math.floor((Math.PI * 2 * r) / 55));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isDeepWater(px, pz)) return { x: px, z: pz };
    }
  }
  const harbors = [
    latLonToWorld(33.34445, -118.32425), // Avalon Bay
    latLonToWorld(33.3512, -118.3268),   // Descanso Cove
    latLonToWorld(33.3385, -118.3085),   // Pebbly Beach offshore
    latLonToWorld(33.445, -118.4945),    // Two Harbors Isthmus Cove
  ];
  let best = harbors[0];
  let bestDist = Infinity;
  for (const h of harbors) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bestDist && isDeepWater(h.x, h.z)) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

async function bootstrap() {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.58;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 95000);

  const world = await fetchWorldData();

  setLoadingProgress(76, 'Building terrain, streets, Casino & Avalon harbor…');
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const textures = createProceduralTextures(maxAniso);

  const oceanSky = createOceanAndSky(scene, renderer);
  oceanSky.setDepthTextures(buildWaterDepthTextures(world));
  const terrain = buildTerrainGroup(world, textures, maxAniso);
  const roadsGroup = buildRoadsAndPiers(world, textures);
  const { group: buildingsGroup, wallMaterial } = buildBuildingsGroup(world, textures);
  const landmarks = buildLandmarks(world, textures);
  const streetProps = buildStreetProps(world, textures);
  setLoadingProgress(84, 'Planting Catalina chaparral & canyon trees…');
  const vegetationGroup = await buildVegetation(world, textures);
  const wildlife = buildWildlife(world);

  scene.add(terrain.group, roadsGroup, buildingsGroup, landmarks.group, streetProps.group, vegetationGroup, wildlife.group);

  // Post-processing: MSAA Half-Float render target + opt-in GTAO + subtle bloom + OutputPass
  let ultraHdEnabled = true;
  let gtaoEnabled = false;
  const rtWidth = Math.max(1, window.innerWidth * renderer.getPixelRatio());
  const rtHeight = Math.max(1, window.innerHeight * renderer.getPixelRatio());
  const renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, renderTarget);
  composer.addPass(new RenderPass(scene, camera));
  const gtaoPass = new FoliageSafeGTAOPass(
    scene,
    camera,
    Math.max(1, Math.floor(rtWidth * 0.5)),
    Math.max(1, Math.floor(rtHeight * 0.5))
  );
  gtaoPass.enabled = false;
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.updateGtaoMaterial({
    radius: 0.9,
    distanceExponent: 1,
    thickness: 1,
    scale: 1,
    samples: 8,
    distanceFallOff: 1,
    screenSpaceRadius: false,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 4,
    radiusExponent: 1,
    rings: 1,
    samples: 8,
  });
  gtaoPass.blendIntensity = 0.72;
  composer.addPass(gtaoPass);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.12,
    0.38,
    1.05
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const optionalTiles = new OptionalTileLayers(scene, world);

  setLoadingProgress(90, 'Preparing Golf Cart, Harbor Boat & Island Helicopter…');
  const golfCart = new GolfCartVehicle();
  const boat = new BoatVehicle();
  const helicopter = new HelicopterVehicle();

  const vehicleManager = new VehicleManager(golfCart);
  vehicleManager.registerController(boat);
  vehicleManager.registerController(helicopter);

  boat.object3D.visible = false;
  helicopter.object3D.visible = false;
  scene.add(golfCart.object3D, boat.object3D, helicopter.object3D);

  const initialStop = TOUR_STOPS[0];
  const spawn = alignToNearestRoad(world, initialStop);
  golfCart.spawnAt(spawn.x, spawn.z, spawn.heading, world);

  const boatHubRaw = latLonToWorld(33.34445, -118.32425);
  const boatHub = alignToNearestWater(world, boatHubRaw.x, boatHubRaw.z);
  boat.spawnAt(boatHub.x, boatHub.z, 0.38, world);

  const heliHub = world.helipads[0]
    ? { x: world.helipads[0].x, z: world.helipads[0].z }
    : latLonToWorld(33.336687, -118.311451);
  helicopter.spawnAt(heliHub.x, heliHub.z, -0.72, world);

  const cameraRig = new CameraRig(camera, canvas);
  cameraRig.snapImmediate(golfCart, golfCart.getTelemetry(), world);

  const sound = new SoundEngine();

  const urlParams = new URLSearchParams(window.location.search);
  const debugMode = urlParams.get('debug') === '1';
  const dateParam = urlParams.get('date');
  const avalonDate = avalonToday(dateParam);

  let todIndex = 1; // midday default
  const applyTimePreset = (idx: number, updateHud = true) => {
    todIndex = ((idx % TIME_PRESETS.length) + TIME_PRESETS.length) % TIME_PRESETS.length;
    const { preset, formattedTime } = oceanSky.setTimeOfDay(TIME_PRESETS[todIndex].id, avalonDate);
    wallMaterial.emissiveIntensity = preset.windowGlow;
    landmarks.casinoWindowMaterial.emissiveIntensity = Math.max(0.05, preset.windowGlow * 0.9);
    streetProps.lampBulbMaterial.emissiveIntensity = preset.lampGlow;
    golfCart.setLightsEnabled(preset.headlightsOn);
    boat.setLightsEnabled(preset.headlightsOn);
    helicopter.setLightsEnabled(preset.headlightsOn);
    if (updateHud) {
      hud.setTimeOfDayText(`${preset.label} · ${formattedTime}`);
    }
  };

  const switchActiveVehicle = (id: VehicleId) => {
    const res = vehicleManager.switchTo(id);
    if (!res.switched) {
      hud.showPlannedVehicle(res.descriptor);
      return;
    }
    const active = vehicleManager.getActive();
    golfCart.object3D.visible = active.id === 'golf_cart';
    boat.object3D.visible = active.id === 'boat';
    helicopter.object3D.visible = active.id === 'helicopter';
    landmarks.parkedHelicopter.visible = active.id !== 'helicopter';

    const preset = TIME_PRESETS[todIndex];
    active.setLightsEnabled(preset.headlightsOn);
    hud.setActiveVehicle(active);
    cameraRig.snapImmediate(active, active.getTelemetry(), world);

    if (active.id === 'boat') {
      hud.showToast('Harbor Boat · Space to Jump waves, B to Brake', 2.6);
    } else if (active.id === 'helicopter') {
      hud.showToast('Island Helicopter · Space to Climb, Shift/F to Descend (W auto-lifts off)', 3.2);
    } else {
      hud.showToast('Golf Cart · Space to Jump, B for Handbrake', 2.0);
    }
  };

  let shorelineToastCooldown = 0;
  let hudAirAscend = 0;
  let hudAirDescend = 0;
  let labelsEnabled = true;
  let pinnedPlace: CatalinaPlace | null = null;
  let placeLabels!: PlaceLabelsOverlay;

  const setPinnedPlace = (place: CatalinaPlace | null) => {
    pinnedPlace = place;
    hud.setPinnedPlace(place);
    placeLabels.setPinnedPlace(place);
  };

  const teleportToPlace = (place: CatalinaPlace) => {
    const active = vehicleManager.getActive();
    if (active.domain === 'sea') {
      const wPos = alignToNearestWater(world, place.x, place.z);
      const heading = Math.atan2(place.x - wPos.x, -(place.z - wPos.z));
      active.spawnAt(wPos.x, wPos.z, heading, world);
    } else if (active.domain === 'air') {
      const view = findBestRoadViewpoint(world, place);
      let backX = view ? view.x - place.x : -place.x;
      let backZ = view ? view.z - place.z : -place.z;
      const backLen = Math.hypot(backX, backZ);
      if (backLen < 1) {
        backX = 0.6;
        backZ = -0.8;
      } else {
        backX /= backLen;
        backZ /= backLen;
      }
      const hx = place.x + backX * 46;
      const hz = place.z + backZ * 46;
      const groundAtHover = Math.max(0, world.getGroundHeight(hx, hz));
      const agl = Math.max(32, place.labelY - groundAtHover + 18);
      const heading = Math.atan2(place.x - hx, -(place.z - hz));
      helicopter.spawnHoverAt(hx, hz, heading, world, agl);
    } else {
      const view = findBestRoadViewpoint(world, place);
      if (view) {
        const dist = Math.hypot(place.x - view.x, place.z - view.z);
        const heading =
          dist > 2.5
            ? Math.atan2(place.x - view.x, -(place.z - view.z))
            : Math.atan2(view.dirX, -view.dirZ);
        active.spawnAt(view.x, view.z, heading, world);
      } else {
        active.spawnAt(place.x, place.z, 0, world);
      }
    }
    cameraRig.snapImmediate(active, active.getTelemetry(), world);
    hud.showToast(`📍 ${place.name}`, 2.2);
  };

  const hud = new HudController(
    hudRoot,
    world,
    vehicleManager.listAll(),
    golfCart.speedPresets,
    {
      onSelectPlace(place) {
        setPinnedPlace(place);
        teleportToPlace(place);
      },
      onClearPinnedPlace() {
        setPinnedPlace(null);
        hud.showToast('Cleared pinned location', 1.2);
      },
      onToggleLabels(enabled) {
        labelsEnabled = enabled;
        placeLabels.setLabelsEnabled(enabled);
        hud.showToast(enabled ? 'Location Labels ON' : 'Location Labels OFF', 1.2);
      },
      onSelectTourStop(stop) {
        const active = vehicleManager.getActive();
        const raw = latLonToWorld(stop.lat, stop.lon);
        if (active.domain === 'sea') {
          const wPos = alignToNearestWater(world, raw.x, raw.z);
          active.spawnAt(wPos.x, wPos.z, stop.headingRad, world);
          hud.showToast(`Sailing near ${stop.name}`);
        } else if (active.domain === 'air') {
          if (stop.id === 'pebbly-beach') {
            active.spawnAt(heliHub.x, heliHub.z, -0.72, world);
          } else if (stop.id === 'airport-in-the-sky') {
            const avx = latLonToWorld(33.4053, -118.4161);
            active.spawnAt(avx.x, avx.z, 0.96, world);
          } else {
            helicopter.spawnHoverAt(raw.x, raw.z, stop.headingRad, world, 38);
          }
          hud.showToast(`Over ${stop.name}`);
        } else {
          const target = alignToNearestRoad(world, stop);
          active.spawnAt(target.x, target.z, target.heading, world);
          hud.showToast(`Arrived at ${stop.name}`);
        }
        cameraRig.snapImmediate(active, active.getTelemetry(), world);
      },
      onSelectVehicle(id) {
        switchActiveVehicle(id);
      },
      onSelectCamera(mode) {
        cameraRig.setMode(mode);
        hud.setCameraActive(mode);
      },
      onSelectGear(gear) {
        vehicleManager.getActive().setSpeedGear(gear);
        const t = vehicleManager.getActive().getTelemetry();
        hud.showToast(`Gear ${t.activeGear} · Max ${Math.round(t.effectiveMaxSpeedMph)} mph`, 1.4);
      },
      onChangeCustomSpeed(mph) {
        vehicleManager.getActive().setCustomMaxSpeedMph(mph);
      },
      onToggleCruise() {
        const on = vehicleManager.getActive().toggleCruiseControl();
        const t = vehicleManager.getActive().getTelemetry();
        hud.showToast(on ? `Cruise Control ON · ${Math.round(t.cruiseTargetMph)} mph` : 'Cruise Control OFF', 1.4);
      },
      onCycleTimeOfDay() {
        applyTimePreset(todIndex + 1);
      },
      onToggleMute() {
        sound.unlock();
        hud.setMuted(sound.toggleMute());
      },
      onToggleUltraHd(enabled) {
        ultraHdEnabled = enabled;
        gtaoPass.enabled = enabled && gtaoEnabled;
        oceanSky.setHighResShadows(enabled);
        hud.showToast(enabled ? 'Ultra HD Graphics ON (Bloom + 4K Shadows)' : 'Performance Graphics Mode');
      },
      onToggleGtao(enabled) {
        gtaoEnabled = enabled;
        gtaoPass.enabled = ultraHdEnabled && gtaoEnabled;
        hud.showToast(enabled ? 'Screen-Space AO (GTAO) ON' : 'Screen-Space AO (GTAO) OFF');
      },
      onSetAirCollective(ascend, descend) {
        hudAirAscend = ascend;
        hudAirDescend = descend;
      },
      onToggleLiveEsri(enabled) {
        optionalTiles.setLiveEsriEnabled(enabled);
        hud.showToast(enabled ? 'Live Esri Zoom-18 streaming enabled' : 'Using bundled local imagery');
      },
      onApplyGoogleTiles(apiKey) {
        const ok = optionalTiles.enableGoogle3DTiles(apiKey, camera, renderer);
        hud.showToast(ok ? 'Google Photorealistic 3D Tiles enabled' : 'Enter a valid Google Map Tiles API key');
      },
      onDisableGoogleTiles() {
        optionalTiles.disableGoogle3DTiles();
        hud.showToast('Google 3D Tiles disabled');
      },
    }
  );

  placeLabels = new PlaceLabelsOverlay(hudRoot, world.places, (place) => {
    if (pinnedPlace && pinnedPlace.id === place.id) {
      teleportToPlace(place);
    } else {
      setPinnedPlace(place);
      hud.showToast(`Pinned ${place.name} — click again to jump`, 2.0);
    }
  });
  scene.add(placeLabels.beaconGroup);

  // Keyboard input state
  const keys = new Set<string>();
  const isTyping = (e: KeyboardEvent) =>
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement;

  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    sound.unlock();
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'Tab' ||
      code === 'PageUp' ||
      code === 'PageDown'
    ) {
      e.preventDefault();
    }

    keys.add(code);

    if (e.repeat) return;
    const active = vehicleManager.getActive();
    if (code === 'Tab') {
      const order: VehicleId[] = ['golf_cart', 'boat', 'helicopter'];
      const nextId = order[(order.indexOf(active.id) + 1) % order.length];
      switchActiveVehicle(nextId);
    } else if (code === 'Digit1') {
      active.setSpeedGear(1);
      const t = active.getTelemetry();
      hud.showToast(`Speed 1 · ${Math.round(t.effectiveMaxSpeedMph)} mph`, 1.2);
    } else if (code === 'Digit2') {
      active.setSpeedGear(2);
      const t = active.getTelemetry();
      hud.showToast(`Speed 2 · ${Math.round(t.effectiveMaxSpeedMph)} mph`, 1.2);
    } else if (code === 'Digit3') {
      active.setSpeedGear(3);
      const t = active.getTelemetry();
      hud.showToast(`Speed 3 · ${Math.round(t.effectiveMaxSpeedMph)} mph`, 1.2);
    } else if (code === 'KeyE') {
      active.shiftGear(1);
      hud.showToast(`Speed ${active.getTelemetry().activeGear} · ${Math.round(active.getTelemetry().effectiveMaxSpeedMph)} mph`, 1.0);
    } else if (code === 'KeyQ') {
      active.shiftGear(-1);
      hud.showToast(`Speed ${active.getTelemetry().activeGear} · ${Math.round(active.getTelemetry().effectiveMaxSpeedMph)} mph`, 1.0);
    } else if (code === 'BracketLeft') {
      const minCap = active.domain === 'air' ? 15 : 5;
      const next = Math.max(minCap, Math.round(active.getTelemetry().effectiveMaxSpeedMph) - 2);
      active.setCustomMaxSpeedMph(next);
      hud.showToast(`Speed cap: ${next} mph`, 1.0);
    } else if (code === 'BracketRight') {
      const maxCap = active.domain === 'air' ? 140 : active.domain === 'sea' ? 60 : 80;
      const next = Math.min(maxCap, Math.round(active.getTelemetry().effectiveMaxSpeedMph) + 2);
      active.setCustomMaxSpeedMph(next);
      hud.showToast(`Speed cap: ${next} mph`, 1.0);
    } else if (code === 'KeyC') {
      const on = active.toggleCruiseControl();
      hud.showToast(
        on ? `Cruise Control ON · ${Math.round(active.getTelemetry().cruiseTargetMph)} mph` : 'Cruise Control OFF',
        1.4
      );
    } else if (code === 'KeyV') {
      const nextMode = cameraRig.cycleMode();
      hud.setCameraActive(nextMode);
      hud.showToast(`Camera: ${nextMode === 'street' ? 'Street View' : nextMode.toUpperCase()}`, 1.1);
    } else if (code === 'KeyL') {
      labelsEnabled = !labelsEnabled;
      hud.setLabelsEnabled(labelsEnabled);
      placeLabels.setLabelsEnabled(labelsEnabled);
      hud.showToast(labelsEnabled ? 'Location Labels ON' : 'Location Labels OFF', 1.2);
    } else if (code === 'KeyH') {
      sound.playHorn();
    } else if (code === 'KeyR') {
      const t = active.getTelemetry();
      if (active.domain === 'sea') {
        const wPos = alignToNearestWater(world, t.x, t.z);
        active.spawnAt(wPos.x, wPos.z, t.headingRad, world);
        hud.showToast('Reset boat to open water', 1.2);
      } else if (active.domain === 'air') {
        if (Math.hypot(t.x, t.z) > 16000) {
          active.spawnAt(heliHub.x, heliHub.z, -0.72, world);
          hud.showToast('Returned helicopter to Pebbly Beach Heliport', 1.4);
        } else {
          helicopter.spawnHoverAt(t.x, t.z, t.headingRad, world, 25);
          hud.showToast('Reset helicopter to 25m hover', 1.2);
        }
      } else {
        const nearest = world.findNearestDrivableRoad(t.x, t.z, 250);
        if (nearest) {
          const heading = Math.atan2(nearest.dirX, -nearest.dirZ);
          active.spawnAt(nearest.closestX, nearest.closestZ, heading, world);
        } else {
          active.spawnAt(spawn.x, spawn.z, spawn.heading, world);
        }
        hud.showToast('Reset cart to nearest road', 1.2);
      }
      cameraRig.snapImmediate(active, active.getTelemetry(), world);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
  });

  // Initialize real solar position for today's Avalon date (or ?date=YYYY-MM-DD)
  applyTimePreset(todIndex, true);

  // Optional `?debug=1` rolling 1s FPS overlay
  let fpsEl: HTMLDivElement | null = null;
  let fpsFrameCount = 0;
  let fpsAccumSec = 0;
  let currentFps = 0;
  if (debugMode) {
    fpsEl = document.createElement('div');
    fpsEl.id = 'debug-fps';
    fpsEl.style.cssText =
      'position:fixed;top:108px;left:14px;z-index:9999;padding:4px 8px;border-radius:6px;' +
      'background:rgba(10,18,28,0.78);color:#8ef6c2;font:600 12px/1.2 ui-monospace,SFMono-Regular,monospace;' +
      'pointer-events:none;border:1px solid rgba(142,246,194,0.35);';
    fpsEl.textContent = 'FPS: --';
    document.body.appendChild(fpsEl);
  }

  // Expose lightweight debug handle for automated inspection
  (window as unknown as Record<string, unknown>).__catalinaDebug = {
    getTelemetry: () => vehicleManager.getActive().getTelemetry(),
    getCameraMode: () => cameraRig.getMode(),
    getFps: () => currentFps,
    switchVehicle: (id: VehicleId) => switchActiveVehicle(id),
    listVehicles: () => vehicleManager.listAll(),
    wildlife: wildlife.counts,
    places: world.places,
    searchPlaces: (q: string) => searchPlaces(world.places, q),
    jumpToPlace: (q: string) => {
      const match = searchPlaces(world.places, q, 1)[0];
      if (!match) return null;
      setPinnedPlace(match);
      teleportToPlace(match);
      return match;
    },
    getPinnedPlace: () => pinnedPlace,
    setCameraMode: (m: 'chase' | 'street' | 'hood' | 'drone') => {
      cameraRig.setMode(m);
      hud.setCameraActive(m);
    },
    stats: world.manifest.osm,
  };

  setLoadingProgress(100, 'Welcome to Avalon!');
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    setTimeout(() => {
      overlay.classList.add('fade-out');
      setTimeout(() => overlay.remove(), 480);
    }, 220);
  }

  // Main render loop
  let lastTime: number | null = null;
  let elapsed = 0;

  function animate(now: number) {
    requestAnimationFrame(animate);
    if (lastTime === null) lastTime = now;
    const rawDt = (now - lastTime) * 0.001;
    const dt = Math.max(0.001, Math.min(0.05, rawDt));
    lastTime = now;
    elapsed += dt;

    if (fpsEl) {
      fpsFrameCount++;
      fpsAccumSec += Math.max(0, Math.min(0.25, rawDt));
      if (fpsAccumSec >= 1.0) {
        currentFps = fpsFrameCount / fpsAccumSec;
        fpsEl.textContent = `FPS: ${currentFps.toFixed(1)}`;
        fpsFrameCount = 0;
        fpsAccumSec = 0;
      }
    }

    if (shorelineToastCooldown > 0) shorelineToastCooldown -= dt;

    const input: VehicleInput = {
      throttle: keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0,
      brake: keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0,
      steer:
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
      handbrake: keys.has('KeyB'),
      jump: keys.has('Space'),
      ascend:
        keys.has('Space') || keys.has('PageUp') || hudAirAscend > 0 ? 1 : 0,
      descend:
        keys.has('ShiftLeft') ||
        keys.has('ShiftRight') ||
        keys.has('KeyF') ||
        keys.has('ControlLeft') ||
        keys.has('ControlRight') ||
        keys.has('PageDown') ||
        hudAirDescend > 0
          ? 1
          : 0,
    };

    const active = vehicleManager.getActive();
    const telemetry = active.update(dt, input, world);

    if (telemetry.hitShoreline && shorelineToastCooldown <= 0) {
      if (active.domain === 'sea') {
        hud.showToast('Shallow water / pier reached — steer back into Avalon Bay', 2.0);
      } else {
        hud.showToast('Shoreline reached — switch to Boat (⛵) in the top bar!', 2.6);
      }
      shorelineToastCooldown = 3.0;
    }

    cameraRig.update(dt, active, telemetry, world);
    oceanSky.update(elapsed, telemetry.x, telemetry.z, telemetry.y);
    terrain.update(elapsed);
    streetProps.update(elapsed);
    landmarks.update(elapsed);
    wildlife.update(elapsed, dt, telemetry.x, telemetry.z);

    const ll = worldToLatLon(telemetry.x, telemetry.z);
    optionalTiles.update(ll.lat, ll.lon, camera);

    sound.update(telemetry.speedMph, telemetry.y, telemetry.slopePercent);
    hud.update(dt, telemetry);
    placeLabels.update(elapsed, camera, cameraRig.getMode(), telemetry);

    if (ultraHdEnabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Failed to launch Catalina 3D Drive:', err);
  const status = document.getElementById('loading-status');
  if (status) {
    status.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
});
