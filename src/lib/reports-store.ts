import { createHash } from "node:crypto";
import { sql, withTransaction } from "@/lib/db";
import { ensureOwnerColumns } from "@/lib/owner-schema";
import { chicagoClock } from "@/lib/chicago-time";
import { curbSideCode } from "@/lib/curb-side";
import { sanitizeClientId } from "@/lib/reports";
import {
  REPORT_SPAM_MS,
  REPORT_WINDOW_MS,
  isReportStatus,
  sanitizeBlockLabel,
  sanitizeCurbSide,
  sanitizeNote,
  summarizeCameraReports,
  type CameraReportSummary,
  type DriverReport,
  type ReportStatus,
  type ReportsPayload,
} from "@/lib/reports";

type ReportRow = {
  id: string;
  camera_id: string;
  status: string;
  note: string;
  created_at: string | Date;
  client_key: string;
  curb_side: string | null;
  block_label: string | null;
};

function toReport(row: ReportRow): DriverReport | null {
  if (!isReportStatus(row.status)) return null;
  const createdAt = new Date(row.created_at).getTime();
  if (!Number.isFinite(createdAt)) return null;
  return {
    id: row.id,
    cameraId: row.camera_id,
    status: row.status,
    note: sanitizeNote(row.note),
    createdAt,
    clientKey: row.client_key,
    curbSide: sanitizeCurbSide(row.curb_side ?? ""),
    blockLabel: sanitizeBlockLabel(row.block_label ?? ""),
  };
}

async function pruneExpired(query: typeof sql = sql) {
  await query("delete from driver_reports where created_at < now() - ($1::int * interval '1 millisecond')", [
    REPORT_WINDOW_MS,
  ]);
}

async function activeReports(query: typeof sql = sql): Promise<DriverReport[]> {
  await pruneExpired(query);
  const rows = await query<ReportRow>(
    `select id, camera_id, status, note, created_at, client_key, curb_side, block_label
     from driver_reports
     where created_at >= now() - ($1::int * interval '1 millisecond')
       and is_test = false
     order by created_at asc`,
    [REPORT_WINDOW_MS],
  );
  return rows.map(toReport).filter((report): report is DriverReport => Boolean(report));
}

function resolvedSide(report: DriverReport): string {
  return report.curbSide || curbSideCode(report.cameraId) || "unknown";
}

function groupSummaries(reports: DriverReport[]): {
  cameras: Record<string, CameraReportSummary>;
  sides: Record<string, Record<string, CameraReportSummary>>;
} {
  const byCamera = new Map<string, DriverReport[]>();
  const bySide = new Map<string, Map<string, DriverReport[]>>();
  for (const report of reports) {
    const cameraList = byCamera.get(report.cameraId) ?? [];
    cameraList.push(report);
    byCamera.set(report.cameraId, cameraList);

    const side = resolvedSide(report);
    const sideMap = bySide.get(report.cameraId) ?? new Map<string, DriverReport[]>();
    const sideList = sideMap.get(side) ?? [];
    sideList.push(report);
    sideMap.set(side, sideList);
    bySide.set(report.cameraId, sideMap);
  }

  const cameras: Record<string, CameraReportSummary> = {};
  const sides: Record<string, Record<string, CameraReportSummary>> = {};
  for (const [cameraId, sideMap] of bySide) {
    sides[cameraId] = {};
    for (const [side, list] of sideMap) {
      const summary = summarizeCameraReports(cameraId, list);
      if (summary) sides[cameraId][side] = summary;
    }
    const latestSide = [...(byCamera.get(cameraId) ?? [])].sort((a, b) => b.createdAt - a.createdAt)[0];
    const preferred = latestSide ? sides[cameraId][resolvedSide(latestSide)] : null;
    if (preferred) cameras[cameraId] = preferred;
  }
  return { cameras, sides };
}

