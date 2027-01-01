import { NextRequest } from "next/server";
import { isKnownCameraId } from "@/cities";
import {
  isBotUserAgent,
  isUsageEventType,
  resolveUsageCity,
  sanitizeSearchQuery,
  sanitizeVisitorId,
} from "@/lib/usage";
import { coarseVisitSource } from "@/lib/usage-source";
import { isOwnerFlag } from "@/lib/owner-mode";
import { recordUsageEvent } from "@/lib/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 2000;
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  if (isBotUserAgent(request.headers.get("user-agent"))) {
    return new Response(null, { status: 204, headers: NO_STORE });
  }

  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return Response.json({ error: "Event is too large" }, { status: 413, headers: NO_STORE });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return Response.json({ error: "Event is too large" }, { status: 413, headers: NO_STORE });
    }
    body = JSON.parse(raw) as unknown;
  } catch {
    return Response.json({ error: "Send a JSON event" }, { status: 400, headers: NO_STORE });
  }

  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send a JSON event" }, { status: 400, headers: NO_STORE });
  }

  const input = body as {
    type?: unknown;
    visitorId?: unknown;
    query?: unknown;
    cameraId?: unknown;
    city?: unknown;
    referrer?: unknown;
    utmSource?: unknown;
    ref?: unknown;
    via?: unknown;
    isTest?: unknown;
    owner?: unknown;
  };

  if (!isUsageEventType(input.type)) {
    return Response.json({ error: "Unknown event type" }, { status: 400, headers: NO_STORE });
  }

  const visitorId = sanitizeVisitorId(input.visitorId);
  if (!visitorId) {
    return Response.json({ error: "Missing visitor id" }, { status: 400, headers: NO_STORE });
  }

  const query = input.type === "search" ? sanitizeSearchQuery(input.query) : "";
  if (input.type === "search" && !query) {
    return Response.json({ error: "Search query is required" }, { status: 400, headers: NO_STORE });
  }

  const cameraId =
    input.type === "camera_open" && typeof input.cameraId === "string" && isKnownCameraId(input.cameraId)
      ? input.cameraId
      : null;
  if (input.type === "camera_open" && !cameraId) {
    return Response.json({ error: "Unknown camera" }, { status: 400, headers: NO_STORE });
  }

  try {
    await recordUsageEvent({
      eventType: input.type,
      visitorId,
      query,
      cameraId,
      city: resolveUsageCity({
        city: input.city,
        cameraId,
        referer: request.headers.get("referer"),
      }),
      source:
        input.type === "page_view"
          ? coarseVisitSource({
              referrer: input.referrer,
              utmSource: input.utmSource,
              ref: input.ref,
              via: input.via,
            })
          : null,
      isTest: input.isTest === true,
      owner: isOwnerFlag(input.owner),
    });
  } catch {
    return Response.json({ error: "Could not record event" }, { status: 503, headers: NO_STORE });
  }

  return Response.json({ ok: true }, { headers: NO_STORE });
}
