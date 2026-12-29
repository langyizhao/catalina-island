import type { CameraMode } from '../camera/CameraRig.ts';
import { headingToCompass, worldToLatLon } from '../geo/projection.ts';
import { TOUR_STOPS, type TourStop } from '../geo/tourStops.ts';
import type {
  IVehicleController,
  SpeedGearPreset,
  VehicleDescriptor,
  VehicleId,
  VehicleTelemetry,
} from '../vehicles/types.ts';
import { TIME_PRESETS, type TimeOfDayId } from '../world/OceanAndSky.ts';
import { searchPlaces, type CatalinaPlace } from '../world/PlaceCatalog.ts';
import type { WorldQuery } from '../world/WorldQuery.ts';
import { MinimapRenderer } from './MinimapRenderer.ts';

export interface HudCallbacks {
  onSelectTourStop: (stop: TourStop) => void;
  onSelectPlace: (place: CatalinaPlace) => void;
  onClearPinnedPlace: () => void;
  onToggleLabels: (enabled: boolean) => void;
  onSelectVehicle: (id: VehicleId) => void;
  onSelectCamera: (mode: CameraMode) => void;
  onSelectGear: (gear: number) => void;
  onChangeCustomSpeed: (mph: number) => void;
  onToggleCruise: () => void;
  onCycleTimeOfDay: () => void;
  onToggleMute: () => void;
  onToggleUltraHd: (enabled: boolean) => void;
  onToggleGtao?: (enabled: boolean) => void;
  onSetAirCollective?: (ascend: number, descend: number) => void;
  onToggleLiveEsri: (enabled: boolean) => void;
  onApplyGoogleTiles: (apiKey: string) => void;
  onDisableGoogleTiles: () => void;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly minimap: MinimapRenderer;
  private readonly world: WorldQuery;
  private readonly callbacks: HudCallbacks;

  private streetEl!: HTMLElement;
  private landmarkEl!: HTMLElement;
  private speedMphEl!: HTMLElement;
  private speedKmhEl!: HTMLElement;
  private speedArcEl!: SVGCircleElement;
  private driveModeEl!: HTMLElement;
  private cruiseBtn!: HTMLButtonElement;
  private speedSlider!: HTMLInputElement;
  private speedCapLabel!: HTMLElement;
  private sliderMaxEl!: HTMLElement;
  private gearRowEl!: HTMLElement;
  private airHintEl!: HTMLElement;
  private gearButtons: HTMLButtonElement[] = [];
  private vehicleButtons = new Map<VehicleId, HTMLButtonElement>();
  private cameraButtons = new Map<CameraMode, HTMLButtonElement>();
  private activePresets: SpeedGearPreset[] = [];
  private maxGaugeMph = 80;
  private todBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private gpsEl!: HTMLElement;
  private elevEl!: HTMLElement;
  private minimapZoomBtn!: HTMLButtonElement;
  private toastEl!: HTMLElement;
  private toastTimer = 0;
  private plannedPopover!: HTMLElement;
  private settingsModal!: HTMLElement;
  private helpModal!: HTMLElement;
  private lastStreetName = '';
  private lastLandmarkText = '';
  private labelsBtn!: HTMLButtonElement;
  private brandCardEl!: HTMLElement;
  private placeSearchInput!: HTMLInputElement;
  private placeClearBtn!: HTMLButtonElement;
  private placeResultsEl!: HTMLElement;
  private searchMatches: CatalinaPlace[] = [];
  private searchHighlightIdx = 0;
  private pinnedPlace: CatalinaPlace | null = null;
  private labelsEnabled = true;

  constructor(
    container: HTMLElement,
    world: WorldQuery,
    vehicles: VehicleDescriptor[],
    speedPresets: SpeedGearPreset[],
    callbacks: HudCallbacks
  ) {
    this.root = container;
    this.world = world;
    this.callbacks = callbacks;

    this.root.innerHTML = this.buildMarkup(vehicles, speedPresets);
    this.activePresets = speedPresets;
    const minimapCanvas = this.root.querySelector('#minimap-canvas') as HTMLCanvasElement;
    this.minimap = new MinimapRenderer(minimapCanvas, world);

    this.bindElements(speedPresets);
  }

