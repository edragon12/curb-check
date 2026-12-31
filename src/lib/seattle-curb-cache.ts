import type { CurbPayload, CurbSpace, CurbZone } from "@/lib/curb";
import { SEATTLE_PAYMENT_NOTE } from "@/lib/seattle-pay";
import {
  SEATTLE_PAID_AREAS,
  curbSpacesToZones,
  latestOccupancyByElement,
  occupancyToSpace,
  occupancyToZone,
  type SeattleCurbSpaceRecord,
  type SeattleOccupancy,
  type SeattleOccupancyRow,
} from "@/lib/seattle-occupancy";
import { occupancySourceSnapshot } from "@/lib/occupancy-freshness";

const TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 45000;
const OCCUPANCY_URL = "https://cos-data.seattle.gov/resource/jzyn-cn4n.json";
const CURB_SPACES_URL =
  "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/ArcGIS/rest/services/Paid_Area_Curb_Spaces/FeatureServer/0/query";
const USER_AGENT = "CurbCheck/1.0 (cached Seattle curb overlay)";

type CacheEntry = {
  payload: CurbPayload;
  fetchedAt: number;
};

type CacheStore = {
  entry: CacheEntry | null;
  inflight: Promise<CacheEntry> | null;
};

const globalStore = globalThis as typeof globalThis & {
  __seattleCurbCache?: CacheStore;
};

function store(): CacheStore {
  if (!globalStore.__seattleCurbCache) {
    globalStore.__seattleCurbCache = { entry: null, inflight: null };
  }
  return globalStore.__seattleCurbCache;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    method: "GET",
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
  });
  if (!response.ok) throw new Error(`Seattle data ${response.status}`);
  return response.json();
}

async function latestAreaTimestamps(): Promise<Map<string, string>> {
  const areas = SEATTLE_PAID_AREAS.map((area) => `'${area.replace(/'/g, "''")}'`).join(",");
  const url = new URL(OCCUPANCY_URL);
  url.searchParams.set("$select", "paidparkingarea,max(occupancydatetime)");
  url.searchParams.set("$where", `paidparkingarea in (${areas})`);
  url.searchParams.set("$group", "paidparkingarea");
  const rows = (await fetchJson(url.toString())) as Array<{
    paidparkingarea?: string;
    max_occupancydatetime?: string;
  }>;
  const stamps = new Map<string, string>();
  for (const row of rows) {
    if (row.paidparkingarea && row.max_occupancydatetime) {
      stamps.set(row.paidparkingarea, row.max_occupancydatetime);
    }
  }
  return stamps;
}

async function fetchAreaOccupancy(area: string, stamp: string): Promise<SeattleOccupancyRow[]> {
  const url = new URL(OCCUPANCY_URL);
  url.searchParams.set(
    "$select",
    "occupancydatetime,paidoccupancy,blockfacename,sideofstreet,sourceelementkey,parkingtimelimitcategory,parkingspacecount,paidparkingarea,paidparkingsubarea,parkingcategory,location",
  );
  url.searchParams.set(
    "$where",
    `paidparkingarea='${area.replace(/'/g, "''")}' AND occupancydatetime='${stamp.replace(/'/g, "''")}'`,
  );
  url.searchParams.set("$limit", "5000");
  const rows = (await fetchJson(url.toString())) as SeattleOccupancyRow[];
  return Array.isArray(rows) ? rows : [];
}

type ArcGisFeature = {
  attributes?: Record<string, unknown>;
  geometry?: { paths?: number[][][] };
};

async function fetchCurbSpaces(): Promise<SeattleCurbSpaceRecord[]> {
  const areas = SEATTLE_PAID_AREAS.map((area) => `'${area.replace(/'/g, "''")}'`).join(",");
  const where = `PAIDAREA IN (${areas}) AND CATEGORY='PAID' AND CURRENT_STATUS='INSVC'`;
  const records: SeattleCurbSpaceRecord[] = [];
  for (let offset = 0; offset < 12000; offset += 2000) {
    const url = new URL(CURB_SPACES_URL);
    url.searchParams.set("where", where);
    url.searchParams.set("outFields", "ELMNTKEY,PAIDAREA,SIDE,TIME_LIMIT,SPACETYPEDESC,CATEGORY");
    url.searchParams.set("returnGeometry", "true");
    url.searchParams.set("outSR", "4326");
    url.searchParams.set("resultOffset", String(offset));
    url.searchParams.set("resultRecordCount", "2000");
    url.searchParams.set("f", "json");
    const payload = (await fetchJson(url.toString())) as { features?: ArcGisFeature[]; exceededTransferLimit?: boolean };
    const features = payload.features ?? [];
    for (const feature of features) {
      const attrs = feature.attributes ?? {};
      const path = (feature.geometry?.paths?.[0] ?? [])
        .map((pair) => [Number(pair[0]), Number(pair[1])] as [number, number])
        .filter((pair) => Number.isFinite(pair[0]) && Number.isFinite(pair[1]));
      const elementKey = attrs.ELMNTKEY == null ? "" : String(attrs.ELMNTKEY);
      if (!elementKey || path.length < 2) continue;
      records.push({
        elementKey,
        paidArea: String(attrs.PAIDAREA ?? ""),
        side: String(attrs.SIDE ?? "").trim(),
        timeLimit: String(attrs.TIME_LIMIT ?? ""),
        spaceType: String(attrs.SPACETYPEDESC ?? "Paid Parking"),
        category: String(attrs.CATEGORY ?? "PAID"),
        path,
      });
    }
    if (features.length < 2000 && !payload.exceededTransferLimit) break;
  }
  return records;
}

