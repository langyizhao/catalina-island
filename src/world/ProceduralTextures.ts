import * as THREE from 'three';

export interface ProceduralTextureSet {
  // Terrain micro-detail & cliffs
  terrainBump: THREE.CanvasTexture;
  sandDetail: THREE.CanvasTexture;
  grassRockDetail: THREE.CanvasTexture;
  cliffNormal: THREE.CanvasTexture;

  // Roads, sidewalks & roofs
  brickRoad: THREE.CanvasTexture;
  brickNormal: THREE.CanvasTexture;
  brickRoughness: THREE.CanvasTexture;
  asphaltRoad: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  dirtRoad: THREE.CanvasTexture;
  dirtNormal: THREE.CanvasTexture;
  pierDeck: THREE.CanvasTexture;
  pierNormal: THREE.CanvasTexture;
  sidewalkColor: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  tileRoof: THREE.CanvasTexture;
  tileRoofNormal: THREE.CanvasTexture;
  helipadApron: THREE.CanvasTexture;

  // 2048x2048 4-style architectural facade atlas (ClampToEdgeWrapping)
  facadeColor: THREE.CanvasTexture;
  facadeNormal: THREE.CanvasTexture;
  facadeRoughness: THREE.CanvasTexture;
  facadeEmissive: THREE.CanvasTexture;

  // Botanical & bark textures
  palmBarkColor: THREE.CanvasTexture;
  palmBarkNormal: THREE.CanvasTexture;
  palmFrondTex: THREE.CanvasTexture;
  bougainvilleaTex: THREE.CanvasTexture;
  foliageCanopyTex: THREE.CanvasTexture;

  // Landmark architectural textures
  casinoWallColor: THREE.CanvasTexture;
  casinoWallNormal: THREE.CanvasTexture;
  casinoWallEmissive: THREE.CanvasTexture;
  stuccoColor: THREE.CanvasTexture;
  stuccoNormal: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  srgb = true,
  clamp = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a linear tangent-space normal map from a grayscale height canvas
 * using wrapped central-difference gradients.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
  clamp = false
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const sctx = heightCanvas.getContext('2d')!;
  const src = sctx.getImageData(0, 0, w, h).data;