  private buildMarkup(vehicles: VehicleDescriptor[], presets: SpeedGearPreset[]): string {
    const tourOptions = TOUR_STOPS.map(
      (s) => `<option value="${s.id}">${s.name}</option>`
    ).join('');

    const vehicleButtons = vehicles
      .map((v) => {
        const icon = v.id === 'golf_cart' ? '🛻' : v.id === 'boat' ? '⛵' : '🚁';
        const tag = v.available ? '' : `<span class="v-tag">v2</span>`;
        const isInitial = v.id === 'golf_cart';
        return `<button class="hud-pill vehicle-btn ${isInitial ? 'active' : v.available ? '' : 'planned'}" data-vehicle="${v.id}" title="${v.description}">
          <span class="v-icon">${icon}</span>${v.id === 'golf_cart' ? 'Golf Cart' : v.id === 'boat' ? 'Boat' : 'Helicopter'}${tag}
        </button>`;
      })
      .join('');

    const gearButtons = presets
      .map(
        (p) => `<button class="gear-btn ${p.gear === 1 ? 'active' : ''}" data-gear="${p.gear}" title="${p.description}">
          <span class="g-key">${p.gear}</span>
          <span class="g-name">${p.maxSpeedMph}</span>
          <span class="g-mph">MPH</span>
        </button>`
      )
      .join('');

    return `
      <!-- Top Bar -->
      <header class="hud-topbar">
        <div class="hud-brand-card" id="hud-brand-card">
          <div class="brand-title">AVALON · CATALINA 3D</div>
          <div class="location-line">
            <span id="hud-street" class="loc-street">Crescent Ave</span>
            <span class="loc-sep">·</span>
            <span id="hud-landmark" class="loc-landmark">Near Green Pleasure Pier</span>
          </div>
          <div class="place-search-row">
            <input
              id="place-search-input"
              type="text"
              autocomplete="off"
              spellcheck="false"
              placeholder="🔍 Find place (Hotel Mac Rae)…"
              aria-label="Search Catalina Island places"
            />
            <button
              type="button"
              id="place-pin-clear"
              class="place-clear-btn hidden"
              title="Clear pinned location"
              aria-label="Clear pinned location"
            >×</button>
            <div id="place-search-results" class="place-search-results hidden" role="listbox"></div>
          </div>
        </div>

        <div class="hud-group vehicle-group" aria-label="Transportation mode">
          ${vehicleButtons}
        </div>

        <div class="hud-group right-controls">
          <select id="tour-select" class="hud-select" aria-label="Jump to Catalina landmark">
            ${tourOptions}
          </select>

          <div class="cam-pills" role="group" aria-label="Camera mode">
            <button class="cam-btn active" data-cam="chase" title="Third-person chase camera (V)">Chase</button>
            <button class="cam-btn" data-cam="street" title="Driver eye-level Street View cockpit (V)">Street View</button>
            <button class="cam-btn" data-cam="hood" title="Front bumper panoramic view (V)">Hood</button>
            <button class="cam-btn" data-cam="drone" title="High scenic drone orbit (V)">Drone</button>
          </div>

          <button id="labels-btn" class="hud-pill active" title="Toggle 3D place labels (L)">🏷️ Labels</button>
          <button id="tod-btn" class="hud-icon-btn" title="Cycle time of day">Midday</button>
          <button id="mute-btn" class="hud-icon-btn" title="Toggle sound">🔊</button>
          <button id="settings-btn" class="hud-icon-btn" title="Map & 3D Tiles settings">⚙️</button>
          <button id="help-btn" class="hud-icon-btn" title="Controls & shortcuts">?</button>
        </div>
      </header>

      <!-- Planned Vehicle Preview Popover -->
      <div id="planned-popover" class="hud-popover hidden">
        <div class="popover-head">
          <span id="popover-badge" class="popover-badge">COMING IN V2</span>
          <button id="popover-close" class="popover-close" aria-label="Close">×</button>
        </div>
        <h3 id="popover-title">Harbor Boat</h3>
        <p id="popover-desc"></p>
        <div class="popover-hub"><strong>Pre-built Hub:</strong> <span id="popover-hub"></span></div>
      </div>

      <!-- Toast -->
      <div id="hud-toast" class="hud-toast hidden"></div>

      <!-- Bottom-Left Real-Data GPS Minimap -->
      <section class="hud-minimap-card" aria-label="Catalina GPS Minimap">
        <div class="minimap-wrap">
          <canvas id="minimap-canvas" width="210" height="210"></canvas>
          <button id="minimap-zoom-btn" class="minimap-zoom-btn" title="Toggle Avalon street zoom / full island view">Island</button>
        </div>
        <div class="minimap-meta">
          <span id="hud-gps">33.3435°N 118.3266°W</span>
          <span id="hud-elev">8 ft · 2 m</span>
        </div>
      </section>

      <!-- Bottom-Right Speed & Multi-Speed Console -->
      <section class="hud-speed-card" aria-label="Golf Cart Speed Console">
        <div class="speed-top">
          <div class="speed-dial">
            <svg viewBox="0 0 110 110" class="dial-svg">
              <circle cx="55" cy="55" r="46" class="dial-bg" />
              <circle cx="55" cy="55" r="46" class="dial-progress" id="speed-arc" />
            </svg>
            <div class="dial-readout">
              <div id="hud-speed-mph" class="speed-val">0</div>
              <div class="speed-unit">MPH</div>
              <div id="hud-speed-kmh" class="speed-kmh">0 km/h</div>
            </div>
          </div>

          <div class="drive-status-col">
            <div class="drive-mode-row">
              <span id="hud-drive-mode" class="drive-mode">PARK</span>
              <span id="hud-compass" class="compass-pill">NW</span>
            </div>
            <button id="cruise-btn" class="cruise-btn" title="Toggle Cruise Control (C)">Cruise (C)</button>
            <div class="cap-readout">Cap: <strong id="speed-cap-label">20 mph</strong></div>
          </div>
        </div>

        <div class="gear-row" id="gear-row" role="group" aria-label="Speed gears">
          ${gearButtons}
        </div>

        <div class="slider-row">
          <span class="slider-lbl">Speed Limit</span>
          <input id="speed-slider" type="range" min="5" max="80" step="1" value="20" aria-label="Custom max speed in mph" />
          <span id="slider-max" class="slider-max">80</span>
        </div>

        <div id="air-controls-hint" class="air-hint hidden">
          <button type="button" id="air-up-btn" class="air-btn" title="Hold to climb (Space / PageUp)">▲ Climb (Space)</button>
          <button type="button" id="air-down-btn" class="air-btn" title="Hold to descend (Shift / F / PageDown)">▼ Descend (Shift/F)</button>
        </div>
      </section>

      <!-- Settings Modal -->
      <div id="settings-modal" class="hud-modal hidden">
        <div class="modal-card">
          <div class="modal-head">
            <h3>Map Data & 3D Tiles Settings</h3>
            <button id="settings-close" class="popover-close">×</button>
          </div>
          <p class="modal-note">
            Startup uses bundled real Catalina Island data (AWS Terrarium DEM, Esri World Imagery Z13–Z18, and OpenStreetMap vectors) with zero external network dependencies.
          </p>
          <label class="modal-toggle">
            <input type="checkbox" id="ultra-hd-toggle" checked />
            <span>Ultra HD Graphics (Bloom + 4K Shadows + MSAA)</span>
          </label>
          <label class="modal-toggle">
            <input type="checkbox" id="gtao-toggle" />
            <span>Screen-Space Ambient Occlusion (GTAO)</span>
          </label>
          <div class="modal-divider"></div>
          <label class="modal-toggle">
            <input type="checkbox" id="esri-live-toggle" />
            <span>Stream live Esri Zoom-18 tiles around cart</span>
          </label>
          <div class="modal-divider"></div>
          <label class="modal-field-label" for="google-api-key">Optional Google Photorealistic 3D Tiles API Key</label>
          <div class="modal-key-row">
            <input id="google-api-key" type="password" placeholder="AIza..." />
            <button id="google-apply-btn" class="hud-pill active">Enable</button>
            <button id="google-disable-btn" class="hud-pill">Off</button>
          </div>
          <p class="modal-hint">Uses NASA-AMMOS <code>3d-tiles-renderer</code> aligned to local Avalon ENU coordinates.</p>
        </div>
      </div>

      <!-- Help Modal -->
      <div id="help-modal" class="hud-modal hidden">
        <div class="modal-card">
          <div class="modal-head">
            <h3>Controls & Multi-Domain Vehicles</h3>
            <button id="help-close" class="popover-close">×</button>
          </div>
          <div class="help-grid">
            <div><kbd>W</kbd> / <kbd>↑</kbd></div><div>Accelerate forward</div>
            <div><kbd>S</kbd> / <kbd>↓</kbd></div><div>Brake / Hold to Reverse</div>
            <div><kbd>A</kbd> / <kbd>D</kbd> or <kbd>←</kbd><kbd>→</kbd></div><div>Steer / Rudder / Yaw & Bank</div>
            <div><kbd>Space</kbd></div><div>Jump (Cart/Boat) · Climb (Heli)</div>
            <div><kbd>B</kbd></div><div>Handbrake / Water-brake</div>
            <div><kbd>Shift</kbd> / <kbd>F</kbd> or <kbd>PgDn</kbd></div><div>Helicopter Descend</div>
            <div><kbd>Tab</kbd></div><div>Switch Vehicle (Cart / Boat / Heli)</div>
            <div><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></div><div>Speed presets</div>
            <div><kbd>E</kbd> / <kbd>Q</kbd></div><div>Shift speed gear up / down</div>
            <div><kbd>[</kbd> / <kbd>]</kbd></div><div>Adjust custom speed cap ±2 mph</div>
            <div><kbd>C</kbd></div><div>Toggle Cruise Control</div>
            <div><kbd>V</kbd></div><div>Cycle Camera (Chase / Street View / Hood / Drone)</div>
            <div><kbd>L</kbd></div><div>Toggle 3D location labels</div>
            <div>Search Box</div><div>Find &amp; jump to any hotel / landmark</div>
            <div><kbd>H</kbd></div><div>Golf cart horn</div>
            <div><kbd>R</kbd></div><div>Reset to nearest road / water / hover</div>
            <div>Mouse Drag / Wheel</div><div>Look around / Zoom camera</div>
          </div>
        </div>
      </div>
    `;
  }

