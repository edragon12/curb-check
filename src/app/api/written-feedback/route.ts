import { NextRequest } from "next/server";
import { clientKeyFromRequest } from "@/lib/reports-store";
import {
  honeypotFilled,
  isWrittenFeedbackCategory,
  parseCity,
  resolveFeedbackCamera,
  sanitizeFeedbackContact,
  sanitizeFeedbackMessage,
} from "@/lib/product-feedback";
import {
  countRecentWrittenFeedback,
  insertWrittenFeedback,
  writtenFeedbackRateLimited,
} from "@/lib/product-feedback-store";
import { isOwnerFlag } from "@/lib/owner-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4000;
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return Response.json({ error: "Feedback is too large" }, { status: 413, headers: NO_STORE });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return Response.json({ error: "Feedback is too large" }, { status: 413, headers: NO_STORE });
    }
    body = JSON.parse(raw) as unknown;
  } catch {
    return Response.json({ error: "Send JSON feedback" }, { status: 400, headers: NO_STORE });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send JSON feedback" }, { status: 400, headers: NO_STORE });
  }

  const input = body as {
    city?: unknown;
    cameraId?: unknown;
    category?: unknown;
    message?: unknown;
    contact?: unknown;
    visitorId?: unknown;
    website?: unknown;
    isTest?: unknown;
    owner?: unknown;
  };

  if (honeypotFilled(input.website)) {
    return Response.json({ ok: true }, { headers: NO_STORE });
  }

  const city = parseCity(input.city);
  if (!city) {
    return Response.json({ error: "City must be austin or seattle" }, { status: 400, headers: NO_STORE });
  }

  const category = input.category == null || input.category === "" ? "General" : input.category;
  if (!isWrittenFeedbackCategory(category)) {
    return Response.json({ error: "Unknown feedback category" }, { status: 400, headers: NO_STORE });
  }

  const message = sanitizeFeedbackMessage(input.message);
  if (!message) {
    return Response.json({ error: "Feedback message is required" }, { status: 400, headers: NO_STORE });
  }

  const camera = resolveFeedbackCamera(input.cameraId, city);
  if (typeof input.cameraId === "string" && input.cameraId.trim() && !camera.cameraId) {
    return Response.json({ error: "Unknown camera" }, { status: 400, headers: NO_STORE });
  }

  const clientKey = clientKeyFromRequest({
    clientId: input.visitorId,
    forwardedFor: request.headers.get("x-forwarded-for"),
    realIp: request.headers.get("x-real-ip"),
  });

  try {
    const recent = await countRecentWrittenFeedback(clientKey);
    if (writtenFeedbackRateLimited(recent)) {
      return Response.json({ error: "Please wait before sending more feedback" }, { status: 429, headers: NO_STORE });
    }
    const saved = await insertWrittenFeedback({
      city,
      cameraId: camera.cameraId,
      cameraName: camera.cameraName,
      category,
      message,
      contact: sanitizeFeedbackContact(input.contact),
      clientKey,
      isTest: input.isTest === true,
      owner: isOwnerFlag(input.owner),
    });
    return Response.json({ ok: true, id: saved.id, createdAt: saved.createdAt }, { headers: NO_STORE });
  } catch {
    return Response.json({ error: "Could not save feedback" }, { status: 503, headers: NO_STORE });
  }
}
