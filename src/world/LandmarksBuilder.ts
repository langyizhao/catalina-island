import * as THREE from 'three';
import { latLonToWorld } from '../geo/projection.ts';
import type { ProceduralTextureSet } from './ProceduralTextures.ts';
import type { WorldQuery } from './WorldQuery.ts';

export interface LandmarksResult {
  group: THREE.Group;
  casinoWindowMaterial: THREE.MeshStandardMaterial;
  parkedHelicopter: THREE.Object3D;
  update: (elapsedTime: number) => void;
}

function buildCatalinaCasino(
  world: WorldQuery,
  textures: ProceduralTextureSet
): { group: THREE.Group; windowMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  g.name = 'CatalinaCasino';

  const pos = latLonToWorld(33.348948, -118.325917);
  const groundY = Math.max(2.0, world.sampleRawElevation(pos.x, pos.z));
  g.position.set(pos.x, groundY - 0.5, pos.z);

  const creamMat = new THREE.MeshStandardMaterial({
    map: textures.stuccoColor,
    normalMap: textures.stuccoNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xf6f0e3,
    roughness: 0.58,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xdccfb8, roughness: 0.5, metalness: 0.1 });
  const windowMat = new THREE.MeshStandardMaterial({
    map: textures.casinoWallColor,
    normalMap: textures.casinoWallNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    emissive: new THREE.Color(0xffd088),
    emissiveMap: textures.casinoWallEmissive,
    emissiveIntensity: 0.05,
    roughness: 0.42,
    metalness: 0.14,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.tileRoof,
    normalMap: textures.tileRoofNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: 0xd85e3e,
    roughness: 0.68,
    metalness: 0.06,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xb8904a, roughness: 0.28, metalness: 0.85 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xcbc4b4, roughness: 0.85 });

  // Casino Point seawall plinth & promenade step
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(31.5, 33.5, 4.6, 56), baseMat);
  plinth.position.y = -0.5;
  plinth.receiveShadow = true;
  g.add(plinth);

  const step = new THREE.Mesh(new THREE.CylinderGeometry(28.5, 29.2, 0.8, 56), trimMat);
  step.position.y = 2.0;
  step.receiveShadow = true;
  g.add(step);

  // Lower theater drum with mural-toned loggia ring
  const lowerDrum = new THREE.Mesh(new THREE.CylinderGeometry(23.2, 23.8, 12.6, 56), creamMat);
  lowerDrum.position.y = 7.8;
  lowerDrum.castShadow = true;
  lowerDrum.receiveShadow = true;
  g.add(lowerDrum);

  const muralBand = new THREE.Mesh(
    new THREE.CylinderGeometry(23.5, 23.5, 2.8, 56, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x267485, roughness: 0.45, metalness: 0.18 })
  );
  muralBand.position.y = 5.0;
  g.add(muralBand);

  // Ground-level arched loggia walkway overhang
  const overhang = new THREE.Mesh(new THREE.CylinderGeometry(27.2, 26.4, 1.35, 56), trimMat);
  overhang.position.y = 6.3;
  overhang.castShadow = true;
  g.add(overhang);

  // 36 fluted Art Deco perimeter columns
  const colGeo = new THREE.CylinderGeometry(0.4, 0.48, 6.2, 12);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const col = new THREE.Mesh(colGeo, creamMat);
    col.position.set(Math.cos(a) * 25.6, 3.1, Math.sin(a) * 25.6);
    col.castShadow = true;
    g.add(col);
  }

  // Upper ballroom wraparound terrace balustrade
  const terraceBand = new THREE.Mesh(new THREE.CylinderGeometry(25.0, 24.5, 1.25, 56), trimMat);
  terraceBand.position.y = 14.3;
  g.add(terraceBand);

  // Upper ballroom drum wrapped in HD Art Deco fluted wall + arched ballroom windows
  const upperDrum = new THREE.Mesh(new THREE.CylinderGeometry(21.7, 22.1, 12.6, 56), windowMat);
  upperDrum.position.y = 20.8;
  upperDrum.castShadow = true;
  upperDrum.receiveShadow = true;
  g.add(upperDrum);

  // 16 subtle projecting Art Deco vertical pilasters between window bays
  const pilGeo = new THREE.BoxGeometry(0.9, 12.4, 0.9);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const pil = new THREE.Mesh(pilGeo, creamMat);
    pil.position.set(Math.cos(a) * 22.0, 20.8, Math.sin(a) * 22.0);
    pil.rotation.y = -a + Math.PI / 2;
    pil.castShadow = true;
    g.add(pil);
  }

  // Stepped cornice below red tile dome
  const cornice1 = new THREE.Mesh(new THREE.CylinderGeometry(23.1, 22.2, 0.9, 56), trimMat);
  cornice1.position.y = 27.3;
  g.add(cornice1);

  // Iconic conical red Spanish tile roof with 24 radial clay tile ridges
  const roof = new THREE.Mesh(new THREE.ConeGeometry(23.4, 10.6, 56), roofMat);
  roof.position.y = 32.8;
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  const ridgeGeo = new THREE.BoxGeometry(0.28, 0.24, 24.6);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const ridge = new THREE.Mesh(ridgeGeo, new THREE.MeshStandardMaterial({ color: 0xb1492f, roughness: 0.72 }));
    ridge.position.set(Math.cos(a) * 11.4, 32.65, Math.sin(a) * 11.4);
    ridge.rotation.order = 'YXZ';
    ridge.rotation.y = -a + Math.PI / 2;
    ridge.rotation.x = 0.42;
    g.add(ridge);
  }

  // Top cupola & bronze finial
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.0, 2.2, 20), trimMat);
  cupola.position.y = 38.4;
  g.add(cupola);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 12), bronzeMat);
  spire.position.y = 40.4;
  g.add(spire);

  // Real dimensions: 180 ft (54.9 m) diameter, 140 ft (42.7 m) tall
  g.scale.set(1.17, 1.04, 1.17);

  return { group: g, windowMat };
}

