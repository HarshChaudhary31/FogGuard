import {
  ChevronDown,
  ShieldCheck,
  TriangleAlert,
  OctagonAlert,
  CircleHelp,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, time, type Fields, type Report, type Train } from "./api";
import { lookup, Book, Source, type Config, type Run } from "./railway";
import { notify, transition, type Memory } from "./alerts";
import { t, error } from "./main";
import "./monitor.css";

type Feed = {
  run?: Run;
  failed?: boolean;
  loading?: boolean;
  last?: Run;
  retryAt?: number;
};
function useRunning(
  train: Train,
  enabled: boolean,
  interval: number,
  refresh: number,
) {
  const [feed, set] = useState<Feed>({});
  const next = useRef(0),
    lastRefresh = useRef(refresh),
    failures = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const delay = Math.max(60, interval) * 1000;
      const started = Date.now();
      next.current = started + delay;
      set((old) => ({ ...old, loading: true, retryAt: started + 60000 }));
      try {
        const run = await lookup<Run>("live", {
          number: train.number,
          day: train.origin,
        });
        if (!active) return;
        if (
          run.number !== train.number ||
          !Array.isArray(run.stops) ||
          !Number.isFinite(Date.parse(run.stamp || ""))
        )
          throw Error("provider");
        failures.current = 0;
        set((old) =>
          old.run && Date.parse(old.run.stamp!) > Date.parse(run.stamp!)
            ? { ...old, failed: true }
            : {
                run,
                last:
                  run.fresh && Number.isInteger(run.delay) && run.delay! >= 0
                    ? run
                    : old.last,
              },
        );
      } catch {
        if (!active) return;
        failures.current++;
        set((old) => ({ ...old, failed: true }));
      }
      const ms = delay * 2 ** Math.min(failures.current, 3);
      next.current = Date.now() + ms;
      set((old) => ({
        ...old,
        loading: false,
        retryAt: failures.current ? next.current : started + 60000,
      }));
      timer = setTimeout(poll, ms);
    }
    const requested = lastRefresh.current !== refresh;
    lastRefresh.current = refresh;
    timer = setTimeout(
      poll,
      requested ? 0 : Math.max(0, next.current - Date.now()),
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enabled, train.number, train.origin, interval, refresh]);
  return feed;
}

