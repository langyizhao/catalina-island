import { latLonToWorld, worldToLatLon } from '../geo/projection.ts';
import type { WorldQuery } from './WorldQuery.ts';

export type PlaceCategory =
  | 'landmark'
  | 'hotel'
  | 'dining'
  | 'marina'
  | 'nature'
  | 'shop'
  | 'civic';

export interface CatalinaPlace {
  id: string;
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  icon: string;
  x: number;
  y: number;
  labelY: number;
  z: number;
  lat: number;
  lon: number;
  priority: number;
}

interface InternalPlace extends CatalinaPlace {
  normKey: string;
  hasBuildingFootprint: boolean;
}

const CATEGORY_META: Record<PlaceCategory, { icon: string; label: string; basePriority: number }> = {
  landmark: { icon: '🏛️', label: 'Landmark', basePriority: 4.4 },
  marina: { icon: '⚓', label: 'Harbor & Pier', basePriority: 4.2 },
  hotel: { icon: '🏨', label: 'Hotel', basePriority: 3.4 },
  nature: { icon: '🌿', label: 'Nature & Beach', basePriority: 3.0 },
  dining: { icon: '🍽️', label: 'Dining', basePriority: 2.8 },
  civic: { icon: '🏢', label: 'Civic', basePriority: 2.2 },
  shop: { icon: '🛍️', label: 'Shop', basePriority: 2.0 },
};

const HERO_LANDMARKS: {
  id: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lon: number;
  heroOffsetY?: number;
}[] = [
  { id: 'hero-pebbly-125', name: '125 Pebbly Beach Rd', category: 'landmark', lat: 33.34374, lon: -118.32258, heroOffsetY: 9 },
  { id: 'hero-casino', name: 'Catalina Casino', category: 'landmark', lat: 33.348948, lon: -118.325917, heroOffsetY: 45 },
  { id: 'hero-green-pier', name: 'Green Pleasure Pier', category: 'marina', lat: 33.34365, lon: -118.32502, heroOffsetY: 8 },
  { id: 'hero-cabrillo-mole', name: 'Cabrillo Mole', category: 'marina', lat: 33.344554, lon: -118.321745, heroOffsetY: 8 },
  { id: 'hero-chimes', name: 'Chimes Tower', category: 'landmark', lat: 33.347614, lon: -118.328363, heroOffsetY: 16 },
  { id: 'hero-wrigley', name: 'Wrigley Memorial', category: 'landmark', lat: 33.323586, lon: -118.342088, heroOffsetY: 41 },
  { id: 'hero-heliport', name: 'Pebbly Beach Heliport', category: 'marina', lat: 33.336687, lon: -118.311451, heroOffsetY: 9 },
  { id: 'hero-mt-ada', name: 'Mt. Ada', category: 'landmark', lat: 33.3396, lon: -118.3252, heroOffsetY: 12 },
  { id: 'hero-descanso', name: 'Descanso Beach', category: 'nature', lat: 33.3502, lon: -118.3282, heroOffsetY: 8 },
  { id: 'hero-airport', name: 'Airport in the Sky', category: 'landmark', lat: 33.4045, lon: -118.4158, heroOffsetY: 14 },
  { id: 'hero-two-harbors', name: 'Two Harbors', category: 'landmark', lat: 33.4418, lon: -118.4978, heroOffsetY: 12 },
];

const FEATURED_ORDER = [
  'Hotel Mac Rae',
  'Catalina Casino',
  'Green Pleasure Pier',
  'Chimes Tower',
  'Wrigley Memorial',
  'Cabrillo Mole',
  'Descanso Beach',
  'Mt. Ada',
  'Airport in the Sky',
  'Two Harbors',
  'Pebbly Beach Heliport',
  '125 Pebbly Beach Rd',
];

const JUNK_UTILITY_RE = /^(propane|pump|water tank|restrooms?|toilets|parking|storage|shed|garage)$/i;
const TC_CODE_RE = /^TC[-\s]?[A-Z0-9]+$/i;
const NUMERIC_ONLY_RE = /^\d+$/;

export function isJunkPlaceName(name: string, rawCategory = ''): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (rawCategory.toLowerCase() === 'camp_pitch') return true;
  if (NUMERIC_ONLY_RE.test(trimmed)) return true;
  if (TC_CODE_RE.test(trimmed)) return true;
  if (JUNK_UTILITY_RE.test(trimmed)) return true;
  return false;
}