/**
 * Curved sleek fiberglass boat hull built from ExtrudeGeometry instead of boxy rectangles.
 */
function createBoatHullGeometry(length: number, beam: number, depth: number): THREE.ExtrudeGeometry {
  const hw = beam * 0.5;
  const hl = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw * 0.78, hl); // stern left
  shape.lineTo(hw * 0.78, hl); // stern right
  shape.quadraticCurveTo(hw, 0, hw * 0.55, -hl * 0.65);
  shape.quadraticCurveTo(hw * 0.22, -hl * 0.92, 0, -hl); // pointed bow
  shape.quadraticCurveTo(-hw * 0.22, -hl * 0.92, -hw * 0.55, -hl * 0.65);
  shape.quadraticCurveTo(-hw, 0, -hw * 0.78, hl);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, depth * 0.7, 0);
  return geo;
}

function buildHarborFleet(world: WorldQuery): { group: THREE.Group; boats: THREE.Group[] } {
  const g = new THREE.Group();
  g.name = 'AvalonHarborFleet';
  const boats: THREE.Group[] = [];

  const hullWhite = new THREE.MeshPhysicalMaterial({
    color: 0xfafaf8,
    roughness: 0.18,
    metalness: 0.04,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const navyAccent = new THREE.MeshPhysicalMaterial({
    color: 0x0f496c,
    roughness: 0.22,
    clearcoat: 0.85,
  });
  const teakMat = new THREE.MeshStandardMaterial({ color: 0x9b6e44, roughness: 0.74 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x16384a,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const stainlessMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.18, metalness: 0.9 });
  const sailMat = new THREE.MeshStandardMaterial({ color: 0xf5f4ef, roughness: 0.65 });
  const buoyOrange = new THREE.MeshStandardMaterial({ color: 0xf2642a, roughness: 0.45 });

  const sailHullGeo = createBoatHullGeometry(8.8, 2.7, 1.05);
  const yachtHullGeo = createBoatHullGeometry(10.2, 3.2, 1.25);

  const harborCenter = latLonToWorld(33.3458, -118.3238);
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 1.45 - 0.8;
    const ring = i % 3;
    const dist = 75 + ring * 55 + (i % 2) * 18;
    const bx = harborCenter.x + Math.cos(angle) * dist;
    const bz = harborCenter.z + Math.sin(angle) * dist;
    if (world.sampleRawElevation(bx, bz) > -1.0) continue;

    const boat = new THREE.Group();
    const isSailboat = i % 2 === 0;
    const scale = isSailboat ? 0.92 + (i % 3) * 0.22 : 1.02 + (i % 3) * 0.3;

    const hull = new THREE.Mesh(isSailboat ? sailHullGeo : yachtHullGeo, hullWhite);
    hull.castShadow = true;
    boat.add(hull);

    // Teak aft deck
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(isSailboat ? 1.85 : 2.35, 0.08, isSailboat ? 3.2 : 3.8),
      teakMat
    );
    deck.position.set(0, isSailboat ? 0.86 : 1.04, 1.9);
    boat.add(deck);

    // Hull sheer stripe
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(isSailboat ? 2.55 : 3.02, 0.2, isSailboat ? 5.6 : 6.4),
      navyAccent
    );
    stripe.position.set(0, isSailboat ? 0.52 : 0.65, 0.4);
    boat.add(stripe);

    // Streamlined cabin with dark wraparound reflective windshield
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(isSailboat ? 1.9 : 2.35, isSailboat ? 0.85 : 1.15, isSailboat ? 2.9 : 4.2),
      hullWhite
    );
    cabin.position.set(0, isSailboat ? 1.24 : 1.56, isSailboat ? -0.1 : -0.2);
    cabin.castShadow = true;
    const windWrap = new THREE.Mesh(
      new THREE.BoxGeometry(isSailboat ? 1.96 : 2.42, 0.42, isSailboat ? 2.1 : 3.1),
      glassMat
    );
    windWrap.position.set(0, isSailboat ? 1.38 : 1.72, isSailboat ? -0.45 : -0.65);
    boat.add(cabin, windWrap);

    if (isSailboat) {
      // Tapered mast + boom with furled white mainsail + forestay
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.075, 11.2, 8), stainlessMat);
      mast.position.set(0, 6.4, -0.5);
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.6, 8), sailMat);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(0, 2.35, 1.3);
      const jib = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 9.6, 6), sailMat);
      jib.rotation.x = -0.37;
      jib.position.set(0, 6.2, -2.3);
      boat.add(mast, boom, jib);
    } else {
      // Flybridge radar arch for motor yachts
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 2.0), hullWhite);
      bridge.position.set(0, 2.38, 0.1);
      const arch = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.8, 0.25), stainlessMat);
      arch.position.set(0, 2.65, 1.0);
      boat.add(bridge, arch);
    }

    // Small orange/white mooring buoy just ahead of bow
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), buoyOrange);
    buoy.position.set(0, 0.15, -5.8);
    boat.add(buoy);

    boat.scale.setScalar(scale);
    boat.position.set(bx, 0.08, bz);
    boat.rotation.y = 0.6 + ((i * 0.37) % 1.2);
    boat.userData.phase = i * 1.13;
    g.add(boat);
    boats.push(boat);
  }

  // Docked Catalina Express catamaran ferry at Cabrillo Mole
  const mole = latLonToWorld(33.344554, -118.321745);
  const ferry = new THREE.Group();
  ferry.name = 'CatalinaExpressFerry';
  const fHullGeo = createBoatHullGeometry(28, 2.3, 2.2);
  const fHullL = new THREE.Mesh(fHullGeo, hullWhite);
  fHullL.position.set(-3.3, 0.2, 0);
  const fHullR = new THREE.Mesh(fHullGeo, hullWhite);
  fHullR.position.set(3.3, 0.2, 0);
  const fDeck1 = new THREE.Mesh(new THREE.BoxGeometry(9.4, 3.2, 23.5), hullWhite);
  fDeck1.position.set(0, 3.1, 0.8);
  fDeck1.castShadow = true;
  const fGlass1 = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.15, 19.5), glassMat);
  fGlass1.position.set(0, 3.6, 0.2);
  const fStripe = new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.68, 23.7), navyAccent);
  fStripe.position.set(0, 2.45, 0.8);
  const fDeck2 = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.3, 15.2), hullWhite);
  fDeck2.position.set(0, 5.8, 1.4);
  const fGlass2 = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.95, 12.2), glassMat);
  fGlass2.position.set(0, 6.0, 0.5);
  ferry.add(fHullL, fHullR, fDeck1, fGlass1, fStripe, fDeck2, fGlass2);
  ferry.position.set(mole.x + 28, 0.1, mole.z - 22);
  ferry.rotation.y = -0.65;
  ferry.userData.phase = 0.4;
  g.add(ferry);
  boats.push(ferry);

  return { group: g, boats };
}