function leg(
  x: Train,
  feed: Feed,
  inbound: boolean,
  manual: boolean,
  input: string,
  clock: number,
) {
  const run = feed.run;
  const from = run?.stops.find((s) => s.code === x.start),
    to = run?.stops.find((s) => s.code === x.end);
  const via = inbound ? to : from;
  const age = run?.stamp
    ? Math.floor((clock - Date.parse(run.stamp)) / 60000)
    : NaN;
  const fresh =
    run?.fresh &&
    age >= 0 &&
    Date.parse(run.expires || "") > clock &&
    !feed.failed &&
    !/cancel|divert/i.test(run.status || "");
  const typed =
    input !== "" && Number.isInteger(+input) && +input >= 0 && +input <= 10080
      ? +input
      : undefined;
  const delay = manual
    ? typed
    : fresh && via && Number.isInteger(run?.delay) && run!.delay! >= 0
      ? run?.delay
      : undefined;
  function event(k: "dep" | "arr", actual?: string) {
    if (!manual && fresh && actual) return actual;
    if (delay === undefined) return;
    const ms = Date.parse(x[k]) + delay * 60000;
    if (!manual && ms <= clock) return;
    return new Date(ms).toISOString();
  }
  const dep = event("dep", from?.actualDep),
    arr = event("arr", to?.actualArr);
  const transfer = inbound ? arr : dep;
  const minutes = transfer
    ? Math.floor(
        (Date.parse(transfer) - Date.parse(inbound ? x.arr : x.dep)) / 60000,
      )
    : NaN;
  const valid =
    Number.isInteger(minutes) &&
    minutes >= 0 &&
    (manual || (inbound ? !to?.actualDep || !!to.actualArr : !from?.actualDep));
  return {
    x,
    run,
    age,
    delay,
    dep,
    arr,
    from,
    to,
    platform: !manual && fresh ? via?.platform : undefined,
    minutes: valid ? minutes : null,
    status: manual
      ? t("Manual simulation", "मैन्युअल अनुमान")
      : feed.failed
        ? t("Update unavailable", "अपडेट उपलब्ध नहीं")
        : !run
          ? t("Waiting for report", "रिपोर्ट की प्रतीक्षा")
          : !fresh
            ? t("Stale or inactive", "पुरानी या निष्क्रिय")
            : !inbound && from?.actualDep
              ? t("Already departed", "प्रस्थान हो गया")
              : !valid
                ? t("Delay unavailable", "देरी उपलब्ध नहीं")
                : run.status,
  };
}
export function ConnectionMonitor({
  a,
  b,
  p,
  config,
  children,
}: {
  a: Train;
  b: Train;
  p: Fields;
  config: Config;
  children: React.ReactNode;
}) {
  const [manual, mode] = useState(false),
    [inputs, edit] = useState(["", ""]),
    [clock, tick] = useState(Date.now),
    [refresh, request] = useState(0);
  const enabled = !manual && config.liveEnabled;
  const left = useRunning(a, enabled, config.interval, refresh),
    right = useRunning(b, enabled, config.interval, refresh);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const now = Math.max(clock, Date.now());
  const legs = [
    leg(a, left, true, manual, inputs[0], now),
    leg(b, right, false, manual, inputs[1], now),
  ];
  const [first, second] = legs;
  const pending = enabled && (left.loading || right.loading);
  const waitSeconds = Math.max(
    0,
    Math.ceil((Math.max(left.retryAt || 0, right.retryAt || 0) - now) / 1000),
  );
  const unavailable =
    !manual &&
    (!enabled ||
      legs.some(
        (leg, i) =>
          leg.minutes === null && !!(leg.run || [left, right][i].failed),
      ));
  const lostReason = unavailable
    ? legs.some(
        (l) =>
          l.run && (!l.run.fresh || Date.parse(l.run.expires || "") <= now),
      )
      ? "stale"
      : "missing"
    : "";

  const [confirmed, confirmPlatforms] = useState(true);
  const [extra, allow] = useState("0");
  const [toast, pop] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const known = manual ? confirmed : !!(first.platform && second.platform);
  const ready =
    (manual || enabled) &&
    first.minutes !== null &&
    second.minutes !== null &&
    extra !== "" &&
    Number.isInteger(+extra) &&
    +extra >= 0 &&
    +extra <= 10080 &&
    [p.walk, p.access, p.change].every(
      (v) => typeof v === "number" && v >= 0 && Number.isInteger(v),
    );
  const payload = ready
    ? JSON.stringify({
        arrival: a.arr,
        departure: b.dep,
        first: first.minutes,
        second: second.minutes,
        age: manual ? 0 : Math.max(first.age, second.age),
        platforms: known,
        extra: Number(extra),
        walk: p.walk,
        change:
          !manual && known && first.platform === second.platform ? 0 : p.change,
        access: p.access,
        via: p.via,
        end: p.end,
        two: b.number,
      })
    : "";
  const [assessment, set] = useState<{
    key: string;
    r?: Report;
    issue?: string;
    loadingOptions?: boolean;
  }>();
  const history = useRef<Memory>({});
  const previous = useRef<
    | { first: number; second: number; required: number; risk: string }
    | undefined
  >(undefined);

  const [warning, warn] = useState("");
  const [retry, again] = useState(0);
  useEffect(() => {
    let active = true;
    if (!payload) {
      set(undefined);
      pop("");
      if (lostReason && enabled) {
        const change = transition(
          history.current,
          { risk: "Unknown", reason: lostReason },
          Date.now(),
        );
        history.current = change.memory;
        const message =
          lostReason === "stale"
            ? t(
                "A report is stale. Risk assessment paused.",
                "रिपोर्ट पुरानी है। जोखिम आकलन रुका है।",
              )
            : t(
                "Live running status unavailable. Switch to Manual to simulate delays.",
                "लाइव स्थिति उपलब्ध नहीं। मैन्युअल मोड चुनें।",
              );
        warn(message);
        if (change.reason) notify(message, "fogguard-planner");
      } else warn("");
      return;
    }
    const timer = setTimeout(
      () =>
        api<Report>("simulate", {
          ...JSON.parse(payload),
          assessmentOnly: true,
        })
          .then((r) => {
            if (!active) return;
            set({ key: payload, r, loadingOptions: r.alert });
            if (r.alert)
              api<Report>("simulate", JSON.parse(payload))
                .then((options) => {
                  if (active)
                    set({
                      key: payload,
                      r: { ...r, alternatives: options.alternatives },
                    });
                })
                .catch(() => {
                  if (active)
                    set({ key: payload, r: { ...r, alternatives: null } });
                });

            const { first, second } = JSON.parse(payload);
            const change = transition(
              history.current,
              { ...r, first, second },
              Date.now(),
            );
            history.current = change.memory;

            const old = previous.current;
            if (rank(r.risk) > rank(old?.risk)) {
              clearTimeout(toastTimer.current);
              pop(
                (manual ? t("Simulation", "सिम्युलेशन") : String(p.via)) +
                  " · " +
                  headline(r.risk),
              );
              toastTimer.current = setTimeout(() => pop(""), 4500);
            } else if (old?.risk !== r.risk || !r.alert) pop("");

            previous.current = {
              first,
              second,
              required: r.required,
              risk: r.risk,
            };
            const reasons: string[] = [];
            if (old) {
              if (first > old.first)
                reasons.push(
                  t("First train delay increased", "पहली ट्रेन की देरी बढ़ी") +
                    " +" +
                    (first - old.first) +
                    " min",
                );
              if (second !== old.second)
                reasons.push(
                  t("Connecting departure changed", "दूसरे प्रस्थान में बदलाव") +
                    " " +
                    (second > old.second ? "+" : "") +
                    (second - old.second) +
                    " min",
                );
              if (r.required > old.required)
                reasons.push(
                  t("Transfer time increased", "बदलाव का समय बढ़ा") +
                    " +" +
                    (r.required - old.required) +
                    " min",
                );
            }
            if (r.alert && (!old || old.risk !== r.risk))
              reasons.push(
                r.safetyMargin! <= 0
                  ? t(
                      "No safety margin remains. Check later services.",
                      "सुरक्षा समय नहीं बचा। अगली ट्रेन देखें।",
                    )
                  : t(
                      "Little time remains after transfer.",
                      "बदलाव के बाद समय कम है।",
                    ),
              );
            const body = reasons.length
              ? [
                  manual
                    ? t("Simulation", "सिम्युलेशन")
                    : t("Connection alert", "कनेक्शन चेतावनी"),
                  p.via,
                  riskName(r),
                  ...reasons,
                ].join(" · ")
              : "";
            warn(body);
            if (body && change.reason && !manual)
              notify(body, "fogguard-planner");
          })
          .catch((e) => {
            if (active) {
              pop("");
              warn("");
              set({ key: payload, issue: error(e) });
            }
          }),
      90,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [payload, manual, p.via, retry, lostReason, enabled]);
  const current = assessment?.key === payload ? assessment : undefined,
    r = current?.r;
  const choices = r?.alternatives
    ?.filter((x) => Date.parse(x.dep) > now)
    .slice(0, 3);
  function switchMode(value: boolean) {
    if (value === manual) return;
    history.current = {};
    previous.current = undefined;
    warn("");
    set(undefined);
    pop("");
    mode(value);
  }
  return (
    <section className="connectionMonitor col-span-full">
      <div className="railHead">
        <h3>{t("Connection monitor", "कनेक्शन निगरानी")}</h3>
        <label className="modeSelect">
          {t("Tracking mode", "ट्रैकिंग मोड")}
          <span>
            <select
              value={manual ? "manual" : "auto"}
              onChange={(e) => switchMode(e.target.value === "manual")}
            >
              <option value="auto">
                {t("Automatic — Live Tracking", "स्वचालित — लाइव स्थिति")}
              </option>
              <option value="manual">
                {t("Manual — Delay Simulation", "मैन्युअल — देरी सिम्युलेशन")}
              </option>
            </select>
            <ChevronDown size={18} />
          </span>
        </label>
      </div>
      {!manual && (
        <button
          className="link refreshFeed"
          type="button"
          disabled={!enabled || !!pending || waitSeconds > 0}
          onClick={() => request(refresh + 1)}
        >
          {pending
            ? t("Refreshing…", "अपडेट हो रहा है…")
            : t("Refresh status", "स्थिति अपडेट करें")}
          {enabled && !pending && waitSeconds > 0
            ? " · " + waitSeconds + "s"
            : ""}
        </button>
      )}
      <p>
        {manual
          ? t(
              "Manual simulation only. Delays are not saved or sent as live alerts.",
              "केवल मैन्युअल सिम्युलेशन। देरी सहेजी नहीं जाएगी।",
            )
          : enabled
            ? t("RailRadar · Refresh interval", "RailRadar · अपडेट अंतराल") +
              " " +
              config.interval +
              " s · IST"
            : t(
                "Live running status unavailable. Select Manual to enter both delays.",
                "लाइव ट्रैकिंग उपलब्ध नहीं। दोनों देरी मैन्युअल भरें।",
              )}
      </p>
      {manual && (
        <label className="flex gap-2 items-center">
          <input
            type="checkbox"
            checked={!confirmed}
            onChange={(e) => confirmPlatforms(!e.target.checked)}
          />
          {t(
            "Include unknown-platform allowance",
            "अज्ञात प्लेटफ़ॉर्म के लिए समय जोड़ें",
          )}
        </label>
      )}
      <div className="monitorLegs">
        {legs.map(
          ({ x, run, age, delay, dep, arr, from, to, status, platform }, i) => (
            <article key={x.number}>
              <b>
                {x.number} · {x.name}
              </b>
              <small>
                {x.start} → {x.end} ·{" "}
                {manual
                  ? status
                  : enabled
                    ? status
                    : t("Schedule only", "समय सारणी")}
                {platform ? " · PF " + platform : ""}
              </small>
              {manual && (
                <>
                  <label>
                    {i
                      ? t("Second train delay (minutes)", "दूसरी ट्रेन की देरी")
                      : t("First train delay (minutes)", "पहली ट्रेन की देरी")}
                    <input
                      type="number"
                      min="0"
                      max="10080"
                      step="1"
                      value={inputs[i]}
                      placeholder={t("Enter minutes", "मिनट भरें")}
                      onChange={(e) =>
                        edit(
                          inputs.map((n, j) => (j === i ? e.target.value : n)),
                        )
                      }
                    />
                  </label>
                  <input
                    aria-label={
                      i
                        ? t("Second delay slider", "दूसरी देरी स्लाइडर")
                        : t("First delay slider", "पहली देरी स्लाइडर")
                    }
                    type="range"
                    min="0"
                    max="300"
                    value={Math.min(300, Math.max(0, Number(inputs[i]) || 0))}
                    aria-valuetext={
                      inputs[i] === ""
                        ? t("Not entered", "दर्ज नहीं")
                        : Math.min(300, +inputs[i]) + " min"
                    }
                    onChange={(e) =>
                      edit(inputs.map((n, j) => (j === i ? e.target.value : n)))
                    }
                  />
                  <small>
                    {t(
                      "Slider 0–300 min · Enter larger values above",
                      "स्लाइडर 0–300 मिनट · अधिक समय ऊपर भरें",
                    )}
                  </small>
                </>
              )}
              <strong>
                {t("Delay", "देरी")} · {delay == null ? "—" : delay + " min"}
              </strong>
              {(
                [
                  ["dep", dep, from?.actualDep],
                  ["arr", arr, to?.actualArr],
                ] as const
              ).map(([k, expected, actual]) => (
                <div key={k}>
                  <span>
                    {k === "dep"
                      ? t("Departure", "प्रस्थान")
                      : t("Arrival", "आगमन")}
                  </span>
                  <div>
                    {t("Scheduled", "निर्धारित")} · {time(x[k])}
                  </div>
                  <div>
                    {!manual && actual && expected === actual
                      ? t("Actual", "वास्तविक")
                      : t("Expected", "अनुमानित")}{" "}
                    · {expected ? time(expected) : "—"}
                  </div>
                </div>
              ))}
              {!manual && (
                <small>
                  {enabled && delay != null && t("Live · ", "लाइव · ")}
                  {t("Last report", "अंतिम रिपोर्ट")} ·{" "}
                  {run?.stamp
                    ? "RailRadar · " +
                      time(run.stamp) +
                      " IST · " +
                      age +
                      " min " +
                      t("old", "पुराना")
                    : "—"}
                  {delay == null && [left, right][i].last && (
                    <div>
                      {t("Last known delay", "अंतिम ज्ञात देरी")} ·{" "}
                      {[left, right][i].last!.delay} min ·{" "}
                      {time([left, right][i].last!.stamp!)} IST
                    </div>
                  )}
                </small>
              )}
              <Source train={x} />
            </article>
          ),
        )}
      </div>
      <div className="transferFields">
        {children}
        <label>
          {t("Extra uncertainty (min)", "अतिरिक्त अनिश्चितता (मिनट)")}
          <input
            type="number"
            min="0"
            max="10080"
            step="1"
            value={extra}
            onChange={(e) => allow(e.target.value)}
          />
        </label>
      </div>
      {warning && (!ready || r) && (
        <small className="riskNote" role="alert">
          {warning}
        </small>
      )}
      {toast && (
        <div className="riskToast" role="alert">
          <TriangleAlert size={19} />
          {toast}
        </div>
      )}
      <Dashboard
        report={r}
        pending={ready && !current}
        manual={manual}
        change={() => switchMode(true)}
        issue={current?.issue}
        retry={() => again(retry + 1)}
      />
      {r?.alert && (
        <div className="nextService">
          <h4>
            {t("Alternative trains", "अन्य ट्रेनें")} · {p.via} → {p.end}
          </h4>
          {current?.loadingOptions
            ? t("Checking later services…", "अन्य सेवाएँ खोज रहे हैं…")
            : choices?.length
              ? choices.map((next, index) => (
                  <article key={next.number + next.dep}>
                    <b>
                      {index
                        ? t("Later service", "बाद की सेवा")
                        : t("Next feasible train", "अगली संभव ट्रेन")}{" "}
                      · {next.number} {next.name}
                    </b>
                    <p>
                      {p.via} → {p.end} · {time(next.dep)} → {time(next.arr)}{" "}
                      IST · {next.wait} min {t("wait", "प्रतीक्षा")} ·{" "}
                      {next.slack} min {t("spare", "शेष")}
                    </p>
                    <small>
                      {t(
                        "Schedule only. Confirm operation and seats before booking.",
                        "केवल समय सारणी। बुकिंग से पहले सेवा और सीट जाँचें।",
                      )}
                    </small>
                    <Source train={next} /> <Book />
                  </article>
                ))
              : r.alternatives == null
                ? t(
                    "Alternative schedules unavailable.",
                    "अन्य समय सारणी उपलब्ध नहीं।",
                  )
                : t(
                    "No feasible alternative found for this date.",
                    "इस तारीख को अन्य सेवा नहीं मिली।",
                  )}
        </div>
      )}
    </section>
  );
}
function riskName(r: Report) {
  return r.risk === "Safe"
    ? t("Safe", "सुरक्षित")
    : r.risk === "Moderate Risk"
      ? t("At risk", "जोखिम")
      : r.risk === "Unknown"
        ? t("Unknown", "अज्ञात")
        : t("Critical", "गंभीर");
}

function rank(risk?: string) {
  return risk === "Moderate Risk"
    ? 1
    : risk === "High Risk" || risk === "Missed"
      ? 2
      : 0;
}
function headline(risk?: string) {
  if (risk === "Safe")
    return t("Your connection is likely safe.", "आपका कनेक्शन सुरक्षित लगता है।");
  if (rank(risk) === 1)
    return t(
      "Warning: Your connection is at risk.",
      "चेतावनी: आपका कनेक्शन जोखिम में है।",
    );
  if (rank(risk) === 2)
    return t(
      "Critical Warning: You are likely to miss your connecting train.",
      "गंभीर चेतावनी: आपकी अगली ट्रेन छूट सकती है।",
    );
  return t(
    "Unable to assess connection risk due to insufficient train information.",
    "अपर्याप्त जानकारी के कारण कनेक्शन का जोखिम नहीं आँक सकते।",
  );
}
function Dashboard({
  report: r,
  pending,
  manual,
  change,
  issue,
  retry,
}: {
  report?: Report;
  pending: boolean;
  manual: boolean;
  change: () => void;
  issue?: string;
  retry: () => void;
}) {
  const level =
    r?.risk === "Safe"
      ? "safe"
      : rank(r?.risk) === 1
        ? "watch"
        : rank(r?.risk) === 2
          ? "critical"
          : "unknown";
  const Icon = {
    safe: ShieldCheck,
    watch: TriangleAlert,
    critical: OctagonAlert,
    unknown: CircleHelp,
  }[level];
  const known = r && level !== "unknown";
  return (
    <section
      className="riskBoard"
      data-level={level}
      data-risk={r?.risk || "Unknown"}
      aria-live="polite"
      aria-busy={pending}
    >
      <div className="riskHeadline">
        <Icon size={28} />
        <div>
          <strong>
            {r ? riskName(r) : t("Unknown", "अज्ञात")} ·{" "}
            {manual ? t("Simulation", "सिम्युलेशन") : t("Automatic", "स्वचालित")}
          </strong>
          <h3>
            {pending
              ? t("Updating connection risk…", "जोखिम अपडेट हो रहा है…")
              : headline(r?.risk)}
          </h3>
        </div>
        {known && (
          <div className="marginValue">
            <b>{r.safetyMargin} min</b>
            <small>{t("Safety margin", "सुरक्षा समय")}</small>
          </div>
        )}
      </div>
      {known ? (
        <>
          <dl>
            {[
              [t("Expected arrival", "अनुमानित आगमन"), time(r.arrival)],
              [t("Expected departure", "अनुमानित प्रस्थान"), time(r.departure)],
              [t("Available time", "उपलब्ध समय"), r.available + " min"],
              [
                t("Required incl. buffer", "सुरक्षा सहित आवश्यक"),
                r.required + " min",
              ],
              [t("Safety buffer", "सुरक्षा समय"), r.buffer + " min"],
              [t("Uncertainty", "अनिश्चितता"), r.spread + " min"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p>
            {r.available} − {r.required} − {r.spread} = {r.safetyMargin} min ·{" "}
            {level === "safe"
              ? t(
                  "Confirm the platform when you arrive.",
                  "पहुँचने पर प्लेटफ़ॉर्म जाँचें।",
                )
              : level === "watch"
                ? t(
                    "Little time remains after the transfer and uncertainty allowance. Confirm platforms and keep a backup ready.",
                    "बदलाव के बाद कम समय है। प्लेटफ़ॉर्म और विकल्प जाँचें।",
                  )
                : t(
                    "There is no spare time after transfer and uncertainty. Choose a later service.",
                    "बदलाव के लिए समय अपर्याप्त है। अगली ट्रेन चुनें।",
                  )}
          </p>
        </>
      ) : (
        !pending && (
          <div>
            {issue ? (
              <>
                {issue}{" "}
                <button type="button" className="link" onClick={retry}>
                  {t("Retry", "पुनः प्रयास")}
                </button>
              </>
            ) : manual ? (
              t(
                "Enter both delays, transfer times and uncertainty in whole minutes.",
                "दोनों देरी और बदलाव का समय भरें।",
              )
            ) : (
              <button type="button" className="link" onClick={change}>
                {t("Switch to Manual Delay Simulation", "मैन्युअल सिम्युलेशन चुनें")} →
              </button>
            )}
          </div>
        )
      )}
    </section>
  );
}
