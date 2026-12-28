import { NextRequest } from "next/server";
import { handleMcpPayload, parseMcpBody } from "@/lib/mcp-protocol";
import { PUBLIC_APP_ORIGIN } from "@/lib/mcp-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function publicOrigin(request: NextRequest): string {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0]?.trim() ?? "";
  if (host.startsWith("127.0.0.1") || host.startsWith("localhost")) {
    const proto = request.headers.get("x-forwarded-proto") ?? "http";
    return `${proto}://${host}`;
  }
  return PUBLIC_APP_ORIGIN;
}

export async function OPTIONS() {
  return withCors(new Response(null, { status: 204 }));
}

export async function GET() {
  return withCors(
    Response.json(
      { error: "This MCP endpoint does not offer a server-initiated SSE stream. POST JSON-RPC to /api/mcp." },
      { status: 405, headers: { Allow: "POST, OPTIONS" } },
    ),
  );
}

export async function DELETE() {
  return withCors(
    Response.json(
      { error: "This MCP endpoint is stateless and does not keep sessions." },
      { status: 405, headers: { Allow: "POST, OPTIONS" } },
    ),
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  const parsed = parseMcpBody(raw);
  if (!parsed.ok) {
    return withCors(Response.json(parsed.body, { status: 400 }));
  }

  const result = await handleMcpPayload(parsed.payload, publicOrigin(request));
  if (result.body == null) {
    return withCors(new Response(null, { status: result.status }));
  }
  return withCors(
    Response.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store",
        "MCP-Protocol-Version": "2025-03-26",
      },
    }),
  );
}