function buildHeliportAndHelicopter(
  world: WorldQuery,
  textures: ProceduralTextureSet
): { group: THREE.Group; rotor: THREE.Object3D; windsock: THREE.Object3D; parkedHelicopter: THREE.Object3D } {
  const g = new THREE.Group();
  g.name = 'PebblyBeachHeliport';

  const padLoc = world.helipads[0]
    ? { x: world.helipads[0].x, z: world.helipads[0].z }
    : latLonToWorld(33.336687, -118.311451);
  const gy = Math.max(2.6, world.sampleRawElevation(padLoc.x, padLoc.z));
  g.position.set(padLoc.x, gy, padLoc.z);

  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.35, 16),
    new THREE.MeshStandardMaterial({ map: textures.helipadApron, roughness: 0.82 })
  );
  apron.position.y = 0.12;
  apron.receiveShadow = true;
  g.add(apron);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 6.2, 8),
    new THREE.MeshStandardMaterial({ color: 0xe6e6e6, roughness: 0.42, metalness: 0.5 })
  );
  pole.position.set(9.2, 3.1, -6.5);
  g.add(pole);

  const windsock = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 2.2, 10),
    new THREE.MeshStandardMaterial({ color: 0xff6224, roughness: 0.65 })
  );
  windsock.rotation.z = -Math.PI / 2;
  windsock.position.set(10.3, 5.9, -6.5);
  g.add(windsock);

  const heli = new THREE.Group();
  heli.name = 'ParkedIslandHelicopter';
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0xf7f9fa, roughness: 0.2, clearcoat: 0.9 });
  const accentMat = new THREE.MeshPhysicalMaterial({ color: 0x0e6b85, roughness: 0.25, clearcoat: 0.85 });
  const darkMat = new THREE.MeshPhysicalMaterial({ color: 0x1a2630, roughness: 0.15, metalness: 0.35, clearcoat: 1.0 });

  const fuselage = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 18), bodyMat);
  fuselage.scale.set(0.95, 0.9, 1.75);
  fuselage.position.set(0, 1.65, 0);
  fuselage.castShadow = true;
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 18), darkMat);
  canopy.scale.set(0.92, 0.72, 1.1);
  canopy.position.set(0, 1.82, -1.1);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.38, 4.8), accentMat);
  boom.position.set(0, 1.9, 3.6);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.9), accentMat);
  fin.position.set(0, 2.3, 5.8);
  const skidL = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.2, 8), darkMat);
  skidL.rotation.x = Math.PI / 2;
  skidL.position.set(-1.1, 0.35, 0);
  const skidR = skidL.clone();
  skidR.position.x = 1.1;

  const rotorHub = new THREE.Group();
  rotorHub.position.set(0, 3.2, 0);
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.06, 0.34), darkMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 9.6), darkMat);
  rotorHub.add(blade1, blade2);

  heli.add(fuselage, canopy, boom, fin, skidL, skidR, rotorHub);
  heli.rotation.y = 0.75;
  heli.position.y = 0.22;
  g.add(heli);

  return { group: g, rotor: rotorHub, windsock, parkedHelicopter: heli };
}

