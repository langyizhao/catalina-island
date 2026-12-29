import * as THREE from 'three';

export interface GolfCartRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  steeringWheel: THREE.Group;
  wheelFLPivot: THREE.Group;
  wheelFRPivot: THREE.Group;
  wheelFLSpin: THREE.Group;
  wheelFRSpin: THREE.Group;
  wheelRLSpin: THREE.Group;
  wheelRRSpin: THREE.Group;
  headlightSpots: THREE.SpotLight[];
  headlightBulbs: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  updateDashboard: (mph: number, gear: number, driveMode: string, compass: string) => void;
  updateGroundContact: (airHeight: number) => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 16, 64, 64, 62);
  grad.addColorStop(0, 'rgba(6, 12, 18, 0.62)');
  grad.addColorStop(0.55, 'rgba(6, 12, 18, 0.32)');
  grad.addColorStop(1, 'rgba(6, 12, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createBeveledBodyPanel(width: number, height: number, length: number, radius: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.4, hh * 0.4);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

/**
 * Showroom HD 4-seater Catalina Island golf cart facing local -Z.
 * Features clearcoat curved coachwork, contoured quilted seats, side mirrors,
 * 5-spoke alloy wheels, AO contact shadow, and live 3D OLED digital speedometer.
 */
export function buildGolfCartModel(): GolfCartRig {
  const root = new THREE.Group();
  root.name = 'CatalinaGolfCart';

  // Soft ground ambient-occlusion contact shadow directly under chassis (browser only)
  let aoShadow: THREE.Mesh | null = null;
  let aoShadowMat: THREE.MeshBasicMaterial | null = null;
  if (typeof document !== 'undefined') {
    aoShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    aoShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 3.05), aoShadowMat);
    aoShadow.rotation.x = -Math.PI / 2;
    aoShadow.position.y = 0.03;
    root.add(aoShadow);
  }

  const updateGroundContact = (airHeight: number) => {
    if (!aoShadow || !aoShadowMat) return;
    const h = Math.max(0, airHeight);
    aoShadow.position.y = 0.03 - h;
    aoShadowMat.opacity = Math.max(0.08, 1.0 - h * 0.65);
    const s = 1.0 + h * 0.18;
    aoShadow.scale.set(s, s, 1);
  };

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const creamPaint = new THREE.MeshPhysicalMaterial({
    color: 0xf9f4e8,
    roughness: 0.22,
    metalness: 0.06,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const navyPaint = new THREE.MeshPhysicalMaterial({
    color: 0x0e496b,
    roughness: 0.24,
    metalness: 0.24,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const tanLeather = new THREE.MeshStandardMaterial({
    color: 0xc89a67,
    roughness: 0.62,
    metalness: 0.04,
  });
  const bolsterLeather = new THREE.MeshStandardMaterial({
    color: 0xa67847,
    roughness: 0.68,
    metalness: 0.04,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x262d34,
    roughness: 0.56,
    metalness: 0.28,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ebf0,
    roughness: 0.12,
    metalness: 0.94,
  });
  const mirrorGlass = new THREE.MeshPhysicalMaterial({
    color: 0xd0eaf6,
    roughness: 0.04,
    metalness: 0.95,
    clearcoat: 1.0,
  });
  const windshieldMat = new THREE.MeshPhysicalMaterial({
    color: 0xe0f2f8,
    roughness: 0.06,
    metalness: 0.04,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    clearcoat: 1.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.9, metalness: 0.04 });
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.18, metalness: 0.9 });

  const headlightBulbs = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff0c8,
    emissiveIntensity: 0.35,
    roughness: 0.12,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });

  // Lower chassis floorboard & ribbed rubber floor mat
  const chassis = new THREE.Mesh(createBeveledBodyPanel(1.16, 0.12, 2.32, 0.04), darkTrimMat);
  chassis.position.set(0, 0.32, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  // Pedals (accelerator + brake) visible in cockpit
  const pedalGeo = new THREE.BoxGeometry(0.11, 0.14, 0.03);
  const pedalBrake = new THREE.Mesh(pedalGeo, darkTrimMat);
  pedalBrake.position.set(-0.22, 0.44, -0.58);
  pedalBrake.rotation.x = -0.35;
  const pedalGas = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.03), darkTrimMat);
  pedalGas.position.set(-0.08, 0.45, -0.6);
  pedalGas.rotation.x = -0.35;
  bodyGroup.add(pedalBrake, pedalGas);

  // Chrome side rub-rails
  const railGeo = new THREE.CylinderGeometry(0.024, 0.024, 2.18, 8);
  railGeo.rotateX(Math.PI / 2);
  const railL = new THREE.Mesh(railGeo, chromeMat);
  railL.position.set(-0.62, 0.36, 0);
  const railR = railL.clone();
  railR.position.x = 0.62;
  bodyGroup.add(railL, railR);

  // Sculpted clearcoat front nose cowling (navy lower + cream hood)
  const frontLower = new THREE.Mesh(createBeveledBodyPanel(1.14, 0.42, 0.62, 0.11), navyPaint);
  frontLower.position.set(0, 0.54, -0.92);
  frontLower.castShadow = true;
  const frontHood = new THREE.Mesh(createBeveledBodyPanel(1.1, 0.18, 0.68, 0.08), creamPaint);
  frontHood.position.set(0, 0.78, -0.88);
  frontHood.rotation.x = 0.19;
  frontHood.castShadow = true;
  bodyGroup.add(frontLower, frontHood);

  // Subtle chrome front grille badge bar
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.04), chromeMat);
  grille.position.set(0, 0.55, -1.26);
  bodyGroup.add(grille);

  // Flared front & rear wheel arch moldings
  const archGeo = new THREE.BoxGeometry(0.14, 0.08, 0.58);
  for (const sx of [-0.57, 0.57]) {
    for (const sz of [-0.82, 0.8]) {
      const arch = new THREE.Mesh(archGeo, navyPaint);
      arch.position.set(sx, 0.53, sz);
      bodyGroup.add(arch);
    }
  }

  // Front & rear rounded chrome bumpers
  const bumperGeo = new THREE.CylinderGeometry(0.048, 0.048, 1.24, 10);
  bumperGeo.rotateZ(Math.PI / 2);
  const frontBumper = new THREE.Mesh(bumperGeo, chromeMat);
  frontBumper.position.set(0, 0.36, -1.28);
  const rearBumper = new THREE.Mesh(bumperGeo, chromeMat);
  rearBumper.position.set(0, 0.36, 1.26);
  bodyGroup.add(frontBumper, rearBumper);

  // Sculpted clearcoat rear body deck
  const rearBody = new THREE.Mesh(createBeveledBodyPanel(1.16, 0.46, 0.88, 0.1), creamPaint);
  rearBody.position.set(0, 0.58, 0.68);
  rearBody.castShadow = true;
  const rearStripeL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.9), navyPaint);
  rearStripeL.position.set(-0.61, 0.54, 0.68);
  const rearStripeR = rearStripeL.clone();
  rearStripeR.position.x = 0.61;
  bodyGroup.add(rearBody, rearStripeL, rearStripeR);

  // Rear passenger footrest deck
  const rearFoot = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.06, 0.36), darkTrimMat);
  rearFoot.position.set(0, 0.36, 1.32);
  bodyGroup.add(rearFoot);

  // Dashboard console
  const dash = new THREE.Mesh(createBeveledBodyPanel(1.06, 0.34, 0.24, 0.05), darkTrimMat);
  dash.position.set(0, 0.88, -0.56);
  bodyGroup.add(dash);

  // ---- LIVE 3D COCKPIT OLED DIGITAL SPEEDOMETER ----
  let updateDashboard = (_mph: number, _gear: number, _driveMode: string, _compass: string) => {};
  if (typeof document !== 'undefined') {
    const dashCanvas = document.createElement('canvas');
    dashCanvas.width = 256;
    dashCanvas.height = 128;
    const dashCtx = dashCanvas.getContext('2d')!;
    const dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.colorSpace = THREE.SRGBColorSpace;
    dashTex.needsUpdate = true;

    let lastDashKey = '';
    updateDashboard = (mph: number, gear: number, driveMode: string, compass: string) => {
      const rMph = Math.round(mph);
      const key = `${rMph}|${gear}|${driveMode}|${compass}`;
      if (key === lastDashKey) return;
      lastDashKey = key;

      dashCtx.fillStyle = '#071b26';
      dashCtx.fillRect(0, 0, 256, 128);
      dashCtx.strokeStyle = '#0ea5e9';
      dashCtx.lineWidth = 4;
      dashCtx.strokeRect(4, 4, 248, 120);

      // Speed
      dashCtx.fillStyle = '#e0f7ff';
      dashCtx.font = '800 66px "Inter", system-ui, sans-serif';
      dashCtx.textAlign = 'center';
      dashCtx.textBaseline = 'middle';
      dashCtx.fillText(String(rMph), 98, 56);

      dashCtx.fillStyle = '#38bdf8';
      dashCtx.font = '700 18px "Inter", system-ui, sans-serif';
      dashCtx.fillText('MPH', 98, 98);

      // Gear & Drive Mode
      dashCtx.fillStyle = driveMode === 'REV' ? '#fbbf24' : driveMode === 'BRK' ? '#f87171' : '#2dd4bf';
      dashCtx.font = '800 24px "Inter", system-ui, sans-serif';
      dashCtx.fillText(driveMode, 200, 38);

      dashCtx.fillStyle = '#94a3b8';
      dashCtx.font = '700 18px "Inter", system-ui, sans-serif';
      dashCtx.fillText(`G${gear} · ${compass}`, 200, 74);

      // Mini speed bar
      dashCtx.fillStyle = '#1e3a4a';
      dashCtx.fillRect(160, 96, 80, 12);
      dashCtx.fillStyle = '#22d3ee';
      dashCtx.fillRect(160, 96, Math.min(80, (rMph / 80) * 80), 12);

      dashTex.needsUpdate = true;
    };
    updateDashboard(0, 1, 'PARK', 'SW');

    const dashScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.27, 0.135),
      new THREE.MeshBasicMaterial({ map: dashTex })
    );
    dashScreen.position.set(-0.28, 1.18, -0.4);
    dashScreen.rotation.x = -0.22;
    bodyGroup.add(dashScreen);
  }

  // Steering column & 3-spoke leather-and-chrome steering wheel
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.52, 10), darkTrimMat);
  column.position.set(-0.28, 0.96, -0.45);
  column.rotation.x = 0.92;
  bodyGroup.add(column);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.28, 1.14, -0.3);
  steeringWheel.rotation.x = -0.52;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.021, 10, 28), darkTrimMat);
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.032, 14), chromeMat);
  swHub.rotation.x = Math.PI / 2;
  const swTopMarker = new THREE.Mesh(
    new THREE.TorusGeometry(0.165, 0.023, 6, 6, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 })
  );
  swTopMarker.rotation.z = Math.PI * 0.5 - 0.12;
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.018), chromeMat);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.16, 0.018), chromeMat);
  spokeV.position.y = -0.08;
  steeringWheel.add(swRim, swHub, swTopMarker, spokeH, spokeV);
  bodyGroup.add(steeringWheel);

  // Contoured quilted two-tone front bench seat with side bolsters
  const frontSeat = new THREE.Mesh(createBeveledBodyPanel(1.0, 0.12, 0.44, 0.04), tanLeather);
  frontSeat.position.set(0, 0.72, 0.16);
  frontSeat.castShadow = true;
  const frontBolsterL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.46), bolsterLeather);
  frontBolsterL.position.set(-0.5, 0.76, 0.16);
  const frontBolsterR = frontBolsterL.clone();
  frontBolsterR.position.x = 0.5;
  const frontBack = new THREE.Mesh(createBeveledBodyPanel(0.98, 0.36, 0.09, 0.04), tanLeather);
  frontBack.position.set(0, 0.99, 0.36);
  frontBack.rotation.x = -0.14;
  frontBack.castShadow = true;
  bodyGroup.add(frontSeat, frontBolsterL, frontBolsterR, frontBack);

  // Rear passenger flip seat
  const rearSeat = new THREE.Mesh(createBeveledBodyPanel(1.0, 0.11, 0.4, 0.04), tanLeather);
  rearSeat.position.set(0, 0.78, 0.88);
  const rearBack = new THREE.Mesh(createBeveledBodyPanel(0.98, 0.32, 0.08, 0.04), tanLeather);
  rearBack.position.set(0, 0.99, 0.5);
  rearBack.rotation.x = 0.12;
  bodyGroup.add(rearSeat, rearBack);

  // Hip armrests
  const armGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.4, 8);
  armGeo.rotateX(Math.PI / 2);
  const armL = new THREE.Mesh(armGeo, darkTrimMat);
  armL.position.set(-0.56, 0.86, 0.16);
  const armR = armL.clone();
  armR.position.x = 0.56;
  bodyGroup.add(armL, armR);

  // Slender chrome canopy struts
  const makeStrut = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const a = new THREE.Vector3(x0, y0, z0);
    const b = new THREE.Vector3(x1, y1, z1);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 8), chromeMat);
    cyl.position.copy(a).addScaledVector(dir, 0.5);
    cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    cyl.castShadow = true;
    return cyl;
  };
  bodyGroup.add(
    makeStrut(-0.55, 0.86, -0.62, -0.52, 1.84, -0.44),
    makeStrut(0.55, 0.86, -0.62, 0.52, 1.84, -0.44),
    makeStrut(-0.55, 0.82, 0.92, -0.52, 1.84, 0.98),
    makeStrut(0.55, 0.82, 0.92, 0.52, 1.84, 0.98)
  );

  // Left & Right A-pillar side-view mirrors
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.02), darkTrimMat);
    arm.position.set(sx * 0.58, 1.28, -0.53);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.045), darkTrimMat);
    housing.position.set(sx * 0.65, 1.28, -0.53);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.08), mirrorGlass);
    glass.position.set(sx * 0.65, 1.28, -0.506);
    bodyGroup.add(arm, housing, glass);
  }

  // Split lower clear acrylic windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.38, 0.024), windshieldMat);
  windshield.position.set(0, 1.12, -0.57);
  windshield.rotation.x = 0.18;
  bodyGroup.add(windshield);

  // Clearcoat sculpted canopy roof
  const roof = new THREE.Mesh(createBeveledBodyPanel(1.22, 0.055, 1.98, 0.06), creamPaint);
  roof.position.set(0, 1.86, 0.24);
  roof.castShadow = true;
  roof.receiveShadow = true;
  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.026, 2.02), navyPaint);
  roofTrim.position.set(0, 1.825, 0.24);
  bodyGroup.add(roof, roofTrim);

  // Rear grab bar
  const grabBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.94, 8), chromeMat);
  grabBar.rotation.z = Math.PI / 2;
  grabBar.position.set(0, 1.48, 1.02);
  bodyGroup.add(grabBar);

  // LED Headlights + real SpotLights for dusk/twilight
  const headlightSpots: THREE.SpotLight[] = [];
  const bulbGeo = new THREE.BoxGeometry(0.16, 0.09, 0.04);
  for (const sx of [-0.42, 0.42]) {
    const bulb = new THREE.Mesh(bulbGeo, headlightBulbs);
    bulb.position.set(sx, 0.66, -1.25);
    bodyGroup.add(bulb);

    const spot = new THREE.SpotLight(0xfff1cc, 0, 42, Math.PI / 5, 0.55, 1.4);
    spot.position.set(sx, 0.66, -1.28);
    spot.target.position.set(sx * 0.5, -0.2, -16);
    bodyGroup.add(spot, spot.target);
    headlightSpots.push(spot);
  }

  // Red LED taillights
  const tailGeo = new THREE.BoxGeometry(0.18, 0.08, 0.04);
  for (const sx of [-0.42, 0.42]) {
    const tl = new THREE.Mesh(tailGeo, taillightMat);
    tl.position.set(sx, 0.62, 1.16);
    bodyGroup.add(tl);
  }

  // 4 independent 5-spoke alloy wheel assemblies with rounded tires
  const createWheel = (isFront: boolean): { pivot: THREE.Group; spin: THREE.Group } => {
    const pivot = new THREE.Group();
    const spin = new THREE.Group();

    const radius = isFront ? 0.24 : 0.25;
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.19, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;

    // Rounded tire sidewall torus
    const treadRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.72, 0.068, 8, 22), tireMat);
    treadRing.rotation.y = Math.PI / 2;
    const rimOuter = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.205, 18), alloyMat);
    rimOuter.rotation.z = Math.PI / 2;
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 12), navyPaint);
    hubCap.rotation.z = Math.PI / 2;

    spin.add(tire, treadRing, rimOuter, hubCap);
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.215, radius * 0.48, 0.035), darkTrimMat);
      sp.position.set(0, Math.sin(a) * radius * 0.28, Math.cos(a) * radius * 0.28);
      sp.rotation.x = -a + Math.PI / 2;
      spin.add(sp);
    }

    pivot.add(spin);
    return { pivot, spin };
  };

  const wFL = createWheel(true);
  wFL.pivot.position.set(-0.56, 0.24, -0.82);
  const wFR = createWheel(true);
  wFR.pivot.position.set(0.56, 0.24, -0.82);
  const wRL = createWheel(false);
  wRL.pivot.position.set(-0.56, 0.25, 0.8);
  const wRR = createWheel(false);
  wRR.pivot.position.set(0.56, 0.25, 0.8);

  root.add(wFL.pivot, wFR.pivot, wRL.pivot, wRR.pivot);

  return {
    root,
    bodyGroup,
    steeringWheel,
    wheelFLPivot: wFL.pivot,
    wheelFRPivot: wFR.pivot,
    wheelFLSpin: wFL.spin,
    wheelFRSpin: wFR.spin,
    wheelRLSpin: wRL.spin,
    wheelRRSpin: wRR.spin,
    headlightSpots,
    headlightBulbs,
    taillightMat,
    updateDashboard,
    updateGroundContact,
  };
}
