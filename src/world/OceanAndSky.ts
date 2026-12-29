import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { ORIGIN_LAT, ORIGIN_LON } from '../geo/projection.ts';
import {
  avalonToday,
  findSolarEvent,
  formatAvalonTime,
  solarPosition,
  sunDirectionFromAngles,
  type AvalonDateParts,
  type SolarEventKind,
} from '../geo/solar.ts';
import type { WaterDepthTextures } from './WaterDepth.ts';

export type TimeOfDayId = 'morning' | 'midday' | 'golden' | 'twilight';

export interface TimeOfDayPreset {
  id: TimeOfDayId;
  label: string;
  solarEvent: SolarEventKind;
  sunIntensity: number;
  sunColor: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  ambientIntensity: number;
  envIntensity: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  windowGlow: number;
  lampGlow: number;
  headlightsOn: boolean;
  waterShallow: number;
  waterDeep: number;
  skyZenithColor: number;
  skyHorizonColor: number;
  skyTurbidity: number;
  skyRayleigh: number;
  skyMieCoefficient: number;
  skyMieDirectionalG: number;
}

export const TIME_PRESETS: TimeOfDayPreset[] = [
  {
    id: 'morning',
    label: 'Morning',
    solarEvent: 'morning',
    sunIntensity: 2.85,
    sunColor: 0xffeede,
    hemiSkyColor: 0x6cb5f5,
    hemiGroundColor: 0x766855,
    hemiIntensity: 0.88,
    ambientIntensity: 0.04,
    envIntensity: 0.46,
    fogColor: 0x8cc2ec,
    fogDensity: 0.000056,
    exposure: 0.62,
    windowGlow: 0.0,
    lampGlow: 0.1,
    headlightsOn: false,
    waterShallow: 0x1cb2bf,
    waterDeep: 0x083e66,
    skyZenithColor: 0x1c65b8,
    skyHorizonColor: 0xaed2ee,
    skyTurbidity: 2.3,
    skyRayleigh: 2.4,
    skyMieCoefficient: 0.0038,
    skyMieDirectionalG: 0.8,
  },
  {
    id: 'midday',
    label: 'Midday',
    solarEvent: 'noon',
    sunIntensity: 3.35,
    sunColor: 0xfff8ec,
    hemiSkyColor: 0x5eaef5,
    hemiGroundColor: 0x7a6c58,
    hemiIntensity: 0.94,
    ambientIntensity: 0.04,
    envIntensity: 0.48,
    fogColor: 0x7eb8ea,
    fogDensity: 0.000048,
    exposure: 0.58,
    windowGlow: 0.0,
    lampGlow: 0.05,
    headlightsOn: false,
    waterShallow: 0x1abcc9,
    waterDeep: 0x063f6d,
    skyZenithColor: 0x165db8,
    skyHorizonColor: 0xa4cff2,
    skyTurbidity: 2.0,
    skyRayleigh: 2.3,
    skyMieCoefficient: 0.0035,
    skyMieDirectionalG: 0.8,
  },
  {
    id: 'golden',
    label: 'Golden Hour',
    solarEvent: 'golden',
    sunIntensity: 3.05,
    sunColor: 0xffa858,
    hemiSkyColor: 0xd99b7c,
    hemiGroundColor: 0x5c4738,
    hemiIntensity: 0.74,
    ambientIntensity: 0.04,
    envIntensity: 0.42,
    fogColor: 0xdba078,
    fogDensity: 0.000072,
    exposure: 0.65,
    windowGlow: 0.85,
    lampGlow: 1.75,
    headlightsOn: true,
    waterShallow: 0x1d7c8a,
    waterDeep: 0x082a4a,
    skyZenithColor: 0x355382,
    skyHorizonColor: 0xe6a87c,
    skyTurbidity: 4.5,
    skyRayleigh: 2.8,
    skyMieCoefficient: 0.0065,
    skyMieDirectionalG: 0.86,
  },
  {
    id: 'twilight',
    label: 'Twilight',
    solarEvent: 'twilight',
    sunIntensity: 0.3,
    sunColor: 0x9ab0e6,
    hemiSkyColor: 0x455f9b,
    hemiGroundColor: 0x262432,
    hemiIntensity: 0.76,
    ambientIntensity: 0.05,
    envIntensity: 0.34,
    fogColor: 0x1f2f54,
    fogDensity: 0.00011,
    exposure: 0.82,
    windowGlow: 1.65,
    lampGlow: 2.8,
    headlightsOn: true,
    waterShallow: 0x133e57,
    waterDeep: 0x051526,
    skyZenithColor: 0x0e1d3c,
    skyHorizonColor: 0x4c4768,
    skyTurbidity: 5.5,
    skyRayleigh: 3.4,
    skyMieCoefficient: 0.0055,
    skyMieDirectionalG: 0.84,
  },
];

