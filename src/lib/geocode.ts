import { DOWNTOWN_CENTER, haversineMeters } from "@/lib/geo";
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

const USER_AGENT = "CurbCheck/1.0 (downtown Austin parking prototype; https://curb-check.apps.grok.bot)";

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

function austinQuery(query: string): string {
  return /austin|texas|\btx\b/i.test(query) ? query : `${query}, Austin, TX`;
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

function rankPlaces(places: GeocodePlace[], query: string): GeocodePlace[] {
  return [...places].sort((a, b) => {
    const scoreA =
      matchSearchScore(query, [a.name, a.label]) +
      (/austin/i.test(a.label) ? 12 : 0) -
      haversineMeters(a.lat, a.lng, PHOTON_BIAS.lat, PHOTON_BIAS.lng) / 350;
    const scoreB =
      matchSearchScore(query, [b.name, b.label]) +
      (/austin/i.test(b.label) ? 12 : 0) -
      haversineMeters(b.lat, b.lng, PHOTON_BIAS.lat, PHOTON_BIAS.lng) / 350;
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

export function parsePhotonResults(payload: unknown, query: string): GeocodePlace[] {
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
        inAustinSearchBbox(place.lat, place.lng) &&
        (!place.state || /texas|\btx\b/i.test(place.state)) &&
        compactSearchText(place.name).length > 0,
    )
    .map((place) => ({
      id: place.id,
      name: place.name,
      label: place.label,
      lat: place.lat,
      lng: place.lng,
    }));

  return dedupePlaces(rankPlaces(places, query)).slice(0, 8);
}

export function parseNominatimResults(payload: unknown, query: string): GeocodePlace[] {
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
        haversineMeters(place.lat, place.lng, DOWNTOWN_CENTER.lat, DOWNTOWN_CENTER.lng) <= 60000,
    );

  return dedupePlaces(rankPlaces(places, query)).slice(0, 6);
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
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`geocode failed: ${response.status}`);
  return response.json();
}

async function searchPhoton(query: string, deps: GeocodeDeps): Promise<GeocodePlace[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", austinQuery(query));
  url.searchParams.set("lat", String(PHOTON_BIAS.lat));
  url.searchParams.set("lon", String(PHOTON_BIAS.lng));
  url.searchParams.set("limit", "8");
  url.searchParams.set(
    "bbox",
    `${AUSTIN_SEARCH_BBOX.west},${AUSTIN_SEARCH_BBOX.south},${AUSTIN_SEARCH_BBOX.east},${AUSTIN_SEARCH_BBOX.north}`,
  );
  const payload = await fetchJson(url.toString(), deps.photonTimeoutMs ?? PHOTON_TIMEOUT_MS, deps.fetchImpl ?? fetch);
  return parsePhotonResults(payload, query);
}

async function searchNominatim(query: string, deps: GeocodeDeps): Promise<GeocodePlace[]> {
  if (!deps.skipNominatimQueue) await waitForSlot();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", austinQuery(query));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("limit", "6");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("viewbox", "-97.95,30.52,-97.55,30.12");
  url.searchParams.set("bounded", "0");
  const payload = await fetchJson(
    url.toString(),
    deps.nominatimTimeoutMs ?? NOMINATIM_TIMEOUT_MS,
    deps.fetchImpl ?? fetch,
  );
  return parseNominatimResults(payload, query);
}

export function clearGeocodeCache() {
  cache.clear();
}

export async function geocodeAustin(rawQuery: string, deps: GeocodeDeps = {}): Promise<GeocodePlace[]> {
  const query = normalizeGeocodeQuery(rawQuery);
  if (!query) return [];

  const key = geocodeCacheKey(query);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < GEOCODE_CACHE_TTL_MS) return cached.results;

  let photonResults: GeocodePlace[] = [];
  let photonFailed = false;
  try {
    photonResults = await searchPhoton(query, deps);
  } catch {
    photonFailed = true;
  }

  if (!photonFailed && photonResults.length) {
    cache.set(key, { at: Date.now(), results: photonResults });
    return photonResults;
  }

  const nominatimResults = await searchNominatim(query, deps);
  cache.set(key, { at: Date.now(), results: nominatimResults });
  return nominatimResults;
}