export function normalizePlaceKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bpavillion\b/g, 'pavillon')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function classifyPlace(
  name: string,
  hints: { type?: string; tourism?: string; amenity?: string; shop?: string; category?: string }
): { category: PlaceCategory; priority: number } {
  const lower = name.toLowerCase();
  const tags = [hints.category, hints.tourism, hints.amenity, hints.type, hints.shop]
    .filter(Boolean)
    .map((s) => s!.toLowerCase());
  const hasTag = (re: RegExp) => tags.some((t) => re.test(t));

  // Landmarks / museums / major attractions
  if (
    hasTag(/^(museum|attraction|monument|memorial|artwork|viewpoint|gallery)$/) ||
    /\b(casino|chimes tower|memorial|museum|theatre|theater|airport|mt\.?\s*ada)\b/.test(lower)
  ) {
    return { category: 'landmark', priority: 4.4 };
  }

  // Harbor, piers, marinas, heliports
  if (
    hasTag(/^(pier|marina|ferry_terminal|helipad|heliport|dock|harbour|harbor)$/) ||
    /\b(pier|mole|marina|yacht club|heliport|fuel dock|boat house|boat)\b/.test(lower) &&
      !/hotel/.test(lower)
  ) {
    return { category: 'marina', priority: 4.2 };
  }

  // Hotels & lodging
  if (
    hasTag(/^(hotel|motel|guest_house|hostel|resort|apartment)$/) ||
    /\b(hotel|inn|lodge|motel|villa|suites?|casa|manor)\b/.test(lower)
  ) {
    return { category: 'hotel', priority: 3.4 };
  }

  // Nature, beaches, parks, campgrounds
  if (
    hasTag(/^(beach|park|nature_reserve|camp_site|garden|peak|cove)$/) ||
    /\b(beach|cove|canyon|botanic|nature center|conservancy|campground|gulch|park|garden)\b/.test(lower)
  ) {
    return { category: 'nature', priority: 3.0 };
  }

  // Dining & nightlife
  if (
    hasTag(/^(restaurant|cafe|bar|pub|fast_food|ice_cream|biergarten|bakery)$/) ||
    /\b(restaurant|cafe|coffee|bar|pub|grill|cantina|bistro|kitchen|pizza|sushi|burger|taco|steakhouse|bakery|creamery|scoop|buffalo nickel|beach club)\b/.test(lower)
  ) {
    return { category: 'dining', priority: 2.8 };
  }

  // Retail shops
  if (
    (hints.shop && hints.shop.trim() !== '') ||
    hasTag(/^(supermarket|convenience|clothes|gift|souvenir|hardware|bicycle|sports|boutique|books|shop)$/) ||
    /\b(market|grocery|shop|store|gallery|boutique|gift|rentals?|outfitters?|express)\b/.test(lower)
  ) {
    return { category: 'shop', priority: 2.0 };
  }

  // Civic / default
  return { category: 'civic', priority: 2.2 };
}

function keysMatchForDedup(
  aKey: string,
  bKey: string,
  distMeters: number
): boolean {
  if (aKey === bKey && distMeters <= 120) return true;
  if (distMeters <= 45) {
    if (`${aKey} restaurant` === bKey || `${bKey} restaurant` === aKey) {
      return true;
    }
  }
  return false;
}

function mergeCategory(target: InternalPlace, cat: PlaceCategory, priority: number): void {
  const meta = CATEGORY_META[cat];
  const shouldUpgrade =
    priority > target.priority ||
    (priority === target.priority && target.category === 'civic' && cat !== 'civic') ||
    (target.category === 'civic' && cat !== 'civic');
  if (shouldUpgrade) {
    target.category = cat;
    target.categoryLabel = meta.label;
    target.icon = meta.icon;
  }
  if (priority > target.priority) {
    target.priority = priority;
  }
}