  const [outCanvas, octx] = makeCanvas(w, h);
  const dstImg = octx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const cx = clamp ? Math.max(0, Math.min(w - 1, x)) : ((x % w) + w) % w;
    const cy = clamp ? Math.max(0, Math.min(h - 1, y)) : ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y + 1);
      const hU = sample(x, y - 1);

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;

      const i = (y * w + x) * 4;
      dst[i] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  octx.putImageData(dstImg, 0, 0);
  return finalizeTexture(outCanvas, repeatX, repeatY, maxAniso, false, clamp);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTerrainBump(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rand = mulberry32(101);
  const img = ctx.createImageData(512, 512);
  for (let i = 0; i < 512 * 512; i++) {
    const v = 100 + Math.floor(rand() * 58);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 6;
    const g = Math.floor(75 + rand() * 120);
    ctx.fillStyle = `rgba(${g},${g},${g},0.3)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, 1, 1, maxAniso, false);
}

function createTerrainDetails(maxAniso: number) {
  // Golden beach sand ripples
  const [sc, sctx] = makeCanvas(512, 512);
  const srand = mulberry32(111);
  sctx.fillStyle = '#c8b89a';
  sctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) {
    const wave = Math.sin((y / 512) * Math.PI * 28) * 10;
    const lum = Math.round(196 + wave);
    sctx.fillStyle = `rgb(${lum}, ${lum - 14}, ${lum - 36})`;
    sctx.fillRect(0, y, 512, 1);
  }
  for (let i = 0; i < 16000; i++) {
    const x = srand() * 512;
    const y = srand() * 512;
    const v = 165 + Math.floor(srand() * 75);
    sctx.fillStyle = `rgba(${v},${v - 18},${v - 42},0.42)`;
    sctx.fillRect(x, y, 1.5, 1.5);
  }

  // Grass, chaparral & coastal rock micro-detail
  const [gc, gctx] = makeCanvas(512, 512);
  const [hc, hctx] = makeCanvas(512, 512);
  const grand = mulberry32(122);
  gctx.fillStyle = '#808080';
  gctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);

  // Soft strata & organic soil blobs
  for (let i = 0; i < 1200; i++) {
    const x = grand() * 512;
    const y = grand() * 512;
    const rx = 4 + grand() * 18;
    const ry = 2 + grand() * 8;
    const v = 90 + Math.floor(grand() * 85);
    gctx.fillStyle = `rgba(${v},${v + 2},${v - 2},0.22)`;
    gctx.beginPath();
    gctx.ellipse(x, y, rx, ry, grand() * 0.4, 0, Math.PI * 2);
    gctx.fill();

    hctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
    hctx.beginPath();
    hctx.ellipse(x, y, rx, ry, grand() * 0.4, 0, Math.PI * 2);
    hctx.fill();
  }
  // Fine grit & pebbles
  for (let i = 0; i < 20000; i++) {
    const x = grand() * 512;
    const y = grand() * 512;
    const v = 65 + Math.floor(grand() * 135);
    const sz = grand() > 0.85 ? 2.5 : 1.3;
    gctx.fillStyle = `rgba(${v},${v},${v},0.34)`;
    gctx.fillRect(x, y, sz, sz);
    hctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
    hctx.fillRect(x, y, sz, sz);
  }
  // Stratified coastal rock seams for cliff normal
  for (let y = 0; y < 512; y += 6) {
    const shade = 105 + Math.floor(Math.sin(y * 0.14) * 35 + (grand() - 0.5) * 40);
    hctx.fillStyle = `rgba(${shade},${shade},${shade},0.24)`;
    hctx.fillRect(0, y, 512, 3 + Math.floor(grand() * 3));
  }

  return {
    sandDetail: finalizeTexture(sc, 1, 1, maxAniso, true),
    grassRockDetail: finalizeTexture(gc, 1, 1, maxAniso, false),
    cliffNormal: heightCanvasToNormalTexture(hc, 2.8, 1, 1, maxAniso),
  };
}

function createBrickPBR(maxAniso: number) {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  const rand = mulberry32(202);

  // Recessed sandy mortar base
  ctx.fillStyle = '#928373';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#282828';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#f0f0f0'; // rough mortar
  rctx.fillRect(0, 0, S, S);

  // True interlocking herringbone pavers inside stone curb borders
  const unit = 64;
  const palette = ['#b86446', '#c67454', '#a8593f', '#ce8361', '#b47255', '#bf6d4d', '#d39171', '#9f5b42'];

  const drawPaver = (x: number, y: number, w: number, h: number) => {
    const col = palette[Math.floor(rand() * palette.length)];
    const pad = 3.5;
    ctx.fillStyle = col;
    ctx.fillRect(x + pad, y + pad, w - pad * 2, h - pad * 2);

    // Subtle kiln-fired mineral mottling
    for (let s = 0; s < 5; s++) {
      const sx = x + pad + rand() * (w - pad * 2 - 8);
      const sy = y + pad + rand() * (h - pad * 2 - 8);
      const dark = rand() > 0.5;
      ctx.fillStyle = dark ? 'rgba(42,18,8,0.13)' : 'rgba(255,234,210,0.13)';
      ctx.fillRect(sx, sy, 6 + rand() * 14, 5 + rand() * 10);
    }

    // Raised bevel highlight on top-left & shadow on bottom-right
    ctx.fillStyle = 'rgba(255,240,224,0.14)';
    ctx.fillRect(x + pad, y + pad, w - pad * 2, 4);
    ctx.fillStyle = 'rgba(30,12,6,0.16)';
    ctx.fillRect(x + pad, y + h - pad - 4, w - pad * 2, 4);

    // Height map (raised brick face with micro noise)
    const hv = 195 + Math.floor(rand() * 48);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x + pad + 1, y + pad + 1, w - pad * 2 - 2, h - pad * 2 - 2);
    // Soft chamfer
    hctx.strokeStyle = 'rgb(135,135,135)';
    hctx.lineWidth = 2;
    hctx.strokeRect(x + pad + 1, y + pad + 1, w - pad * 2 - 2, h - pad * 2 - 2);

    // Slightly worn semi-matte brick roughness (0.62..0.78)
    const rv = 158 + Math.floor(rand() * 40);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
  };

  for (let row = -2; row < S / unit + 2; row++) {
    for (let col = -2; col < S / unit + 2; col++) {
      const gx = col * unit;
      const gy = row * unit;
      const phase = ((row + col) % 4 + 4) % 4;
      if (phase === 0) {
        drawPaver(gx, gy, unit * 2, unit);
      } else if (phase === 2) {
        drawPaver(gx, gy, unit, unit * 2);
      }
    }
  }

  // Decorative sandstone curb + Catalina teal tile accent strip on edges
  const drawBorder = (bx: number, side: number) => {
    ctx.fillStyle = '#d4cab8';
    ctx.fillRect(bx, 0, 44, S);
    hctx.fillStyle = '#ececec';
    hctx.fillRect(bx, 0, 44, S);
    rctx.fillStyle = '#d8d8d8';
    rctx.fillRect(bx, 0, 44, S);

    // Expansion joints
    for (let y = 0; y < S; y += 128) {
      ctx.fillStyle = '#8b8071';
      ctx.fillRect(bx, y, 44, 4);
      hctx.fillStyle = '#505050';
      hctx.fillRect(bx, y, 44, 4);
    }
    // Thin Catalina tile accent inlay
    const tx = side < 0 ? bx + 44 : bx - 12;
    ctx.fillStyle = '#1f7082';
    ctx.fillRect(tx, 0, 12, S);
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? '#e8c468' : '#f2ede0';
      ctx.fillRect(tx + 2, y + 6, 8, 20);
    }
    hctx.fillStyle = '#d2d2d2';
    hctx.fillRect(tx, 0, 12, S);
    rctx.fillStyle = '#707070'; // glazed tile!
    rctx.fillRect(tx, 0, 12, S);
  };
  drawBorder(0, -1);
  drawBorder(S - 44, 1);

  return {
    brickRoad: finalizeTexture(c, 1, 1, maxAniso, true),
    brickNormal: heightCanvasToNormalTexture(hc, 3.6, 1, 1, maxAniso),
    brickRoughness: finalizeTexture(rc, 1, 1, maxAniso, false),
  };
}

function createAsphaltPBR(maxAniso: number) {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  const rand = mulberry32(303);

  ctx.fillStyle = '#3f444a';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#e0e0e0';
  rctx.fillRect(0, 0, S, S);

  // Subtle tonal asphalt patches
  for (let i = 0; i < 65; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 30 + rand() * 90;
    const sh = 50 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgba(${sh},${sh + 2},${sh + 4},0.16)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dense crushed aggregate grain (color + height)
  for (let i = 0; i < 36000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const sz = rand() > 0.8 ? 3 : 2;
    const shade = 40 + Math.floor(rand() * 68);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},0.42)`;
    ctx.fillRect(x, y, sz, sz);
    const hv = 65 + Math.floor(rand() * 145);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, sz, sz);
  }

  // Weathered hairline tar-sealed cracks
  ctx.strokeStyle = 'rgba(26,28,32,0.52)';
  hctx.strokeStyle = 'rgb(40,40,40)';
  for (let k = 0; k < 5; k++) {
    let cx = 80 + rand() * (S - 160);
    let cy = rand() * S;
    ctx.lineWidth = 2;
    hctx.lineWidth = 2;
    ctx.beginPath();
    hctx.beginPath();
    ctx.moveTo(cx, cy);
    hctx.moveTo(cx, cy);
    for (let s = 0; s < 14; s++) {
      cx += (rand() - 0.5) * 38;
      cy += 22 + rand() * 34;
      ctx.lineTo(cx, cy);
      hctx.lineTo(cx, cy);
    }
    ctx.stroke();
    hctx.stroke();
  }

  // Worn tire tracks (darker color + lower roughness so sun glints subtly)
  for (const [x0, x1] of [[180, 420], [600, 840]]) {
    const mid = (x0 + x1) * 0.5;
    const grad = ctx.createLinearGradient(x0, 0, x1, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(18,20,24,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x0, 0, x1 - x0, S);

    const rGrad = rctx.createLinearGradient(x0, 0, x1, 0);
    rGrad.addColorStop(0, 'rgba(224,224,224,0)');
    rGrad.addColorStop(0.5, 'rgba(148,148,148,0.65)');
    rGrad.addColorStop(1, 'rgba(224,224,224,0)');
    rctx.fillStyle = rGrad;
    rctx.fillRect(x0, 0, x1 - x0, S);
    void mid;
  }

  // Crisp thermoplastic white outer edge lines
  ctx.fillStyle = 'rgba(244,245,240,0.92)';
  ctx.fillRect(28, 0, 18, S);
  ctx.fillRect(S - 46, 0, 18, S);
  hctx.fillStyle = '#bcbcbc';
  hctx.fillRect(28, 0, 18, S);
  hctx.fillRect(S - 46, 0, 18, S);
  rctx.fillStyle = '#9e9e9e';
  rctx.fillRect(28, 0, 18, S);
  rctx.fillRect(S - 46, 0, 18, S);

  // Reflective yellow dashed centerline
  ctx.fillStyle = '#efc042';
  for (let y = 40; y < S; y += 256) {
    ctx.fillRect(S / 2 - 11, y, 22, 148);
    hctx.fillStyle = '#c4c4c4';
    hctx.fillRect(S / 2 - 11, y, 22, 148);
    rctx.fillStyle = '#8c8c8c';
    rctx.fillRect(S / 2 - 11, y, 22, 148);
  }

  return {
    asphaltRoad: finalizeTexture(c, 1, 1, maxAniso, true),
    asphaltNormal: heightCanvasToNormalTexture(hc, 2.2, 1, 1, maxAniso),
    asphaltRoughness: finalizeTexture(rc, 1, 1, maxAniso, false),
  };
}