export interface TimeOfDayResult {
  preset: TimeOfDayPreset;
  eventDate: Date;
  formattedTime: string;
  elevationDeg: number;
  azimuthDeg: number;
}

export interface OceanAndSkyController {
  sky: Sky;
  water: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  currentPreset: TimeOfDayPreset;
  setTimeOfDay: (id: TimeOfDayId, dateOverride?: AvalonDateParts) => TimeOfDayResult;
  setDepthTextures: (depth: WaterDepthTextures) => void;
  setHighResShadows: (enabled: boolean) => void;
  update: (elapsedTime: number, targetX: number, targetZ: number, targetY?: number) => void;
}

/**
 * Removes Sky.js's legacy pre-color-management gamma curve that double-encodes
 * the sky when rendered through ACESFilmic + OutputPass (crushing Rayleigh blue into grey).
 */
function patchLinearSkyShader(s: Sky): void {
  const mat = s.material as THREE.ShaderMaterial;
  const legacyGamma = 'vec3 retColor = pow( texColor, vec3( 1.0 / ( 1.2 + ( 1.2 * vSunfade ) ) ) );';
  if (mat.fragmentShader.includes(legacyGamma)) {
    mat.fragmentShader = mat.fragmentShader.replace(
      legacyGamma,
      'vec3 skyLin = max( texColor, vec3( 0.0 ) ) * 0.38;\n' +
        'vec3 retColor = skyLin / ( vec3( 1.0 ) + skyLin * 0.28 ) + vec3( 0.015, 0.035, 0.085 );'
    );
    mat.needsUpdate = true;
  }
}

