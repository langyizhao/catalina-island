import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/data');
const USER_AGENT = 'CatalinaIsland3DGame/1.0 (local educational 3D web game)';

const ISLAND_BBOX = {
  latMin: 33.295,
  latMax: 33.485,
  lonMin: -118.615,
  lonMax: -118.295,
};

const AVALON_DEM_BBOX = {
  latMin: 33.322,
  latMax: 33.362,
  lonMin: -118.352,
  lonMax: -118.302,
};

const AVALON_SAT_BBOX = {
  latMin: 33.325,
  latMax: 33.360,
  lonMin: -118.350,
  lonMax: -118.305,
};

const AVALON_CORE_SAT_BBOX = {
  latMin: 33.338,
  latMax: 33.352,
  lonMin: -118.334,
  lonMax: -118.318,
};

function lonLatToTileXY(lat, lon, zoom) {
  const n = 2 ** zoom;
  const tx = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const ty = Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  );
  return { tx, ty };
}

function bboxToTileRange(bbox, zoom) {
  const nw = lonLatToTileXY(bbox.latMax, bbox.lonMin, zoom);
  const se = lonLatToTileXY(bbox.latMin, bbox.lonMax, zoom);
  return {
    zoom,
    txMin: Math.min(nw.tx, se.tx),
    txMax: Math.max(nw.tx, se.tx),
    tyMin: Math.min(nw.ty, se.ty),
    tyMax: Math.max(nw.ty, se.ty),
  };
}

async function fetchWithRetry(url, options = {}, retries = 4) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          'User-Agent': USER_AGENT,
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        const delay = 600 * 2 ** attempt;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(concurrency, items.length); i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}

function downsampleFloat2x(src, w, h) {
  const nw = Math.floor(w / 2);
  const nh = Math.floor(h / 2);
  const dst = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = y * 2;
    for (let x = 0; x < nw; x++) {
      const sx = x * 2;
      const a = src[sy * w + sx];
      const b = src[sy * w + sx + 1];
      const c = src[(sy + 1) * w + sx];
      const d = src[(sy + 1) * w + sx + 1];
      dst[y * nw + x] = (a + b + c + d) * 0.25;
    }
  }
  return { data: dst, width: nw, height: nh };
}

function gaussianSmooth3x3(src, w, h) {
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const sum =
        src[ym * w + xm] * 1 +
        src[ym * w + x] * 2 +
        src[ym * w + xp] * 1 +
        src[y * w + xm] * 2 +
        src[y * w + x] * 4 +
        src[y * w + xp] * 2 +
        src[yp * w + xm] * 1 +
        src[yp * w + x] * 2 +
        src[yp * w + xp] * 1;
      dst[y * w + x] = sum / 16;
    }
  }
  return dst;
}

function downsampleRGBA2x(src, w, h) {
  const nw = Math.floor(w / 2);
  const nh = Math.floor(h / 2);
  const dst = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const sy = y * 2;
    for (let x = 0; x < nw; x++) {
      const sx = x * 2;
      const i00 = (sy * w + sx) * 4;
      const i10 = (sy * w + sx + 1) * 4;
      const i01 = ((sy + 1) * w + sx) * 4;
      const i11 = ((sy + 1) * w + sx + 1) * 4;
      const di = (y * nw + x) * 4;
      dst[di] = (src[i00] + src[i10] + src[i01] + src[i11]) >> 2;
      dst[di + 1] = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1]) >> 2;
      dst[di + 2] = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2]) >> 2;
      dst[di + 3] = 255;
    }
  }
  return { data: dst, width: nw, height: nh };
}

