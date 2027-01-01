import type { CityId } from "@/cities/types";
import { CAMERA_BY_ID, CAMERA_IDS, CAMERAS } from "@/data/cameras";
import { SEATTLE_CAMERA_BY_ID, SEATTLE_CAMERAS } from "@/data/seattle-cameras";
import { chicagoClock } from "@/lib/chicago-time";
import type { CameraViewCountRow, WrittenFeedbackItem } from "@/lib/product-feedback";
import { storedVisitSource, TOP_SOURCE_LIMIT } from "@/lib/usage-source";

export const USAGE_TIMEZONE = "America/Chicago";
export const SEARCH_QUERY_MAX = 80;
export const VISITOR_ID_MAX = 64;

export const USAGE_EVENT_TYPES = ["page_view", "search", "camera_open"] as const;
export type UsageEventType = (typeof USAGE_EVENT_TYPES)[number];

export type UsageEventRow = {
  eventType: UsageEventType;
  visitorId: string;
  query: string;
  cameraId: string | null;
  localDate: string;
  city?: string | null;
  source?: string | null;
};

export type HistoryCountRow = {
  cameraId: string | null;
  kind: string;
  status: string;
  count: number;
};

export type UsageWindowStats = {
  pageViews: number;
  uniqueVisitors: number;
  searches: number;
  cameraOpens: number;
};

export type DailyUsageStats = UsageWindowStats & {
  date: string;
};

export type CameraUsageStats = {
  cameraId: string;
  name: string;
  city: CityId;
  cameraOpens: number;
  checkInCount: number;
  parkedCount: number;
  feedbackCount: number;
  feedbackMatched: number;
  feedbackTighter: number;
  feedbackWrong: number;
  viewUp: number;
  viewDown: number;
};

export type CityUsageStats = {
  cameraCount: number;
  activeCameras: number;
  totals: UsageWindowStats & {
    checkIns: number;
    parked: number;
    feedback: number;
    feedbackMatched: number;
    feedbackTighter: number;
    feedbackWrong: number;
    writtenFeedback: number;
    cameraViewUp: number;
    cameraViewDown: number;
  };
  today: DailyUsageStats;
  last7Days: UsageWindowStats;
  last30Days: UsageWindowStats;
};

export type UsageStats = {
  generatedAt: string;
  timezone: typeof USAGE_TIMEZONE;
  totals: UsageWindowStats & {
    checkIns: number;
    parked: number;
    feedback: number;
    feedbackMatched: number;
    feedbackTighter: number;
    feedbackWrong: number;
    writtenFeedback: number;
    cameraViewUp: number;
    cameraViewDown: number;
  };
  today: DailyUsageStats;
  last7Days: UsageWindowStats;
  last30Days: UsageWindowStats;
  daily: DailyUsageStats[];
  topSearches: Array<{ query: string; count: number }>;
  cameras: CameraUsageStats[];
  byCity: Record<CityId, CityUsageStats>;
  writtenFeedback: WrittenFeedbackItem[];
  writtenFeedbackCount: number;
  topSources: Array<{ source: string; count: number }>;
  topSourcesToday: Array<{ source: string; count: number }>;
  topSourcesLast7Days: Array<{ source: string; count: number }>;
  ownerExcluded: UsageStats["totals"];
};

const BOT_UA =
  /bot|spider|crawler|crawl|slurp|headless|phantom|puppeteer|playwright|selenium|preview|facebookexternalhit|bytespider/i;

export function isUsageEventType(value: unknown): value is UsageEventType {
  return typeof value === "string" && (USAGE_EVENT_TYPES as readonly string[]).includes(value);
}

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  const value = userAgent?.trim() ?? "";
  if (!value) return true;
  return BOT_UA.test(value);
}

export function sanitizeVisitorId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(trimmed)) return null;
  return trimmed.slice(0, VISITOR_ID_MAX);
}

export function sanitizeSearchQuery(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_QUERY_MAX);
}

export function shiftChicagoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return chicagoClock(new Date(Date.UTC(year, month - 1, day + days, 18, 0, 0))).isoDate;
}

export function usageCityFromCameraId(cameraId: string | null | undefined): CityId | null {
  const id = cameraId?.trim() ?? "";
  if (!id) return null;
  if (id.startsWith("sea-") || SEATTLE_CAMERA_BY_ID[id]) return "seattle";
  if (CAMERA_IDS.has(id)) return "austin";
  return null;
}

export function resolveUsageCity(input: {
  city?: unknown;
  cameraId?: string | null;
  referer?: string | null;
}): CityId {
  const fromCamera = usageCityFromCameraId(input.cameraId);
  if (fromCamera) return fromCamera;
  if (input.city === "austin" || input.city === "seattle") return input.city;
  const referer = input.referer?.trim() ?? "";
  if (referer) {
    try {
      if (new URL(referer).searchParams.get("city") === "seattle") return "seattle";
    } catch {
      // Ignore a malformed Referer and use the Austin default.
    }
  }
  return "austin";
}

