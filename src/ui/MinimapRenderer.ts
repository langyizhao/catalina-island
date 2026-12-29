import { latLonToWorld } from '../geo/projection.ts';
import { TOUR_STOPS } from '../geo/tourStops.ts';
import type { VehicleTelemetry } from '../vehicles/types.ts';
import type { CatalinaPlace } from '../world/PlaceCatalog.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';

export class MinimapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: WorldQuery;
  private zoomMode: 'avalon' | 'island' = 'avalon';
  private readonly stopPts: { name: string; x: number; z: number }[];
  private readonly satImg: HTMLImageElement | null = null;
  private satLoaded = false;

  constructor(canvas: HTMLCanvasElement, world: WorldQuery) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.world = world;
    this.stopPts = TOUR_STOPS.map((s) => {
      const p = latLonToWorld(s.lat, s.lon);
      return { name: s.shortName, x: p.x, z: p.z };
    });

    const img = new Image();
    img.onload = () => {
      this.satLoaded = true;
    };
    img.src = `${import.meta.env.BASE_URL}data/${world.manifest.imagery.avalon.file}`;
    this.satImg = img;
  }

  getZoomMode(): 'avalon' | 'island' {
    return this.zoomMode;
  }

  toggleZoom(): 'avalon' | 'island' {
    this.zoomMode = this.zoomMode === 'avalon' ? 'island' : 'avalon';
    return this.zoomMode;
  }

  render(
    telemetry: VehicleTelemetry,
    pinnedPlace: CatalinaPlace | null = null,
    labelsEnabled = true
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Meters visible across half-width
    const spanMeters = this.zoomMode === 'avalon' ? 460 : 12500;
    const scale = cx / spanMeters;

    const mapCenterX = this.zoomMode === 'avalon' ? telemetry.x : -6000;
    const mapCenterZ = this.zoomMode === 'avalon' ? telemetry.z : -5500;

    // Ocean background
    ctx.fillStyle = '#0c3b57';
    ctx.fillRect(0, 0, w, h);

    const toScreenX = (wx: number) => cx + (wx - mapCenterX) * scale;
    const toScreenY = (wz: number) => cy + (wz - mapCenterZ) * scale;

    // Draw Avalon satellite basemap underneath vectors in street mode
    if (this.zoomMode === 'avalon' && this.satLoaded && this.satImg) {
      const ab = this.world.elevation.avalonLayer.bounds;
      // Compute imagery bounds roughly using Avalon sat bounds
      const im = this.world.manifest.imagery.avalon;
      const n = 2 ** im.zoom;
      const mx0 = -118.3278 / 360 + 0.5;
      const rad0 = (33.3428 * Math.PI) / 180;
      const my0 = 0.5 - Math.log((1 + Math.sin(rad0)) / (1 - Math.sin(rad0))) / (4 * Math.PI);
      const worldSpan = 2 * Math.PI * 6378137 * Math.cos(rad0);
      const xMin = (im.txMin / n - mx0) * worldSpan;
      const xMax = ((im.txMax + 1) / n - mx0) * worldSpan;
      const zMin = (im.tyMin / n - my0) * worldSpan;
      const zMax = ((im.tyMax + 1) / n - my0) * worldSpan;

      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(
        this.satImg,
        toScreenX(xMin),
        toScreenY(zMin),
        (xMax - xMin) * scale,
        (zMax - zMin) * scale
      );
      ctx.restore();
      void ab;
    }

    // Subtle coastline halo on island zoom
    if (this.zoomMode === 'island') {
      ctx.fillStyle = 'rgba(130, 165, 118, 0.25)';
      ctx.strokeStyle = 'rgba(195, 224, 210, 0.35)';
      ctx.lineWidth = 1;
      for (const road of this.world.roads) {
        if (road.highway === 'footway') continue;
        ctx.beginPath();
        for (let i = 0; i < road.points.length; i += 2) {
          const sx = toScreenX(road.points[i].x);
          const sy = toScreenY(road.points[i].z);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = road.materialKind === 'dirt' ? 'rgba(218, 188, 134, 0.7)' : 'rgba(235, 244, 246, 0.85)';
        ctx.lineWidth = road.materialKind === 'dirt' ? 1.0 : 1.5;
        ctx.stroke();
      }
    } else {
      // Draw real OSM buildings in Avalon street mode
      ctx.fillStyle = 'rgba(244, 232, 212, 0.36)';
      for (const b of this.world.buildings) {
        if (Math.abs(b.centroidX - mapCenterX) > spanMeters + 60 || Math.abs(b.centroidZ - mapCenterZ) > spanMeters + 60) {
          continue;
        }
        ctx.beginPath();
        b.points.forEach((p, idx) => {
          const sx = toScreenX(p.x);
          const sy = toScreenY(p.z);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fill();
      }

      // Draw piers
      for (const pier of this.world.piers) {
        if (pier.kind === 'breakwater') continue;
        ctx.strokeStyle = '#38b583';
        ctx.lineWidth = Math.max(2.5, pier.width * scale);
        ctx.beginPath();
        pier.points.forEach((p, idx) => {
          const sx = toScreenX(p.x);
          const sy = toScreenY(p.z);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
      }

      // Draw real OSM roads
      for (const road of this.world.roads) {
        if (!road.drivable) continue;
        const first = road.points[0];
        if (Math.abs(first.x - mapCenterX) > spanMeters + 450 && Math.abs(first.z - mapCenterZ) > spanMeters + 450) {
          continue;
        }
        ctx.strokeStyle =
          road.materialKind === 'brick'
            ? '#f0946d'
            : road.materialKind === 'dirt'
            ? '#d9ba85'
            : 'rgba(248, 250, 252, 0.92)';
        ctx.lineWidth = Math.max(1.2, road.width * scale * 0.85);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        road.points.forEach((p, idx) => {
          const sx = toScreenX(p.x);
          const sy = toScreenY(p.z);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
      }
    }

    // Tour stop pins
    for (const stop of this.stopPts) {
      const sx = toScreenX(stop.x);
      const sy = toScreenY(stop.z);
      if (sx < -8 || sx > w + 8 || sy < -8 || sy > h + 8) continue;
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#0f293a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Subtle nearby place labels in Avalon street-zoom mode
    const px = toScreenX(telemetry.x);
    const py = toScreenY(telemetry.z);
    const placedLabels: { x: number; y: number }[] = [];
    if (this.zoomMode === 'avalon' && labelsEnabled) {
      const maxRange = spanMeters * 0.88;
      const nearby = this.world.places
        .filter((p) => p.priority >= 2.5 && (!pinnedPlace || p.id !== pinnedPlace.id))
        .map((p) => ({ place: p, dist: Math.hypot(p.x - mapCenterX, p.z - mapCenterZ) }))
        .filter((e) => e.dist <= maxRange)
        .sort((a, b) => a.dist - b.place.priority * 40 - (b.dist - a.place.priority * 40));

      ctx.font = '600 9px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      const pinTx = pinnedPlace ? toScreenX(pinnedPlace.x) : NaN;
      const pinTy = pinnedPlace ? toScreenY(pinnedPlace.z) : NaN;

      for (const item of nearby) {
        if (placedLabels.length >= 5) break;
        const sx = toScreenX(item.place.x);
        const sy = toScreenY(item.place.z);
        if (sx < 26 || sx > w - 26 || sy < 26 || sy > h - 10) continue;
        if (Math.hypot(sx - px, sy - py) < 20) continue;
        if (pinnedPlace && Math.abs(sx - pinTx) < 74 && Math.abs(sy - pinTy) < 18) continue;
        if (placedLabels.some((prev) => Math.abs(sx - prev.x) < 58 && Math.abs(sy - prev.y) < 13)) {
          continue;
        }
        placedLabels.push({ x: sx, y: sy });

        const shortLabel =
          item.place.name.length > 18 ? `${item.place.name.slice(0, 17)}…` : item.place.name;
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.lineWidth = 2.8;
        ctx.strokeStyle = 'rgba(7, 24, 36, 0.9)';
        ctx.strokeText(shortLabel, sx, sy - 4);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(shortLabel, sx, sy - 4);
      }
    }

    // Pinned destination target ring & label (or clamped border indicator if off-canvas)
    if (pinnedPlace) {
      const tx = toScreenX(pinnedPlace.x);
      const ty = toScreenY(pinnedPlace.z);
      const onCanvas = tx >= 8 && tx <= w - 8 && ty >= 8 && ty <= h - 8;

      if (onCanvas) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, 8.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#22d3ee';
        ctx.strokeStyle = '#082032';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const label =
          pinnedPlace.name.length > 22 ? `${pinnedPlace.name.slice(0, 21)}…` : pinnedPlace.name;
        const clampedX = Math.max(42, Math.min(w - 42, tx));
        const labelY = ty < 28 ? ty + 20 : ty - 11;
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(5, 20, 32, 0.94)';
        ctx.strokeText(label, clampedX, labelY);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(label, clampedX, labelY);
      } else {
        const dx = tx - cx;
        const dy = ty - cy;
        const len = Math.hypot(dx, dy) || 1;
        const pad = 10;
        const maxR = Math.min(cx - pad, cy - pad);
        const bx = Math.max(pad, Math.min(w - pad, cx + (dx / len) * maxR));
        const by = Math.max(pad, Math.min(h - pad, cy + (dy / len) * maxR));

        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#082032';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Player golf cart heading wedge
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(telemetry.headingRad);

    // Subtle field-of-view cone & domain-colored marker
    const markerColor =
      telemetry.domain === 'sea'
        ? '#2dd4bf'
        : telemetry.domain === 'air'
        ? '#f59e0b'
        : '#38bdf8';
    ctx.fillStyle =
      telemetry.domain === 'sea'
        ? 'rgba(45, 212, 191, 0.25)'
        : telemetry.domain === 'air'
        ? 'rgba(245, 158, 11, 0.25)'
        : 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-10, -24);
    ctx.lineTo(10, -24);
    ctx.closePath();
    ctx.fill();

    // Directional marker
    ctx.fillStyle = markerColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North indicator pill
    ctx.fillStyle = 'rgba(10, 30, 44, 0.72)';
    ctx.fillRect(w - 28, 6, 22, 18);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', w - 17, 15.5);
  }
}
