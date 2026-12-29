import { getCity, type CityId } from "@/cities";
import { haversineMeters } from "@/lib/geo";
import { publicAppOrigin } from "@/lib/app-origin";
import { compactSearchText, matchSearchScore, placesAreDuplicate } from "@/lib/place-search";

export type GeocodePlace = {
  id: string;
  name: string;
  label: string;
  lat: number;
  lng: number;
};

type CacheEntry = {
  at: number;
  results: GeocodePlace[];
};

export type GeocodeDeps = {
  fetchImpl?: typeof fetch;
  photonTimeoutMs?: number;
  nominatimTimeoutMs?: number;
  skipNominatimQueue?: boolean;
};

export const AUSTIN_SEARCH_BBOX = {
  west: -97.86,
  south: 30.18,
  east: -97.64,
  north: 30.38,
} as const;

export const PHOTON_BIAS = { lat: 30.2672, lng: -97.7431 } as const;
export const GEOCODE_CACHE_TTL_MS = 10 * 60 * 1000;
export const PHOTON_TIMEOUT_MS = 2800;
export const NOMINATIM_TIMEOUT_MS = 6000;
const MAX_QUERY = 80;
const cache = new Map<string, CacheEntry>();
let queue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

function geocodeUserAgent(): string {
  return `CurbCheck/1.0 (downtown Austin parking prototype; ${publicAppOrigin()})`;
}

type PhotonFeature = {
  geometry?: { coordinates?: unknown };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    locality?: string;
    district?: string;
    state?: string;
    country?: string;
    postcode?: string;
  };
};

type NominatimItem = {
  place_id?: number;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
};

export function normalizeGeocodeQuery(raw: string): string | null {
  const query = raw.trim().replace(/\s+/g, " ");
  if (query.length < 2 || query.length > MAX_QUERY) return null;
  return query;
}

export function geocodeCacheKey(query: string): string {
  return query.trim().replace(/\s+/g, " ").toLowerCase();
}

export function inAustinSearchBbox(lat: number, lng: number): boolean {
  return (
    lat >= AUSTIN_SEARCH_BBOX.south &&
    lat <= AUSTIN_SEARCH_BBOX.north &&
    lng >= AUSTIN_SEARCH_BBOX.west &&
    lng <= AUSTIN_SEARCH_BBOX.east
  );
}

function cityQuery(query: string, cityId: CityId): string {
  const city = getCity(cityId);
  if (cityId === "austin") {
    return /austin|texas|\btx\b/i.test(query) ? query : `${query}, ${city.queryHint}`;
  }
  return /seattle|washington|\bwa\b/i.test(query) ? query : `${query}, ${city.queryHint}`;
}

function inCitySearchBbox(lat: number, lng: number, cityId: CityId): boolean {
  const box = getCity(cityId).searchBbox;
  return lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east;
}

function shortName(displayName: string, fallback: string): string {
  const first = displayName.split(",")[0]?.trim();
  return first || fallback;
}

function photonLabel(properties: NonNullable<PhotonFeature["properties"]>, fallback: string): string {
  const name = properties.name?.trim() || fallback;
  const street = [properties.housenumber, properties.street].filter(Boolean).join(" ").trim();
  const city = properties.city?.trim() || properties.locality?.trim() || properties.district?.trim();
  return [name, street, city, properties.state?.trim(), properties.postcode?.trim()].filter(Boolean).join(", ");
}

function rankPlaces(places: GeocodePlace[], query: string, cityId: CityId = "austin"): GeocodePlace[] {
  const city = getCity(cityId);
  const cityBoost = cityId === "seattle" ? /seattle/i : /austin/i;
  return [...places].sort((a, b) => {
    const scoreA =
      matchSearchScore(query, [a.name, a.label]) +
      (cityBoost.test(a.label) ? 12 : 0) -
      haversineMeters(a.lat, a.lng, city.photonBias.lat, city.photonBias.lng) / 350;
    const scoreB =
      matchSearchScore(query, [b.name, b.label]) +
      (cityBoost.test(b.label) ? 12 : 0) -
      haversineMeters(b.lat, b.lng, city.photonBias.lat, city.photonBias.lng) / 350;
    return scoreB - scoreA;
  });
}

export function dedupePlaces(places: GeocodePlace[]): GeocodePlace[] {
  const kept: GeocodePlace[] = [];
  for (const place of places) {
    if (kept.some((existing) => existing.id === place.id || placesAreDuplicate(existing, place))) continue;
    kept.push(place);
  }
  return kept;
}

