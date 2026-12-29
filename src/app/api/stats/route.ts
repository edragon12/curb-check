import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { loadUsageStats } from "@/lib/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(header: string | null): string | null {
  const value = header?.trim() ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match?.[1]?.trim() || null;
}

function tokensMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

function statsAdminAuthorized(request: NextRequest): boolean {
  const expected = process.env.STATS_ADMIN_TOKEN?.trim() ?? "";
  if (!expected) return false;
  const provided = bearerToken(request.headers.get("authorization"));
  if (!provided) return false;
  return tokensMatch(provided, expected);
}

export async function GET(request: NextRequest) {
  const stats = await loadUsageStats({ includeContact: statsAdminAuthorized(request) });
  return Response.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