function eventCity(event: UsageEventRow): CityId | null {
  if (event.city === "austin" || event.city === "seattle") return event.city;
  return usageCityFromCameraId(event.cameraId);
}

function cameraActivity(camera: CameraUsageStats): number {
  return camera.cameraOpens + camera.checkInCount + camera.parkedCount + camera.feedbackCount;
}

export function chicagoDateRange(today: string, days: number): string[] {
  const dates: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dates.push(shiftChicagoDate(today, -offset));
  }
  return dates;
}

function emptyWindow(): UsageWindowStats {
  return { pageViews: 0, uniqueVisitors: 0, searches: 0, cameraOpens: 0 };
}

function windowStats(events: UsageEventRow[], dates: Set<string> | null): UsageWindowStats {
  const visitors = new Set<string>();
  const stats = emptyWindow();
  for (const event of events) {
    if (dates && !dates.has(event.localDate)) continue;
    visitors.add(event.visitorId);
    if (event.eventType === "page_view") stats.pageViews += 1;
    if (event.eventType === "search") stats.searches += 1;
    if (event.eventType === "camera_open") stats.cameraOpens += 1;
  }
  stats.uniqueVisitors = visitors.size;
  return stats;
}

function historyTotals(rows: HistoryCountRow[]) {
  const totals = {
    checkIns: 0,
    parked: 0,
    feedback: 0,
    feedbackMatched: 0,
    feedbackTighter: 0,
    feedbackWrong: 0,
  };
  for (const row of rows) {
    const count = Number(row.count) || 0;
    if (row.kind === "report") totals.checkIns += count;
    if (row.kind === "parked") totals.parked += count;
    if (row.kind === "feedback") {
      totals.feedback += count;
      if (row.status === "accurate") totals.feedbackMatched += count;
      if (row.status === "tighter") totals.feedbackTighter += count;
      if (row.status === "wrong") totals.feedbackWrong += count;
    }
  }
  return totals;
}

function viewTotals(rows: CameraViewCountRow[]) {
  const totals = { cameraViewUp: 0, cameraViewDown: 0 };
  for (const row of rows) {
    if (row.vote === "up") totals.cameraViewUp += row.count;
    if (row.vote === "down") totals.cameraViewDown += row.count;
  }
  return totals;
}