function createDirtPBR(maxAniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [hc, hctx] = makeCanvas(512, 512);
  const rand = mulberry32(404);
  ctx.fillStyle = '#b99c74';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 9000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 1 + rand() * 4;
    const r = 152 + Math.floor(rand() * 58);
    const g = 128 + Math.floor(rand() * 46);
    const b = 92 + Math.floor(rand() * 38);
    ctx.fillStyle = `rgba(${r},${g},${b},0.42)`;
    ctx.fillRect(x, y, s, s);
    const hv = 80 + Math.floor(rand() * 110);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, s, s);
  }

  ctx.fillStyle = 'rgba(126,100,68,0.4)';
  ctx.fillRect(108, 0, 74, 512);
  ctx.fillRect(330, 0, 74, 512);
  hctx.fillStyle = 'rgba(70,70,70,0.5)';
  hctx.fillRect(108, 0, 74, 512);
  hctx.fillRect(330, 0, 74, 512);

  return {
    dirtRoad: finalizeTexture(c, 1, 1, maxAniso, true),
    dirtNormal: heightCanvasToNormalTexture(hc, 2.5, 1, 1, maxAniso),
  };
}

function createPierPBR(maxAniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [hc, hctx] = makeCanvas(512, 512);
  const rand = mulberry32(505);
  ctx.fillStyle = '#1b5f45';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#303030';
  hctx.fillRect(0, 0, 512, 512);

  const planks = 16;
  const ph = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const tint = Math.floor((rand() - 0.5) * 18);
    ctx.fillStyle = `rgb(${29 + tint},${109 + tint},${77 + tint})`;
    ctx.fillRect(0, y + 1, 512, ph - 3);
    // Subtle wood grain
    for (let g = 0; g < 6; g++) {
      ctx.fillStyle = `rgba(10,36,24,${0.08 + rand() * 0.1})`;
      ctx.fillRect(0, y + 3 + rand() * (ph - 8), 512, 1.5);
    }
    const hv = 190 + Math.floor(rand() * 35);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(0, y + 2, 512, ph - 4);
    // Brass nail heads along joists
    for (const nx of [64, 256, 448]) {
      ctx.fillStyle = '#2e3834';
      ctx.fillRect(nx, y + 6, 3, 3);
      ctx.fillRect(nx, y + ph - 10, 3, 3);
    }
  }
  ctx.fillStyle = '#eceee8';
  ctx.fillRect(0, 0, 16, 512);
  ctx.fillRect(496, 0, 16, 512);
  hctx.fillStyle = '#f0f0f0';
  hctx.fillRect(0, 0, 16, 512);
  hctx.fillRect(496, 0, 16, 512);

  return {
    pierDeck: finalizeTexture(c, 1, 1, maxAniso, true),
    pierNormal: heightCanvasToNormalTexture(hc, 2.8, 1, 1, maxAniso),
  };
}

