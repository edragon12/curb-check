import { prettyName } from "@/lib/geo";

function titleStreet(value: string): string {
  return prettyName(value)
    .replace(/\bAve\b/g, "Ave")
    .replace(/\bSt\b/g, "St");
}

export function seattleSegmentTitle(blockName: string): string {
  const trimmed = blockName.trim();
  const sideMatch = trimmed.match(/\s·\s*([NSEW]{1,2})\s+side$/i);
  const side = sideMatch ? `${sideMatch[1].toUpperCase()} side` : null;
  const core = sideMatch ? trimmed.slice(0, sideMatch.index).trim() : trimmed;
  const between = core.match(/^(.+?)\s+BETWEEN\s+(.+?)\s+AND\s+(.+)$/i);
  if (between) {
    const street = titleStreet(between[1]);
    const from = titleStreet(between[2]).replace(/\s+(St|Ave|Way|Blvd|Pl)$/i, "");
    const to = titleStreet(between[3]).replace(/\s+(St|Ave|Way|Blvd|Pl)$/i, "");
    return side ? `${street} · ${from}–${to} · ${side}` : `${street} · ${from}–${to}`;
  }
  const titled = titleStreet(core);
  return side ? `${titled} · ${side}` : titled;
}

export function occupancySummary(ratioLabel: string, freshness: string): string {
  const stamp = freshness.match(/as of ([^.]+)/i)?.[1];
  return stamp ? `${ratioLabel} · ${stamp} · not a live curb count` : `${ratioLabel} · not a live curb count`;
}
