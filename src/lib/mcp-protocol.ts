import { MCP_TOOLS, callMcpTool } from "@/lib/mcp-tools";

const SUPPORTED_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]);
const DEFAULT_VERSION = "2025-03-26";

type JsonRpcId = string | number | null;

type JsonRpcRequest = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
};

export type McpHttpResult = {
  status: number;
  body: unknown | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function rpcError(id: JsonRpcId, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function rpcResult(id: JsonRpcId, result: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id, result };
}

function requestId(value: unknown): JsonRpcId {
  if (typeof value === "string" || typeof value === "number") return value;
  return null;
}

function negotiateVersion(requested: unknown): string {
  return typeof requested === "string" && SUPPORTED_VERSIONS.has(requested) ? requested : DEFAULT_VERSION;
}

async function handleOne(message: unknown, origin: string): Promise<Record<string, unknown> | null> {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    const id = isRecord(message) ? requestId(message.id) : null;
    return rpcError(id, -32600, "Invalid JSON-RPC request");
  }

  const method = message.method;
  const id = requestId(message.id);
  const isNotification = message.id === undefined;
  const params = isRecord(message.params) ? message.params : {};

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  if (isNotification) return null;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: negotiateVersion(params.protocolVersion),
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "curb-check", title: "Curb Check", version: "1.0.0" },
      instructions:
        "Curb Check is a read-only street-parking helper for Austin and Seattle Beta. Use list_cities, find_curb_parking, get_camera_status, and get_parking_rules. Camera snapshots are cached city feeds, not live computer-vision counts. Seattle curb views are not street-verified, and SDOT paid occupancy is a published snapshot with a timestamp and age. Attribute City of Austin Transportation & Public Works and City of Seattle / SDOT.",
    });
  }

  if (method === "ping") return rpcResult(id, {});

  if (method === "tools/list") {
    return rpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    if (!name) return rpcError(id, -32602, "Tool name is required");
    if (!MCP_TOOLS.some((tool) => tool.name === name)) {
      return rpcError(id, -32602, `Unknown tool: ${name}`);
    }
    try {
      const result = await callMcpTool(name, params.arguments ?? {}, origin);
      return rpcResult(id, result);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Tool failed";
      return rpcResult(id, {
        isError: true,
        content: [{ type: "text", text: detail }],
        structuredContent: { error: detail },
      });
    }
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}

export async function handleMcpPayload(payload: unknown, origin: string): Promise<McpHttpResult> {
  if (Array.isArray(payload)) {
    if (!payload.length) return { status: 400, body: rpcError(null, -32600, "Empty batch") };
    const responses = [];
    for (const item of payload) {
      const response = await handleOne(item, origin);
      if (response) responses.push(response);
    }
    if (!responses.length) return { status: 202, body: null };
    return { status: 200, body: responses };
  }

  const response = await handleOne(payload, origin);
  if (!response) return { status: 202, body: null };
  return { status: 200, body: response };
}

export function parseMcpBody(raw: string): { ok: true; payload: unknown } | { ok: false; body: Record<string, unknown> } {
  try {
    return { ok: true, payload: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, body: rpcError(null, -32700, "Parse error") };
  }
}

export type { JsonRpcRequest };