function createSidewalkPBR(maxAniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [hc, hctx] = makeCanvas(512, 512);
  const rand = mulberry32(555);
  ctx.fillStyle = '#d3cec2';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#d8d8d8';
  hctx.fillRect(0, 0, 512, 512);

  // Brushed coastal concrete grain
  for (let i = 0; i < 8000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 188 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 9},0.45)`;
    ctx.fillRect(x, y, 2, 2);
    hctx.fillStyle = `rgb(${v},${v},${v})`;
    hctx.fillRect(x, y, 2, 2);
  }
  // Expansion joints
  for (let y = 0; y < 512; y += 128) {
    ctx.fillStyle = '#9c9689';
    ctx.fillRect(0, y, 512, 4);
    hctx.fillStyle = '#484848';
    hctx.fillRect(0, y, 512, 4);
  }
  // Curb bevel edge along left side
  ctx.fillStyle = '#e5e0d4';
  ctx.fillRect(0, 0, 18, 512);
  hctx.fillStyle = '#f2f2f2';
  hctx.fillRect(0, 0, 18, 512);

  return {
    sidewalkColor: finalizeTexture(c, 1, 1, maxAniso, true),
    sidewalkNormal: heightCanvasToNormalTexture(hc, 2.2, 1, 1, maxAniso),
  };
}

function createTileRoofPBR(maxAniso: number) {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S);
  const rand = mulberry32(707);

  ctx.fillStyle = '#8b3a25';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#202020';
  hctx.fillRect(0, 0, S, S);

  const cols = 14;
  const rows = 10;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw;
      const y = r * rh;
      const v = Math.floor((rand() - 0.5) * 32);

      // Barrel tile color gradient
      const grad = ctx.createLinearGradient(x, y, x + cw, y);
      grad.addColorStop(0, `rgb(${110 + v},${44 + Math.floor(v * 0.4)},${26 + Math.floor(v * 0.3)})`);
      grad.addColorStop(0.38, `rgb(${198 + v},${92 + Math.floor(v * 0.5)},${56 + Math.floor(v * 0.35)})`);
      grad.addColorStop(0.65, `rgb(${182 + v},${78 + Math.floor(v * 0.45)},${46 + Math.floor(v * 0.3)})`);
      grad.addColorStop(1, `rgb(${94 + v},${36 + Math.floor(v * 0.35)},${22 + Math.floor(v * 0.25)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cw, rh - 3);

      // Ambient occlusion shadow under lip of each tile row
      ctx.fillStyle = 'rgba(32,10,4,0.6)';
      ctx.fillRect(x, y + rh - 4, cw, 4);

      // High-relief cylindrical barrel height map
      const hGrad = hctx.createLinearGradient(x, y, x + cw, y);
      hGrad.addColorStop(0, 'rgb(35,35,35)');
      hGrad.addColorStop(0.5, 'rgb(245,245,245)');
      hGrad.addColorStop(1, 'rgb(35,35,35)');
      hctx.fillStyle = hGrad;
      hctx.fillRect(x, y, cw, rh - 3);
      hctx.fillStyle = 'rgb(24,24,24)';
      hctx.fillRect(x, y + rh - 3, cw, 3);
    }
  }

  return {
    tileRoof: finalizeTexture(c, 1, 1, maxAniso, true),
    tileRoofNormal: heightCanvasToNormalTexture(hc, 4.2, 1, 1, maxAniso),
  };
}

/**
 * 2048×2048 4-Style Architectural Facade Atlas (ClampToEdgeWrapping):
 * - 4 style columns (512 px wide each = 2 window bays)
 *   Col 0: Waterfront Resort Boutique / Hotel (striped awning + Catalina tile wainscoting)
 *   Col 1: Mediterranean Stucco Villa (arched door, iron grilles, flower boxes)
 *   Col 2: Avalon Coastal Clapboard Cottage (horizontal painted wood lap siding)
 *   Col 3: Historic Art Deco Commercial (fluted pilasters, geometric frieze, brass glass)
 * - Row 3 (bottom, Canvas y=1536..2048, UV V=0..0.25): Ground-floor storefront/entry
 * - Rows 0..2 (top, Canvas y=0..1536, UV V=0.25..1.0): 3 upper stories
 */
