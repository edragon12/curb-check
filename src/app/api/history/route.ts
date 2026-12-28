import { NextRequest } from "next/server";
import { isKnownCameraId } from "@/cities";
import { loadCameraHistory } from "@/lib/camera-history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cameraId = request.nextUrl.searchParams.get("cameraId")?.trim() ?? "";
  if (!isKnownCameraId(cameraId)) {
    return Response.json({ error: "Unknown camera" }, { status: 400 });
  }

  const history = await loadCameraHistory(cameraId);
  return Response.json(
    {
      cameraId,
      ...history,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
