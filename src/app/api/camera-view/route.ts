import { NextRequest } from "next/server";
import { isKnownCameraId } from "@/cities";
import { isCameraViewVote } from "@/lib/product-feedback";
import { upsertCameraViewVote } from "@/lib/product-feedback-store";
import { isOwnerFlag } from "@/lib/owner-mode";
import { clientKeyFromRequest } from "@/lib/reports-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1000;
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return Response.json({ error: "Vote is too large" }, { status: 413, headers: NO_STORE });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return Response.json({ error: "Vote is too large" }, { status: 413, headers: NO_STORE });
    }
    body = JSON.parse(raw) as unknown;
  } catch {
    return Response.json({ error: "Send a JSON vote" }, { status: 400, headers: NO_STORE });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send a JSON vote" }, { status: 400, headers: NO_STORE });
  }

  const input = body as {
    cameraId?: unknown;
    vote?: unknown;
    visitorId?: unknown;
    isTest?: unknown;
    owner?: unknown;
  };

  const cameraId = typeof input.cameraId === "string" && isKnownCameraId(input.cameraId) ? input.cameraId : null;
  if (!cameraId) {
    return Response.json({ error: "Unknown camera" }, { status: 400, headers: NO_STORE });
  }
  if (!isCameraViewVote(input.vote)) {
    return Response.json({ error: "Vote must be up or down" }, { status: 400, headers: NO_STORE });
  }

  try {
    const saved = await upsertCameraViewVote({
      cameraId,
      vote: input.vote,
      clientKey: clientKeyFromRequest({
        clientId: input.visitorId,
        forwardedFor: request.headers.get("x-forwarded-for"),
        realIp: request.headers.get("x-real-ip"),
      }),
      isTest: input.isTest === true,
      owner: isOwnerFlag(input.owner),
    });
    return Response.json(
      { ok: true, id: saved.id, createdAt: saved.createdAt, vote: saved.vote, recorded: saved.updated },
      { headers: NO_STORE },
    );
  } catch {
    return Response.json({ error: "Could not save vote" }, { status: 503, headers: NO_STORE });
  }
}