function createFacadeAtlas(maxAniso: number) {
  const S = 2048;
  const colW = 512;
  const rowH = 512;

  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  const [ec, ectx] = makeCanvas(S, S);
  const rand = mulberry32(606);

  // Neutral matte stucco defaults
  ctx.fillStyle = '#f2ece1';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#b4b4b4';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#dcdcdc'; // ~0.86 roughness for stucco
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);

  // Subtle stucco trowel texture across cols 0, 1, 3
  for (let i = 0; i < 45000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const col = Math.floor(x / colW);
    if (col === 2) continue;
    const d = 224 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgba(${d},${d - 3},${d - 8},0.3)`;
    ctx.fillRect(x, y, 4, 3);
    const hv = 165 + Math.floor(rand() * 34);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, 4, 3);
  }

  // Col 2: Crisp horizontal coastal clapboard siding
  for (let y = 0; y < S; y += 24) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 24);
    grad.addColorStop(0, '#f7f5f0');
    grad.addColorStop(0.85, '#ebe7dd');
    grad.addColorStop(1, '#c9c3b6');
    ctx.fillStyle = grad;
    ctx.fillRect(colW * 2, y, colW, 24);

    const hGrad = hctx.createLinearGradient(0, y, 0, y + 24);
    hGrad.addColorStop(0, 'rgb(160,160,160)');
    hGrad.addColorStop(0.86, 'rgb(218,218,218)');
    hGrad.addColorStop(1, 'rgb(95,95,95)');
    hctx.fillStyle = hGrad;
    hctx.fillRect(colW * 2, y, colW, 24);
  }

  const paintGlass = (x: number, y: number, w: number, h: number, litProb: number, arched = false) => {
    const drawShape = (target: CanvasRenderingContext2D) => {
      target.beginPath();
      if (arched) {
        const r = w * 0.5;
        target.moveTo(x, y + h);
        target.lineTo(x, y + r);
        target.arc(x + r, y + r, r, Math.PI, 0, false);
        target.lineTo(x + w, y + h);
        target.closePath();
      } else {
        target.rect(x, y, w, h);
      }
    };

    // Interior curtain / sky tint gradient
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#1e3e52');
    g.addColorStop(0.35, '#2f5f7a');
    g.addColorStop(0.68, '#1a3647');
    g.addColorStop(1, '#122430');
    ctx.fillStyle = g;
    drawShape(ctx);
    ctx.fill();

    // Subtle interior curtains on sides
    ctx.fillStyle = 'rgba(225,215,198,0.22)';
    ctx.fillRect(x + 4, y + (arched ? w * 0.32 : 4), w * 0.16, h - (arched ? w * 0.35 : 8));
    ctx.fillRect(x + w * 0.84 - 4, y + (arched ? w * 0.32 : 4), w * 0.16, h - (arched ? w * 0.35 : 8));

    // Recessed height & ultra-glossy roughness (0.09 -> sky reflections!)
    hctx.fillStyle = '#383838';
    drawShape(hctx);
    hctx.fill();

    rctx.fillStyle = '#181818';
    drawShape(rctx);
    rctx.fill();

    if (rand() < litProb) {
      ectx.fillStyle = rand() > 0.45 ? '#ffd48f' : '#ffbf6e';
      drawShape(ectx);
      ectx.fill();
    }
  };

  for (let col = 0; col < 4; col++) {
    const ox = col * colW;

    for (let row = 0; row < 4; row++) {
      const oy = row * rowH;
      const isGround = row === 3;

      // Floor cornice band & subtle AO line
      ctx.fillStyle = col === 3 ? '#dad0be' : '#dfd7c8';
      ctx.fillRect(ox, oy, colW, 20);
      ctx.fillStyle = 'rgba(80,70,58,0.24)';
      ctx.fillRect(ox, oy + 20, colW, 8);
      hctx.fillStyle = '#f2f2f2';
      hctx.fillRect(ox, oy, colW, 20);

      // Col 3: Art Deco fluted pilasters & geometric frieze
      if (col === 3) {
        for (const px of [ox, ox + 240, ox + colW - 32]) {
          ctx.fillStyle = '#e7dfd1';
          ctx.fillRect(px, oy, 32, rowH);
          hctx.fillStyle = '#e4e4e4';
          hctx.fillRect(px, oy, 32, rowH);
          for (let f = 6; f < 26; f += 6) {
            ctx.fillStyle = 'rgba(110,100,88,0.28)';
            ctx.fillRect(px + f, oy + 20, 2, rowH - 20);
            hctx.fillStyle = '#909090';
            hctx.fillRect(px + f, oy + 20, 2, rowH - 20);
          }
        }
        // Geometric Art Deco teal/gold band
        ctx.fillStyle = '#256c7a';
        ctx.fillRect(ox + 32, oy + 28, colW - 64, 18);
        ctx.fillStyle = '#d8b464';
        for (let gx = ox + 44; gx < ox + colW - 48; gx += 32) {
          ctx.fillRect(gx, oy + 32, 16, 10);
        }
      }

      if (isGround) {
        // ---- GROUND FLOOR STOREFRONT / ENTRY ----
        if (col === 0) {
          // Catalina glazed-tile wainscoting
          ctx.fillStyle = '#1f6c7c';
          ctx.fillRect(ox, oy + rowH - 96, colW, 96);
          rctx.fillStyle = '#555555';
          rctx.fillRect(ox, oy + rowH - 96, colW, 96);
          for (let ty = oy + rowH - 92; ty < oy + rowH; ty += 32) {
            for (let tx = ox + 4; tx < ox + colW; tx += 32) {
              ctx.fillStyle = (tx + ty) % 64 === 0 ? '#f1ede0' : '#2a8596';
              ctx.fillRect(tx, ty, 28, 28);
            }
          }

          // Storefront display window (left bay) + double wood/glass entry door (right bay)
          ctx.fillStyle = '#f8f5ee';
          ctx.fillRect(ox + 28, oy + 146, 224, 270);
          paintGlass(ox + 40, oy + 158, 200, 246, 0.72, false);
          ctx.fillStyle = '#e7e2d6';
          ctx.fillRect(ox + 138, oy + 158, 6, 246);

          // Timber double entry doors
          ctx.fillStyle = '#5c3c24';
          ctx.fillRect(ox + 292, oy + 156, 176, 356);
          hctx.fillStyle = '#888888';
          hctx.fillRect(ox + 292, oy + 156, 176, 356);
          paintGlass(ox + 308, oy + 178, 64, 185, 0.6, false);
          paintGlass(ox + 388, oy + 178, 64, 185, 0.6, false);
          // Brass door handles
          ctx.fillStyle = '#d4af37';
          ctx.fillRect(ox + 372, oy + 310, 6, 44);
          ctx.fillRect(ox + 382, oy + 310, 6, 44);

          // Iconic striped resort canvas awning casting soft shadow below
          const aY = oy + 78;
          const aH = 88;
          ctx.fillStyle = 'rgba(20,16,12,0.34)';
          ctx.fillRect(ox + 18, aY + aH, colW - 36, 34);
          for (let sx = ox + 16; sx < ox + colW - 16; sx += 32) {
            const stripeColor = Math.floor((sx - ox) / 32) % 2 === 0 ? '#124f6e' : '#f4ede0';
            ctx.fillStyle = stripeColor;
            ctx.fillRect(sx, aY, 32, aH);
          }
          // Scalloped awning valance
          ctx.fillStyle = '#0e3c54';
          ctx.fillRect(ox + 16, aY + aH - 12, colW - 32, 12);
          hctx.fillStyle = '#f8f8f8';
          hctx.fillRect(ox + 16, aY, colW - 32, aH);
          rctx.fillStyle = '#e8e8e8';
          rctx.fillRect(ox + 16, aY, colW - 32, aH);
        } else if (col === 1) {
          // Mediterranean Villa arched wooden entry + shuttered ground window
          ctx.fillStyle = '#d8cdba';
          ctx.fillRect(ox + 58, oy + 150, 148, 362);
          ctx.fillStyle = '#5a3a22';
          ctx.beginPath();
          ctx.moveTo(ox + 72, oy + 512);
          ctx.lineTo(ox + 72, oy + 225);
          ctx.arc(ox + 132, oy + 225, 60, Math.PI, 0, false);
          ctx.lineTo(ox + 192, oy + 512);
          ctx.closePath();
          ctx.fill();
          hctx.fillStyle = '#606060';
          hctx.fillRect(ox + 72, oy + 180, 120, 332);

          // Ornamental iron window grille + flower box
          ctx.fillStyle = '#f6f2e8';
          ctx.fillRect(ox + 286, oy + 148, 168, 224);
          paintGlass(ox + 298, oy + 160, 144, 200, 0.55, false);
          ctx.fillStyle = '#25292c';
          for (let ix = ox + 306; ix <= ox + 436; ix += 24) {
            ctx.fillRect(ix, oy + 160, 4, 200);
          }
          // Terracotta window flower box with magenta bougainvillea
          ctx.fillStyle = '#a44a32';
          ctx.fillRect(ox + 288, oy + 362, 164, 34);
          for (let fx = ox + 296; fx < ox + 448; fx += 14) {
            ctx.fillStyle = rand() > 0.35 ? '#c82b6e' : '#3a7536';
            ctx.beginPath();
            ctx.arc(fx, oy + 356 + (rand() - 0.5) * 10, 10, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (col === 2) {
          // Coastal Clapboard Cottage front porch trim + door & window
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(ox + 44, oy + 152, 152, 360);
          ctx.fillStyle = '#2f6d7d'; // coastal teal painted door
          ctx.fillRect(ox + 60, oy + 168, 120, 344);
          paintGlass(ox + 78, oy + 190, 84, 120, 0.6, false);

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(ox + 264, oy + 154, 184, 214);
          paintGlass(ox + 280, oy + 170, 152, 182, 0.62, false);
          ctx.fillStyle = '#f8f8f5';
          ctx.fillRect(ox + 352, oy + 170, 8, 182);
          ctx.fillRect(ox + 280, oy + 256, 152, 8);
        } else {
          // Historic Art Deco brass-framed retail storefront
          for (const bx of [ox + 44, ox + 280]) {
            ctx.fillStyle = '#b9964e';
            ctx.fillRect(bx, oy + 128, 188, 336);
            paintGlass(bx + 10, oy + 138, 168, 316, 0.78, false);
            ctx.fillStyle = '#b9964e';
            ctx.fillRect(bx + 10, oy + 216, 168, 10);
          }
        }
        continue;
      }

      // ---- UPPER STORIES (2 window bays per 512px column) ----
      for (const bayIdx of [0, 1]) {
        const wx = ox + bayIdx * 256 + 56;
        const wy = oy + 92;
        const ww = 144;
        const wh = 264;
        const isArched = col === 0 || (col === 1 && bayIdx === 0);

        // Shutters (Cols 0 & 1)
        if (col === 0 || col === 1) {
          const shutColor = col === 0 ? '#1d566b' : '#426b5c';
          ctx.fillStyle = shutColor;
          ctx.fillRect(wx - 34, wy + (isArched ? 44 : 0), 30, wh - (isArched ? 44 : 0));
          ctx.fillRect(wx + ww + 4, wy + (isArched ? 44 : 0), 30, wh - (isArched ? 44 : 0));
          hctx.fillStyle = '#d4d4d4';
          hctx.fillRect(wx - 34, wy + (isArched ? 44 : 0), 30, wh - (isArched ? 44 : 0));
          hctx.fillRect(wx + ww + 4, wy + (isArched ? 44 : 0), 30, wh - (isArched ? 44 : 0));
          for (let ly = wy + 52; ly < wy + wh - 6; ly += 12) {
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.fillRect(wx - 32, ly, 26, 3);
            ctx.fillRect(wx + ww + 6, ly, 26, 3);
          }
        }

        // Crisp exterior trim casing
        ctx.fillStyle = col === 2 ? '#ffffff' : '#f7f2e6';
        ctx.fillRect(wx - 12, wy - (isArched ? 4 : 12), ww + 24, wh + (isArched ? 16 : 24));
        hctx.fillStyle = '#e8e8e8';
        hctx.fillRect(wx - 12, wy - (isArched ? 4 : 12), ww + 24, wh + (isArched ? 16 : 24));

        // Reflective glass pane
        paintGlass(wx, wy, ww, wh, 0.45, isArched);

        // Window mullions
        ctx.fillStyle = col === 3 ? '#b9964e' : '#f0ebe0';
        ctx.fillRect(wx + ww * 0.5 - 4, wy + (isArched ? 24 : 0), 8, wh - (isArched ? 24 : 0));
        ctx.fillRect(wx, wy + wh * 0.48, ww, 8);
        hctx.fillStyle = '#dadada';
        hctx.fillRect(wx + ww * 0.5 - 4, wy + (isArched ? 24 : 0), 8, wh - (isArched ? 24 : 0));
        hctx.fillRect(wx, wy + wh * 0.48, ww, 8);

        // Projecting stone sill
        ctx.fillStyle = '#ded7c8';
        ctx.fillRect(wx - 18, wy + wh + 6, ww + 36, 18);
        hctx.fillStyle = '#ffffff';
        hctx.fillRect(wx - 18, wy + wh + 6, ww + 36, 18);

        // Wrought-iron Juliet balcony rail (Cols 0 & 1)
        if (col === 0 || col === 1) {
          ctx.fillStyle = '#24272a';
          ctx.fillRect(wx - 16, wy + wh - 66, ww + 32, 8);
          for (let rx = wx - 12; rx <= wx + ww + 12; rx += 18) {
            ctx.fillRect(rx, wy + wh - 66, 5, 68);
          }
          hctx.fillStyle = '#f4f4f4';
          hctx.fillRect(wx - 16, wy + wh - 66, ww + 32, 8);
        }
      }
    }
  }

  return {
    facadeColor: finalizeTexture(c, 1, 1, maxAniso, true, true),
    facadeNormal: heightCanvasToNormalTexture(hc, 2.8, 1, 1, maxAniso, true),
    facadeRoughness: finalizeTexture(rc, 1, 1, maxAniso, false, true),
    facadeEmissive: finalizeTexture(ec, 1, 1, maxAniso, true, true),
  };
}

function createPalmBarkPBR(maxAniso: number) {
  const [c, ctx] = makeCanvas(256, 512);
  const [hc, hctx] = makeCanvas(256, 512);
  const rand = mulberry32(808);
  ctx.fillStyle = '#735a44';
  ctx.fillRect(0, 0, 256, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 256, 512);

  // Horizontal ringed fibrous palm leaf scars
  for (let y = 0; y < 512; y += 16) {
    const shade = Math.floor((rand() - 0.5) * 26);
    ctx.fillStyle = `rgb(${112 + shade},${88 + Math.floor(shade * 0.8)},${66 + Math.floor(shade * 0.6)})`;
    ctx.fillRect(0, y, 256, 13);
    ctx.fillStyle = 'rgba(42,30,20,0.65)';
    ctx.fillRect(0, y + 13, 256, 3);

    hctx.fillStyle = 'rgb(205,205,205)';
    hctx.fillRect(0, y + 2, 256, 10);
    hctx.fillStyle = 'rgb(45,45,45)';
    hctx.fillRect(0, y + 13, 256, 3);
  }
  // Vertical fibrous streaks
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(160,136,110,0.22)' : 'rgba(55,38,24,0.28)';
    ctx.fillRect(x, y, 2, 10 + rand() * 26);
  }

  return {
    palmBarkColor: finalizeTexture(c, 1, 3, maxAniso, true),
    palmBarkNormal: heightCanvasToNormalTexture(hc, 3.6, 1, 3, maxAniso),
  };
}

/**
 * Alpha-cutout realistic Mexican fan/feather palm frond texture (75+ tapered leaflets).
 */
function createPalmFrondTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const rand = mulberry32(818);

  // Central green stem (rachis) running along Y from base (y=512) to tip (y=20)
  const stemGrad = ctx.createLinearGradient(0, 512, 0, 20);
  stemGrad.addColorStop(0, '#4f6e30');
  stemGrad.addColorStop(0.5, '#598a38');
  stemGrad.addColorStop(1, '#79ab42');
  ctx.strokeStyle = stemGrad;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(256, 512);
  ctx.lineTo(256, 18);
  ctx.stroke();

  // 42 pairs = 84 individual glossy tapered leaflets fanning outward
  const pairs = 42;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const yBase = 492 - t * 468;
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 238 + 26;
    const droop = -28 - t * 18;

    for (const side of [-1, 1]) {
      const tipX = 256 + side * span * (0.9 + rand() * 0.14);
      const tipY = yBase + droop + (rand() - 0.5) * 16;
      const midX = 256 + side * span * 0.52;
      const midY = yBase + droop * 0.25 - 6;

      const g = ctx.createLinearGradient(256, yBase, tipX, tipY);
      const bright = Math.floor((rand() - 0.3) * 26);
      g.addColorStop(0, `rgb(${44 + bright},${96 + bright},${36 + Math.floor(bright * 0.5)})`);
      g.addColorStop(0.55, `rgb(${64 + bright},${128 + bright},${42 + Math.floor(bright * 0.5)})`);
      g.addColorStop(1, `rgb(${98 + bright},${156 + bright},${52 + Math.floor(bright * 0.5)})`);

      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(256, yBase + 4);
      ctx.quadraticCurveTo(midX, midY - 7, tipX, tipY);
      ctx.quadraticCurveTo(midX, midY + 8, 256, yBase - 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  return finalizeTexture(c, 1, 1, maxAniso, true, true);
}

function createBougainvilleaTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const rand = mulberry32(828);

  // Dark lush base foliage
  for (let i = 0; i < 190; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 205;
    const x = 256 + Math.cos(ang) * rad;
    const y = 256 + Math.sin(ang) * rad;
    ctx.fillStyle = rand() > 0.4 ? '#2d632c' : '#3e7c36';
    ctx.beginPath();
    ctx.ellipse(x, y, 16 + rand() * 14, 10 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Vibrant Catalina magenta / coral / crimson blossom clusters
  const blooms = ['#d11f6a', '#e6337b', '#c2185b', '#eb4b68', '#f06292', '#b91c52'];
  for (let i = 0; i < 240; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 212;
    const x = 256 + Math.cos(ang) * rad;
    const y = 256 + Math.sin(ang) * rad;
    ctx.fillStyle = blooms[Math.floor(rand() * blooms.length)];
    ctx.beginPath();
    ctx.arc(x, y, 7 + rand() * 11, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, 1, 1, maxAniso, true, true);
}

function createFoliageCanopyTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const rand = mulberry32(838);

  // California coastal eucalyptus / island oak olive-sage leaf cluster
  const greens = ['#3f5e39', '#4c7040', '#5b7e47', '#355031', '#698a50', '#4f6d4a'];
  for (let i = 0; i < 360; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 210;
    const x = 256 + Math.cos(ang) * rad;
    const y = 256 + Math.sin(ang) * rad;
    ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, 14 + rand() * 18, 9 + rand() * 11, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, 1, 1, maxAniso, true, true);
}

function createCasinoWallTextures(maxAniso: number) {
  const W = 1024;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const [hc, hctx] = makeCanvas(W, H);
  const [ec, ectx] = makeCanvas(W, H);

  ctx.fillStyle = '#f5efe2';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#b8b8b8';
  hctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  // Vertical Art Deco fluting across upper rotunda wall
  for (let x = 0; x < W; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(206,195,174,0.34)' : 'rgba(255,252,244,0.35)';
    ctx.fillRect(x, 0, 4, H);
    hctx.fillStyle = x % 16 === 0 ? '#9c9c9c' : '#d2d2d2';
    hctx.fillRect(x, 0, 4, H);
  }

  // Iconic turquoise & gold Art Deco frieze along top
  ctx.fillStyle = '#207285';
  ctx.fillRect(0, 12, W, 44);
  ctx.fillStyle = '#dfb85c';
  for (let x = 8; x < W; x += 32) {
    ctx.fillRect(x, 22, 16, 24);
  }
  hctx.fillStyle = '#e8e8e8';
  hctx.fillRect(0, 8, W, 52);

  // Tall arched ballroom windows (16 bays around circumference)
  const bays = 16;
  const bw = W / bays;
  for (let i = 0; i < bays; i++) {
    const wx = i * bw + 14;
    const ww = bw - 28;
    const wy = 96;
    const wh = 278;

    ctx.fillStyle = '#d9ccb6';
    ctx.beginPath();
    ctx.moveTo(wx - 5, wy + wh);
    ctx.lineTo(wx - 5, wy + ww * 0.5);
    ctx.arc(wx + ww * 0.5, wy + ww * 0.5, ww * 0.5 + 5, Math.PI, 0, false);
    ctx.lineTo(wx + ww + 5, wy + wh);
    ctx.closePath();
    ctx.fill();

    const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    g.addColorStop(0, '#1f445a');
    g.addColorStop(0.55, '#2b5d76');
    g.addColorStop(1, '#152c3b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.lineTo(wx, wy + ww * 0.5);
    ctx.arc(wx + ww * 0.5, wy + ww * 0.5, ww * 0.5, Math.PI, 0, false);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.closePath();
    ctx.fill();

    // Mullions
    ctx.fillStyle = '#f2ede2';
    ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
    ctx.fillRect(wx, wy + 120, ww, 4);
    ctx.fillRect(wx, wy + 200, ww, 4);

    // Warm ballroom interior glow for dusk/twilight
    ectx.fillStyle = '#ffd58e';
    ectx.fillRect(wx + 2, wy + 24, ww - 4, wh - 28);

    hctx.fillStyle = '#404040';
    hctx.fillRect(wx, wy + 18, ww, wh - 18);
  }

  // Lower balustrade molding band
  ctx.fillStyle = '#dfd5c3';
  ctx.fillRect(0, 412, W, 100);
  hctx.fillStyle = '#e2e2e2';
  hctx.fillRect(0, 412, W, 100);

  return {
    casinoWallColor: finalizeTexture(c, 1, 1, maxAniso, true),
    casinoWallNormal: heightCanvasToNormalTexture(hc, 2.8, 1, 1, maxAniso),
    casinoWallEmissive: finalizeTexture(ec, 1, 1, maxAniso, true),
  };
}

function createStuccoTextures(maxAniso: number) {
  const [c, ctx] = makeCanvas(512, 512);
  const [hc, hctx] = makeCanvas(512, 512);
  const rand = mulberry32(909);
  ctx.fillStyle = '#f2ebdc';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 12000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 220 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`;
    ctx.fillRect(x, y, 4, 3);
    const hv = 100 + Math.floor(rand() * 75);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, 4, 3);
  }
  return {
    stuccoColor: finalizeTexture(c, 2, 2, maxAniso, true),
    stuccoNormal: heightCanvasToNormalTexture(hc, 1.8, 2, 2, maxAniso),
  };
}

