import { NextRequest } from "next/server";
import { cameraCityId, isKnownCameraId } from "@/cities";
import { chicagoClock, seattleClock } from "@/lib/chicago-time";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type HistoryRow = {
  kind: string;
  status: string;
  weekday: number;
  hour_bucket: number;
  count: string | number;
};

export async function GET(request: NextRequest) {
  const cameraId = request.nextUrl.searchParams.get("cameraId")?.trim() ?? "";
  if (!isKnownCameraId(cameraId)) {
    return Response.json({ error: "Unknown camera" }, { status: 400 });
  }

  const rows = await sql<HistoryRow>(
    `select kind, status, weekday, hour_bucket, count(*)::int as count
     from parking_history
     where camera_id = $1
       and is_test = false
     group by kind, status, weekday, hour_bucket`,
    [cameraId],
  );

  let checkInCount = 0;
  let parkedCount = 0;
  let feedbackCount = 0;
  let feedbackMatched = 0;
  let feedbackTighter = 0;
  let feedbackWrong = 0;
  const windowCounts = new Map<string, number>();
  const seattle = cameraCityId(cameraId) === "seattle";
  const clock = seattle ? seattleClock() : chicagoClock();

  for (const row of rows) {
    const count = Number(row.count) || 0;
    if (row.kind === "report") checkInCount += count;
    if (row.kind === "parked") parkedCount += count;
    if (row.kind === "feedback") {
      feedbackCount += count;
      if (row.status === "accurate") feedbackMatched += count;
      if (row.status === "tighter") feedbackTighter += count;
      if (row.status === "wrong") feedbackWrong += count;
    }
    if (row.kind === "report" && Number(row.weekday) === clock.weekdayIndex) {
      const hourDelta = Math.abs(Number(row.hour_bucket) - clock.hour);
      if (hourDelta <= 2 || hourDelta >= 22) {
        windowCounts.set(row.status, (windowCounts.get(row.status) ?? 0) + count);
      }
    }
  }

  let typicalStatus: string | null = null;
  let typicalCount = 0;
  for (const [status, count] of windowCounts) {
    if (count > typicalCount) {
      typicalStatus = status;
      typicalCount = count;
    }
  }

  return Response.json(
    {
      cameraId,
      checkInCount,
      parkedCount,
      feedbackCount,
      feedbackMatched,
      feedbackTighter,
      feedbackWrong,
      typicalStatus,
      windowLabel: `${clock.weekday} around ${clock.hour}:00 ${seattle ? "PT" : "CT"}`,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
