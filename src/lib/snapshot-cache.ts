import { CAMERA_IDS } from "@/data/cameras";
import { SEATTLE_CAMERA_BY_ID, SEATTLE_CAMERA_IDS } from "@/data/seattle-cameras";

const TTL_MS = 4.5 * 60 * 1000;
const MIN_REFRESH_MS = 45 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 2_500_000;
const UPSTREAM_ORIGIN = "https://cctv.austinmobility.io";

export type SnapshotResult = {
  bytes: Buffer;
  contentType: string;
  fetchedAt: number;
  cache: "HIT" | "MISS" | "STALE";
};

type CacheEntry = {
  bytes: Buffer;
  contentType: string;
  fetchedAt: number;
};

type CacheStore = {
  entries: Map<string, CacheEntry>;
  inflight: Map<string, Promise<CacheEntry>>;
};

const globalStore = globalThis as typeof globalThis & {
  __austinSnapshotCache?: CacheStore;
};

function store(): CacheStore {
  if (!globalStore.__austinSnapshotCache) {
    globalStore.__austinSnapshotCache = {
      entries: new Map(),
      inflight: new Map(),
    };
  }
  return globalStore.__austinSnapshotCache;
}

export function parseCameraId(raw: string): string | null {
  if (/^\d{1,6}$/.test(raw) && CAMERA_IDS.has(raw)) return raw;
  if (/^sea-CMR-(?:\d{4}|T\d{2})$/.test(raw) && SEATTLE_CAMERA_IDS.has(raw)) return raw;
  return null;
}

export function snapshotUpstreamUrl(cameraId: string): string | null {
  if (CAMERA_IDS.has(cameraId)) return `${UPSTREAM_ORIGIN}/image/${cameraId}.jpg`;
  const seattle = SEATTLE_CAMERA_BY_ID[cameraId];
  if (!seattle) return null;
  return `https://www.seattle.gov/trafficcams/images/${seattle.imageFile}`;
}

function isJpeg(bytes: Buffer): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

async function fetchUpstream(cameraId: string): Promise<CacheEntry> {
  const url = snapshotUpstreamUrl(cameraId);
  if (!url) throw new Error(`Camera ${cameraId} is not in the allowlist`);
  const seattle = SEATTLE_CAMERA_IDS.has(cameraId);
  const response = await fetch(url, {
    method: "GET",
    redirect: seattle ? "follow" : "error",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: "image/jpeg,image/*;q=0.8",
      "User-Agent": "CurbCheck/1.0 (cached snapshot proxy)",
    },
  });

  if (!response.ok) {
    throw new Error(`Camera ${cameraId} returned ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? "image/jpeg";
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
    throw new Error(`Camera ${cameraId} returned an unusable snapshot`);
  }
  if (seattle && !isJpeg(buffer)) {
    throw new Error(`Camera ${cameraId} did not return a JPEG snapshot`);
  }
  if (!isJpeg(buffer) && !contentType.includes("image")) {
    throw new Error(`Camera ${cameraId} did not return an image`);
  }

  return {
    bytes: buffer,
    contentType: contentType.includes("image") ? contentType : "image/jpeg",
    fetchedAt: Date.now(),
  };
}

export async function getCameraSnapshot(
  cameraId: string,
  options?: { refresh?: boolean },
): Promise<SnapshotResult> {
  const cache = store();
  const now = Date.now();
  const existing = cache.entries.get(cameraId);
  const age = existing ? now - existing.fetchedAt : Number.POSITIVE_INFINITY;
  const wantsRefresh = Boolean(options?.refresh) && age >= MIN_REFRESH_MS;

  if (existing && age < TTL_MS && !wantsRefresh) {
    return { ...existing, cache: "HIT" };
  }

  const pending = cache.inflight.get(cameraId);
  if (pending) {
    try {
      const entry = await pending;
      return { ...entry, cache: existing ? "HIT" : "MISS" };
    } catch (error) {
      if (existing) return { ...existing, cache: "STALE" };
      throw error;
    }
  }

  const request = fetchUpstream(cameraId)
    .then((entry) => {
      cache.entries.set(cameraId, entry);
      return entry;
    })
    .finally(() => {
      cache.inflight.delete(cameraId);
    });

  cache.inflight.set(cameraId, request);

  try {
    const entry = await request;
    return { ...entry, cache: "MISS" };
  } catch (error) {
    if (existing) return { ...existing, cache: "STALE" };
    throw error;
  }
}

export function snapshotTtlMs(): number {
  return TTL_MS;
}