  private bindElements(presets: SpeedGearPreset[]): void {
    this.streetEl = this.root.querySelector('#hud-street')!;
    this.landmarkEl = this.root.querySelector('#hud-landmark')!;
    this.speedMphEl = this.root.querySelector('#hud-speed-mph')!;
    this.speedKmhEl = this.root.querySelector('#hud-speed-kmh')!;
    this.speedArcEl = this.root.querySelector('#speed-arc') as unknown as SVGCircleElement;
    this.driveModeEl = this.root.querySelector('#hud-drive-mode')!;
    this.cruiseBtn = this.root.querySelector('#cruise-btn')!;
    this.speedSlider = this.root.querySelector('#speed-slider')!;
    this.speedCapLabel = this.root.querySelector('#speed-cap-label')!;
    this.sliderMaxEl = this.root.querySelector('#slider-max')!;
    this.gearRowEl = this.root.querySelector('#gear-row')!;
    this.airHintEl = this.root.querySelector('#air-controls-hint')!;
    this.todBtn = this.root.querySelector('#tod-btn')!;
    this.labelsBtn = this.root.querySelector('#labels-btn')!;
    this.brandCardEl = this.root.querySelector('#hud-brand-card')!;
    this.placeSearchInput = this.root.querySelector('#place-search-input')!;
    this.placeClearBtn = this.root.querySelector('#place-pin-clear')!;
    this.placeResultsEl = this.root.querySelector('#place-search-results')!;
    this.muteBtn = this.root.querySelector('#mute-btn')!;
    this.gpsEl = this.root.querySelector('#hud-gps')!;
    this.elevEl = this.root.querySelector('#hud-elev')!;
    this.minimapZoomBtn = this.root.querySelector('#minimap-zoom-btn')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.plannedPopover = this.root.querySelector('#planned-popover')!;
    this.settingsModal = this.root.querySelector('#settings-modal')!;
    this.helpModal = this.root.querySelector('#help-modal')!;

    this.bindGearButtons(presets);

    this.speedSlider.addEventListener('input', () => {
      const mph = Number(this.speedSlider.value);
      this.callbacks.onChangeCustomSpeed(mph);
    });

    this.cruiseBtn.addEventListener('click', () => this.callbacks.onToggleCruise());

    // Interactive pointer-hold collective buttons for Helicopter mode
    const airUpBtn = this.root.querySelector('#air-up-btn') as HTMLButtonElement | null;
    const airDownBtn = this.root.querySelector('#air-down-btn') as HTMLButtonElement | null;
    const bindHold = (btn: HTMLButtonElement | null, upVal: number, downVal: number) => {
      if (!btn) return;
      const start = (e: PointerEvent) => {
        e.preventDefault();
        btn.classList.add('active');
        this.callbacks.onSetAirCollective?.(upVal, downVal);
      };
      const stop = () => {
        btn.classList.remove('active');
        this.callbacks.onSetAirCollective?.(0, 0);
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointerleave', stop);
      btn.addEventListener('pointercancel', stop);
    };
    bindHold(airUpBtn, 1, 0);
    bindHold(airDownBtn, 0, 1);

    this.root.querySelectorAll('.cam-btn').forEach((el) => {
      const btn = el as HTMLButtonElement;
      const mode = btn.dataset.cam as CameraMode;
      this.cameraButtons.set(mode, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectCamera(mode));
    });

    this.root.querySelectorAll('.vehicle-btn').forEach((el) => {
      const btn = el as HTMLButtonElement;
      const vid = btn.dataset.vehicle as VehicleId;
      this.vehicleButtons.set(vid, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onSelectVehicle(vid);
      });
    });

    const tourSelect = this.root.querySelector('#tour-select') as HTMLSelectElement;
    tourSelect.addEventListener('change', () => {
      const stop = TOUR_STOPS.find((s) => s.id === tourSelect.value);
      if (stop) this.callbacks.onSelectTourStop(stop);
    });

    this.todBtn.addEventListener('click', () => this.callbacks.onCycleTimeOfDay());
    this.muteBtn.addEventListener('click', () => this.callbacks.onToggleMute());
    this.labelsBtn.addEventListener('click', () => {
      this.setLabelsEnabled(!this.labelsEnabled);
      this.callbacks.onToggleLabels(this.labelsEnabled);
    });

    // Place Search / Jump-To Picker
    this.placeSearchInput.addEventListener('focus', () => {
      this.renderPlaceResults(this.placeSearchInput.value);
    });
    this.placeSearchInput.addEventListener('input', () => {
      this.searchHighlightIdx = 0;
      this.renderPlaceResults(this.placeSearchInput.value);
    });
    this.placeSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.searchMatches.length === 0) return;
        this.searchHighlightIdx = (this.searchHighlightIdx + 1) % this.searchMatches.length;
        this.updateResultHighlight();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.searchMatches.length === 0) return;
        this.searchHighlightIdx =
          (this.searchHighlightIdx - 1 + this.searchMatches.length) % this.searchMatches.length;
        this.updateResultHighlight();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = this.searchMatches[this.searchHighlightIdx] ?? this.searchMatches[0];
        if (chosen) this.choosePlace(chosen);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeSearchDropdown();
        this.placeSearchInput.blur();
      }
    });
    this.placeClearBtn.addEventListener('click', () => {
      this.setPinnedPlace(null);
      this.placeSearchInput.value = '';
      this.callbacks.onClearPinnedPlace();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.brandCardEl.contains(e.target as Node)) {
        this.closeSearchDropdown();
      }
    });

    this.minimapZoomBtn.addEventListener('click', () => {
      const mode = this.minimap.toggleZoom();
      this.minimapZoomBtn.textContent = mode === 'avalon' ? 'Island' : 'Avalon';
    });

    this.root.querySelector('#popover-close')!.addEventListener('click', () => {
      this.plannedPopover.classList.add('hidden');
    });

    this.root.querySelector('#settings-btn')!.addEventListener('click', () => {
      this.helpModal.classList.add('hidden');
      this.settingsModal.classList.toggle('hidden');
    });
    this.root.querySelector('#settings-close')!.addEventListener('click', () => {
      this.settingsModal.classList.add('hidden');
    });
    this.root.querySelector('#help-btn')!.addEventListener('click', () => {
      this.settingsModal.classList.add('hidden');
      this.helpModal.classList.toggle('hidden');
    });
    this.root.querySelector('#help-close')!.addEventListener('click', () => {
      this.helpModal.classList.add('hidden');
    });

    const ultraToggle = this.root.querySelector('#ultra-hd-toggle') as HTMLInputElement;
    ultraToggle.addEventListener('change', () => {
      this.callbacks.onToggleUltraHd(ultraToggle.checked);
    });

    const gtaoToggle = this.root.querySelector('#gtao-toggle') as HTMLInputElement;
    gtaoToggle.addEventListener('change', () => {
      this.callbacks.onToggleGtao?.(gtaoToggle.checked);
    });

    const esriToggle = this.root.querySelector('#esri-live-toggle') as HTMLInputElement;
    esriToggle.addEventListener('change', () => {
      this.callbacks.onToggleLiveEsri(esriToggle.checked);
    });

    const keyInput = this.root.querySelector('#google-api-key') as HTMLInputElement;
    this.root.querySelector('#google-apply-btn')!.addEventListener('click', () => {
      this.callbacks.onApplyGoogleTiles(keyInput.value);
    });
    this.root.querySelector('#google-disable-btn')!.addEventListener('click', () => {
      this.callbacks.onDisableGoogleTiles();
    });
  }

  private bindGearButtons(presets: SpeedGearPreset[]): void {
    this.gearButtons = Array.from(this.gearRowEl.querySelectorAll('.gear-btn'));
    for (const btn of this.gearButtons) {
      btn.addEventListener('click', () => {
        const gear = Number(btn.dataset.gear);
        this.callbacks.onSelectGear(gear);
        const preset = presets[gear - 1];
        if (preset) {
          this.speedSlider.value = String(preset.maxSpeedMph);
        }
      });
    }
  }

  setActiveVehicle(vehicle: IVehicleController): void {
    this.vehicleButtons.forEach((btn, id) => {
      btn.classList.toggle('active', id === vehicle.id);
    });
    this.plannedPopover.classList.add('hidden');
    this.activePresets = vehicle.speedPresets;
    const minCap = vehicle.domain === 'air' ? 15 : 5;
    const maxCap = vehicle.domain === 'air' ? 140 : vehicle.domain === 'sea' ? 60 : 80;
    this.maxGaugeMph = maxCap;

    const unit = vehicle.domain === 'sea' ? 'KT' : 'MPH';
    this.gearRowEl.innerHTML = this.activePresets
      .map((p) => {
        const num =
          vehicle.domain === 'sea'
            ? Math.round(p.maxSpeedMph * 0.868976)
            : p.maxSpeedMph;
        return `<button class="gear-btn ${p.gear === vehicle.getTelemetry().activeGear ? 'active' : ''}" data-gear="${p.gear}" title="${p.description}">
          <span class="g-key">${p.gear}</span>
          <span class="g-name">${num}</span>
          <span class="g-mph">${unit}</span>
        </button>`;
      })
      .join('');
    this.bindGearButtons(this.activePresets);

    this.speedSlider.min = String(minCap);
    this.speedSlider.max = String(maxCap);
    this.speedSlider.value = String(Math.round(vehicle.getTelemetry().effectiveMaxSpeedMph));
    this.sliderMaxEl.textContent = String(maxCap);

    this.airHintEl.classList.toggle('hidden', vehicle.domain !== 'air');
    this.callbacks.onSetAirCollective?.(0, 0);
    this.lastStreetName = '';
    this.lastLandmarkText = '';
  }

  setCameraActive(mode: CameraMode): void {
    this.cameraButtons.forEach((btn, k) => {
      btn.classList.toggle('active', k === mode);
    });
  }

  setTimeOfDayLabel(id: TimeOfDayId): void {
    const preset = TIME_PRESETS.find((p) => p.id === id);
    if (preset) this.todBtn.textContent = preset.label;
  }

  setTimeOfDayText(text: string): void {
    this.todBtn.textContent = text;
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  setLabelsEnabled(enabled: boolean): void {
    this.labelsEnabled = enabled;
    this.labelsBtn.classList.toggle('active', enabled);
  }

  setPinnedPlace(place: CatalinaPlace | null): void {
    this.pinnedPlace = place;
    if (place) {
      this.placeClearBtn.classList.remove('hidden');
      this.placeSearchInput.placeholder = `📍 ${place.name}`;
    } else {
      this.placeClearBtn.classList.add('hidden');
      this.placeSearchInput.placeholder = '🔍 Find place (Hotel Mac Rae)…';
    }
  }

  private renderPlaceResults(query: string): void {
    this.searchMatches = searchPlaces(this.world.places, query, 9);
    this.placeResultsEl.innerHTML = '';

    if (this.searchMatches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'place-result-empty';
      empty.textContent = 'No matching Catalina places';
      this.placeResultsEl.appendChild(empty);
      this.placeResultsEl.classList.remove('hidden');
      return;
    }

    this.searchHighlightIdx = Math.min(this.searchHighlightIdx, this.searchMatches.length - 1);
    this.searchMatches.forEach((place, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `place-result-item${idx === this.searchHighlightIdx ? ' active' : ''}`;
      item.setAttribute('role', 'option');

      const icon = document.createElement('span');
      icon.className = 'pr-icon';
      icon.textContent = place.icon;

      const name = document.createElement('span');
      name.className = 'pr-name';
      name.textContent = place.name;

      const cat = document.createElement('span');
      cat.className = 'pr-cat';
      cat.textContent = place.categoryLabel;

      item.append(icon, name, cat);
      item.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.choosePlace(place);
      });
      this.placeResultsEl.appendChild(item);
    });

    this.placeResultsEl.classList.remove('hidden');
  }

  private updateResultHighlight(): void {
    const items = this.placeResultsEl.querySelectorAll('.place-result-item');
    items.forEach((el, idx) => {
      el.classList.toggle('active', idx === this.searchHighlightIdx);
      if (idx === this.searchHighlightIdx) {
        (el as HTMLElement).scrollIntoView({ block: 'nearest' });
      }
    });
  }

  private closeSearchDropdown(): void {
    this.placeResultsEl.classList.add('hidden');
  }

  private choosePlace(place: CatalinaPlace): void {
    this.setPinnedPlace(place);
    this.placeSearchInput.value = '';
    this.closeSearchDropdown();
    this.placeSearchInput.blur();
    this.callbacks.onSelectPlace(place);
  }

  showPlannedVehicle(desc: VehicleDescriptor): void {
    (this.root.querySelector('#popover-badge') as HTMLElement).textContent = desc.statusTag.toUpperCase();
    (this.root.querySelector('#popover-title') as HTMLElement).textContent = desc.name;
    (this.root.querySelector('#popover-desc') as HTMLElement).textContent = desc.description;
    (this.root.querySelector('#popover-hub') as HTMLElement).textContent = desc.plannedHub;
    this.plannedPopover.classList.remove('hidden');
  }

  showToast(message: string, durationSec = 2.6): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = durationSec;
  }

  update(dt: number, telemetry: VehicleTelemetry): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.add('hidden');
      }
    }

    // Speed readout + radial SVG gauge (circumference = 2 * PI * 46 = 289.03)
    const mphRounded = Math.round(telemetry.speedMph);
    this.speedMphEl.textContent = String(mphRounded);
    if (telemetry.domain === 'sea') {
      const knots = Math.round(telemetry.speedMph * 0.868976);
      this.speedKmhEl.textContent = `${knots} kt · ${Math.round(telemetry.speedKmh)} km/h`;
    } else {
      this.speedKmhEl.textContent = `${Math.round(telemetry.speedKmh)} km/h`;
    }
    const frac = Math.max(0, Math.min(1, telemetry.speedMph / this.maxGaugeMph));
    const circ = 289.03;
    this.speedArcEl.style.strokeDashoffset = String(circ * (1 - frac * 0.78));

    this.driveModeEl.textContent = telemetry.driveMode;
    this.driveModeEl.dataset.mode = telemetry.driveMode;
    (this.root.querySelector('#hud-compass') as HTMLElement).textContent = headingToCompass(telemetry.headingRad);

    this.cruiseBtn.classList.toggle('active', telemetry.cruiseEnabled);
    this.cruiseBtn.textContent = telemetry.cruiseEnabled
      ? `Cruise ${Math.round(telemetry.cruiseTargetMph)}`
      : 'Cruise (C)';

    const cap = Math.round(telemetry.effectiveMaxSpeedMph);
    this.speedCapLabel.textContent =
      telemetry.domain === 'sea' ? `${Math.round(cap * 0.868976)} kt · ${cap} mph` : `${cap} mph`;
    if (document.activeElement !== this.speedSlider) {
      this.speedSlider.value = String(cap);
    }

    for (const btn of this.gearButtons) {
      const g = Number(btn.dataset.gear);
      btn.classList.toggle('active', telemetry.customSpeedLimitMph == null && g === telemetry.activeGear);
    }

    // Street name & landmark
    let street: string;
    if (telemetry.domain === 'sea') {
      const near = this.world.findNearestNamedRoad(telemetry.x, telemetry.z, 65);
      street = near === 'Catalina Island' ? 'Avalon Bay · Pacific' : near;
    } else if (telemetry.domain === 'air') {
      const near = this.world.findNearestNamedRoad(telemetry.x, telemetry.z, 65);
      street = near === 'Catalina Island' ? 'Catalina Airspace' : near;
    } else {
      street = this.world.findNearestNamedRoad(telemetry.x, telemetry.z, 55);
    }
    if (street !== this.lastStreetName) {
      this.lastStreetName = street;
      this.streetEl.textContent = street;
    }
    const lm = this.world.findNearestLandmark(telemetry.x, telemetry.z);
    const atThreshold = lm.place && lm.place.priority >= 4.5 ? 95 : 52;
    const lmText = lm.distance < atThreshold ? `At ${lm.name}` : `Near ${lm.name}`;
    if (lmText !== this.lastLandmarkText) {
      this.lastLandmarkText = lmText;
      this.landmarkEl.textContent = lmText;
    }

    // GPS & Elevation
    const ll = worldToLatLon(telemetry.x, telemetry.z);
    this.gpsEl.textContent = `${ll.lat.toFixed(4)}°N ${Math.abs(ll.lon).toFixed(4)}°W`;
    const elevFt = Math.round(telemetry.y * 3.28084);
    if (telemetry.domain === 'air') {
      const groundY = Math.max(0, this.world.getGroundHeight(telemetry.x, telemetry.z));
      const aglFt = Math.max(0, Math.round((telemetry.y - groundY) * 3.28084));
      this.elevEl.textContent = `${elevFt} ft MSL · ${aglFt} ft AGL`;
    } else {
      this.elevEl.textContent = `${elevFt} ft · ${Math.round(telemetry.y)} m`;
    }

    this.minimap.render(telemetry, this.pinnedPlace, this.labelsEnabled);
  }
}