function stitchCoastlineRings(segments) {
  const unused = segments.map((s) => s.slice());
  const rings = [];
  const tol = 1e-4;

  while (unused.length > 0) {
    let ring = unused.shift();
    let changed = true;
    while (changed && unused.length > 0) {
      changed = false;
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (ring.length >= 4 && Math.abs(first[0] - last[0]) < tol && Math.abs(first[1] - last[1]) < tol) {
        break;
      }
      for (let i = 0; i < unused.length; i++) {
        const seg = unused[i];
        const s0 = seg[0];
        const s1 = seg[seg.length - 1];
        if (Math.abs(last[0] - s0[0]) < tol && Math.abs(last[1] - s0[1]) < tol) {
          ring = ring.concat(seg.slice(1));
          unused.splice(i, 1);
          changed = true;
          break;
        }
        if (Math.abs(last[0] - s1[0]) < tol && Math.abs(last[1] - s1[1]) < tol) {
          ring = ring.concat(seg.slice(0, -1).reverse());
          unused.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (ring.length >= 4) {
      rings.push(ring);
    }
  }
  return rings;
}

function sanitizeDemWithCoastline(full, fullW, fullH, range, coastlineRings) {
  const n = 2 ** range.zoom;
  const total = fullW * fullH;
  const landMask = new Uint8Array(total);

  // Precompute ring bounding latitudes for fast scanline intersection
  const ringMeta = coastlineRings.map((ring) => {
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const lat = ring[i][0];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    return { ring, minLat, maxLat };
  });

  // Scanline polygon fill in Web Mercator pixel rows
  const hits = [];
  for (let py = 0; py < fullH; py++) {
    const my = (range.tyMin + (py + 0.5) / 256) / n;
    const mercN = Math.PI - 2 * Math.PI * my;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercN) - Math.exp(-mercN)));
    hits.length = 0;

    for (let r = 0; r < ringMeta.length; r++) {
      const { ring, minLat, maxLat } = ringMeta[r];
      if (lat < minLat || lat > maxLat) continue;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const lat0 = ring[j][0];
        const lon0 = ring[j][1];
        const lat1 = ring[i][0];
        const lon1 = ring[i][1];
        if ((lat0 <= lat && lat1 > lat) || (lat1 <= lat && lat0 > lat)) {
          const t = (lat - lat0) / (lat1 - lat0);
          hits.push(lon0 + t * (lon1 - lon0));
        }
      }
    }

    if (hits.length < 2) continue;
    hits.sort((a, b) => a - b);
    const rowOff = py * fullW;
    for (let k = 0; k + 1 < hits.length; k += 2) {
      const x0 = Math.max(0, Math.round((((hits[k] + 180) / 360) * n - range.txMin) * 256));
      const x1 = Math.min(fullW - 1, Math.round((((hits[k + 1] + 180) / 360) * n - range.txMin) * 256));
      for (let px = x0; px <= x1; px++) {
        landMask[rowOff + px] = 1;
      }
    }
  }

  let landCount = 0;
  for (let i = 0; i < total; i++) {
    if (landMask[i] === 1) landCount++;
  }
  const landFrac = landCount / total;
  console.log(
    `[DEM SANITIZE z=${range.zoom}] landMask coverage=${(landFrac * 100).toFixed(1)}% (${landCount}/${total})`
  );

  // Inpaint corrupted land pixels (e.g. -69m / -32768 coastal NoData trenches)
  const valid = new Uint8Array(total);
  let badLand = 0;
  for (let i = 0; i < total; i++) {
    if (landMask[i] === 1) {
      if (Number.isFinite(full[i]) && full[i] >= 0.5 && full[i] <= 750) {
        valid[i] = 1;
      } else {
        badLand++;
      }
    }
  }

  if (badLand > 0) {
    const nextVals = new Float32Array(total);
    const nextValid = new Uint8Array(total);
    for (let iter = 0; iter < 24; iter++) {
      nextVals.set(full);
      nextValid.set(valid);
      let filled = 0;
      for (let y = 0; y < fullH; y++) {
        const rowOff = y * fullW;
        for (let x = 0; x < fullW; x++) {
          const i = rowOff + x;
          if (landMask[i] !== 1 || valid[i] === 1) continue;
          let sum = 0;
          let cnt = 0;
          if (x > 0 && valid[i - 1]) { sum += full[i - 1]; cnt++; }
          if (x + 1 < fullW && valid[i + 1]) { sum += full[i + 1]; cnt++; }
          if (y > 0 && valid[i - fullW]) { sum += full[i - fullW]; cnt++; }
          if (y + 1 < fullH && valid[i + fullW]) { sum += full[i + fullW]; cnt++; }
          if (cnt > 0) {
            nextVals[i] = sum / cnt;
            nextValid[i] = 1;
            filled++;
          }
        }
      }
      full.set(nextVals);
      valid.set(nextValid);
      if (filled === 0) break;
    }
    for (let i = 0; i < total; i++) {
      if (landMask[i] === 1 && valid[i] === 0) {
        full[i] = 1.8;
      }
    }
  }

  // 2-pass Chamfer Manhattan distance transform (distance in pixels from landMask === 1)
  const INF = 1e6;
  const distPx = new Int32Array(total);
  for (let i = 0; i < total; i++) {
    distPx[i] = landMask[i] === 1 ? 0 : INF;
  }
  for (let y = 0; y < fullH; y++) {
    const rowOff = y * fullW;
    for (let x = 0; x < fullW; x++) {
      const i = rowOff + x;
      let d = distPx[i];
      if (d === 0) continue;
      if (x > 0 && distPx[i - 1] + 1 < d) d = distPx[i - 1] + 1;
      if (y > 0 && distPx[i - fullW] + 1 < d) d = distPx[i - fullW] + 1;
      distPx[i] = d;
    }
  }
  for (let y = fullH - 1; y >= 0; y--) {
    const rowOff = y * fullW;
    for (let x = fullW - 1; x >= 0; x--) {
      const i = rowOff + x;
      let d = distPx[i];
      if (d === 0) continue;
      if (x + 1 < fullW && distPx[i + 1] + 1 < d) d = distPx[i + 1] + 1;
      if (y + 1 < fullH && distPx[i + fullW] + 1 < d) d = distPx[i + fullW] + 1;
      distPx[i] = d;
    }
  }

  // Smooth ocean & harbor bathymetry, removing false Terrarium spikes (+30m pier mound & offshore blobs)
  const metersPerPx = (40075016.686 * Math.cos((33.3428 * Math.PI) / 180)) / (256 * n);
  for (let i = 0; i < total; i++) {
    if (landMask[i] === 0) {
      full[i] = -0.6 - Math.min(18.0, distPx[i] * metersPerPx * 0.16);
    }
  }

  return { landFrac, badLand };
}