function occupancyOnly(occupancy: SeattleOccupancy[]): { zones: CurbZone[]; spaces: CurbSpace[] } {
  const zones: CurbZone[] = [];
  const spaces: CurbSpace[] = [];
  for (const row of occupancy) {
    const zone = occupancyToZone(row);
    if (!zone.coordinates.length) continue;
    zones.push(zone);
    const space = occupancyToSpace(row);
    if (space) spaces.push(space);
  }
  return { zones, spaces };
}

async function loadLive(): Promise<CacheEntry> {
  const stamps = await latestAreaTimestamps();
  const occupancyRows = (
    await Promise.all(
      SEATTLE_PAID_AREAS.map((area) => {
        const stamp = stamps.get(area);
        return stamp ? fetchAreaOccupancy(area, stamp) : Promise.resolve([]);
      }),
    )
  ).flat();
  const occupancy = latestOccupancyByElement(occupancyRows);
  if (!occupancy.length) throw new Error("SDOT paid occupancy returned no core block faces");

  let zones: CurbZone[] = [];
  let spaces: CurbSpace[] = [];
  try {
    const curbSpaces = await fetchCurbSpaces();
    if (curbSpaces.length) {
      const built = curbSpacesToZones(curbSpaces, new Map(occupancy.map((row) => [row.elementKey, row])));
      zones = built.zones;
      spaces = built.points;
    }
  } catch {
    // Occupancy points still render if the curb-space geometry layer is delayed.
  }
  if (!zones.length) {
    const fallback = occupancyOnly(occupancy);
    zones = fallback.zones;
    spaces = fallback.spaces;
  }

  const newest = occupancy.reduce((latest, row) => (row.observedAt > latest ? row.observedAt : latest), occupancy[0].observedAt);
  const fetchedAt = Date.now();
  return {
    fetchedAt,
    payload: {
      source: "live",
      fetchedAt: new Date(fetchedAt).toISOString(),
      cacheAgeSec: 0,
      zones,
      spaces,
      message: `SDOT paid occupancy is a published snapshot, newest block stamp ${newest} PT. It is not a real-time curb count. Seattle curb views are not street-verified.`,
      paymentNote: SEATTLE_PAYMENT_NOTE,
      health: occupancySourceSnapshot(zones, {
        fetchedAt: new Date(fetchedAt).toISOString(),
        source: "live",
        now: fetchedAt,
      }),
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
    message: `${message} Seattle paid-occupancy overlay is unavailable right now.`,
    paymentNote: SEATTLE_PAYMENT_NOTE,
  };
}

export async function getSeattleCurbData(): Promise<CurbPayload> {
  const cache = store();
  const now = Date.now();
  if (cache.entry && now - cache.entry.fetchedAt < TTL_MS) {
    return {
      ...cache.entry.payload,
      paymentNote: SEATTLE_PAYMENT_NOTE,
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
      paymentNote: SEATTLE_PAYMENT_NOTE,
      cacheAgeSec: Math.round((Date.now() - entry.fetchedAt) / 1000),
    };
  } catch (error) {
    if (cache.entry) {
      return {
        ...cache.entry.payload,
        source: "stale",
        paymentNote: SEATTLE_PAYMENT_NOTE,
        cacheAgeSec: Math.round((Date.now() - cache.entry.fetchedAt) / 1000),
        message: "SDOT paid-occupancy data is delayed. Showing the last cached snapshot.",
      };
    }
    const reason = error instanceof Error ? error.message : "Seattle curb data unavailable";
    return fallbackPayload(reason);
  }
}
