import type { CurbPayload, CurbSpace, CurbZone } from "@/lib/curb";
import { SEATTLE_PAYMENT_NOTE } from "@/lib/seattle-pay";
import {
  SEATTLE_PAID_AREAS,
  curbSpacesToZones,
  latestOccupancyByElement,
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
    url.searchParams.set("outFields", "ELMNTKEY,BLOCKID,PAIDAREA,SIDE,TIME_LIMIT,SPACETYPEDESC,CATEGORY");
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
        blockId: String(attrs.BLOCKID ?? "").trim(),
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

async function loadOccupancy(): Promise<SeattleOccupancy[]> {
  const stamps = await latestAreaTimestamps();
  const occupancyRows = (
    await Promise.all(
      SEATTLE_PAID_AREAS.map((area) => {
        const stamp = stamps.get(area);
        return stamp ? fetchAreaOccupancy(area, stamp) : Promise.resolve([]);
      }),
    )
  ).flat();
  return latestOccupancyByElement(occupancyRows);
}

async function loadLive(): Promise<CacheEntry> {
  const [geometryResult, occupancyResult] = await Promise.allSettled([fetchCurbSpaces(), loadOccupancy()]);
  const curbSpaces = geometryResult.status === "fulfilled" ? geometryResult.value : [];
  const occupancy = occupancyResult.status === "fulfilled" ? occupancyResult.value : [];
  const occupancyError =
    occupancyResult.status === "rejected"
      ? occupancyResult.reason instanceof Error
        ? occupancyResult.reason.message
        : "occupancy request failed"
      : occupancy.length
        ? null
        : "occupancy feed returned no core block faces";
  if (!curbSpaces.length && !occupancy.length) {
    const geometryError = geometryResult.status === "rejected" ? geometryResult.reason : null;
    const occupancyError = occupancyResult.status === "rejected" ? occupancyResult.reason : null;
    const reason = geometryError instanceof Error
      ? geometryError.message
      : occupancyError instanceof Error
        ? occupancyError.message
        : "Seattle curb data unavailable";
    throw new Error(reason);
  }

  let zones: CurbZone[] = [];
  let spaces: CurbSpace[] = [];
  let partial = false;
  if (curbSpaces.length) {
    const built = curbSpacesToZones(curbSpaces, new Map(occupancy.map((row) => [row.elementKey, row])));
    zones = built.zones.filter((zone) => zone.coordinates.some((line) => line.length >= 2));
    spaces = built.points;
    partial = occupancyResult.status === "rejected" || occupancy.length === 0;
  } else {
    // Occupancy points are not curb-face geometry. Keep them out of ranked curb matches.
    partial = true;
  }

  const newest = occupancy.reduce<string | null>(
    (latest, row) => (!latest || row.observedAt > latest ? row.observedAt : latest),
    null,
  );
  const fetchedAt = Date.now();
  const fetchedIso = new Date(fetchedAt).toISOString();
  return {
    fetchedAt,
    payload: {
      source: "live",
      fetchedAt: fetchedIso,
      cacheAgeSec: 0,
      zones,
      spaces,
      partial,
      lastIngestAt: fetchedIso,
      newestObservedAt: newest,
      message: newest
        ? `SDOT paid occupancy is a published snapshot, newest block stamp ${newest} PT. It is not a real-time curb count. Seattle curb views are not street-verified.`
        : `Seattle curb geometry loaded. Paid occupancy is unavailable (${occupancyError ?? "unknown"}), so occupancy is unknown.`,
      paymentNote: SEATTLE_PAYMENT_NOTE,
      health: occupancySourceSnapshot(zones, {
        fetchedAt: fetchedIso,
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
    message: `${message} Seattle curb geometry is unavailable right now.`,
    paymentNote: SEATTLE_PAYMENT_NOTE,
    partial: true,
    lastIngestAt: null,
    newestObservedAt: null,
  };
}

export async function getSeattleCurbData(): Promise<CurbPayload> {
  const cache = store();
  const now = Date.now();
  const ttl = cache.entry?.payload.partial ? 30 * 1000 : TTL_MS;
  if (cache.entry && now - cache.entry.fetchedAt < ttl) {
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
        message: "Seattle curb data is delayed. Showing the last cached geometry. Occupancy stays tied to its original observation time.",
        lastIngestAt: cache.entry.payload.lastIngestAt ?? cache.entry.payload.fetchedAt,
      };
    }
    const reason = error instanceof Error ? error.message : "Seattle curb data unavailable";
    return fallbackPayload(reason);
  }
}
