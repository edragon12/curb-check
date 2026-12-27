import { NextRequest } from "next/server";
import { CAMERA_IDS } from "@/data/cameras";
import { VISITOR_GARAGE_BY_ID } from "@/data/visitor-garages";
import { GARAGES } from "@/data/garages";
import { sanitizeBlockLabel, sanitizeCurbSide } from "@/lib/reports";
import { recordOutcome } from "@/lib/reports-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FEEDBACK = new Set(["accurate", "tighter", "wrong"]);
const APP_IDS = new Set(GARAGES.map((garage) => `app-${garage.id}`));

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send JSON feedback" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send JSON feedback" }, { status: 400 });
  }

  const input = body as {
    kind?: unknown;
    status?: unknown;
    cameraId?: unknown;
    garageId?: unknown;
    curbSide?: unknown;
    blockLabel?: unknown;
  };
  const kind = input.kind === "parked" || input.kind === "feedback" ? input.kind : null;
  if (!kind) {
    return Response.json({ error: "kind must be parked or feedback" }, { status: 400 });
  }

  const cameraId = typeof input.cameraId === "string" && CAMERA_IDS.has(input.cameraId) ? input.cameraId : null;
  const garageId =
    typeof input.garageId === "string" && (VISITOR_GARAGE_BY_ID[input.garageId] || APP_IDS.has(input.garageId))
      ? input.garageId
      : null;
  if (!cameraId && !garageId) {
    return Response.json({ error: "Unknown camera or garage" }, { status: 400 });
  }

  const status = typeof input.status === "string" ? input.status : "";
  if (kind === "feedback" && !FEEDBACK.has(status)) {
    return Response.json({ error: "Unknown feedback" }, { status: 400 });
  }
  if (kind === "parked" && status !== "parked") {
    return Response.json({ error: "Unknown parking outcome" }, { status: 400 });
  }

  await recordOutcome({
    cameraId,
    garageId,
    curbSide: sanitizeCurbSide(input.curbSide),
    blockLabel: sanitizeBlockLabel(input.blockLabel),
    kind,
    status,
  });

  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