async function fetchDem(name, range, filename, coastlineRings) {
  const cols = range.txMax - range.txMin + 1;
  const rows = range.tyMax - range.tyMin + 1;
  const fullW = cols * 256;
  const fullH = rows * 256;
  const coords = [];
  for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
    for (let tx = range.txMin; tx <= range.txMax; tx++) {
      coords.push({ tx, ty, col: tx - range.txMin, row: ty - range.tyMin });
    }
  }
  console.log(`[DEM ${name}] Fetching ${coords.length} tiles (${cols}x${rows}) at z=${range.zoom}...`);
  const full = new Float32Array(fullW * fullH);
  await mapWithConcurrency(coords, 10, async ({ tx, ty, col, row }) => {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${range.zoom}/${tx}/${ty}.png`;
    const res = await fetchWithRetry(url);
    const buf = Buffer.from(await res.arrayBuffer());
    const png = PNG.sync.read(buf);
    const ox = col * 256;
    const oy = row * 256;
    for (let py = 0; py < 256; py++) {
      for (let px = 0; px < 256; px++) {
        const si = (py * png.width + px) * 4;
        const r = png.data[si];
        const g = png.data[si + 1];
        const b = png.data[si + 2];
        const elev = r * 256 + g + b / 256 - 32768;
        full[(oy + py) * fullW + (ox + px)] = elev;
      }
    }
  });

  if (coastlineRings && coastlineRings.length > 0) {
    const san = sanitizeDemWithCoastline(full, fullW, fullH, range, coastlineRings);
    console.log(`[DEM ${name}] Sanitized ${san.badLand} invalid land pixels with OSM coastline mask`);
  }

  const down = downsampleFloat2x(full, fullW, fullH);
  const smoothed = gaussianSmooth3x3(down.data, down.width, down.height);

  let minElev = Infinity;
  let maxElev = -Infinity;
  for (let i = 0; i < smoothed.length; i++) {
    if (smoothed[i] < minElev) minElev = smoothed[i];
    if (smoothed[i] > maxElev) maxElev = smoothed[i];
  }

  const outPath = path.join(OUT_DIR, filename);
  const byteView = Buffer.from(smoothed.buffer, smoothed.byteOffset, smoothed.byteLength);
  await fs.writeFile(outPath, byteView);
  console.log(
    `[DEM ${name}] Saved ${filename} (${down.width}x${down.height}, min=${minElev.toFixed(1)}m, max=${maxElev.toFixed(1)}m, ${(byteView.length / 1024).toFixed(0)} KB)`
  );
  return {
    file: filename,
    zoom: range.zoom,
    txMin: range.txMin,
    txMax: range.txMax,
    tyMin: range.tyMin,
    tyMax: range.tyMax,
    width: down.width,
    height: down.height,
    minElev: Number(minElev.toFixed(2)),
    maxElev: Number(maxElev.toFixed(2)),
  };
}

async function fetchSatellite(name, range, filename, maxDim = 3584, quality = 82) {
  const cols = range.txMax - range.txMin + 1;
  const rows = range.tyMax - range.tyMin + 1;
  let w = cols * 256;
  let h = rows * 256;
  const coords = [];
  for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
    for (let tx = range.txMin; tx <= range.txMax; tx++) {
      coords.push({ tx, ty, col: tx - range.txMin, row: ty - range.tyMin });
    }
  }
  console.log(`[SAT ${name}] Fetching ${coords.length} tiles (${cols}x${rows}, ${w}x${h}) at z=${range.zoom}...`);
  let rgba = new Uint8Array(w * h * 4);
  await mapWithConcurrency(coords, 10, async ({ tx, ty, col, row }) => {
    const url = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${range.zoom}/${ty}/${tx}`;
    const res = await fetchWithRetry(url);
    const buf = Buffer.from(await res.arrayBuffer());
    const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    const ox = col * 256;
    const oy = row * 256;
    const tw = Math.min(256, decoded.width);
    const th = Math.min(256, decoded.height);
    for (let py = 0; py < th; py++) {
      const srcStart = py * decoded.width * 4;
      const dstStart = ((oy + py) * w + ox) * 4;
      rgba.set(decoded.data.subarray(srcStart, srcStart + tw * 4), dstStart);
    }
  });

  while (w > maxDim || h > maxDim) {
    const down = downsampleRGBA2x(rgba, w, h);
    rgba = down.data;
    w = down.width;
    h = down.height;
  }

  const encoded = jpeg.encode({ data: rgba, width: w, height: h }, quality);
  const outPath = path.join(OUT_DIR, filename);
  await fs.writeFile(outPath, encoded.data);
  console.log(
    `[SAT ${name}] Saved ${filename} (${w}x${h}, ${(encoded.data.length / 1024).toFixed(0)} KB)`
  );
  return {
    file: filename,
    zoom: range.zoom,
    txMin: range.txMin,
    txMax: range.txMax,
    tyMin: range.tyMin,
    tyMax: range.tyMax,
    width: w,
    height: h,
  };
}