async function recordHistory(
  query: typeof sql,
  input: {
    cameraId?: string | null;
    garageId?: string | null;
    curbSide: string;
    blockLabel: string;
    kind: string;
    status: string;
    owner?: boolean;
  },
) {
  await ensureOwnerColumns();
  const clock = chicagoClock();
  await query(
    `insert into parking_history
      (id, camera_id, garage_id, curb_side, block_label, weekday, hour_bucket, kind, status, created_at, is_test, owner)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), false, $10)`,
    [
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      input.cameraId ?? null,
      input.garageId ?? null,
      input.curbSide,
      input.blockLabel,
      clock.weekdayIndex,
      clock.hour,
      input.kind,
      input.status,
      input.owner === true,
    ],
  );
}

export async function listReports(): Promise<ReportsPayload> {
  const grouped = groupSummaries(await activeReports());
  return {
    windowMinutes: 20,
    fetchedAt: new Date().toISOString(),
    cameras: grouped.cameras,
    sides: grouped.sides,
  };
}

export async function upsertReport(input: {
  cameraId: string;
  status: ReportStatus;
  note: string;
  clientKey: string;
  curbSide: string;
  blockLabel: string;
  owner?: boolean;
}): Promise<{ summary: CameraReportSummary; updated: boolean }> {
  return withTransaction(async (query) => {
    const curbSide = input.curbSide || "unknown";
    await query("select pg_advisory_xact_lock(hashtext($1))", [`${input.clientKey}:${input.cameraId}:${curbSide}`]);
    await pruneExpired(query);

    const defaultSide = curbSideCode(input.cameraId) || "unknown";
    const existing = await query<{ id: string }>(
      `select id
       from driver_reports
       where camera_id = $1
         and client_key = $2
         and (
           curb_side = $3
           or (
             coalesce(nullif(curb_side, ''), '') = ''
             and $3 = $4
           )
         )
         and created_at >= now() - ($5::int * interval '1 millisecond')
       order by created_at desc
       limit 1`,
      [input.cameraId, input.clientKey, curbSide, defaultSide, REPORT_SPAM_MS],
    );

    if (existing[0]) {
      await query(
        `update driver_reports
         set status = $1, note = $2, curb_side = $3, block_label = $4, created_at = now()
         where id = $5`,
        [input.status, input.note, curbSide, input.blockLabel, existing[0].id],
      );
    } else {
      await query(
        `insert into driver_reports (id, camera_id, status, note, created_at, client_key, curb_side, block_label)
         values ($1, $2, $3, $4, now(), $5, $6, $7)`,
        [
          `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          input.cameraId,
          input.status,
          input.note,
          input.clientKey,
          curbSide,
          input.blockLabel,
        ],
      );
    }

    await recordHistory(query, {
      cameraId: input.cameraId,
      curbSide,
      blockLabel: input.blockLabel,
      kind: "report",
      status: input.status,
      owner: input.owner === true,
    });

    const reports = (await activeReports(query)).filter(
      (report) => report.cameraId === input.cameraId && resolvedSide(report) === curbSide,
    );
    const summary = summarizeCameraReports(input.cameraId, reports);
    if (!summary) {
      throw new Error("Report summary missing after save");
    }
    return { summary, updated: Boolean(existing[0]) };
  });
}

export async function recordOutcome(input: {
  cameraId?: string | null;
  garageId?: string | null;
  curbSide: string;
  blockLabel: string;
  kind: "parked" | "feedback";
  status: string;
  owner?: boolean;
}) {
  await recordHistory(sql, input);
}

export function hashVisitorIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT?.trim() || "curb-check-ip-v1";
  const digest = createHash("sha256").update(`${salt}:${ip}`).digest("hex");
  return `ip:${digest}`;
}

export function clientKeyFromRequest(options: {
  clientId: unknown;
  forwardedFor: string | null;
  realIp: string | null;
}): string {
  const clientId = sanitizeClientId(options.clientId);
  if (clientId) return `c:${clientId}`;
  const ip = (options.forwardedFor?.split(",")[0] || options.realIp || "unknown")
    .trim()
    .slice(0, 64);
  return hashVisitorIp(ip || "unknown");
}