/**
 * Authentic Wrigley Memorial & Botanic Garden monument rebuilt to real dimensions:
 * 232 ft x 180 ft (70.7 m x 54.9 m) stepped terraces, 130 ft (39.6 m) total height,
 * 80 ft (24.4 m) tower with recessed central arch, oriented down-canyon toward Avalon.
 * Grounded on a 9x9 rotated footprint sample with a deep -14m foundation block so it never floats.
 */
function buildWrigleyMemorial(world: WorldQuery, textures: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  g.name = 'WrigleyMemorial';
  const pos = latLonToWorld(33.323586, -118.342088);
  // Local +Z faces down-canyon toward Avalon Bay origin (0, 0)
  const yaw = Math.atan2(-pos.x, -pos.z);
  g.rotation.y = yaw;

  const footW = 70.7;
  const footD = 54.9;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // Sample 9x9 grid over rotated footprint to anchor firmly into steep canyon wall
  let minGroundY = Infinity;
  for (let iz = 0; iz < 9; iz++) {
    const lz = ((iz / 8) - 0.5) * footD;
    for (let ix = 0; ix < 9; ix++) {
      const lx = ((ix / 8) - 0.5) * footW;
      const wx = pos.x + lx * cosY + lz * sinY;
      const wz = pos.z - lx * sinY + lz * cosY;
      const gy = world.getGroundHeight(wx, wz);
      if (gy < minGroundY) minGroundY = gy;
    }
  }
  const baseY = Number.isFinite(minGroundY) ? minGroundY - 0.3 : world.sampleRawElevation(pos.x, pos.z) - 2.0;
  g.position.set(pos.x, baseY, pos.z);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stuccoColor,
    normalMap: textures.stuccoNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xe9dbc4,
    roughness: 0.82,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xd8cab0,
    roughness: 0.72,
  });
  const blueTileMat = new THREE.MeshStandardMaterial({
    color: 0x1e6b82,
    roughness: 0.32,
    metalness: 0.14,
  });
  const goldTileMat = new THREE.MeshStandardMaterial({
    color: 0xc99c42,
    roughness: 0.35,
    metalness: 0.18,
  });
  const archVoidMat = new THREE.MeshStandardMaterial({
    color: 0x1f1d1c,
    roughness: 0.95,
  });

  // Deep stone retaining foundation extending 14m below lowest sampled corner
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(footW, 14.0, footD), stoneMat);
  foundation.position.y = -7.0;
  foundation.receiveShadow = true;
  foundation.castShadow = true;
  g.add(foundation);

  // 4 stepped terraces totaling 15.2m height (70.7x54.9 shrinking to 30x24)
  const terraces = [
    { w: 70.7, d: 54.9, h: 4.0, y: 2.0 },
    { w: 56.0, d: 44.0, h: 3.8, y: 5.9 },
    { w: 42.0, d: 33.0, h: 3.8, y: 9.7 },
    { w: 30.0, d: 24.0, h: 3.6, y: 13.4 },
  ];
  for (const t of terraces) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(t.w, t.h, t.d), stoneMat);
    block.position.y = t.y;
    block.castShadow = true;
    block.receiveShadow = true;
    g.add(block);

    const coping = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.7, 0.55, t.d + 0.7), trimMat);
    coping.position.y = t.y + t.h * 0.5;
    coping.receiveShadow = true;
    g.add(coping);

    const band = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.25, 0.45, t.d + 0.25), blueTileMat);
    band.position.y = t.y + t.h * 0.5 - 0.55;
    g.add(band);
  }

  // Grand central front staircase (14m wide) climbing +Z face toward top terrace
  const numSteps = 12;
  for (let i = 0; i < numSteps; i++) {
    const frac = i / (numSteps - 1);
    const stepY = frac * 14.6 + 0.4;
    const stepZ = 27.2 - frac * 14.5;
    const stepH = Math.max(0.8, stepY);
    const step = new THREE.Mesh(new THREE.BoxGeometry(14.0, stepH, 1.8), trimMat);
    step.position.set(0, stepH * 0.5, stepZ);
    step.receiveShadow = true;
    g.add(step);
  }

  // Main Art Deco memorial tower rising 24.4m above top terrace (15.2 -> 39.6m total)
  const towerBaseY = 15.2;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(20.0, 18.0, 14.0), stoneMat);
  shaft.position.set(0, towerBaseY + 9.0, -2.5);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  // Catalina blue & gold tile frieze wrapping upper shaft
  const shaftBlue = new THREE.Mesh(new THREE.BoxGeometry(20.4, 1.1, 14.4), blueTileMat);
  shaftBlue.position.set(0, towerBaseY + 16.4, -2.5);
  const shaftGold = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.45, 14.5), goldTileMat);
  shaftGold.position.set(0, towerBaseY + 15.6, -2.5);
  g.add(shaftBlue, shaftGold);

  // Dark recessed central memorial arch (6m x 11m) on +Z down-canyon face
  const archFrame = new THREE.Mesh(new THREE.BoxGeometry(8.0, 12.2, 0.9), trimMat);
  archFrame.position.set(0, towerBaseY + 6.1, 4.35);
  const archRect = new THREE.Mesh(new THREE.BoxGeometry(6.0, 8.0, 0.65), archVoidMat);
  archRect.position.set(0, towerBaseY + 4.0, 4.65);
  const archTop = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.65, 20), archVoidMat);
  archTop.rotation.x = Math.PI / 2;
  archTop.position.set(0, towerBaseY + 8.0, 4.65);
  g.add(archFrame, archRect, archTop);

  // Stepped attic (14x10x4m)
  const attic = new THREE.Mesh(new THREE.BoxGeometry(14.0, 4.0, 10.0), stoneMat);
  attic.position.set(0, towerBaseY + 20.0, -2.5);
  attic.castShadow = true;
  g.add(attic);

  // Small glazed-tile dome/lantern (2.4m high -> total monument 39.6m / 130 ft)
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 1.1, 16), trimMat);
  lantern.position.set(0, towerBaseY + 22.55, -2.5);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), blueTileMat);
  dome.scale.set(1.0, 0.52, 1.0);
  dome.position.set(0, towerBaseY + 23.05, -2.5);
  g.add(lantern, dome);

  return g;
}

function makeRunwayTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Weathered ridge-top asphalt base
  ctx.fillStyle = '#363a3f';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 6500; i++) {
    const px = ((i * 73) % w);
    const py = ((i * 197 + (i >> 3) * 13) % h);
    const shade = 44 + (i % 24);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(px, py, 3, 5);
  }
  // Subtle rubber skid darkening near touchdown zones
  ctx.fillStyle = 'rgba(20,22,25,0.28)';
  ctx.fillRect(w * 0.25, h * 0.08, w * 0.5, h * 0.14);
  ctx.fillRect(w * 0.25, h * 0.78, w * 0.5, h * 0.14);

  // Crisp white side edge stripes
  ctx.fillStyle = '#e8ecee';
  ctx.fillRect(22, 16, 14, h - 32);
  ctx.fillRect(w - 36, 16, 14, h - 32);

  // Dashed centerline
  for (let y = 190; y < h - 190; y += 92) {
    ctx.fillRect(w * 0.5 - 6, y, 12, 52);
  }

  // Threshold piano keys (both ends)
  const drawEnd = (atTop: boolean) => {
    const barY = atTop ? 26 : h - 116;
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      ctx.fillRect(w * 0.5 + k * 54 - 13, barY, 26, 90);
    }
    // Aiming point blocks
    const aimY = atTop ? 280 : h - 360;
    ctx.fillRect(w * 0.24, aimY, 52, 80);
    ctx.fillRect(w * 0.76 - 52, aimY, 52, 80);
  };
  drawEnd(true);
  drawEnd(false);

  // Runway numbers "22" (NE end) and "04" (SW end)
  ctx.fillStyle = '#eef2f4';
  ctx.font = 'bold 96px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(w * 0.5, 195);
  ctx.rotate(Math.PI);
  ctx.fillText('22', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(w * 0.5, h - 195);
  ctx.fillText('04', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Catalina Airport in the Sky (AVX): Runway 04/22 (914 m x 23 m, heading 055/235 true),
 * terrain-draped with 5-tap smoothing & sloped embankment skirts, plus the Spanish Revival
 * stone/stucco terminal lodge, tarmac apron, observation tower, and animated windsock.
 */
function buildAirportInTheSky(
  world: WorldQuery,
  textures: ProceduralTextureSet
): { group: THREE.Group; windsock: THREE.Object3D } {
  const g = new THREE.Group();
  g.name = 'AirportInTheSky';

  const center = latLonToWorld(33.4053, -118.4161);
  const length = 914;
  const halfLen = length * 0.5;
  const halfWidth = 11.5; // 23m runway
  const shoulder = 3.5;
  const headingRad = (55 * Math.PI) / 180; // true heading 055° (Runway 04 -> 22)
  const ux = Math.sin(headingRad);
  const uz = -Math.cos(headingRad);
  const rx = -uz; // right-hand perpendicular (+SE)
  const rz = ux;

  // Sample centerline heights across 64 segments and apply 5-tap smoothing
  const segs = 64;
  const rawY: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const s = -halfLen + (i / segs) * length;
    rawY.push(world.sampleRawElevation(center.x + ux * s, center.z + uz * s) + 0.32);
  }
  const smoothY: number[] = rawY.map((_, i) => {
    let sum = 0;
    let cnt = 0;
    for (let k = -2; k <= 2; k++) {
      const idx = Math.max(0, Math.min(segs, i + k));
      sum += rawY[idx];
      cnt++;
    }
    return sum / cnt;
  });

  // Runway surface ribbon
  const rPos: number[] = [];
  const rUv: number[] = [];
  const rIdx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const s = -halfLen + t * length;
    const cx = center.x + ux * s;
    const cz = center.z + uz * s;
    const cy = smoothY[i];
    // Left (-SE -> NW) and Right (+SE) edges
    rPos.push(cx - rx * halfWidth, cy, cz - rz * halfWidth);
    rPos.push(cx + rx * halfWidth, cy, cz + rz * halfWidth);
    rUv.push(0, t, 1, t);
    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      rIdx.push(a, b, c, b, d, c);
    }
  }
  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
  rGeo.setIndex(rIdx);
  rGeo.computeVertexNormals();

  const runwayTex = makeRunwayTexture();
  const runwayMat = new THREE.MeshStandardMaterial({
    map: runwayTex ?? undefined,
    color: runwayTex ? 0xffffff : 0x3b3f44,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const runwayMesh = new THREE.Mesh(rGeo, runwayMat);
  runwayMesh.receiveShadow = true;
  g.add(runwayMesh);

  // Sloped graded shoulder + 8m vertical embankment skirts on both sides
  const sPos: number[] = [];
  const sIdx: number[] = [];
  const skirtW = halfWidth + shoulder;
  for (const side of [-1, 1]) {
    const base = sPos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const s = -halfLen + (i / segs) * length;
      const cx = center.x + ux * s;
      const cz = center.z + uz * s;
      const cy = smoothY[i] - 0.04;
      sPos.push(cx + rx * side * halfWidth, cy, cz + rz * side * halfWidth);
      sPos.push(cx + rx * side * skirtW, cy - 8.0, cz + rz * side * skirtW);
      if (i < segs) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        sIdx.push(a, b, c, b, d, c);
      }
    }
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  sGeo.setIndex(sIdx);
  sGeo.computeVertexNormals();
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x6f6456,
    roughness: 0.96,
    side: THREE.DoubleSide,
  });
  const skirtMesh = new THREE.Mesh(sGeo, skirtMat);
  skirtMesh.receiveShadow = true;
  g.add(skirtMesh);

  // Spanish Revival Airport Terminal Lodge ~65m NW of runway midpoint (visible from tour stop)
  const termGroup = new THREE.Group();
  const termX = center.x - rx * 62;
  const termZ = center.z - rz * 62;
  const termY = world.sampleRawElevation(termX, termZ);
  termGroup.position.set(termX, termY, termZ);
  termGroup.rotation.y = Math.atan2(rx, rz) + Math.PI * 0.5;

  const stuccoMat = new THREE.MeshStandardMaterial({
    map: textures.stuccoColor,
    normalMap: textures.stuccoNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    color: 0xf4ead8,
    roughness: 0.78,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.tileRoof,
    normalMap: textures.tileRoofNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    color: 0xc95a3c,
    roughness: 0.74,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x223646,
    roughness: 0.18,
    metalness: 0.35,
  });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x45494e, roughness: 0.9 });

  // Grounded tarmac apron & retaining base
  const apron = new THREE.Mesh(new THREE.BoxGeometry(58, 4.5, 42), apronMat);
  apron.position.set(0, -1.9, 8);
  apron.receiveShadow = true;
  termGroup.add(apron);

  // Main lodge building (30 x 14 x 6 m)
  const lodge = new THREE.Mesh(new THREE.BoxGeometry(30, 6.2, 14), stuccoMat);
  lodge.position.set(0, 3.1, 0);
  lodge.castShadow = true;
  lodge.receiveShadow = true;
  termGroup.add(lodge);

  const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(18.5, 4.2, 4), roofMat);
  mainRoof.rotation.y = Math.PI / 4;
  mainRoof.scale.set(1.25, 1.0, 0.72);
  mainRoof.position.set(0, 8.2, 0);
  mainRoof.castShadow = true;
  termGroup.add(mainRoof);

  // Covered runway-side arcade & observation windows
  const arcade = new THREE.Mesh(new THREE.BoxGeometry(28, 3.4, 4.0), stuccoMat);
  arcade.position.set(0, 1.7, 8.5);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(24, 2.2, 0.3), glassMat);
  windows.position.set(0, 3.6, 7.05);
  termGroup.add(arcade, windows);

  // Stone observation / control tower
  const tower = new THREE.Mesh(new THREE.BoxGeometry(6.2, 11.5, 6.2), stuccoMat);
  tower.position.set(11.5, 5.75, 1.5);
  tower.castShadow = true;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 5.6), glassMat);
  cab.position.set(11.5, 12.6, 1.5);
  const cabRoof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.4, 4), roofMat);
  cabRoof.rotation.y = Math.PI / 4;
  cabRoof.position.set(11.5, 15.0, 1.5);
  termGroup.add(tower, cab, cabRoof);

  // Animated windsock beside tarmac apron
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 6.2, 8),
    new THREE.MeshStandardMaterial({ color: 0xe6e6e6, roughness: 0.45, metalness: 0.4 })
  );
  pole.position.set(-22, 3.1, 14);
  const windsock = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 2.4, 10),
    new THREE.MeshStandardMaterial({ color: 0xff6224, roughness: 0.65 })
  );
  windsock.rotation.z = -Math.PI / 2;
  windsock.position.set(-20.8, 5.9, 14);
  termGroup.add(pole, windsock);

  g.add(termGroup);
  return { group: g, windsock };
}

