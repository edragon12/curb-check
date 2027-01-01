import { createHash } from "node:crypto";
import { chicagoClock } from "@/lib/chicago-time";
import { sql } from "@/lib/db";
import { ensureOwnerColumns } from "@/lib/owner-schema";
import { loadCameraViewCounts, loadWrittenFeedbackStats } from "@/lib/product-feedback-store";
import {
  rollupUsageStats,
  type HistoryCountRow,
  type UsageEventRow,
  type UsageEventType,
  type UsageStats,
} from "@/lib/usage";

const VISITOR_SALT = "curb-check-visitor";

type EventDbRow = {
  event_type: string;
  visitor_id: string;
  query: string;
  camera_id: string | null;
  local_date: string;
  city: string | null;
  source: string | null;
  owner: boolean | null;
};

type HistoryDbRow = {
  camera_id: string | null;
  kind: string;
  status: string;
  count: string | number;
};

export function hashVisitorId(visitorId: string): string {
  return createHash("sha256").update(`${VISITOR_SALT}:${visitorId}`).digest("hex").slice(0, 32);
}

export async function recordUsageEvent(input: {
  eventType: UsageEventType;
  visitorId: string;
  query: string;
  cameraId: string | null;
  city: string | null;
  source: string | null;
  isTest: boolean;
  owner: boolean;
}): Promise<void> {
  await ensureOwnerColumns();
  const clock = chicagoClock();
  await sql(
    `insert into usage_events
      (id, event_type, visitor_id, query, camera_id, city, source, local_date, created_at, is_test, owner)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9, $10)`,
    [
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      input.eventType,
      hashVisitorId(input.visitorId),
      input.query,
      input.cameraId,
      input.city,
      input.source,
      clock.isoDate,
      input.isTest,
      input.owner,
    ],
  );
}

function publicWrittenFeedback(
  items: UsageStats["writtenFeedback"],
  includeContact: boolean,
): UsageStats["writtenFeedback"] {
  return items.map((item) => {
    const published = {
      id: item.id,
      createdAt: item.createdAt,
      city: item.city,
      cameraId: item.cameraId,
      cameraName: item.cameraName,
      category: item.category,
      message: item.message,
      hasContact: item.hasContact || Boolean(item.contact),
    };
    if (!includeContact) return published;
    return { ...published, contact: item.contact ?? null };
  });
}

export async function loadUsageStats(options?: { includeContact?: boolean }): Promise<UsageStats> {
  await ensureOwnerColumns();
  const [eventRows, historyRows, written, viewVotes] = await Promise.all([
    sql<EventDbRow>(
      `select event_type, visitor_id, query, camera_id, local_date, city, source, owner
       from usage_events
       where is_test = false`,
    ),
    sql<HistoryDbRow & { owner: boolean | null }>(
      `select camera_id, kind, status, owner, count(*)::int as count
       from parking_history
       where is_test = false
       group by camera_id, kind, status, owner`,
    ),
    loadWrittenFeedbackStats(),
    loadCameraViewCounts(),
  ]);

  const toEvent = (row: EventDbRow): UsageEventRow | null => {
    if (row.event_type !== "page_view" && row.event_type !== "search" && row.event_type !== "camera_open") {
      return null;
    }
    return {
      eventType: row.event_type,
      visitorId: row.visitor_id,
      query: row.query ?? "",
      cameraId: row.camera_id,
      localDate: row.local_date,
      city: row.city,
      source: row.source,
    };
  };

  const publicEvents: UsageEventRow[] = [];
  const ownerEvents: UsageEventRow[] = [];
  for (const row of eventRows) {
    const event = toEvent(row);
    if (!event) continue;
    if (row.owner === true) ownerEvents.push(event);
    else publicEvents.push(event);
  }
  const toHistory = (row: HistoryDbRow & { owner?: boolean | null }): HistoryCountRow => ({
    cameraId: row.camera_id,
    kind: row.kind,
    status: row.status,
    count: Number(row.count) || 0,
  });
  const publicHistory = historyRows.filter((row) => row.owner !== true).map(toHistory);
  const ownerHistory = historyRows.filter((row) => row.owner === true).map(toHistory);

  const today = chicagoClock().isoDate;
  const stats = rollupUsageStats({
    events: publicEvents,
    history: publicHistory,
    today,
    writtenFeedback: written.writtenFeedback,
    writtenFeedbackCount: written.writtenFeedbackCount,
    writtenByCity: written.writtenByCity,
    viewVotes: viewVotes.publicVotes,
  });
  const ownerStats = rollupUsageStats({
    events: ownerEvents,
    history: ownerHistory,
    today,
    writtenFeedback: written.ownerWrittenFeedback,
    writtenFeedbackCount: written.ownerWrittenFeedbackCount,
    writtenByCity: written.ownerWrittenByCity,
    viewVotes: viewVotes.ownerVotes,
  });
  return {
    ...stats,
    writtenFeedback: publicWrittenFeedback(stats.writtenFeedback, options?.includeContact === true),
    ownerExcluded: ownerStats.totals,
  };
}
