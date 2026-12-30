import { GROK_APP_ORIGIN, VERCEL_APP_ORIGIN, isVercelRuntime } from "@/lib/app-origin";

export const OLD_LINK_VIA = "old-link";
export const OLD_PUBLIC_HOST = "curb-check.apps.grok.bot";
export const MAIN_PUBLIC_HOST = "curbcheck.dragoncorp.net";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export type OldHostRedirectInput = {
  method: string;
  pathname: string;
  search: string;
  host: string | null;
  forwardedHost: string | null;
  accept: string | null;
  fetchDest: string | null;
  fetchMode: string | null;
  vercel?: boolean;
  publishedGrokApp?: boolean;
  publicOrigin?: string;
};

function firstHost(value: string | null | undefined): string {
  return (value ?? "").split(",")[0]?.trim().toLowerCase().replace(/\.$/, "") ?? "";
}

function hostnameOf(value: string): string {
  const host = firstHost(value);
  if (!host) return "";
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(1, end);
  }
  return host.replace(/:\d+$/, "");
}

function requestHosts(input: OldHostRedirectInput): string[] {
  return [hostnameOf(input.forwardedHost ?? ""), hostnameOf(input.host ?? "")].filter(Boolean);
}

function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host.endsWith(".localhost");
}

function isMainOrPreviewHost(host: string): boolean {
  return host === MAIN_PUBLIC_HOST || host.endsWith(".vercel.app");
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isPageVisit(input: OldHostRedirectInput): boolean {
  const method = input.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  const dest = (input.fetchDest ?? "").trim().toLowerCase();
  const mode = (input.fetchMode ?? "").trim().toLowerCase();
  if (dest === "document" || mode === "navigate") return true;
  const accept = (input.accept ?? "").toLowerCase();
  return accept.includes("text/html");
}

function safePath(pathname: string): string | null {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.includes("\\")) return null;
  return pathname;
}

function withOldLinkMarker(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("via") !== OLD_LINK_VIA) params.set("via", OLD_LINK_VIA);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function oldHostRedirectUrl(input: OldHostRedirectInput): string | null {
  if (input.vercel ?? isVercelRuntime()) return null;
  const hosts = requestHosts(input);
  if (hosts.some(isLocalHost) || hosts.some(isMainOrPreviewHost)) return null;

  const onOldPublicHost = hosts.includes(OLD_PUBLIC_HOST);
  const publishedOldCopy =
    (input.publishedGrokApp ?? Boolean(process.env.CURSOR_APP_ID?.trim())) &&
    (input.publicOrigin ?? GROK_APP_ORIGIN) === GROK_APP_ORIGIN;
  if (!onOldPublicHost && !publishedOldCopy) return null;
  if (!isPageVisit(input)) return null;

  const pathname = safePath(input.pathname);
  if (!pathname || isApiPath(pathname)) return null;

  const destination = new URL(`${pathname}${withOldLinkMarker(input.search)}`, VERCEL_APP_ORIGIN);
  if (destination.hostname === OLD_PUBLIC_HOST) return null;
  return destination.toString();
}