/**
 * Authentic 1925 Spanish Colonial Revival Chimes Tower with open 4-pillar belfry
 * and gleaming bronze tubular chimes visible inside.
 */
function buildChimesTower(world: WorldQuery, textures: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ChimesTower';
  const pos = latLonToWorld(33.347614, -118.328363);
  const gy = world.sampleRawElevation(pos.x, pos.z);
  g.position.set(pos.x, gy - 0.7, pos.z);
  // Real height: 45 ft (13.7 m)
  g.scale.setScalar(0.56);

  const stuccoMat = new THREE.MeshStandardMaterial({
    map: textures.stuccoColor,
    normalMap: textures.stuccoNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xf7efe0,
    roughness: 0.72,
  });
  const tileBandMat = new THREE.MeshStandardMaterial({ color: 0x1e6c7e, roughness: 0.34, metalness: 0.14 });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.tileRoof,
    normalMap: textures.tileRoofNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.78,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xd0a24f, roughness: 0.24, metalness: 0.92 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.45, metalness: 0.78 });

  // Stepped base plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.2, 7.8), stuccoMat);
  plinth.position.y = 1.1;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Main tower shaft
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(6.6, 10.6, 6.6), stuccoMat);
  shaft.position.y = 7.4;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  // Recessed dark Spanish entry door on base
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 3.2, 0.25),
    new THREE.MeshStandardMaterial({ color: 0x4e321e, roughness: 0.75 })
  );
  door.position.set(0, 3.6, 3.3);
  g.add(door);

  // Catalina blue glazed tile molding band
  const band = new THREE.Mesh(new THREE.BoxGeometry(7.05, 0.9, 7.05), tileBandMat);
  band.position.y = 12.8;
  g.add(band);

  // Open 4-pillar belfry deck
  const belfryFloor = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.65, 6.9), stuccoMat);
  belfryFloor.position.y = 13.5;
  g.add(belfryFloor);

  const pillarGeo = new THREE.BoxGeometry(1.15, 4.9, 1.15);
  for (const sx of [-2.25, 2.25]) {
    for (const sz of [-2.25, 2.25]) {
      const pil = new THREE.Mesh(pillarGeo, stuccoMat);
      pil.position.set(sx, 16.25, sz);
      pil.castShadow = true;
      g.add(pil);
    }
  }

  // Upper lintel beams wrapping open belfry
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.95, 6.8), stuccoMat);
  lintel.position.y = 18.85;
  lintel.castShadow = true;
  g.add(lintel);

  // 4 gleaming bronze tubular bells/chimes visibly hanging inside the open belfry!
  const chimeLengths = [2.8, 2.45, 2.1, 1.8];
  chimeLengths.forEach((len, idx) => {
    const cx = -1.05 + idx * 0.7;
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, len, 12), bronzeMat);
    bell.position.set(cx, 17.5 - len * 0.5 + 0.6, 0);
    g.add(bell);
  });

  // Carved wood eave corbels beneath hip roof
  const corbelGeo = new THREE.BoxGeometry(0.32, 0.42, 0.95);
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.78 });
  for (const side of [-1, 1]) {
    for (let o = -2.2; o <= 2.21; o += 1.45) {
      const c1 = new THREE.Mesh(corbelGeo, woodMat);
      c1.position.set(o, 19.15, side * 3.55);
      g.add(c1);
      const c2 = new THREE.Mesh(corbelGeo, woodMat);
      c2.rotation.y = Math.PI / 2;
      c2.position.set(side * 3.55, 19.15, o);
      g.add(c2);
    }
  }

  // Overhanging terracotta Spanish tile hip roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 4.1, 4), roofMat);
  roof.position.y = 21.3;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  g.add(roof);

  // Wrought-iron finial cross
  const finialV = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 8), ironMat);
  finialV.position.y = 24.3;
  const finialH = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.09, 0.09), ironMat);
  finialH.position.y = 24.75;
  g.add(finialV, finialH);

  return g;
}

