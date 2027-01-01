export const OWNER_STORAGE_KEY = "cc_owner";

export function isOwnerFlag(value: unknown): boolean {
  return value === true;
}

export function readOwnerMode(): boolean {
  try {
    return window.localStorage.getItem(OWNER_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function applyOwnerModeFromUrl(search = window.location.search): boolean {
  const url = new URL(window.location.href);
  const flag = new URLSearchParams(search).get("owner");
  try {
    if (flag === "on") window.localStorage.setItem(OWNER_STORAGE_KEY, "1");
    if (flag === "off") window.localStorage.removeItem(OWNER_STORAGE_KEY);
  } catch {
    // Owner mode is optional if storage is blocked.
  }
  if (flag === "on" || flag === "off") {
    url.searchParams.delete("owner");
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, "", next);
  }
  return readOwnerMode();
}

export function clearOwnerMode() {
  try {
    window.localStorage.removeItem(OWNER_STORAGE_KEY);
  } catch {
    // Owner mode is optional if storage is blocked.
  }
}
