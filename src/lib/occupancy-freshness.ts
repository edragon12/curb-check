import { formatAge } from "@/lib/chicago-time";
import { formatSeattleStamp, seattleLocalToDate } from "@/lib/seattle-occupancy";

/**
 * SDOT Paid Parking (Last 48 Hours), dataset jzyn-cn4n:
 * - Portal refresh frequency: Daily.
 * - Observations are paid-transaction snapshots, not live vacancy or physical occupancy.
 * - On 31 Dec 2026 the newest core-area stamps were the previous evening
 *   (about 16 hours old at the Round 2 review). That is expected for a daily feed
 *   whose last paid-hour stamp is the prior evening, not a live curb count.
 *
 * Thresholds:
 * - recent: observation age <= 2 hours. Only then may the ratio be treated as a
 *   same-session published snapshot. It is still not current vacancy.
 * - stale: older than 2 hours. Primary state is "No recent occupancy observation".
 *   The historical ratio, timestamp, and age stay secondary and use neutral styling.
 * - source degraded: newest published observation older than 36 hours, covering a
 *   missed daily refresh plus overnight lag.
 */
export const OCCUPANCY_RECENT_MS = 2 * 60 * 60 * 1000;
export const OCCUPANCY_SOURCE_STALE_MS = 36 * 60 * 60 * 1000;

export type OccupancyFreshness = {
  status: "recent" | "stale" | "missing";
  primary: string;
  secondary: string | null;
  ageLabel: string | null;
  stampLabel: string | null;
  ageMs: number | null;
};

export function occupancyAgeMs(observedAt: string | null | undefined, now = Date.now()): number | null {
  if (!observedAt) return null;
  const date = seattleLocalToDate(observedAt);
  if (!date) return null;
  const age = now - date.getTime();
  return Number.isFinite(age) ? age : null;
}

export function occupancyFreshness(
  options: {
    observedAt?: string | null;
    ratioLabel?: string | null;
    now?: number;
  },
): OccupancyFreshness {
  const now = options.now ?? Date.now();
  const ageMs = occupancyAgeMs(options.observedAt, now);
  if (!options.observedAt || ageMs == null) {
    return {
      status: "missing",
      primary: "No recent occupancy observation",
      secondary: options.ratioLabel && !/unavailable|not in the latest/i.test(options.ratioLabel)
        ? `${options.ratioLabel}. Observation timestamp unavailable. Paid occupancy is not a live curb count.`
        : "SDOT paid occupancy is missing for this block. Paid occupancy is not a live curb count.",
      ageLabel: null,
      stampLabel: null,
      ageMs: null,
    };
  }

  const stampLabel = `${formatSeattleStamp(options.observedAt)} PT`;
  const ageLabel = formatAge(ageMs);
  const historical = [
    options.ratioLabel ?? "SDOT paid occupancy unavailable",
    `observed ${stampLabel}`,
    ageLabel,
    "historical paid occupancy, not current vacancy",
  ].join(" · ");

  if (ageMs > OCCUPANCY_RECENT_MS) {
    return {
      status: "stale",
      primary: "No recent occupancy observation",
      secondary: historical,
      ageLabel,
      stampLabel,
      ageMs,
    };
  }

  return {
    status: "recent",
    primary: options.ratioLabel ?? "SDOT paid occupancy snapshot",
    secondary: `Published SDOT snapshot as of ${stampLabel} (${ageLabel}). Not a live curb count or open-space count.`,
    ageLabel,
    stampLabel,
    ageMs,
  };
}

export function occupancySourceHealth(
  newestObservedAt: string | null | undefined,
  now = Date.now(),
): { degraded: boolean; message: string | null } {
  const ageMs = occupancyAgeMs(newestObservedAt, now);
  if (ageMs == null) {
    return {
      degraded: true,
      message: "SDOT paid-occupancy source health is unknown. No published observation timestamp is available.",
    };
  }
  if (ageMs > OCCUPANCY_SOURCE_STALE_MS) {
    return {
      degraded: true,
      message: `SDOT paid-occupancy feed looks delayed. Newest published observation is ${formatAge(ageMs)} old. Daily refresh is expected; this is not a live curb count.`,
    };
  }
  return { degraded: false, message: null };
}

export function occupancySourceSnapshot(
  zones: Array<{ observedAt?: string | null }>,
  options: { fetchedAt?: string | null; source?: string | null; now?: number } = {},
): {
  fetchedAt: string | null;
  newestObservedAt: string | null;
  source: string | null;
  recordCount: number;
  staleCount: number;
  staleProportion: number;
} {
  const now = options.now ?? Date.now();
  const stamps = zones.map((zone) => zone.observedAt ?? null);
  const newest = newestObservedAt(stamps);
  let staleCount = 0;
  for (const stamp of stamps) {
    const age = occupancyAgeMs(stamp, now);
    if (age == null || age > OCCUPANCY_RECENT_MS) staleCount += 1;
  }
  const recordCount = zones.length;
  return {
    fetchedAt: options.fetchedAt ?? null,
    newestObservedAt: newest,
    source: options.source ?? null,
    recordCount,
    staleCount,
    staleProportion: recordCount ? staleCount / recordCount : 1,
  };
}

export function newestObservedAt(values: Array<string | null | undefined>): string | null {
  let newest: string | null = null;
  for (const value of values) {
    if (!value) continue;
    if (!newest || value > newest) newest = value;
  }
  return newest;
}
