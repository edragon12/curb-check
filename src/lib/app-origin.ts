export const GROK_APP_ORIGIN = "https://curb-check.apps.grok.bot";
export const VERCEL_APP_ORIGIN = "https://curbcheck.dragoncorp.net";

function trimOrigin(value: string | undefined): string {
  return (value ?? "").trim().replace(/\/$/, "");
}

export function isVercelRuntime(): boolean {
  return process.env.VERCEL === "1" || Boolean(process.env.VERCEL);
}

export function publicAppOrigin(): string {
  const configured = trimOrigin(process.env.APP_ORIGIN) || trimOrigin(process.env.NEXT_PUBLIC_APP_ORIGIN);
  if (configured) return configured;
  if (isVercelRuntime()) return VERCEL_APP_ORIGIN;
  return GROK_APP_ORIGIN;
}

export const PUBLIC_APP_ORIGIN = publicAppOrigin();
