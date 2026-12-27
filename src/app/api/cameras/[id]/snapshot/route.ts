import { NextRequest } from "next/server";
import { getCameraSnapshot, parseCameraId } from "@/lib/snapshot-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const cameraId = parseCameraId(id);
  if (!cameraId) {
    return Response.json(
      { error: "Unknown camera", detail: "Camera id must be an Austin or Seattle camera in the allowlist." },
      { status: 400 },
    );
  }

  const refresh = request.nextUrl.searchParams.get("refresh") === "1";

  try {
    const snapshot = await getCameraSnapshot(cameraId, { refresh });
    const ageSec = Math.max(0, Math.round((Date.now() - snapshot.fetchedAt) / 1000));
    return new Response(new Uint8Array(snapshot.bytes), {
      status: 200,
      headers: {
        "Content-Type": snapshot.contentType,
        "Cache-Control": "public, max-age=30, stale-while-revalidate=240",
        "X-Cache": snapshot.cache,
        "X-Cache-Age": String(ageSec),
        "X-Fetched-At": new Date(snapshot.fetchedAt).toISOString(),
        "X-Camera-Id": cameraId,
      },
    });
  } catch {
    return Response.json(
      {
        error: "Snapshot unavailable",
        cameraId,
        detail: cameraId.startsWith("sea-")
          ? "This SDOT camera is slow, offline, or returned no image."
          : "This City of Austin camera is slow, offline, or returned no image.",
      },
      {
        status: 504,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