export function buildPlaceCatalog(world: WorldQuery): CatalinaPlace[] {
  const entries: InternalPlace[] = [];

  const findMatch = (normKey: string, x: number, z: number, maxDist = 120): InternalPlace | null => {
    let best: InternalPlace | null = null;
    let bestDist = Infinity;
    for (const e of entries) {
      const d = Math.hypot(e.x - x, e.z - z);
      if (d > maxDist) continue;
      const matched =
        (e.normKey === normKey && d <= maxDist) ||
        keysMatchForDedup(e.normKey, normKey, d);
      if (matched && d < bestDist) {
        best = e;
        bestDist = d;
      }
    }
    return best;
  };

  // 1. Named OSM buildings (preferred anchor: accurate footprint centroid & rooftop height)
  for (const b of world.buildings) {
    const cleanName = b.name.trim();
    if (isJunkPlaceName(cleanName, b.type)) continue;
    const normKey = normalizePlaceKey(cleanName);
    if (!normKey) continue;

    const x = b.centroidX;
    const z = b.centroidZ;
    const { category, priority } = classifyPlace(cleanName, {
      type: b.type,
      tourism: b.tourism,
      amenity: b.amenity,
      shop: b.shop,
    });

    const existing = findMatch(normKey, x, z, 120);
    if (existing) {
      mergeCategory(existing, category, priority);
      if (cleanName.length > existing.name.length && cleanName.toLowerCase().includes('restaurant')) {
        existing.name = cleanName;
      }
      continue;
    }

    const ll = worldToLatLon(x, z);
    const y = world.getGroundHeight(x, z);
    const roofH = Math.max(4.5, b.height || (b.levels ? b.levels * 3.2 : 6));
    const meta = CATEGORY_META[category];
    entries.push({
      id: `bldg-${b.id}`,
      name: cleanName,
      category,
      categoryLabel: meta.label,
      icon: meta.icon,
      x,
      y,
      labelY: y + roofH + 2.4,
      z,
      lat: ll.lat,
      lon: ll.lon,
      priority,
      normKey,
      hasBuildingFootprint: true,
    });
  }

  // 2. Named OSM POIs (merge metadata into matching buildings or add standalone)
  for (const poi of world.pois) {
    const cleanName = poi.name.trim();
    if (isJunkPlaceName(cleanName, poi.category)) continue;
    const normKey = normalizePlaceKey(cleanName);
    if (!normKey) continue;

    const { category, priority } = classifyPlace(cleanName, { category: poi.category });
    const existing = findMatch(normKey, poi.x, poi.z, 120);
    if (existing) {
      mergeCategory(existing, category, priority);
      if (
        cleanName.length > existing.name.length &&
        keysMatchForDedup(existing.normKey, normKey, Math.hypot(existing.x - poi.x, existing.z - poi.z))
      ) {
        existing.name = cleanName;
        existing.normKey = normKey;
      }
      continue;
    }

    const y = Math.max(0, world.getGroundHeight(poi.x, poi.z));
    const meta = CATEGORY_META[category];
    entries.push({
      id: `poi-${poi.id}`,
      name: cleanName,
      category,
      categoryLabel: meta.label,
      icon: meta.icon,
      x: poi.x,
      y,
      labelY: y + 4.8,
      z: poi.z,
      lat: poi.lat,
      lon: poi.lon,
      priority,
      normKey,
      hasBuildingFootprint: false,
    });
  }

  // 3. Named piers (excluding breakwaters) and helipads
  for (const pier of world.piers) {
    if (pier.kind === 'breakwater') continue;
    const cleanName = pier.name.trim();
    if (isJunkPlaceName(cleanName, 'pier')) continue;
    const normKey = normalizePlaceKey(cleanName);
    if (!normKey || pier.points.length === 0) continue;

    let sx = 0;
    let sz = 0;
    for (const p of pier.points) {
      sx += p.x;
      sz += p.z;
    }
    const x = sx / pier.points.length;
    const z = sz / pier.points.length;
    const existing = findMatch(normKey, x, z, 140);
    if (existing) {
      mergeCategory(existing, 'marina', 4.2);
      continue;
    }

    const ll = worldToLatLon(x, z);
    const y = Math.max(2.55, pier.deckY);
    const meta = CATEGORY_META.marina;
    entries.push({
      id: `pier-${pier.id}`,
      name: cleanName,
      category: 'marina',
      categoryLabel: meta.label,
      icon: meta.icon,
      x,
      y,
      labelY: y + 5.0,
      z,
      lat: ll.lat,
      lon: ll.lon,
      priority: 4.2,
      normKey,
      hasBuildingFootprint: false,
    });
  }

  for (const h of world.helipads) {
    const cleanName = h.name.trim();
    if (isJunkPlaceName(cleanName, 'helipad')) continue;
    const normKey = normalizePlaceKey(cleanName);
    if (!normKey) continue;

    const existing = findMatch(normKey, h.x, h.z, 140);
    if (existing) {
      mergeCategory(existing, 'marina', 4.2);
      continue;
    }

    const y = Math.max(0, world.getGroundHeight(h.x, h.z));
    const meta = CATEGORY_META.marina;
    entries.push({
      id: `heli-${h.id}`,
      name: cleanName,
      category: 'marina',
      categoryLabel: meta.label,
      icon: meta.icon,
      x: h.x,
      y,
      labelY: Math.max(2.55, y) + 5.0,
      z: h.z,
      lat: h.lat,
      lon: h.lon,
      priority: 4.2,
      normKey,
      hasBuildingFootprint: false,
    });
  }

  // 4. Core hero landmarks (priority 5.0 + calibrated heights)
  for (const hero of HERO_LANDMARKS) {
    const pos = latLonToWorld(hero.lat, hero.lon);
    const normKey = normalizePlaceKey(hero.name);
    const meta = CATEGORY_META[hero.category];
    const groundY = Math.max(0, world.getGroundHeight(pos.x, pos.z));
    const heroLabelY = groundY + (hero.heroOffsetY ?? 10);

    const existing = findMatch(normKey, pos.x, pos.z, 150);
    if (existing) {
      existing.name = hero.name;
      existing.normKey = normKey;
      existing.category = hero.category;
      existing.categoryLabel = meta.label;
      existing.icon = meta.icon;
      existing.priority = 5.0;
      existing.labelY = Math.max(existing.labelY, heroLabelY);
      continue;
    }

    entries.push({
      id: hero.id,
      name: hero.name,
      category: hero.category,
      categoryLabel: meta.label,
      icon: meta.icon,
      x: pos.x,
      y: groundY,
      labelY: heroLabelY,
      z: pos.z,
      lat: hero.lat,
      lon: hero.lon,
      priority: 5.0,
      normKey,
      hasBuildingFootprint: false,
    });
  }

  // Strip internal fields & sort deterministically
  const catalog: CatalinaPlace[] = entries.map(
    ({ normKey: _n, hasBuildingFootprint: _b, ...place }) => place
  );
  catalog.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.name.localeCompare(b.name);
  });
  return catalog;
}

