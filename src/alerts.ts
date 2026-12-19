export type Reading = {
  risk: string;
  first?: number;
  second?: number;
  change?: number;
  reason: string;
  significant?: number;
  cooldown?: number;
};
export type Memory = { previous?: Reading; last?: number; notified?: Reading };
export function transition(memory: Memory, current: Reading, clock: number) {
  const previous = memory.previous,
    sent = memory.notified;
  const level = (r?: Reading) =>
    r?.risk === "Unknown"
      ? 1
      : r?.risk === "Moderate Risk"
        ? 2
        : r?.risk === "Missed"
          ? 4
          : r?.risk === "High Risk"
            ? 3
            : 0;
  const severity = level(current);
  const escalation = severity >= 3 && severity > level(sent);
  const increase =
    current.first != null &&
    previous?.first != null &&
    current.first > previous.first &&
    current.first - (sent?.first ?? previous.first) >=
      (current.significant ?? 15);
  const departure =
    previous?.second != null &&
    current.second != null &&
    previous.second !== current.second;
  const platform =
    (current.change ?? 0) > (previous?.change ?? current.change ?? 0);
  const lost =
    current.risk === "Unknown" &&
    (previous?.risk !== "Unknown" || current.reason !== previous.reason);
  const changed =
    severity > level(previous) || lost || platform || departure || increase;
  const cooling =
    memory.last !== undefined &&
    clock - memory.last < (current.cooldown ?? 30) * 60000;
  const fire =
    (lost && previous?.risk !== "Unknown") ||
    escalation ||
    (!cooling &&
      changed &&
      (severity > 0 || platform || departure || increase));
  const reason = fire
    ? current.risk === "Unknown"
      ? current.reason
      : current.reason === "order"
        ? "order"
        : platform
          ? "platform"
          : departure
            ? "departure"
            : increase
              ? "delay"
              : current.reason
    : undefined;
  return {
    reason,
    memory: {
      previous: current,
      last: fire ? clock : memory.last,
      notified: fire ? current : severity === 0 ? undefined : sent,
    },
  };
}
export function notify(body: string, tag: string) {
  if (
    typeof Notification !== "undefined" &&
    Notification.permission === "granted"
  ) {
    try {
      new Notification("FogGuard", { body, tag });
    } catch {
      return false;
    }
  }
  return true;
}
