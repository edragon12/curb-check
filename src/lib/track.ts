import { readOwnerMode } from "@/lib/owner-mode";

const VISITOR_KEY = "curb-check.visitor-id";

function visitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = window.crypto.randomUUID();
    window.localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return window.crypto.randomUUID();
  }
}

function isTestTraffic(): boolean {
  try {
    return window.navigator.webdriver === true;
  } catch {
    return false;
  }
}

function coarseReferrer(value: string): string {
  if (!value) return "";
  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
}

function sendEvent(payload: Record<string, unknown>) {
  try {
    const body = JSON.stringify({
      ...payload,
      visitorId: visitorId(),
      isTest: isTestTraffic(),
      owner: readOwnerMode(),
    });
    if (typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/events", blob)) return;
    }
    void fetch("/api/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Tracking must never block the map.
  }
}

export function trackPageView() {
  const params = new URLSearchParams(window.location.search);
  sendEvent({
    type: "page_view",
    referrer: coarseReferrer(document.referrer),
    utmSource: params.get("utm_source") || "",
    ref: params.get("ref") || "",
    via: params.get("via") || "",
  });
}

export function trackSearch(query: string) {
  const trimmed = query.trim();
  if (!trimmed) return;
  sendEvent({ type: "search", query: trimmed });
}

export function trackCameraOpen(cameraId: string) {
  if (!cameraId) return;
  sendEvent({ type: "camera_open", cameraId });
}