export function searchPlaces(
  places: CatalinaPlace[],
  query: string,
  limit = 10
): CatalinaPlace[] {
  const trimmed = query.trim();
  if (!trimmed) {
    const featured: CatalinaPlace[] = [];
    const seen = new Set<string>();
    for (const targetName of FEATURED_ORDER) {
      const targetKey = normalizePlaceKey(targetName);
      const hit = places.find((p) => normalizePlaceKey(p.name) === targetKey);
      if (hit && !seen.has(hit.id)) {
        seen.add(hit.id);
        featured.push(hit);
      }
      if (featured.length >= limit) break;
    }
    if (featured.length < limit) {
      for (const p of places) {
        if (!seen.has(p.id)) {
          seen.add(p.id);
          featured.push(p);
          if (featured.length >= limit) break;
        }
      }
    }
    return featured;
  }

  const qNorm = normalizePlaceKey(trimmed);
  const tokens = qNorm.split(' ').filter(Boolean);
  if (tokens.length === 0) return [];

  const scored: { place: CatalinaPlace; score: number }[] = [];
  for (const place of places) {
    const pNorm = normalizePlaceKey(place.name);
    const words = pNorm.split(' ');
    const catNorm = place.categoryLabel.toLowerCase();

    let score = 0;
    if (pNorm === qNorm) {
      score = 1000;
    } else if (pNorm.startsWith(qNorm)) {
      score = 500;
    } else if (words.some((w) => w.startsWith(qNorm))) {
      score = 320;
    } else if (tokens.every((t) => pNorm.includes(t) || catNorm.includes(t))) {
      const allInName = tokens.every((t) => pNorm.includes(t));
      score = allInName ? 180 : 100;
    } else {
      continue;
    }

    score += place.priority * 12;
    scored.push({ place, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.place.name.localeCompare(b.place.name);
  });

  return scored.slice(0, limit).map((s) => s.place);
}