export function parsePhotonResults(payload: unknown, query: string, cityId: CityId = "austin"): GeocodePlace[] {
  const features = Array.isArray((payload as { features?: unknown })?.features)
    ? ((payload as { features: PhotonFeature[] }).features ?? [])
    : [];

  const places = features
    .map((feature, index) => {
      const coords = feature.geometry?.coordinates;
      const lng = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const lat = Array.isArray(coords) ? Number(coords[1]) : NaN;
      const properties = feature.properties ?? {};
      const name = properties.name?.trim() || query;
      const osmId = properties.osm_id != null ? String(properties.osm_id) : `${lat},${lng},${index}`;
      const state = properties.state ?? "";
      return {
        id: `photon-${properties.osm_type ?? "x"}-${osmId}`,
        name,
        label: photonLabel(properties, query),
        lat,
        lng,
        state,
      };
    })
    .filter(
      (place) =>
        Number.isFinite(place.lat) &&
        Number.isFinite(place.lng) &&
        inCitySearchBbox(place.lat, place.lng, cityId) &&
        (!place.state ||
          (cityId === "seattle" ? /washington|\bwa\b/i.test(place.state) : /texas|\btx\b/i.test(place.state))) &&
        compactSearchText(place.name).length > 0,
    )
    .map((place) => ({
      id: place.id,
      name: place.name,
      label: place.label,
      lat: place.lat,
      lng: place.lng,
    }));

  return dedupePlaces(rankPlaces(places, query, cityId)).slice(0, 8);
}

export function parseNominatimResults(payload: unknown, query: string, cityId: CityId = "austin"): GeocodePlace[] {
  const rows = Array.isArray(payload) ? (payload as NominatimItem[]) : [];
  const places = rows
    .map((item) => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      const label = item.display_name?.trim() || item.name?.trim() || query;
      return {
        id: String(item.place_id ?? `${lat},${lng}`),
        name: item.name?.trim() || shortName(label, query),
        label,
        lat,
        lng,
      };
    })
    .filter(
      (place) =>
        Number.isFinite(place.lat) &&
        Number.isFinite(place.lng) &&
        haversineMeters(place.lat, place.lng, getCity(cityId).center.lat, getCity(cityId).center.lng) <=
          (cityId === "austin" ? 60000 : getCity(cityId).radiusM),
    );

  return dedupePlaces(rankPlaces(places, query, cityId)).slice(0, 6);
}

async function waitForSlot() {
  const run = queue.then(async () => {
    const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
  });
  queue = run.catch(() => undefined);
  await run;
}

async function fetchJson(url: string, timeoutMs: number, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": geocodeUserAgent(),
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`geocode failed: ${response.status}`);
  return response.json();
}

async function searchPhoton(query: string, deps: GeocodeDeps, cityId: CityId): Promise<GeocodePlace[]> {
  const city = getCity(cityId);
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", cityQuery(query, cityId));
  url.searchParams.set("lat", String(city.photonBias.lat));
  url.searchParams.set("lon", String(city.photonBias.lng));
  url.searchParams.set("limit", "8");
  url.searchParams.set(
    "bbox",
    `${city.searchBbox.west},${city.searchBbox.south},${city.searchBbox.east},${city.searchBbox.north}`,
  );
  const payload = await fetchJson(url.toString(), deps.photonTimeoutMs ?? PHOTON_TIMEOUT_MS, deps.fetchImpl ?? fetch);
  return parsePhotonResults(payload, query, cityId);
}

async function searchNominatim(query: string, deps: GeocodeDeps, cityId: CityId): Promise<GeocodePlace[]> {
  const city = getCity(cityId);
  if (!deps.skipNominatimQueue) await waitForSlot();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", cityQuery(query, cityId));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("limit", "6");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("viewbox", city.nominatimViewbox);
  url.searchParams.set("bounded", "0");
  const payload = await fetchJson(
    url.toString(),
    deps.nominatimTimeoutMs ?? NOMINATIM_TIMEOUT_MS,
    deps.fetchImpl ?? fetch,
  );
  return parseNominatimResults(payload, query, cityId);
}

export function clearGeocodeCache() {
  cache.clear();
}

export async function geocodeCity(
  rawQuery: string,
  cityId: CityId = "austin",
  deps: GeocodeDeps = {},
): Promise<GeocodePlace[]> {
  const query = normalizeGeocodeQuery(rawQuery);
  if (!query) return [];

  const key = `${cityId}:${geocodeCacheKey(query)}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < GEOCODE_CACHE_TTL_MS) return cached.results;

  let photonResults: GeocodePlace[] = [];
  let photonFailed = false;
  try {
    photonResults = await searchPhoton(query, deps, cityId);
  } catch {
    photonFailed = true;
  }

  if (!photonFailed && photonResults.length) {
    cache.set(key, { at: Date.now(), results: photonResults });
    return photonResults;
  }

  const nominatimResults = await searchNominatim(query, deps, cityId);
  cache.set(key, { at: Date.now(), results: nominatimResults });
  return nominatimResults;
}

export async function geocodeAustin(rawQuery: string, deps: GeocodeDeps = {}): Promise<GeocodePlace[]> {
  return geocodeCity(rawQuery, "austin", deps);
}
