import { OLD_LINK_VIA, OLD_PUBLIC_HOST, MAIN_PUBLIC_HOST } from "@/lib/old-host-redirect";

export const SOURCE_HOST_MAX = 80;
export const SOURCE_TAG_MAX = 32;
export const SOURCE_VALUE_MAX = 120;
export const TOP_SOURCE_LIMIT = 10;
export const REFERRER_INPUT_MAX = 500;

const OWN_HOSTS = new Set([MAIN_PUBLIC_HOST, "localhost", "127.0.0.1"]);

export type VisitSourceInput = {
  referrer?: unknown;
  utmSource?: unknown;
  ref?: unknown;
  via?: unknown;
};

function hostnameFromReferrer(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().slice(0, REFERRER_INPUT_MAX);
  if (!raw) return null;
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
    const host = url.hostname.trim().toLowerCase().replace(/\.$/, "");
    if (!host || host.length > SOURCE_HOST_MAX) return null;
    if (!/^[a-z0-9.-]+$/.test(host)) return null;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function sanitizeSourceTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tag = value.trim().toLowerCase().slice(0, SOURCE_TAG_MAX);
  if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(tag)) return null;
  return tag;
}

export function sanitizeReferrerHost(value: unknown): string | null {
  const host = hostnameFromReferrer(value);
  if (!host) return null;
  if (OWN_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".vercel.app")) return null;
  if (host === OLD_PUBLIC_HOST) return null;
  return host;
}

export function referrerIsOldLink(value: unknown): boolean {
  return hostnameFromReferrer(value) === OLD_PUBLIC_HOST;
}

export function coarseVisitSource(input: VisitSourceInput): string {
  const tag = sanitizeSourceTag(input.utmSource) || sanitizeSourceTag(input.ref);
  const host = sanitizeReferrerHost(input.referrer);
  const origin = tag || host || "direct";
  const viaOldLink = sanitizeSourceTag(input.via) === OLD_LINK_VIA || referrerIsOldLink(input.referrer);
  const source = viaOldLink ? (origin === "direct" ? OLD_LINK_VIA : `${OLD_LINK_VIA}/${origin}`) : origin;
  return source.slice(0, SOURCE_VALUE_MAX);
}

export function storedVisitSource(value: string | null | undefined): string {
  const source = (value ?? "").trim().slice(0, SOURCE_VALUE_MAX);
  return source || "unknown";
}
