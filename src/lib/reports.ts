export const REPORT_STATUSES = ["open", "tight", "full"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_WINDOW_MS = 20 * 60 * 1000;
export const REPORT_SPAM_MS = 2 * 60 * 1000;
export const REPORT_NOTE_MAX = 80;
export const BLOCK_LABEL_MAX = 80;

export type DriverReport = {
  id: string;
  cameraId: string;
  status: ReportStatus;
  note: string;
  createdAt: number;
  clientKey: string;
  curbSide: string;
  blockLabel: string;
};

export type ReportEntry = {
  status: ReportStatus;
  createdAt: string;
  note: string | null;
};

export type CameraReportSummary = {
  cameraId: string;
  curbSide: string;
  blockLabel: string;
  status: ReportStatus;
  counts: Record<ReportStatus, number>;
  count: number;
  latestAt: string;
  note: string | null;
  entries: ReportEntry[];
  conflict: boolean;
};

export type ReportsPayload = {
  windowMinutes: number;
  fetchedAt: string;
  cameras: Record<string, CameraReportSummary>;
  sides: Record<string, Record<string, CameraReportSummary>>;
};

export function reportSideKey(cameraId: string, curbSide: string): string {
  return `${cameraId}:${curbSide || "unknown"}`;
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return value === "open" || value === "tight" || value === "full";
}

export function reportStatusLabel(status: ReportStatus): string {
  if (status === "open") return "Open";
  if (status === "tight") return "Tight";
  return "Full";
}

export function sanitizeNote(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, REPORT_NOTE_MAX);
}

export function sanitizeBlockLabel(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BLOCK_LABEL_MAX);
}

export function sanitizeCurbSide(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim().toLowerCase();
  return value === "n" || value === "s" || value === "e" || value === "w" || value === "both" || value === "unknown"
    ? value
    : "";
}

export function sanitizeClientId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}

export function summarizeCameraReports(
  cameraId: string,
  reports: DriverReport[],
): CameraReportSummary | null {
  if (!reports.length) return null;
  const counts: Record<ReportStatus, number> = { open: 0, tight: 0, full: 0 };
  let latest = reports[0];
  for (const report of reports) {
    counts[report.status] += 1;
    if (report.createdAt >= latest.createdAt) latest = report;
  }

  const entries = [...reports]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((report) => ({
      status: report.status,
      createdAt: new Date(report.createdAt).toISOString(),
      note: report.note || null,
    }));
  const statuses = new Set(reports.map((report) => report.status));
  const noteSource = entries.find((entry) => entry.note) ?? null;

  return {
    cameraId,
    curbSide: latest.curbSide,
    blockLabel: latest.blockLabel,
    status: latest.status,
    counts,
    count: reports.length,
    latestAt: new Date(latest.createdAt).toISOString(),
    note: noteSource?.note ?? null,
    entries,
    conflict: statuses.size > 1,
  };
}

export function formatCheckInLine(
  summary: CameraReportSummary,
  now: number,
  formatAge: (ms: number) => string,
): string {
  return summary.entries
    .map((entry) => `${reportStatusLabel(entry.status)} (${formatAge(now - new Date(entry.createdAt).getTime())})`)
    .join(" · ");
}
