import { NextRequest } from "next/server";
import { parseCameraId } from "@/lib/snapshot-cache";
import { isReportStatus, sanitizeBlockLabel, sanitizeCurbSide, sanitizeNote } from "@/lib/reports";
import { curbReportLabel, curbSideCode } from "@/lib/curb-side";
import { getCity, cameraCityId } from "@/cities";
import { isOwnerFlag } from "@/lib/owner-mode";
import { clientKeyFromRequest, listReports, upsertReport } from "@/lib/reports-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 2000;

export async function GET() {
  const payload = await listReports();
  return Response.json(payload, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: NextRequest) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return Response.json({ error: "Report is too large" }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON report" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send a JSON report" }, { status: 400 });
  }

  const input = body as {
    cameraId?: unknown;
    status?: unknown;
    note?: unknown;
    clientId?: unknown;
    curbSide?: unknown;
    blockLabel?: unknown;
    owner?: unknown;
  };
  const cameraId = parseCameraId(String(input.cameraId ?? ""));
  if (!cameraId) {
    return Response.json(
      { error: "Unknown camera", detail: "Camera id must be an Austin or Seattle camera in the allowlist." },
      { status: 400 },
    );
  }
  if (!isReportStatus(input.status)) {
    return Response.json(
      { error: "Invalid status", detail: "Status must be open, tight, or full." },
      { status: 400 },
    );
  }

  const camera = getCity(cameraCityId(cameraId)).cameraById[cameraId];
  const result = await upsertReport({
    cameraId,
    status: input.status,
    note: sanitizeNote(input.note),
    curbSide: sanitizeCurbSide(input.curbSide) || curbSideCode(cameraId) || "unknown",
    blockLabel: sanitizeBlockLabel(input.blockLabel) || (camera ? curbReportLabel(cameraId, camera.name) : ""),
    clientKey: clientKeyFromRequest({
      clientId: input.clientId,
      forwardedFor: request.headers.get("x-forwarded-for"),
      realIp: request.headers.get("x-real-ip"),
    }),
    owner: isOwnerFlag(input.owner),
  });

  return Response.json(
    {
      ok: true,
      updated: result.updated,
      camera: result.summary,
    },
    {
      status: result.updated ? 200 : 201,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