export function rollupUsageStats(input: {
  events: UsageEventRow[];
  history: HistoryCountRow[];
  today: string;
  generatedAt?: string;
  writtenFeedback?: WrittenFeedbackItem[];
  writtenFeedbackCount?: number;
  writtenByCity?: Partial<Record<CityId, number>>;
  viewVotes?: CameraViewCountRow[];
}): UsageStats {
  const today = input.today;
  const last7 = new Set(chicagoDateRange(today, 7));
  const last30 = new Set(chicagoDateRange(today, 30));
  const last14 = chicagoDateRange(today, 14);
  const daily = last14.map((date) => ({
    date,
    ...windowStats(input.events, new Set([date])),
  }));

  const searchCounts = new Map<string, number>();
  for (const event of input.events) {
    if (event.eventType !== "search" || !event.query || !last30.has(event.localDate)) continue;
    searchCounts.set(event.query, (searchCounts.get(event.query) ?? 0) + 1);
  }
  const topSearches = [...searchCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([query, count]) => ({ query, count }));
  const topSources = topVisitSources(input.events, null);
  const topSourcesToday = topVisitSources(input.events, new Set([today]));
  const topSourcesLast7Days = topVisitSources(input.events, last7);

  const opensByCamera = new Map<string, number>();
  for (const event of input.events) {
    if (event.eventType !== "camera_open" || !event.cameraId) continue;
    opensByCamera.set(event.cameraId, (opensByCamera.get(event.cameraId) ?? 0) + 1);
  }

  const historyByCamera = new Map<string, HistoryCountRow[]>();
  for (const row of input.history) {
    if (!row.cameraId) continue;
    const list = historyByCamera.get(row.cameraId) ?? [];
    list.push(row);
    historyByCamera.set(row.cameraId, list);
  }

  const viewVotes = input.viewVotes ?? [];
  const viewsByCamera = new Map<string, { up: number; down: number }>();
  for (const row of viewVotes) {
    const current = viewsByCamera.get(row.cameraId) ?? { up: 0, down: 0 };
    if (row.vote === "up") current.up += row.count;
    if (row.vote === "down") current.down += row.count;
    viewsByCamera.set(row.cameraId, current);
  }

  const catalog = new Map<string, { name: string; city: CityId }>();
  for (const camera of CAMERAS) catalog.set(camera.id, { name: camera.name, city: "austin" });
  for (const camera of SEATTLE_CAMERAS) catalog.set(camera.id, { name: camera.name, city: "seattle" });
  for (const cameraId of [...opensByCamera.keys(), ...historyByCamera.keys(), ...viewsByCamera.keys()]) {
    if (catalog.has(cameraId)) continue;
    const city = usageCityFromCameraId(cameraId);
    if (!city) continue;
    catalog.set(cameraId, {
      name: CAMERA_BY_ID[cameraId]?.name ?? SEATTLE_CAMERA_BY_ID[cameraId]?.name ?? cameraId,
      city,
    });
  }

  const cameras = [...catalog.entries()]
    .map(([cameraId, meta]) => {
      const history = historyTotals(historyByCamera.get(cameraId) ?? []);
      const views = viewsByCamera.get(cameraId) ?? { up: 0, down: 0 };
      return {
        cameraId,
        name: meta.name,
        city: meta.city,
        cameraOpens: opensByCamera.get(cameraId) ?? 0,
        checkInCount: history.checkIns,
        parkedCount: history.parked,
        feedbackCount: history.feedback,
        feedbackMatched: history.feedbackMatched,
        feedbackTighter: history.feedbackTighter,
        feedbackWrong: history.feedbackWrong,
        viewUp: views.up,
        viewDown: views.down,
      };
    })
    .sort((a, b) => {
      if (a.city !== b.city) return a.city === "austin" ? -1 : 1;
      const activity = cameraActivity(b) + b.viewUp + b.viewDown - (cameraActivity(a) + a.viewUp + a.viewDown);
      if (activity) return activity;
      return a.cameraId.localeCompare(b.cameraId, undefined, { numeric: true });
    });

  const totals = historyTotals(input.history);
  const views = viewTotals(viewVotes);
  const writtenFeedback = input.writtenFeedback ?? [];
  const writtenFeedbackCount = input.writtenFeedbackCount ?? writtenFeedback.length;
  const writtenByCity = {
    austin: input.writtenByCity?.austin ?? writtenFeedback.filter((item) => item.city === "austin").length,
    seattle: input.writtenByCity?.seattle ?? writtenFeedback.filter((item) => item.city === "seattle").length,
  };
  const byCity = {
    austin: cityStats("austin", input.events, input.history, cameras, today, last7, last30, viewVotes, writtenByCity.austin),
    seattle: cityStats("seattle", input.events, input.history, cameras, today, last7, last30, viewVotes, writtenByCity.seattle),
  };
  return {
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    timezone: USAGE_TIMEZONE,
    totals: {
      ...windowStats(input.events, null),
      ...totals,
      writtenFeedback: writtenFeedbackCount,
      ...views,
    },
    today: {
      date: today,
      ...windowStats(input.events, new Set([today])),
    },
    last7Days: windowStats(input.events, last7),
    last30Days: windowStats(input.events, last30),
    daily,
    topSearches,
    cameras,
    byCity,
    writtenFeedback,
    writtenFeedbackCount,
    topSources,
    topSourcesToday,
    topSourcesLast7Days,
    ownerExcluded: {
      pageViews: 0,
      uniqueVisitors: 0,
      searches: 0,
      cameraOpens: 0,
      checkIns: 0,
      parked: 0,
      feedback: 0,
      feedbackMatched: 0,
      feedbackTighter: 0,
      feedbackWrong: 0,
      writtenFeedback: 0,
      cameraViewUp: 0,
      cameraViewDown: 0,
    },
  };
}

function topVisitSources(
  events: UsageEventRow[],
  dates: Set<string> | null,
): Array<{ source: string; count: number }> {
  const counts = new Map<string, number>();
  for (const event of events) {
    if (event.eventType !== "page_view") continue;
    if (dates && !dates.has(event.localDate)) continue;
    const source = storedVisitSource(event.source);
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = ranked.slice(0, TOP_SOURCE_LIMIT).map(([source, count]) => ({ source, count }));
  const rest = ranked.slice(TOP_SOURCE_LIMIT).reduce((sum, [, count]) => sum + count, 0);
  if (rest > 0) top.push({ source: "other", count: rest });
  return top;
}

function cityStats(
  city: CityId,
  events: UsageEventRow[],
  history: HistoryCountRow[],
  cameras: CameraUsageStats[],
  today: string,
  last7: Set<string>,
  last30: Set<string>,
  viewVotes: CameraViewCountRow[],
  writtenFeedback: number,
): CityUsageStats {
  const cityEvents = events.filter((event) => eventCity(event) === city);
  const cityHistory = history.filter((row) => usageCityFromCameraId(row.cameraId) === city);
  const cityCameras = cameras.filter((camera) => camera.city === city);
  const cityViews = viewVotes.filter((row) => usageCityFromCameraId(row.cameraId) === city);
  return {
    cameraCount: cityCameras.length,
    activeCameras: cityCameras.filter((camera) => cameraActivity(camera) > 0).length,
    totals: {
      ...windowStats(cityEvents, null),
      ...historyTotals(cityHistory),
      writtenFeedback,
      ...viewTotals(cityViews),
    },
    today: {
      date: today,
      ...windowStats(cityEvents, new Set([today])),
    },
    last7Days: windowStats(cityEvents, last7),
    last30Days: windowStats(cityEvents, last30),
  };
}