function roundCoord(v) {
  return Math.round(v * 1e6) / 1e6;
}

function parseNum(raw) {
  if (raw == null) return null;
  const m = String(raw).match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
}

function hashId(id) {
  let h = (id * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507) >>> 0;
  return (h >>> 0) / 4294967295;
}

function inferRoadWidth(tags) {
  const explicit = parseNum(tags.width);
  if (explicit && explicit >= 1.5 && explicit <= 25) return explicit;
  const lanes = parseNum(tags.lanes);
  if (lanes && lanes >= 1 && lanes <= 6) return Math.max(4.5, lanes * 3.4);
  const hw = tags.highway || '';
  if (hw === 'primary' || hw === 'secondary' || hw === 'primary_link' || hw === 'secondary_link') return 8.5;
  if (hw === 'tertiary' || hw === 'tertiary_link') return 7.5;
  if (hw === 'residential' || hw === 'unclassified') return 6.4;
  if (hw === 'pedestrian' || hw === 'living_street') return 6.2;
  if (hw === 'service' || hw === 'track') return 4.6;
  if (hw === 'cycleway') return 3.2;
  if (hw === 'footway' || hw === 'path' || hw === 'steps') return 2.4;
  return 5.0;
}

function inferBuildingDimensions(tags, id) {
  const r = hashId(id);
  const explicitH = parseNum(tags.height);
  const explicitL = parseNum(tags['building:levels']);
  const type = tags.building || 'yes';
  const nameLower = (tags.name || '').toLowerCase();

  let levels;
  if (explicitL && explicitL >= 1 && explicitL <= 12) {
    levels = explicitL;
  } else if (explicitH && explicitH >= 2.5 && explicitH <= 50) {
    levels = Math.max(1, Math.round(explicitH / 3.3));
  } else if (
    nameLower.includes('casino')
  ) {
    levels = 9;
  } else if (
    type === 'hotel' ||
    type === 'apartments' ||
    type === 'commercial' ||
    type === 'retail' ||
    type === 'civic' ||
    type === 'public' ||
    tags.tourism === 'hotel' ||
    tags.amenity === 'school'
  ) {
    levels = 2 + Math.floor(r * 2); // 2 or 3 stories
  } else if (type === 'garage' || type === 'shed' || type === 'hut' || type === 'kiosk') {
    levels = 1;
  } else {
    levels = r > 0.42 ? 2 : 1;
  }

  let height;
  if (explicitH && explicitH >= 2.5 && explicitH <= 50) {
    height = explicitH;
  } else if (type === 'hotel' || type === 'apartments' || type === 'commercial' || type === 'retail') {
    height = levels * 3.45 + 0.5 + r * 0.8;
  } else if (type === 'garage' || type === 'shed' || type === 'kiosk') {
    height = 3.2 + r * 0.5;
  } else {
    height = levels * 3.15 + 0.7 + r * 0.7;
  }

  return {
    levels: Math.round(levels * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

function stitchRelationOuterWays(members) {
  const outerWays = members
    .filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '') && Array.isArray(m.geometry) && m.geometry.length >= 2)
    .map((m) => m.geometry.map((p) => [p.lat, p.lon]));

  const rings = [];
  const unused = [...outerWays];

  while (unused.length > 0) {
    let ring = unused.shift().slice();
    let changed = true;
    while (changed && unused.length > 0) {
      changed = false;
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (Math.abs(first[0] - last[0]) < 1e-6 && Math.abs(first[1] - last[1]) < 1e-6 && ring.length >= 4) {
        break;
      }
      for (let i = 0; i < unused.length; i++) {
        const seg = unused[i];
        const s0 = seg[0];
        const s1 = seg[seg.length - 1];
        if (Math.abs(last[0] - s0[0]) < 1e-6 && Math.abs(last[1] - s0[1]) < 1e-6) {
          ring = ring.concat(seg.slice(1));
          unused.splice(i, 1);
          changed = true;
          break;
        }
        if (Math.abs(last[0] - s1[0]) < 1e-6 && Math.abs(last[1] - s1[1]) < 1e-6) {
          ring = ring.concat(seg.slice(0, -1).reverse());
          unused.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (ring.length >= 4) {
      rings.push(ring);
    }
  }
  return rings;
}

async function fetchOsmData() {
  const s = ISLAND_BBOX.latMin;
  const w = ISLAND_BBOX.lonMin;
  const n = ISLAND_BBOX.latMax;
  const e = ISLAND_BBOX.lonMax;

  const query = `[out:json][timeout:90];
(
  way["natural"="coastline"](${s},${w},${n},${e});
  way["highway"](${s},${w},${n},${e});
  way["building"](${s},${w},${n},${e});
  relation["building"](${s},${w},${n},${e});
  way["man_made"~"^(pier|breakwater)$"](${s},${w},${n},${e});
  way["aeroway"="helipad"](${s},${w},${n},${e});
  node["aeroway"="helipad"](${s},${w},${n},${e});
  node["natural"="tree"](33.325,-118.350,33.360,-118.305);
  node["tourism"](33.320,-118.360,33.365,-118.300);
  way["tourism"](33.320,-118.360,33.365,-118.300);
  node["place"~"^(town|village|hamlet|locality)$"](${s},${w},${n},${e});
);
out body geom;`;

  const mirrors = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter',
  ];

  let json = null;
  let lastErr;
  for (const mirror of mirrors) {
    try {
      console.log(`[OSM] Querying ${mirror}...`);
      const res = await fetchWithRetry(
        mirror,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
        },
        2
      );
      json = await res.json();
      if (json && Array.isArray(json.elements) && json.elements.length > 0) {
        console.log(`[OSM] Received ${json.elements.length} raw elements from ${mirror}`);
        break;
      }
    } catch (err) {
      lastErr = err;
      console.warn(`[OSM] Mirror failed (${mirror}): ${err.message}`);
    }
  }

  if (!json || !Array.isArray(json.elements)) {
    throw new Error(`All Overpass mirrors failed: ${lastErr?.message}`);
  }

  const roads = [];
  const buildings = [];
  const piers = [];
  const helipads = [];
  const trees = [];
  const pois = [];
  const coastlineSegments = [];

  for (const el of json.elements) {
    const tags = el.tags || {};

    if (el.type === 'way' && tags.natural === 'coastline' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      coastlineSegments.push(el.geometry.map((p) => [p.lat, p.lon]));
    }

    if (el.type === 'way' && tags.highway && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      const hw = tags.highway;
      const name = tags.name || tags.ref || '';
      const lower = name.toLowerCase();
      const isCrescent = lower.includes('crescent');
      const isDrivable =
        hw !== 'steps' &&
        (hw !== 'footway' || isCrescent || lower.includes('promenade') || lower.includes('pier')) &&
        hw !== 'bridleway' &&
        hw !== 'proposed' &&
        hw !== 'construction';

      if (hw === 'proposed' || hw === 'construction') continue;

      roads.push({
        id: el.id,
        name,
        highway: hw,
        surface: tags.surface || (isCrescent ? 'brick' : hw === 'track' ? 'unpaved' : 'asphalt'),
        width: Math.round(inferRoadWidth(tags) * 10) / 10,
        oneway: tags.oneway === 'yes' || tags.oneway === '1',
        drivable: isDrivable,
        points: el.geometry.map((p) => [roundCoord(p.lat), roundCoord(p.lon)]),
      });
    }

    if (el.type === 'way' && tags.building && Array.isArray(el.geometry) && el.geometry.length >= 4) {
      const { levels, height } = inferBuildingDimensions(tags, el.id);
      buildings.push({
        id: el.id,
        name: tags.name || '',
        type: tags.building,
        levels,
        height,
        amenity: tags.amenity || '',
        tourism: tags.tourism || '',
        shop: tags.shop || '',
        footprint: el.geometry.map((p) => [roundCoord(p.lat), roundCoord(p.lon)]),
      });
    }

    if (el.type === 'relation' && tags.building && Array.isArray(el.members)) {
      const rings = stitchRelationOuterWays(el.members);
      if (rings.length > 0) {
        const { levels, height } = inferBuildingDimensions(tags, el.id);
        buildings.push({
          id: el.id,
          name: tags.name || '',
          type: tags.building,
          levels,
          height,
          amenity: tags.amenity || '',
          tourism: tags.tourism || '',
          shop: tags.shop || '',
          footprint: rings[0].map(([lat, lon]) => [roundCoord(lat), roundCoord(lon)]),
        });
      }
    }

    if (el.type === 'way' && (tags.man_made === 'pier' || tags.man_made === 'breakwater') && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      const pts = el.geometry.map((p) => [roundCoord(p.lat), roundCoord(p.lon)]);
      const first = pts[0];
      const last = pts[pts.length - 1];
      const isPolygon = pts.length >= 4 && Math.abs(first[0] - last[0]) < 1e-5 && Math.abs(first[1] - last[1]) < 1e-5;
      const lower = (tags.name || '').toLowerCase();
      piers.push({
        id: el.id,
        name: tags.name || (tags.man_made === 'breakwater' ? 'Breakwater' : 'Pier'),
        kind: tags.man_made,
        isPolygon,
        width: lower.includes('green pleasure') ? 11.5 : lower.includes('mole') ? 14 : 6.5,
        points: pts,
      });
    }

    if (tags.aeroway === 'helipad') {
      if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
        helipads.push({
          id: el.id,
          name: tags.name || 'Helipad',
          lat: roundCoord(el.lat),
          lon: roundCoord(el.lon),
        });
      } else if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 3) {
        const lat = el.geometry.reduce((a, p) => a + p.lat, 0) / el.geometry.length;
        const lon = el.geometry.reduce((a, p) => a + p.lon, 0) / el.geometry.length;
        helipads.push({
          id: el.id,
          name: tags.name || 'Helipad',
          lat: roundCoord(lat),
          lon: roundCoord(lon),
        });
      }
    }

    if (el.type === 'node' && tags.natural === 'tree' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      trees.push([roundCoord(el.lat), roundCoord(el.lon)]);
    }

    if ((tags.tourism || tags.place) && (tags.name || tags.tourism === 'attraction')) {
      let lat = el.lat;
      let lon = el.lon;
      if ((lat == null || lon == null) && Array.isArray(el.geometry) && el.geometry.length > 0) {
        lat = el.geometry.reduce((a, p) => a + p.lat, 0) / el.geometry.length;
        lon = el.geometry.reduce((a, p) => a + p.lon, 0) / el.geometry.length;
      }
      if (typeof lat === 'number' && typeof lon === 'number' && tags.name) {
        pois.push({
          id: el.id,
          name: tags.name,
          category: tags.tourism || tags.place || 'poi',
          lat: roundCoord(lat),
          lon: roundCoord(lon),
        });
      }
    }
  }

  // Ensure Pebbly Beach Heliport exists
  const hasPebblyHeliport = helipads.some(
    (h) => Math.abs(h.lat - 33.3338) < 0.004 && Math.abs(h.lon - -118.3105) < 0.004
  );
  if (!hasPebblyHeliport) {
    helipads.push({
      id: 999001,
      name: 'Pebbly Beach Heliport',
      lat: 33.3338,
      lon: -118.3105,
    });
  }

  // Deduplicate POIs by name
  const seenPoi = new Set();
  const uniquePois = [];
  for (const p of pois) {
    const k = p.name.toLowerCase();
    if (seenPoi.has(k)) continue;
    seenPoi.add(k);
    uniquePois.push(p);
  }

  const world = { roads, buildings, piers, helipads, trees, pois: uniquePois };
  const outPath = path.join(OUT_DIR, 'catalina-world.json');
  const serialized = JSON.stringify(world);
  await fs.writeFile(outPath, serialized);
  console.log(
    `[OSM] Saved catalina-world.json (${(serialized.length / 1024).toFixed(0)} KB): ` +
      `roads=${roads.length}, buildings=${buildings.length}, piers=${piers.length}, helipads=${helipads.length}, trees=${trees.length}, pois=${uniquePois.length}`
  );
  const coastlineRings = stitchCoastlineRings(coastlineSegments);
  const maxRingPts = coastlineRings.reduce((m, r) => Math.max(m, r.length), 0);
  console.log(
    `[OSM] Coastline: ${coastlineSegments.length} ways stitched into ${coastlineRings.length} rings (largest=${maxRingPts} pts)`
  );
  if (coastlineRings.length < 1 || maxRingPts <= 200) {
    throw new Error(`Expected closed Catalina coastline ring (>200 pts), got ${coastlineRings.length} rings (largest=${maxRingPts})`);
  }

  return {
    coastlineRings,
    stats: {
      file: 'catalina-world.json',
      roads: roads.length,
      drivableRoads: roads.filter((r) => r.drivable).length,
      buildings: buildings.length,
      piers: piers.length,
      helipads: helipads.length,
      trees: trees.length,
      pois: uniquePois.length,
      coastlineRings: coastlineRings.length,
    },
  };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const islandRange = bboxToTileRange(ISLAND_BBOX, 13);
  const avalonDemRange = bboxToTileRange(AVALON_DEM_BBOX, 15);
  const avalonSatRange = bboxToTileRange(AVALON_SAT_BBOX, 16);
  const avalonCoreSatRange = bboxToTileRange(AVALON_CORE_SAT_BBOX, 18);

  // Fetch OSM first so real natural=coastline rings can sanitize coastal DEMs
  const { coastlineRings, stats: osmStats } = await fetchOsmData();

  const [islandDem, avalonDem, islandSat, avalonSat, avalonCoreSat] = await Promise.all([
    fetchDem('island', islandRange, 'island-dem.bin', coastlineRings),
    fetchDem('avalon', avalonDemRange, 'avalon-dem.bin', coastlineRings),
    fetchSatellite('island', islandRange, 'island-sat.jpg', 2560, 82),
    fetchSatellite('avalon', avalonSatRange, 'avalon-sat.jpg', 2560, 82),
    fetchSatellite('avalon-core', avalonCoreSatRange, 'avalon-core-sat.jpg', 3584, 82),
  ]);

  const manifest = {
    generatedAt: new Date().toISOString(),
    origin: { lat: 33.3428, lon: -118.3278 },
    dems: {
      island: islandDem,
      avalon: avalonDem,
    },
    imagery: {
      island: islandSat,
      avalon: avalonSat,
      avalonCore: avalonCoreSat,
    },
    osm: osmStats,
  };

  await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('[DONE] Catalina real-data bundle saved to public/data/');
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
