import * as THREE from 'three';

export interface BoatRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  steeringWheel: THREE.Group;
  outboardPivot: THREE.Group;
  headlightSpots: THREE.SpotLight[];
  headlightBulbs: THREE.MeshStandardMaterial;
  navPortMat: THREE.MeshStandardMaterial;
  navStbdMat: THREE.MeshStandardMaterial;
  sternLightMat: THREE.MeshStandardMaterial;
  updateWake: (speedRatio: number, elapsed: number, airHeight?: number, splashBurst?: number) => void;
  updateDashboard: (mph: number, gear: number, driveMode: string, compass: string) => void;
}

function createBoatHullGeometry(length: number, beam: number, height: number): THREE.ExtrudeGeometry {
  const hw = beam * 0.5;
  const hl = length * 0.5;
  const shape = new THREE.Shape();
  // Local shape Y maps to Z after rotateX(Math.PI / 2): -hl is bow (-Z), +hl is stern (+Z)
  shape.moveTo(-hw * 0.86, hl);
  shape.lineTo(hw * 0.86, hl);
  shape.quadraticCurveTo(hw * 1.04, hl * 0.25, hw * 0.94, -hl * 0.35);
  shape.quadraticCurveTo(hw * 0.58, -hl * 0.82, 0, -hl);
  shape.quadraticCurveTo(-hw * 0.58, -hl * 0.82, -hw * 0.94, -hl * 0.35);
  shape.quadraticCurveTo(-hw * 1.04, hl * 0.25, -hw * 0.86, hl);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, height * 0.62, 0);
  return geo;
}

function createWakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  // Soft V-wake foam arms expanding aft (top = stern, bottom = far aft)
  const drawArm = (dir: number) => {
    const grad = ctx.createLinearGradient(128, 20, 128 + dir * 118, 490);
    grad.addColorStop(0, 'rgba(245, 252, 255, 0.82)');
    grad.addColorStop(0.28, 'rgba(225, 246, 255, 0.52)');
    grad.addColorStop(0.7, 'rgba(210, 240, 252, 0.18)');
    grad.addColorStop(1, 'rgba(210, 240, 252, 0.0)');
    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';

    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(128 + dir * 18, 12);
    ctx.quadraticCurveTo(128 + dir * 68, 210, 128 + dir * 114, 490);
    ctx.stroke();

    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.moveTo(128 + dir * 12, 16);
    ctx.quadraticCurveTo(128 + dir * 56, 195, 128 + dir * 92, 420);
    ctx.stroke();
  };
  drawArm(-1);
  drawArm(1);

  // Turbulent center prop-wash ribbon
  const washGrad = ctx.createLinearGradient(128, 0, 128, 440);
  washGrad.addColorStop(0, 'rgba(248, 254, 255, 0.85)');
  washGrad.addColorStop(0.22, 'rgba(215, 244, 255, 0.48)');
  washGrad.addColorStop(0.65, 'rgba(195, 236, 250, 0.12)');
  washGrad.addColorStop(1, 'rgba(195, 236, 250, 0.0)');
  ctx.fillStyle = washGrad;
  ctx.beginPath();
  ctx.moveTo(114, 0);
  ctx.lineTo(142, 0);
  ctx.lineTo(166, 440);
  ctx.lineTo(90, 440);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Detailed ~7.6m x 2.55m Catalina coastal sport cruiser facing local -Z.
 * Guarded for headless Vitest node runs (`typeof document !== 'undefined'`).
 */
