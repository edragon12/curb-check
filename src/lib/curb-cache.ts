import { FALLBACK_ZONE_TYPES } from "@/data/fallback-zones";
import {
  parseSpace,
  parseZone,
  type CurbPayload,
  type CurbSpace,
  type CurbZone,
} from "@/lib/curb";
import { CURB_BBOX } from "@/lib/geo";

const TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20000;
const PAGE_SIZE = 5000;
const ZONES_URL = "https://data.austintexas.gov/resource/2342-grqa.json";
const SPACES_URL = "https://data.austintexas.gov/resource/4px2-4fv9.json";

type CacheEntry = {
  payload: CurbPayload;
  fetchedAt: number;
};

type CacheStore = {
  entry: CacheEntry | null;
  inflight: Promise<CacheEntry> | null;
};

const globalStore = globalThis as typeof globalThis & {
  __austinCurbCache?: CacheStore;
};

function store(): CacheStore {
  if (!globalStore.__austinCurbCache) {
    globalStore.__austinCurbCache = { entry: null, inflight: null };
  }
  return globalStore.__austinCurbCache;
}

function bboxWhere(): string {
  return `within_box(_geometry,${CURB_BBOX.north},${CURB_BBOX.west},${CURB_BBOX.south},${CURB_BBOX.east})`;
}

async function fetchSocrata(base: string, select: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; offset < 20000; offset += PAGE_SIZE) {
    const url = new URL(base);
    url.searchParams.set("$limit", String(PAGE_SIZE));
    url.searchParams.set("$offset", String(offset));
    url.searchParams.set("$where", bboxWhere());
    url.searchParams.set("$select", select);

    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        "User-Agent": "AustinCurbPrototype/1.0 (cached curb overlay)",
      },
    });
    if (!response.ok) {
      throw new Error(`Socrata ${base} returned ${response.status}`);
    }
    const page = (await response.json()) as Record<string, unknown>[];
    if (!Array.isArray(page)) {
      throw new Error("Socrata returned a non-array payload");
    }
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

async function loadLive(): Promise<CacheEntry> {
  const [zoneRows, spaceRows] = await Promise.all([
    fetchSocrata(
      ZONES_URL,
      "parking_zone_id,objectid,block_name,parking_type,hours_of_operation,parking_spaces,time_limit,all_restriction_types,zone_description,mobile_pay_id,_geometry",
    ),
    fetchSocrata(SPACES_URL, "parking_space_id,objectid,parking_space_type,_geometry"),
  ]);

  const zones = zoneRows.map(parseZone).filter((zone): zone is CurbZone => zone !== null);
  const spaces = spaceRows.map(parseSpace).filter((space): space is CurbSpace => space !== null);
  if (!zones.length && !spaces.length) {
    throw new Error("Socrata returned no curb features");
  }

  const fetchedAt = Date.now();
  return {
    fetchedAt,
    payload: {
      source: "live",
      fetchedAt: new Date(fetchedAt).toISOString(),
      cacheAgeSec: 0,
      zones,
      spaces,
    },
  };
}

function fallbackPayload(message: string): CurbPayload {
  return {
    source: "fallback",
    fetchedAt: new Date().toISOString(),
    cacheAgeSec: 0,
    zones: [],
    spaces: [],
    message: `${message} Showing PoC curb-zone types near each camera instead of the live map overlay.`,
  };
}

export async function getCurbData(): Promise<CurbPayload> {
  const cache = store();
  const now = Date.now();
  if (cache.entry && now - cache.entry.fetchedAt < TTL_MS) {
    return {
      ...cache.entry.payload,
      cacheAgeSec: Math.round((now - cache.entry.fetchedAt) / 1000),
    };
  }

  if (!cache.inflight) {
    cache.inflight = loadLive()
      .catch(() => loadLive())
      .then((entry) => {
        cache.entry = entry;
        return entry;
      })
      .finally(() => {
        cache.inflight = null;
      });
  }

  try {
    const entry = await cache.inflight;
    return {
      ...entry.payload,
      cacheAgeSec: Math.round((Date.now() - entry.fetchedAt) / 1000),
    };
  } catch (error) {
    if (cache.entry) {
      return {
        ...cache.entry.payload,
        source: "stale",
        cacheAgeSec: Math.round((Date.now() - cache.entry.fetchedAt) / 1000),
        message: "Live curb data is delayed. Showing the last cached curb overlay.",
      };
    }
    const reason = error instanceof Error ? error.message : "Curb data unavailable";
    return fallbackPayload(reason);
  }
}

export function fallbackZoneTypes() {
  return FALLBACK_ZONE_TYPES;
}