export function createOceanAndSky(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
): OceanAndSkyController {
  const sky = new Sky();
  sky.scale.setScalar(90000);
  sky.userData.excludeFromAO = true;
  patchLinearSkyShader(sky);
  scene.add(sky);

  const skyUniforms = sky.material.uniforms;
  skyUniforms.turbidity.value = 2.0;
  skyUniforms.rayleigh.value = 2.3;
  skyUniforms.mieCoefficient.value = 0.0035;
  skyUniforms.mieDirectionalG.value = 0.8;

  // Lightweight cloned Sky scene used to bake dynamic PMREM cubemap reflections
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const skyEnvScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  patchLinearSkyShader(envSky);
  envSky.material.uniforms.turbidity.value = 2.0;
  envSky.material.uniforms.rayleigh.value = 2.3;
  envSky.material.uniforms.mieCoefficient.value = 0.0035;
  envSky.material.uniforms.mieDirectionalG.value = 0.8;
  skyEnvScene.add(envSky);
  let currentEnvRT: THREE.WebGLRenderTarget | null = null;

  const hemiLight = new THREE.HemisphereLight(0x5eaef5, 0x706350, 0.82);
  scene.add(hemiLight);

  const ambientFill = new THREE.AmbientLight(0xdceeff, 0.04);
  scene.add(ambientFill);

  const maxTexSize = renderer.capabilities.maxTextureSize || 2048;
  const highShadowSize = Math.min(4096, maxTexSize);

  const sunLight = new THREE.DirectionalLight(0xfffaf0, 3.05);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(highShadowSize, highShadowSize);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 480;
  const shadowSpan = 95;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fog = new THREE.FogExp2(0xbddff2, 0.000062);
  scene.fog = fog;

  // 1x1 deep-water fallback until setDepthTextures() supplies real DEM bathymetry
  const fallbackDepthData = new Uint8Array([38]); // ~-50m
  const fallbackDepthTex = new THREE.DataTexture(fallbackDepthData, 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
  fallbackDepthTex.flipY = false;
  fallbackDepthTex.unpackAlignment = 1;
  fallbackDepthTex.needsUpdate = true;

  // Physically-inspired bathymetric Pacific Ocean shader (Beer-Lambert + 5-wave swell + Schlick Fresnel)
  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 0.8, 0.6).normalize() },
    uSunColor: { value: new THREE.Color(0xfff8ec) },
    uShallowColor: { value: new THREE.Color(0x1abcc9) },
    uDeepColor: { value: new THREE.Color(0x063f6d) },
    uZenithColor: { value: new THREE.Color(0x165db8) },
    uHorizonColor: { value: new THREE.Color(0xa4cff2) },
    uFogColor: { value: new THREE.Color(0x7eb8ea) },
    uFogDensity: { value: 0.000048 },
    uDepthNear: { value: fallbackDepthTex },
    uNearBounds: { value: new THREE.Vector4(-1000, -1000, 2000, 2000) },
    uDepthFar: { value: fallbackDepthTex },
    uFarBounds: { value: new THREE.Vector4(-10000, -10000, 20000, 20000) },
  };

  const waterGeo = new THREE.PlaneGeometry(80000, 80000, 140, 140);
  waterGeo.rotateX(-Math.PI / 2);

  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Dominant WNW Pacific swell (~290 deg -> moving ESE) + gentle cross wave
        float w1 = sin(dot(wp.xz, vec2(0.94, 0.34)) * 0.105 - uTime * 1.15) * 0.085;
        float w2 = cos(dot(wp.xz, vec2(0.35, 0.94)) * 0.165 - uTime * 0.92) * 0.055;
        float w3 = sin(dot(wp.xz, vec2(0.75, -0.66)) * 0.25 + uTime * 0.78) * 0.032;
        wp.y += w1 + w2 + w3;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform sampler2D uDepthNear;
      uniform vec4 uNearBounds;
      uniform sampler2D uDepthFar;
      uniform vec4 uFarBounds;
      varying vec3 vWorldPos;

      float decodeElev(float b) {
        return b * 68.0 - 60.0;
      }

      float sampleBathymetry(vec2 p) {
        float h = -45.0;
        vec2 farUv = (p - uFarBounds.xy) / uFarBounds.zw;
        if (farUv.x >= 0.0 && farUv.x <= 1.0 && farUv.y >= 0.0 && farUv.y <= 1.0) {
          h = decodeElev(texture2D(uDepthFar, farUv).r);
        }
        vec2 nearUv = (p - uNearBounds.xy) / uNearBounds.zw;
        if (nearUv.x >= 0.0 && nearUv.x <= 1.0 && nearUv.y >= 0.0 && nearUv.y <= 1.0) {
          float hNear = decodeElev(texture2D(uDepthNear, nearUv).r);
          float edge = min(min(nearUv.x, 1.0 - nearUv.x), min(nearUv.y, 1.0 - nearUv.y));
          float blend = smoothstep(0.0, 0.08, edge);
          h = mix(h, hNear, blend);
        }
        return h;
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      // 5 directional waves (wavelengths ~60, 25, 9, 3.5, 1.2 m) with distance anti-aliasing
      vec2 waveSlope(vec2 p, float dist) {
        vec2 g = vec2(0.0);
        // k = 2*pi / lambda
        vec2 d0 = normalize(vec2(0.94, 0.34));   // WNW swell
        float k0 = 0.105; float a0 = 0.42;
        g += d0 * (cos(dot(p, d0) * k0 - uTime * 1.02) * k0 * a0);

        vec2 d1 = normalize(vec2(0.84, 0.54));   // secondary swell
        float k1 = 0.251; float a1 = 0.26;
        g += d1 * (cos(dot(p, d1) * k1 - uTime * 1.38) * k1 * a1);

        vec2 d2 = normalize(vec2(0.45, -0.89));  // cross chop
        float k2 = 0.698; float a2 = 0.11 * (1.0 - smoothstep(220.0, 950.0, dist));
        g += d2 * (cos(dot(p, d2) * k2 - uTime * 1.95) * k2 * a2);

        vec2 d3 = normalize(vec2(-0.76, 0.65));  // wind ripples
        float k3 = 1.795; float a3 = 0.042 * (1.0 - smoothstep(85.0, 360.0, dist));
        g += d3 * (cos(dot(p, d3) * k3 - uTime * 2.65) * k3 * a3);

        vec2 d4 = normalize(vec2(0.62, -0.78));  // capillary shimmer
        float k4 = 5.236; float a4 = 0.012 * (1.0 - smoothstep(32.0, 140.0, dist));
        g += d4 * (cos(dot(p, d4) * k4 - uTime * 3.45) * k4 * a4);

        return g;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float dist = length(cameraPosition - vWorldPos);
        float elev = sampleBathymetry(p);
        float depth = max(0.0, -elev);

        // Harbor calm: attenuate waves smoothly inside shallow protected coves
        float calmFactor = mix(0.28, 1.0, smoothstep(0.0, 8.0, depth));
        vec2 grad = waveSlope(p, dist) * calmFactor;
        vec3 n = normalize(vec3(-grad.x, 1.0, -grad.y));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(viewDir, n), 0.0);

        // Schlick Fresnel (F0 = 0.02 for seawater)
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

        // Beer-Lambert depth tint: sandy shallow turquoise -> coastal teal -> deep Pacific navy
        vec3 sandTint = vec3(0.46, 0.56, 0.48) * 0.45;
        float abs1 = 1.0 - exp(-depth / 6.0);
        float abs2 = 1.0 - exp(-depth / 22.0);
        vec3 shallowMix = mix(mix(sandTint, uShallowColor, 0.72), uShallowColor, smoothstep(0.2, 2.2, depth));
        vec3 waterBody = mix(shallowMix, uDeepColor, clamp(abs1 * 0.76 + abs2 * 0.24, 0.0, 1.0));

        // Sky reflection from reflected view ray
        vec3 R = reflect(-viewDir, n);
        vec3 skyReflect = mix(uHorizonColor, uZenithColor, pow(clamp(R.y, 0.0, 1.0), 0.55));
        vec3 col = mix(waterBody, skyReflect, clamp(fresnel * 0.90, 0.0, 0.92));

        // Dual-lobe solar specular glint driven by real sunDir
        vec3 halfVec = normalize(uSunDir + viewDir);
        float ndh = max(dot(n, halfVec), 0.0);
        float specTight = pow(ndh, 380.0) * 2.4;
        float specBroad = pow(ndh, 36.0) * 0.22;
        float sunAbove = smoothstep(-0.04, 0.12, uSunDir.y);
        col += uSunColor * (specTight + specBroad) * sunAbove;

        // Animated shoreline foam band where water depth < ~0.65m
        float foamNoise = valueNoise(p * 0.35 + vec2(uTime * 0.18, -uTime * 0.14));
        float swash = sin(uTime * 1.4 + p.x * 0.08 + p.y * 0.06) * 0.12;
        float shoreBand = (1.0 - smoothstep(0.05, 0.68, depth + swash)) * smoothstep(-0.35, 0.02, elev);
        float shoreFoam = shoreBand * smoothstep(0.28, 0.72, foamNoise + shoreBand * 0.45);
        col = mix(col, vec3(0.94, 0.97, 1.0), clamp(shoreFoam * 0.85, 0.0, 0.85));

        // Open-ocean whitecaps only in deeper water (depth > 8m)
        float deepMask = smoothstep(7.0, 14.0, depth);
        float crestSignal = smoothstep(0.58, 0.92, length(grad) * 2.2) * foamNoise;
        col = mix(col, vec3(0.94, 0.98, 1.0), deepMask * crestSignal * 0.34);

        // Exponential distance fog matching scene fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Clear shallows (<2m) let seabed show through, opaque in deep water
        float depthAlpha = mix(0.52, 0.97, smoothstep(0.15, 3.2, depth));
        float alpha = clamp(max(depthAlpha, fresnel * 0.95) + shoreFoam * 0.35, 0.48, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = 0.0;
  water.name = 'PacificOcean';
  water.userData.excludeFromAO = true;
  scene.add(water);

  const sunDir = new THREE.Vector3();
  const lightDir = new THREE.Vector3();
  let currentPreset = TIME_PRESETS[1];
  const defaultDate = avalonToday();

  const bakeSkyEnvironment = () => {
    envSky.material.uniforms.sunPosition.value.copy(sunDir);
    const nextEnv = pmremGenerator.fromScene(skyEnvScene, 0.02);
    scene.environment = nextEnv.texture;
    if (currentEnvRT) {
      currentEnvRT.dispose();
    }
    currentEnvRT = nextEnv;
  };

  const setTimeOfDay = (id: TimeOfDayId, dateOverride?: AvalonDateParts): TimeOfDayResult => {
    const preset = TIME_PRESETS.find((p) => p.id === id) || TIME_PRESETS[1];
    currentPreset = preset;

    const d = dateOverride ?? defaultDate;
    const eventDate = findSolarEvent(d.y, d.m, d.d, preset.solarEvent, ORIGIN_LAT, ORIGIN_LON);
    const pos = solarPosition(eventDate, ORIGIN_LAT, ORIGIN_LON);
    const formattedTime = formatAvalonTime(eventDate);

    // True solar direction for Sky & PMREM bake (allows negative elevation at twilight)
    const sd = sunDirectionFromAngles(pos.elevationDeg, pos.azimuthDeg);
    sunDir.set(sd.x, sd.y, sd.z).normalize();

    // Directional light clamps elevation >= 4 deg so it never illuminates from underground
    const ld = sunDirectionFromAngles(Math.max(4, pos.elevationDeg), pos.azimuthDeg);
    lightDir.set(ld.x, ld.y, ld.z).normalize();

    skyUniforms.turbidity.value = preset.skyTurbidity;
    skyUniforms.rayleigh.value = preset.skyRayleigh;
    skyUniforms.mieCoefficient.value = preset.skyMieCoefficient;
    skyUniforms.mieDirectionalG.value = preset.skyMieDirectionalG;
    skyUniforms.sunPosition.value.copy(sunDir);

    envSky.material.uniforms.turbidity.value = preset.skyTurbidity;
    envSky.material.uniforms.rayleigh.value = preset.skyRayleigh;
    envSky.material.uniforms.mieCoefficient.value = preset.skyMieCoefficient;
    envSky.material.uniforms.mieDirectionalG.value = preset.skyMieDirectionalG;

    sunLight.intensity = preset.sunIntensity;
    sunLight.color.setHex(preset.sunColor);

    hemiLight.color.setHex(preset.hemiSkyColor);
    hemiLight.groundColor.setHex(preset.hemiGroundColor);
    hemiLight.intensity = preset.hemiIntensity;
    ambientFill.intensity = preset.ambientIntensity;
    scene.environmentIntensity = preset.envIntensity;

    fog.color.setHex(preset.fogColor);
    fog.density = preset.fogDensity;
    renderer.toneMappingExposure = preset.exposure;

    waterUniforms.uSunDir.value.copy(sunDir);
    waterUniforms.uSunColor.value.setHex(preset.sunColor);
    waterUniforms.uShallowColor.value.setHex(preset.waterShallow);
    waterUniforms.uDeepColor.value.setHex(preset.waterDeep);
    waterUniforms.uZenithColor.value.setHex(preset.skyZenithColor);
    waterUniforms.uHorizonColor.value.setHex(preset.skyHorizonColor);
    waterUniforms.uFogColor.value.setHex(preset.fogColor);
    waterUniforms.uFogDensity.value = preset.fogDensity;

    bakeSkyEnvironment();
    return {
      preset,
      eventDate,
      formattedTime,
      elevationDeg: pos.elevationDeg,
      azimuthDeg: pos.azimuthDeg,
    };
  };

  const setHighResShadows = (enabled: boolean) => {
    const sz = enabled ? highShadowSize : Math.min(2048, maxTexSize);
    if (sunLight.shadow.mapSize.x !== sz) {
      sunLight.shadow.mapSize.set(sz, sz);
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    }
  };

  setTimeOfDay('midday', defaultDate);

  return {
    sky,
    water,
    sunLight,
    hemiLight,
    get currentPreset() {
      return currentPreset;
    },
    setTimeOfDay,
    setDepthTextures(depth: WaterDepthTextures) {
      waterUniforms.uDepthNear.value = depth.nearTex;
      waterUniforms.uNearBounds.value.copy(depth.nearBounds);
      waterUniforms.uDepthFar.value = depth.farTex;
      waterUniforms.uFarBounds.value.copy(depth.farBounds);
    },
    setHighResShadows,
    update(elapsedTime: number, targetX: number, targetZ: number, targetY = 0) {
      waterUniforms.uTime.value = elapsedTime;
      const desiredSpan =
        targetY > 40 ? Math.min(220, 95 + (targetY - 40) * 0.7) : 95;
      if (Math.abs(desiredSpan - sunLight.shadow.camera.right) > 2) {
        sunLight.shadow.camera.left = -desiredSpan;
        sunLight.shadow.camera.right = desiredSpan;
        sunLight.shadow.camera.top = desiredSpan;
        sunLight.shadow.camera.bottom = -desiredSpan;
        sunLight.shadow.camera.far = 480 + desiredSpan * 1.2;
        sunLight.shadow.camera.updateProjectionMatrix();
      }
      const ty = Math.min(Math.max(0, targetY), 180);
      sunLight.target.position.set(targetX, ty, targetZ);
      sunLight.position.set(
        targetX + lightDir.x * 240,
        ty + Math.max(20, lightDir.y * 240),
        targetZ + lightDir.z * 240
      );
      sunLight.target.updateMatrixWorld();
    },
  };
}
