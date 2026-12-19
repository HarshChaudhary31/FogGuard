import type { Report } from "./api";

export function snapshot(
  report: Report | undefined,
  phase: string | undefined,
  clock: number,
) {
  if (!report || phase !== "active" || report.risk === "Unknown") return report;
  const expiry = Date.parse(report.expiresAt || "");
  const departure = Date.parse(report.departure);
  if (
    !Number.isFinite(expiry) ||
    expiry <= clock ||
    !Number.isFinite(departure) ||
    departure <= clock
  ) {
    return {
      ...report,
      risk: "Unknown",
      reason: departure <= clock ? "missing" : "stale",
      confidence: "Low",
      alert: false,
    };
  }
  return report;
}
export function dateIST(now: number) {
  return new Date(now + 330 * 60000).toISOString().slice(0, 10);
}