export function buildBoatModel(): BoatRig {
  const root = new THREE.Group();
  root.name = 'CatalinaHarborBoat';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const hullWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf9fafb,
    roughness: 0.16,
    metalness: 0.04,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const navyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b4266,
    roughness: 0.2,
    metalness: 0.08,
    clearcoat: 0.85,
  });
  const accentTealMat = new THREE.MeshPhysicalMaterial({
    color: 0x1595a3,
    roughness: 0.22,
    clearcoat: 0.8,
  });
  const teakMat = new THREE.MeshStandardMaterial({
    color: 0x9b6e44,
    roughness: 0.72,
    metalness: 0.02,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0xeae1cf,
    roughness: 0.68,
    metalness: 0.02,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1f2933,
    roughness: 0.45,
    metalness: 0.35,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.92,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x173d52,
    roughness: 0.06,
    metalness: 0.12,
    transmission: 0.0,
    transparent: true,
    opacity: 0.52,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  // Main curved V-hull
  const hullGeo = createBoatHullGeometry(7.6, 2.55, 1.02);
  const hull = new THREE.Mesh(hullGeo, hullWhiteMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyGroup.add(hull);

  // Lower keel & Catalina navy sheer stripe band
  const stripeGeo = createBoatHullGeometry(7.45, 2.6, 0.24);
  const stripe = new THREE.Mesh(stripeGeo, navyMat);
  stripe.position.y = 0.02;
  bodyGroup.add(stripe);

  const bootStripe = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.08, 4.9), accentTealMat);
  bootStripe.position.set(0, 0.16, 0.55);
  bodyGroup.add(bootStripe);

  // Stainless rub-rail around gunwale & bow cleat
  const railGeo = createBoatHullGeometry(7.72, 2.66, 0.06);
  const rubRail = new THREE.Mesh(railGeo, chromeMat);
  rubRail.position.y = 0.72;
  bodyGroup.add(rubRail);

  const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), chromeMat);
  cleat.position.set(0, 0.84, -3.45);
  bodyGroup.add(cleat);

  // Teak plank cockpit sole
  const sole = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.08, 4.5), teakMat);
  sole.position.set(0, 0.68, 0.7);
  sole.receiveShadow = true;
  bodyGroup.add(sole);

  // Bow deck foredeck & sunpad
  const foredeck = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 2.25), hullWhiteMat);
  foredeck.position.set(0, 0.76, -2.0);
  const bowPad = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 1.65), cushionMat);
  bowPad.position.set(0, 0.88, -2.05);
  bodyGroup.add(foredeck, bowPad);

  // Wraparound stainless bow railing
  for (const side of [-1, 1]) {
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6), chromeMat);
    stanchion.position.set(side * 0.92, 0.98, -1.55);
    const frontPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 6), chromeMat);
    frontPost.position.set(side * 0.56, 0.95, -2.95);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.5, 6), chromeMat);
    rail.rotation.x = Math.PI / 2;
    rail.rotation.z = side * 0.24;
    rail.position.set(side * 0.74, 1.15, -2.25);
    bodyGroup.add(stanchion, frontPost, rail);
  }

  // Raked wraparound tinted windshield with stainless frame
  const wsFront = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.62, 0.06), glassMat);
  wsFront.position.set(0, 1.15, -1.18);
  wsFront.rotation.x = -0.58;
  bodyGroup.add(wsFront);

  const wsTopFrame = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.05, 0.07), chromeMat);
  wsTopFrame.position.set(0, 1.4, -1.0);
  bodyGroup.add(wsTopFrame);

  for (const side of [-1, 1]) {
    const wsSide = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 1.35), glassMat);
    wsSide.position.set(side * 1.04, 1.12, -0.35);
    const sideFrame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.4), chromeMat);
    sideFrame.position.set(side * 1.04, 1.38, -0.35);
    bodyGroup.add(wsSide, sideFrame);
  }

  // Helm console (port side -X) + animated stainless steering wheel
  const helm = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.56, 0.65), hullWhiteMat);
  helm.position.set(-0.46, 0.94, -0.82);
  const helmTop = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.68), darkTrimMat);
  helmTop.position.set(-0.46, 1.24, -0.82);
  bodyGroup.add(helm, helmTop);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.44, 1.14, -0.44);
  steeringWheel.rotation.x = -0.38;
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 8, 20), chromeMat);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 12), darkTrimMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelRim, wheelHub);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.16, 0.018), chromeMat);
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    spoke.position.set(Math.sin(a) * 0.08, Math.cos(a) * 0.08, 0);
    spoke.rotation.z = -a;
    steeringWheel.add(spoke);
  }
  bodyGroup.add(steeringWheel);

  // Live 3D marine chartplotter OLED display
  let dashCanvas: HTMLCanvasElement | null = null;
  let dashCtx: CanvasRenderingContext2D | null = null;
  let dashTex: THREE.CanvasTexture | null = null;
  let lastDashText = '';
  if (typeof document !== 'undefined') {
    dashCanvas = document.createElement('canvas');
    dashCanvas.width = 256;
    dashCanvas.height = 128;
    dashCtx = dashCanvas.getContext('2d');
    dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.18),
      new THREE.MeshBasicMaterial({ map: dashTex })
    );
    screen.position.set(-0.45, 1.36, -0.68);
    screen.rotation.x = -0.45;
    bodyGroup.add(screen);
  }

  const updateDashboard = (mph: number, gear: number, driveMode: string, compass: string) => {
    if (!dashCtx || !dashTex || !dashCanvas) return;
    const knots = Math.round(mph * 0.868976);
    const key = `${knots}|${Math.round(mph)}|${gear}|${driveMode}|${compass}`;
    if (key === lastDashText) return;
    lastDashText = key;

    dashCtx.fillStyle = '#061a29';
    dashCtx.fillRect(0, 0, dashCanvas.width, dashCanvas.height);
    dashCtx.strokeStyle = '#2dd4bf';
    dashCtx.lineWidth = 4;
    dashCtx.strokeRect(4, 4, 248, 120);

    dashCtx.fillStyle = '#5eead4';
    dashCtx.font = 'bold 54px ui-monospace, monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(`${knots}`, 20, 68);
    dashCtx.fillStyle = '#99f6e4';
    dashCtx.font = 'bold 20px sans-serif';
    dashCtx.fillText('KT', 112, 64);

    dashCtx.fillStyle = '#e2e8f0';
    dashCtx.font = 'bold 20px ui-monospace, monospace';
    dashCtx.textAlign = 'right';
    dashCtx.fillText(driveMode, 236, 40);
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.fillText(`G${gear} · ${compass}`, 236, 72);

    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '18px ui-monospace, monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(`${Math.round(mph)} mph · AVALON BAY`, 20, 106);
    dashTex.needsUpdate = true;
  };
  updateDashboard(0, 1, 'PARK', 'N');

  // Quilted captain & co-captain bolster seats
  for (const sx of [-0.46, 0.46]) {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.36, 10), chromeMat);
    ped.position.set(sx, 0.88, 0.12);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.56), cushionMat);
    seat.position.set(sx, 1.08, 0.12);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.58, 0.12), cushionMat);
    back.position.set(sx, 1.38, 0.36);
    back.rotation.x = 0.12;
    bodyGroup.add(ped, seat, back);
  }

  // U-shaped aft bench & sunpad
  const aftSeat = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.22, 0.72), cushionMat);
  aftSeat.position.set(0, 0.96, 2.28);
  const aftBack = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.46, 0.16), cushionMat);
  aftBack.position.set(0, 1.24, 2.66);
  const sunpad = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.18, 0.9), cushionMat);
  sunpad.position.set(0, 0.96, 3.15);
  bodyGroup.add(aftSeat, aftBack, sunpad);

  // Sleek stainless sport arch / bimini tower
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.65, 8), chromeMat);
    leg.position.set(side * 1.04, 1.62, 1.05);
    leg.rotation.x = -0.32;
    bodyGroup.add(leg);
  }
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.08, 0.26), chromeMat);
  archTop.position.set(0, 2.38, 0.78);
  bodyGroup.add(archTop);

  // Pivoting twin outboard engines on stern transom
  const outboardPivot = new THREE.Group();
  outboardPivot.position.set(0, 0.65, 3.72);
  for (const ox of [-0.46, 0.46]) {
    const cowling = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.64), darkTrimMat);
    cowling.position.set(ox, 0.24, 0.36);
    cowling.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.66), accentTealMat);
    cap.position.set(ox, 0.58, 0.36);
    const lowerUnit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.68, 0.34), darkTrimMat);
    lowerUnit.position.set(ox, -0.36, 0.3);
    outboardPivot.add(cowling, cap, lowerUnit);
  }
  bodyGroup.add(outboardPivot);

  // Marine navigation lights (port red, starboard green, white stern) & docking spotlights
  const navPortMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xff2a2a,
    emissiveIntensity: 1.5,
  });
  const navStbdMat = new THREE.MeshStandardMaterial({
    color: 0x16f275,
    emissive: 0x16f275,
    emissiveIntensity: 1.5,
  });
  const sternLightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.2,
  });
  const portLight = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), navPortMat);
  portLight.position.set(-1.14, 0.92, -1.65);
  const stbdLight = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), navStbdMat);
  stbdLight.position.set(1.14, 0.92, -1.65);
  const sternLight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), sternLightMat);
  sternLight.position.set(0, 2.48, 0.78);
  bodyGroup.add(portLight, stbdLight, sternLight);

  const headlightBulbs = new THREE.MeshStandardMaterial({
    color: 0xfff8e7,
    emissive: 0xfff4d4,
    emissiveIntensity: 0.4,
  });
  const headlightSpots: THREE.SpotLight[] = [];
  for (const hx of [-0.62, 0.62]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10), headlightBulbs);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(hx, 0.86, -3.22);
    bodyGroup.add(lamp);

    const spot = new THREE.SpotLight(0xfff4d6, 0, 68, Math.PI * 0.24, 0.55, 1.4);
    spot.position.set(hx, 0.92, -3.25);
    spot.target.position.set(hx * 0.6, -1.2, -28);
    bodyGroup.add(spot, spot.target);
    headlightSpots.push(spot);
  }

  // Animated foaming V-wake & stern prop-wash ribbon (excluded from GTAO)
  let wakeMesh: THREE.Mesh | null = null;
  let wakeMat: THREE.MeshBasicMaterial | null = null;
  if (typeof document !== 'undefined') {
    const wakeTex = createWakeTexture();
    wakeMat = new THREE.MeshBasicMaterial({
      map: wakeTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wakeGeo = new THREE.PlaneGeometry(6.8, 22.0);
    wakeGeo.rotateX(-Math.PI / 2);
    wakeGeo.translate(0, 0, 11.0); // extends aft (+Z) from transom
    wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
    wakeMesh.position.set(0, 0.06, 3.6);
    wakeMesh.userData.excludeFromAO = true;
    root.add(wakeMesh);
  }

  const updateWake = (speedRatio: number, elapsed: number, airHeight = 0, splashBurst = 0) => {
    if (!wakeMesh || !wakeMat) return;
    const clamped = Math.max(0, Math.min(1, speedRatio));
    const h = Math.max(0, airHeight);
    const airFade = Math.max(0, 1.0 - h * 1.1);
    const splashBoost = Math.max(0, Math.min(0.65, splashBurst));
    wakeMesh.position.y = 0.06 - h;
    const baseOpacity = Math.max(clamped * 0.9, splashBoost);
    wakeMat.opacity = baseOpacity > 0.04 ? Math.min(0.88, baseOpacity * airFade) : 0.0;
    const pulse = 1.0 + Math.sin(elapsed * 8.0) * 0.035;
    const widthScale = 0.65 + clamped * 0.85 + splashBoost * 0.6;
    const lenScale = (0.3 + clamped * 1.15 + splashBoost * 0.45) * pulse;
    wakeMesh.scale.set(widthScale, 1.0, lenScale);
    wakeMesh.visible = wakeMat.opacity > 0.02;
  };

  return {
    root,
    bodyGroup,
    steeringWheel,
    outboardPivot,
    headlightSpots,
    headlightBulbs,
    navPortMat,
    navStbdMat,
    sternLightMat,
    updateWake,
    updateDashboard,
  };
}
