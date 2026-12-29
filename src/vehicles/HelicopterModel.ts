import * as THREE from 'three';

export interface HelicopterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  mainRotorSpin: THREE.Group;
  tailRotorSpin: THREE.Group;
  rotorDiscMat: THREE.MeshBasicMaterial;
  headlightSpots: THREE.SpotLight[];
  landingLightBulb: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  updateDashboard: (mph: number, altFt: number, gear: number, driveMode: string, compass: string) => void;
}

function createRotorBlurTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0.0, 'rgba(30, 42, 52, 0.0)');
  grad.addColorStop(0.18, 'rgba(30, 42, 52, 0.14)');
  grad.addColorStop(0.68, 'rgba(35, 48, 60, 0.22)');
  grad.addColorStop(0.92, 'rgba(210, 226, 236, 0.26)'); // blade tip ring
  grad.addColorStop(1.0, 'rgba(30, 42, 52, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle spinning blade streaks
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(20, 28, 36, 0.22)';
    ctx.fillRect(-10, -118, 20, 108);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Detailed Airbus H130 / Bell 407 style Catalina sightseeing helicopter facing local -Z.
 * Skid bottoms sit cleanly at local y = 0. Guarded for headless Vitest node runs.
 */
export function buildHelicopterModel(): HelicopterRig {
  const root = new THREE.Group();
  root.name = 'CatalinaHelicopter';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const tealMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d738a,
    roughness: 0.2,
    metalness: 0.12,
    clearcoat: 0.88,
  });
  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd8a346,
    roughness: 0.3,
    metalness: 0.6,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e262e,
    roughness: 0.42,
    metalness: 0.68,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.72,
    metalness: 0.04,
  });
  const canopyGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x173c4f,
    roughness: 0.06,
    metalness: 0.18,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  // Tubular landing skids resting cleanly at local y = 0
  const skidRadius = 0.065;
  for (const sx of [-1.18, 1.18]) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(skidRadius, skidRadius, 4.4, 10),
      darkMetalMat
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(sx, skidRadius, -0.1);
    tube.castShadow = true;
    bodyGroup.add(tube);

    // Upturned front skid toe
    const toe = new THREE.Mesh(
      new THREE.CylinderGeometry(skidRadius * 0.85, skidRadius, 0.72, 10),
      darkMetalMat
    );
    toe.rotation.x = Math.PI / 2 - 0.52;
    toe.position.set(sx, skidRadius + 0.16, -2.56);
    bodyGroup.add(toe);

    // Boarding step bar
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.45), darkMetalMat);
    step.position.set(sx * 1.04, 0.44, -0.45);
    bodyGroup.add(step);
  }
  // Curved cross-struts connecting skids to fuselage belly
  for (const sz of [-1.15, 0.82]) {
    const cross = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 2.38, 10),
      darkMetalMat
    );
    cross.rotation.z = Math.PI / 2;
    cross.position.set(0, 0.78, sz);
    bodyGroup.add(cross);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.055, 0.82, 8),
        darkMetalMat
      );
      leg.rotation.z = sx * 0.24;
      leg.position.set(sx * 1.06, 0.42, sz);
      leg.castShadow = true;
      bodyGroup.add(leg);
    }
  }

  // Sculpted fuselage lower tub & cabin shell
  const belly = new THREE.Mesh(new THREE.SphereGeometry(1.18, 22, 16), whiteMat);
  belly.scale.set(1.06, 0.62, 1.95);
  belly.position.set(0, 1.24, -0.15);
  belly.castShadow = true;
  belly.receiveShadow = true;
  bodyGroup.add(belly);

  const cabinRear = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.18, 1.65, 18), whiteMat);
  cabinRear.rotation.x = Math.PI / 2;
  cabinRear.scale.set(1.08, 1.0, 0.88);
  cabinRear.position.set(0, 1.62, 0.78);
  cabinRear.castShadow = true;
  bodyGroup.add(cabinRear);

  // Catalina teal & gold livery stripe along fuselage sides
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.22, 2.9), tealMat);
  stripe.position.set(0, 1.28, -0.05);
  const goldPin = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.06, 2.8), goldAccentMat);
  goldPin.position.set(0, 1.41, -0.05);
  bodyGroup.add(stripe, goldPin);

  // Panoramic tinted bubble canopy & center/side mullions
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(1.18, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    canopyGlassMat
  );
  canopy.rotation.x = -Math.PI * 0.5;
  canopy.scale.set(1.02, 1.32, 0.84);
  canopy.position.set(0, 1.56, -0.86);
  canopy.userData.excludeFromAO = true;
  bodyGroup.add(canopy);

  for (const mx of [-0.94, 0.94]) {
    const mullion = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.35, 8), whiteMat);
    mullion.rotation.x = 0.58;
    mullion.position.set(mx, 1.72, -1.02);
    bodyGroup.add(mullion);
  }
  const centerArch = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.15), whiteMat);
  centerArch.position.set(0, 2.26, -0.78);
  bodyGroup.add(centerArch);

  // 4 cockpit seats visible through canopy
  const seatCoords = [
    [-0.38, -0.45],
    [0.38, -0.45],
    [-0.42, 0.42],
    [0.42, 0.42],
  ];
  for (const [sx, sz] of seatCoords) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.46), seatMat);
    cushion.position.set(sx, 1.16, sz);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.1), seatMat);
    back.position.set(sx, 1.44, sz + 0.2);
    bodyGroup.add(cushion, back);
  }

  // Instrument pedestal & live 3D OLED Primary Flight Display (PFD)
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.52), darkMetalMat);
  glareShield.position.set(0, 1.18, -1.32);
  bodyGroup.add(glareShield);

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
    const pfd = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.21),
      new THREE.MeshBasicMaterial({ map: dashTex })
    );
    pfd.position.set(0.32, 1.32, -1.16);
    pfd.rotation.x = -0.32;
    bodyGroup.add(pfd);
  }

  const updateDashboard = (
    mph: number,
    altFt: number,
    gear: number,
    driveMode: string,
    compass: string
  ) => {
    if (!dashCtx || !dashTex || !dashCanvas) return;
    const spd = Math.round(mph);
    const alt = Math.round(altFt / 10) * 10;
    const key = `${spd}|${alt}|${gear}|${driveMode}|${compass}`;
    if (key === lastDashText) return;
    lastDashText = key;

    dashCtx.fillStyle = '#07131f';
    dashCtx.fillRect(0, 0, dashCanvas.width, dashCanvas.height);
    dashCtx.strokeStyle = '#38bdf8';
    dashCtx.lineWidth = 3;
    dashCtx.strokeRect(4, 4, 248, 120);

    // Horizon line accent
    dashCtx.fillStyle = 'rgba(14, 116, 144, 0.35)';
    dashCtx.fillRect(8, 8, 240, 56);
    dashCtx.fillStyle = 'rgba(120, 82, 46, 0.32)';
    dashCtx.fillRect(8, 64, 240, 56);
    dashCtx.strokeStyle = '#e2e8f0';
    dashCtx.lineWidth = 2;
    dashCtx.beginPath();
    dashCtx.moveTo(76, 64);
    dashCtx.lineTo(180, 64);
    dashCtx.stroke();

    dashCtx.fillStyle = '#5eead4';
    dashCtx.font = 'bold 28px ui-monospace, monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(`${spd}`, 14, 46);
    dashCtx.font = '14px sans-serif';
    dashCtx.fillStyle = '#99f6e4';
    dashCtx.fillText('MPH', 14, 68);

    dashCtx.fillStyle = '#fcd34d';
    dashCtx.font = 'bold 24px ui-monospace, monospace';
    dashCtx.textAlign = 'right';
    dashCtx.fillText(`${alt}`, 242, 46);
    dashCtx.font = '14px sans-serif';
    dashCtx.fillStyle = '#fde68a';
    dashCtx.fillText('FT MSL', 242, 68);

    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 18px ui-monospace, monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(`${driveMode} · G${gear} · ${compass}`, 128, 108);
    dashTex.needsUpdate = true;
  };
  updateDashboard(0, 10, 1, 'PARK', 'N');

  // Roof engine cowling, mast fairing & twin turbine exhaust
  const cowling = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.68, 2.25), whiteMat);
  cowling.position.set(0, 2.46, 0.45);
  cowling.castShadow = true;
  const cowlingAccent = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 2.0), tealMat);
  cowlingAccent.position.set(0, 2.38, 0.45);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.6, 12), darkMetalMat);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0, 2.52, 1.72);
  bodyGroup.add(cowling, cowlingAccent, exhaust);

  // Tapered tailboom
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.56, 5.4, 14), tealMat);
  boom.rotation.x = Math.PI / 2;
  boom.position.set(0, 1.78, 4.1);
  boom.castShadow = true;
  bodyGroup.add(boom);

  // Horizontal stabilizer with endplate fins
  const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.08, 0.52), whiteMat);
  hStab.position.set(0, 1.82, 5.15);
  bodyGroup.add(hStab);
  for (const sx of [-1.18, 1.18]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 0.42), tealMat);
    endplate.position.set(sx, 1.88, 5.15);
    bodyGroup.add(endplate);
  }

  // Swept vertical fin + shrouded Fenestron tail rotor housing
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.95, 0.92), whiteMat);
  vFin.position.set(0, 2.42, 6.62);
  vFin.rotation.x = -0.22;
  vFin.castShadow = true;
  const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.1, 10, 20), tealMat);
  shroud.rotation.y = Math.PI / 2;
  shroud.position.set(0, 1.88, 6.68);
  bodyGroup.add(vFin, shroud);

  const tailRotorSpin = new THREE.Group();
  tailRotorSpin.position.set(0, 1.88, 6.68);
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.84, 0.09), darkMetalMat);
    b.rotation.x = (i / 6) * Math.PI * 2;
    tailRotorSpin.add(b);
  }
  bodyGroup.add(tailRotorSpin);

  // Main rotor mast + 4-blade hub + motion-blur rotor disc
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.62, 12), darkMetalMat);
  mast.position.set(0, 3.04, 0.15);
  bodyGroup.add(mast);

  const mainRotorSpin = new THREE.Group();
  mainRotorSpin.position.set(0, 3.36, 0.15);
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.16, 12), darkMetalMat);
  mainRotorSpin.add(hubCap);
  for (let i = 0; i < 4; i++) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.y = (i / 4) * Math.PI * 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.036, 4.9), darkMetalMat);
    blade.position.z = 2.6;
    blade.castShadow = true;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.038, 0.42), goldAccentMat);
    tip.position.z = 4.92;
    bladeWrap.add(blade, tip);
    mainRotorSpin.add(bladeWrap);
  }
  bodyGroup.add(mainRotorSpin);

  const rotorDiscMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  if (typeof document !== 'undefined') {
    rotorDiscMat.map = createRotorBlurTexture();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(5.15, 36), rotorDiscMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(0, 3.35, 0.15);
    disc.userData.excludeFromAO = true;
    bodyGroup.add(disc);
  }

  // Aviation lighting: beacon, port/stbd nav lights, and nose landing spotlight
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2626,
    emissive: 0xff1c1c,
    emissiveIntensity: 2.2,
  });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), beaconMat);
  beacon.position.set(0, 3.38, 6.82);
  bodyGroup.add(beacon);

  const navPort = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xff2626, emissive: 0xff2626, emissiveIntensity: 1.8 })
  );
  navPort.position.set(-1.22, 1.88, 5.15);
  const navStbd = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0x16f275, emissive: 0x16f275, emissiveIntensity: 1.8 })
  );
  navStbd.position.set(1.22, 1.88, 5.15);
  bodyGroup.add(navPort, navStbd);

  const landingLightBulb = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfff3c4,
    emissiveIntensity: 0.6,
  });
  const noseLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12), landingLightBulb);
  noseLamp.rotation.x = Math.PI / 2;
  noseLamp.position.set(0, 0.86, -2.02);
  bodyGroup.add(noseLamp);

  const spot = new THREE.SpotLight(0xfff4d6, 0, 120, Math.PI * 0.24, 0.55, 1.2);
  spot.position.set(0, 0.84, -2.1);
  spot.target.position.set(0, -14, -40);
  bodyGroup.add(spot, spot.target);

  return {
    root,
    bodyGroup,
    mainRotorSpin,
    tailRotorSpin,
    rotorDiscMat,
    headlightSpots: [spot],
    landingLightBulb,
    beaconMat,
    updateDashboard,
  };
}
