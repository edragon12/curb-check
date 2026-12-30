import { createHash } from "node:crypto";
import { chicagoClock } from "@/lib/chicago-time";
import { sql } from "@/lib/db";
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
}): Promise<void> {
  const clock = chicagoClock();
  await sql(
    `insert into usage_events
      (id, event_type, visitor_id, query, camera_id, city, source, local_date, created_at, is_test)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9)`,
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
  const [eventRows, historyRows, written, viewVotes] = await Promise.all([
    sql<EventDbRow>(
      `select event_type, visitor_id, query, camera_id, local_date, city, source
       from usage_events
       where is_test = false`,
    ),
    sql<HistoryDbRow>(
      `select camera_id, kind, status, count(*)::int as count
       from parking_history
       where is_test = false
       group by camera_id, kind, status`,
    ),
    loadWrittenFeedbackStats(),
    loadCameraViewCounts(),
  ]);

  const events: UsageEventRow[] = eventRows.flatMap((row) => {
    if (row.event_type !== "page_view" && row.event_type !== "search" && row.event_type !== "camera_open") {
      return [];
    }
    return [
      {
        eventType: row.event_type,
        visitorId: row.visitor_id,
        query: row.query ?? "",
        cameraId: row.camera_id,
        localDate: row.local_date,
        city: row.city,
        source: row.source,
      },
    ];
  });

  const history: HistoryCountRow[] = historyRows.map((row) => ({
    cameraId: row.camera_id,
    kind: row.kind,
    status: row.status,
    count: Number(row.count) || 0,
  }));

  const stats = rollupUsageStats({
    events,
    history,
    today: chicagoClock().isoDate,
    writtenFeedback: written.writtenFeedback,
    writtenFeedbackCount: written.writtenFeedbackCount,
    writtenByCity: written.writtenByCity,
    viewVotes,
  });
  return {
    ...stats,
    writtenFeedback: publicWrittenFeedback(stats.writtenFeedback, options?.includeContact === true),
  };
}
