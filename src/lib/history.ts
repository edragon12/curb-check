export type CameraHistory = {
  checkInCount: number;
  parkedCount: number;
  feedbackCount: number;
  feedbackMatched: number;
  feedbackTighter: number;
  feedbackWrong: number;
  typicalStatus: string | null;
  windowLabel: string;
};

export function feedbackSummary(history: CameraHistory): string {
  const n = history.feedbackCount;
  if (!n) return "No accuracy feedback yet.";
  if (n === 1) {
    if (history.feedbackMatched === 1) return "1 feedback response; it reported a match";
    if (history.feedbackTighter === 1) return "1 feedback response; it reported tighter than expected";
    return "1 feedback response; it reported the info was wrong";
  }
  if (n === 2 && history.feedbackMatched === 2) return "2 feedback responses; both reported a match";
  const parts = [
    history.feedbackMatched ? `${history.feedbackMatched} matched` : null,
    history.feedbackTighter ? `${history.feedbackTighter} tighter` : null,
    history.feedbackWrong ? `${history.feedbackWrong} wrong` : null,
  ].filter((part): part is string => Boolean(part));
  const base = `${n} feedback responses: ${parts.join(", ")}`;
  if (n >= 10) {
    return `${base} (${Math.round((history.feedbackMatched / n) * 100)}% matched, n=${n})`;
  }
  return base;
}

export function historyBadge(history: CameraHistory | null): string {
  if (!history || (history.checkInCount === 0 && history.parkedCount === 0 && history.feedbackCount === 0)) {
    return "No real-trip history yet — tap 'I parked' to log";
  }
  return `${history.checkInCount} check-in${history.checkInCount === 1 ? "" : "s"} · ${history.parkedCount} parked · ${history.feedbackCount} feedback`;
}
