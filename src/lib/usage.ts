import { CORE_USABLE_CAMERA_IDS } from "@/data/audit";
import { CAMERA_BY_ID } from "@/data/cameras";
import { chicagoClock } from "@/lib/chicago-time";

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
  cameraOpens: number;
  checkInCount: number;
  parkedCount: number;
  feedbackCount: number;
  feedbackMatched: number;
  feedbackTighter: number;
  feedbackWrong: number;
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
  };
  today: DailyUsageStats;
  last7Days: UsageWindowStats;
  last30Days: UsageWindowStats;
  daily: DailyUsageStats[];
  topSearches: Array<{ query: string; count: number }>;
  cameras: CameraUsageStats[];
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

export function rollupUsageStats(input: {
  events: UsageEventRow[];
  history: HistoryCountRow[];
  today: string;
  generatedAt?: string;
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

  const cameras = CORE_USABLE_CAMERA_IDS.map((cameraId) => {
    const history = historyTotals(historyByCamera.get(cameraId) ?? []);
    return {
      cameraId,
      name: CAMERA_BY_ID[cameraId]?.name ?? cameraId,
      cameraOpens: opensByCamera.get(cameraId) ?? 0,
      checkInCount: history.checkIns,
      parkedCount: history.parked,
      feedbackCount: history.feedback,
      feedbackMatched: history.feedbackMatched,
      feedbackTighter: history.feedbackTighter,
      feedbackWrong: history.feedbackWrong,
    };
  });

  const totals = historyTotals(input.history);
  return {
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    timezone: USAGE_TIMEZONE,
    totals: {
      ...windowStats(input.events, null),
      ...totals,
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
  };
}