function createHelipadApron(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#5c6066';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(40,42,46,0.4)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  ctx.strokeStyle = '#f2c230';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(256, 256, 190, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f4f6f7';
  ctx.fillRect(175, 136, 42, 240);
  ctx.fillRect(295, 136, 42, 240);
  ctx.fillRect(175, 235, 162, 42);
  return finalizeTexture(c, 1, 1, maxAniso, true);
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(16, Math.max(1, maxAnisotropy));
  const terrainDetails = createTerrainDetails(aniso);
  const brick = createBrickPBR(aniso);
  const asphalt = createAsphaltPBR(aniso);
  const dirt = createDirtPBR(aniso);
  const pier = createPierPBR(aniso);
  const sidewalk = createSidewalkPBR(aniso);
  const roof = createTileRoofPBR(aniso);
  const facade = createFacadeAtlas(aniso);
  const bark = createPalmBarkPBR(aniso);
  const casino = createCasinoWallTextures(aniso);
  const stucco = createStuccoTextures(aniso);

  return {
    terrainBump: createTerrainBump(aniso),
    ...terrainDetails,
    ...brick,
    ...asphalt,
    ...dirt,
    ...pier,
    ...sidewalk,
    ...roof,
    helipadApron: createHelipadApron(aniso),
    ...facade,
    ...bark,
    palmFrondTex: createPalmFrondTex(aniso),
    bougainvilleaTex: createBougainvilleaTex(aniso),
    foliageCanopyTex: createFoliageCanopyTex(aniso),
    ...casino,
    ...stucco,
  };
}