export function buildLandmarks(world: WorldQuery, textures: ProceduralTextureSet): LandmarksResult {
  const group = new THREE.Group();
  group.name = 'CatalinaLandmarks';

  const casino = buildCatalinaCasino(world, textures);
  const harbor = buildHarborFleet(world);
  const heliport = buildHeliportAndHelicopter(world, textures);
  const wrigley = buildWrigleyMemorial(world, textures);
  const chimes = buildChimesTower(world, textures);
  const airport = buildAirportInTheSky(world, textures);

  group.add(casino.group, harbor.group, heliport.group, wrigley, chimes, airport.group);

  return {
    group,
    casinoWindowMaterial: casino.windowMat,
    parkedHelicopter: heliport.parkedHelicopter,
    update(elapsedTime: number) {
      for (const b of harbor.boats) {
        const phase = (b.userData.phase as number) || 0;
        b.position.y = 0.08 + Math.sin(elapsedTime * 1.15 + phase) * 0.14;
        b.rotation.z = Math.sin(elapsedTime * 0.9 + phase * 1.3) * 0.032;
        b.rotation.x = Math.cos(elapsedTime * 0.75 + phase) * 0.018;
      }
      heliport.rotor.rotation.y = elapsedTime * 0.18;
      heliport.windsock.rotation.y = Math.sin(elapsedTime * 1.4) * 0.25;
      airport.windsock.rotation.y = Math.sin(elapsedTime * 1.1 + 0.8) * 0.32;
    },
  };
}
