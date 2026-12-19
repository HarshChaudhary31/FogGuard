import { Combo } from "./Combo";
import { ConnectionMonitor } from "./ConnectionMonitor";
import { snapshot, dateIST } from "./snapshot";
import { useEffect, useState } from "react";
import {
  api,
  time,
  type Fields,
  type Row,
  type Train,
  type Report,
} from "./api";
import { t, error, go, hi } from "./main";
import {
  Book,
  duration,
  Pick,
  Trip,
  Weather,
  Suggestions,
  useConfig,
  lookup,
} from "./railway";
function RailLinks() {
  return (
    <nav className="railLinks">
      <a
        href="https://www.irctc.co.in/nget/train-search"
        target="_blank"
        rel="noreferrer"
      >
        {t("Book on IRCTC ↗", "IRCTC पर बुक करें ↗")}
      </a>
      <a
        href="https://enquiry.indianrail.gov.in/mntes/"
        target="_blank"
        rel="noreferrer"
      >
        {t("Check live status on NTES ↗", "NTES पर स्थिति देखें ↗")}
      </a>
    </nav>
  );
}
function Service({
  label,
  start,
  end,
  day,
  value,
  on,
  load,
  rows,
  first,
  required,
}: {
  label: string;
  start: string;
  end: string;
  day: string;
  value: string;
  on: (s: string) => void;
  load: (r: Train[]) => void;
  rows: Train[];
  first?: Train;
  required: number;
}) {
  const [msg, say] = useState(""),
    [query, filter] = useState(""),
    [retry, again] = useState(0);
  useEffect(() => {
    load([]);
    filter("");
    say("");
    if (!start || !end || !day) return;
    let active = true;
    say(t("Looking up trains…", "ट्रेन खोज रहे हैं…"));
    lookup<Train[]>("between", { start, end, day })
      .then((x) => {
        if (!active) return;
        load(x.sort((a, b) => Date.parse(a.dep) - Date.parse(b.dep)));
        say(
          x.length
            ? ""
            : t(
                "No matching stops in this timetable. Try another date or transfer station.",
                "इस समय सारणी में ट्रेन नहीं मिली। तारीख या स्टेशन बदलें।",
              ),
        );
      })
      .catch((e) => active && say(error(e)));
    return () => {
      active = false;
    };
  }, [start, end, day, load, retry]);
  const matches = rows.filter((x) =>
    (x.number + " " + x.name)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const chosen = rows.find((x) => x.number === value);
  const missing = !start || !end || !day;
  const options = matches.map((x) => {
    const gap = first ? (Date.parse(x.dep) - Date.parse(first.arr)) / 60000 : 0;
    const reason =
      Date.parse(x.dep) <= Date.now()
        ? t("Departed by schedule", "समय निकल गया")
        : first?.number === x.number
          ? t("Same train", "वही ट्रेन")
          : first && gap <= 0
            ? t("Departs before or at arrival", "आगमन से पहले या उसी समय प्रस्थान")
            : first && (gap < required || gap > 2880)
              ? t("Outside transfer window", "बदलाव संभव नहीं")
              : "";
    return {
      id: x.number,
      label: x.number + " · " + x.name,
      disabled: !!reason,
      detail:
        time(x.dep) +
        " → " +
        time(x.arr) +
        " IST" +
        (reason
          ? " · " + reason
          : first
            ? " · " + gap + t(" min to change", " मिनट बदलाव के लिए")
            : ""),
    };
  });
  const hint = missing
    ? t("Select stations and date first", "पहले स्टेशन और तारीख चुनें")
    : msg || t("Train name or number", "ट्रेन का नाम या नंबर");
  return (
    <div className="serviceSelect">
      <Combo
        train
        label={label}
        value={value}
        display={chosen ? chosen.number + " · " + chosen.name : ""}
        placeholder={hint}
        disabled={missing}
        options={options}
        onChange={filter}
        onChoose={on}
        message={msg || t("No train matches your search.", "कोई ट्रेन नहीं मिली।")}
      />
      <small>
        {msg ? (
          <>
            {msg}{" "}
            <button
              className="link"
              type="button"
              onClick={() => again(retry + 1)}
            >
              ↻
            </button>
          </>
        ) : chosen ? (
          <>
            {time(chosen.dep)} → {time(chosen.arr)} IST{" "}
            {chosen.km ? " · " + chosen.km + " km" : ""}
          </>
        ) : missing ? (
          hint
        ) : (
          start + " → " + end + " · " + rows.length + t(" trains", " ट्रेनें")
        )}
      </small>
    </div>
  );
}
export function Planner({
  sim,
  row,
  signed,
}: {
  signed: boolean;
  sim: boolean;
  row?: Row;
}) {
  const config = useConfig();
  const [, , , start, end, date] = location.hash.split("/");
  const [p, set] = useState<Fields>(
      row?.p ||
        (sim
          ? {}
          : {
              start,
              end,
              day: date || dateIST(Date.now()),
              next: date || dateIST(Date.now()),
              walk: 5,
              change: 3,
              access: 0,
            }),
    ),
    [report, show] = useState<Report>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const val = (k: string) => String(p[k] ?? "");
  const [one, setOne] = useState<Train[]>([]),
    [two, setTwo] = useState<Train[]>([]);
  const first = one.find((x) => x.number === p.one),
    second = two.find((x) => x.number === p.two);
  const required =
    Number(p.walk) +
    Number(p.change) +
    Number(p.access) +
    (config?.buffer ?? 0);
  const gap =
    first && second
      ? (Date.parse(second.dep) - Date.parse(first.arr)) / 60000
      : 0;
  const ready =
    !!config &&
    !!first &&
    !!second &&
    first.number !== second.number &&
    gap > 0 &&
    gap >= required &&
    gap <= 2880 &&
    Date.parse(first.dep) > Date.now();
  function update(k: string, v: string | number | boolean) {
    set({
      ...p,
      ...(!sim && ["start", "via", "day"].includes(k) ? { one: "" } : {}),
      ...(!sim && ["via", "end", "next"].includes(k) ? { two: "" } : {}),
      ...(!sim &&
      k === "day" &&
      (!val("next") || val("next") === val("day") || val("next") < String(v))
        ? { next: v, two: "" }
        : {}),
      ...(!sim && ["one", "start", "day"].includes(k) ? { two: "" } : {}),
      [k]: v,
    });
  }
  function input(k: string, label: string, type = "number") {
    return (
      <label key={k}>
        {label}
        {type === "number" ? t(" (min)", " (मिनट)") : ""}
        <input
          type={type}
          disabled={k === "age" && !!p.missing}
          required={type !== "text"}
          min={
            type === "date"
              ? k === "next" && val("day")
                ? val("day")
                : dateIST(Date.now())
              : type === "number"
                ? 0
                : undefined
          }
          max={type === "number" ? 10080 : undefined}
          value={val(k)}
          onChange={(e) =>
            update(
              k,
              type === "text"
                ? e.target.value.toUpperCase()
                : type === "number" && e.target.value !== ""
                  ? Number(e.target.value)
                  : e.target.value,
            )
          }
        />
      </label>
    );
  }
  useEffect(() => {
    if (!sim) return;
    let active = true;
    show(undefined);
    say("");
    wait(false);
    if (
      [
        "arrival",
        "departure",
        "first",
        "second",
        ...(p.missing ? [] : ["age"]),
        "walk",
        "change",
        "access",
      ].some((k) => p[k] === undefined || p[k] === "")
    )
      return;
    wait(true);
    const timer = setTimeout(
      () =>
        api<Report>("simulate", p.missing ? { ...p, age: null } : p)
          .then((r) => active && show(r))
          .catch((e) => active && say(error(e)))
          .finally(() => active && wait(false)),
      300,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [p, sim]);
  const transfer = (
    <>
      {" "}
      {!sim && (
        <div className="railHead col-span-full">
          <strong>03　{t("Transfer time", "बदलाव का समय")}</strong>
          <small>
            {config
              ? config.buffer +
                t(" min safety buffer included", " मिनट सुरक्षा समय सहित")
              : t(
                  "Waiting for transfer rules. Reload if unavailable.",
                  "सुरक्षा नियम लोड हो रहे हैं।",
                )}
          </small>
        </div>
      )}
      {input("walk", t("Walking time", "पैदल समय"))}
      {input("change", t("Platform change", "प्लेटफ़ॉर्म बदलाव"))}
      {input("access", t("Accessibility allowance", "अतिरिक्त सहायता समय"))}
    </>
  );
  return (
    <div className={sim ? "grid lg:grid-cols-2 gap-5 items-start" : ""}>
      <form
        className={"panel grid sm:grid-cols-2 gap-5 " + (sim ? "" : "railPlan")}
        onSubmit={async (e) => {
          e.preventDefault();
          if (sim || !ready || !signed || busy) return;
          wait(true);
          try {
            const x = await api<Row>("save", {
              ...p,
              requestId,
              id: row?.id,
              version: row?.version,
            });
            go("track/" + x.id);
          } catch (e) {
            say(error(e));
          } finally {
            wait(false);
          }
        }}
      >
        <p className="col-span-full">
          {sim
            ? t(
                "Simulation only · IST · No emails will be sent.",
                "केवल सिम्युलेशन · IST · ईमेल नहीं भेजे जाएँगे।",
              )
            : t(
                "Choose a station from each list. The connection is where you change trains. Times are in IST.",
                "खोज से स्टेशन चुनें। समय IST में है।",
              )}
        </p>
        {sim ? (
          <>
            {input(
              "arrival",
              t("Scheduled arrival", "निर्धारित आगमन"),
              "datetime-local",
            )}
            {input(
              "departure",
              t("Scheduled departure", "निर्धारित प्रस्थान"),
              "datetime-local",
            )}
            {input("first", t("First train delay", "पहली ट्रेन की देरी"))}
            {input("second", t("Connecting train delay", "दूसरी ट्रेन की देरी"))}
            {input("age", t("Update age", "अपडेट की उम्र"))}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!p.missing}
                onChange={(e) => update("missing", e.target.checked)}
              />
              {t("Updates unavailable", "अपडेट उपलब्ध नहीं")}
            </label>
          </>
        ) : (
          <>
            <div className="railHead col-span-full">
              <strong>01　{t("Your route", "यात्रा मार्ग")}</strong>
              <RailLinks />
            </div>
            <div className="railStops col-span-full">
              {["start", "via", "end"].map((k, i) => (
                <Pick
                  key={k}
                  label={
                    [
                      t("Boarding station", "प्रस्थान स्टेशन"),
                      t("Change trains at", "बदलाव स्टेशन"),
                      t("Destination", "गंतव्य"),
                    ][i]
                  }
                  value={val(k)}
                  on={(v) => update(k, v)}
                />
              ))}
            </div>
            <Suggestions p={p} apply={set} />
            {input("day", t("Boarding date", "यात्रा दिनांक"), "date")}
            {input(
              "next",
              t("Connection departure date", "दूसरी ट्रेन की तारीख"),
              "date",
            )}
            <div className="col-span-full railHead">
              <strong>02　{t("Choose your trains", "अपनी ट्रेनें चुनें")}</strong>
            </div>
            {(one[0]?.offline || two[0]?.offline) && (
              <p className="railNotice col-span-full">
                {t(
                  "Community timetable · Times and stops may be outdated. Confirm both trains on IRCTC before travel.",
                  "सामुदायिक समय सारणी · यात्रा से पहले IRCTC पर समय और ठहराव जाँचें।",
                )}
              </p>
            )}
            {["one", "two"].map((k, i) => (
              <Service
                load={i ? setTwo : setOne}
                rows={i ? two : one}
                first={i ? first : undefined}
                required={required}
                key={k}
                label={
                  i
                    ? t("Second train", "दूसरी ट्रेन")
                    : t("First train", "पहली ट्रेन")
                }
                start={val(i ? "via" : "start")}
                end={val(i ? "end" : "via")}
                day={val(i ? "next" : "day")}
                value={val(k)}
                on={(v) => update(k, v)}
              />
            ))}
          </>
        )}
        {!sim && first && second && config && gap > 0 ? (
          <ConnectionMonitor
            key={[
              first.number,
              first.dep,
              second.number,
              second.dep,
              p.via,
            ].join("/")}
            a={first}
            b={second}
            p={p}
            config={config}
          >
            {transfer}
          </ConnectionMonitor>
        ) : (
          transfer
        )}
        {sim ? (
          <>
            <label className="col-span-full flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!p.platforms}
                onChange={(e) => update("platforms", e.target.checked)}
              />
              {t("Both platforms known", "दोनों प्लेटफ़ॉर्म ज्ञात हैं")}
            </label>
            {input(
              "via",
              t("Optional connection code", "बदलाव कोड (वैकल्पिक)"),
              "text",
            )}
            {input(
              "end",
              t("Optional destination code", "गंतव्य कोड (वैकल्पिक)"),
              "text",
            )}
            {input(
              "two",
              t("Exclude train number (optional)", "ट्रेन नंबर हटाएँ (वैकल्पिक)"),
              "text",
            )}
          </>
        ) : (
          <>
            {(!first || !second || !ready) && (
              <section className="railSummary col-span-full" aria-live="polite">
                <strong>
                  {first && second
                    ? ready
                      ? gap -
                        required +
                        t(" min scheduled spare", " मिनट निर्धारित शेष")
                      : t("Choose a different connection", "दूसरा कनेक्शन चुनें")
                    : t(
                        "Select both trains to check your connection",
                        "दोनों ट्रेनें चुनें",
                      )}
                </strong>
                <span>
                  {first && second
                    ? gap + t(" min between trains · ", " मिनट अंतर · ")
                    : ""}
                  {required} {t("min needed", "मिनट आवश्यक")}
                </span>
                {first?.km != null && second?.km != null && (
                  <span>
                    {(first.km + second.km).toFixed(1)} km ·{" "}
                    {t("by rail", "रेल दूरी")}
                  </span>
                )}
              </section>
            )}
            {first && second && (
              <>
                <Trip a={first} b={second} />
                <Weather codes={[val("start"), val("via"), val("end")]} />
              </>
            )}
            {!signed ? (
              <a href="#/login" className="btn col-span-full">
                {t("Sign in to save", "सहेजने के लिए साइन इन")}
              </a>
            ) : (
              <button className="col-span-full" disabled={busy || !ready}>
                {busy ? "…" : t("Save journey", "यात्रा सहेजें")}
              </button>
            )}
          </>
        )}
        {msg && (
          <p role="alert" className="col-span-full">
            {msg}
          </p>
        )}
      </form>
      {sim &&
        (busy ? (
          <div className="panel animate-pulse h-48" />
        ) : report ? (
          <Result r={report} alt />
        ) : (
          <section className="panel">
            <h3>{t("Connection assessment", "कनेक्शन आकलन")}</h3>
            <p>
              {t(
                "Enter both dates and all minute values. Use zero where no extra time applies.",
                "दोनों तारीखें और सभी समय भरें। अतिरिक्त समय न होने पर शून्य भरें।",
              )}
            </p>
          </section>
        ))}
    </div>
  );
}
export function Result({
  r,
  row,
  alt,
}: {
  r?: Report;
  row?: Row;
  alt?: boolean;
}) {
  const [clock, set] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  r = snapshot(r, row?.phase, clock);
  const why: Record<string, string> = {
    missing: t("Running information unavailable.", "स्थिति उपलब्ध नहीं है।"),
    stale: t("Updates too old to assess.", "जानकारी बहुत पुरानी है।"),
    order: t(
      "Departure is at or before arrival.",
      "प्रस्थान आगमन से पहले या उसी समय है।",
    ),
    tight: t(
      "Little or no time remains after transfer and uncertainty.",
      "बदलाव और अनिश्चितता के बाद समय कम है।",
    ),
    limited: t(
      "Little safety margin remains and confidence is limited.",
      "अतिरिक्त समय कम है और अनुमान पर भरोसा सीमित है।",
    ),
    small: t("Only a small reserve remains.", "अतिरिक्त समय कम है।"),
    enough: t(
      "Transfer time and uncertainty are covered.",
      "बदलाव और अनिश्चितता के लिए पर्याप्त समय है।",
    ),
  };
  const hindi: Record<string, string> = {
    Safe: "सुरक्षित",
    Unknown: "अज्ञात",
    "Moderate Risk": "मध्यम जोखिम",
    "High Risk": "उच्च जोखिम",
    Missed: "छूटी",
    Limited: "सीमित",
    High: "उच्च",
    Low: "कम",
    Unavailable: "अनुपलब्ध",
  };
  const tr = (x: string) => (hi ? hindi[x] || x : x);
  return (
    <section aria-live="polite" className="panel grid gap-4">
      {row && (
        <>
          <RailLinks />
          {[row.first, row.second].map((train, i) => {
            const obs = row.running?.[i] || r?.observations?.[i];
            return (
              <article className="railLeg" key={train.number}>
                <b>
                  {train.number} · {train.name}
                </b>
                <span>
                  {train.fromName || String(i ? row.p.via : row.p.start)} →{" "}
                  {train.toName || String(i ? row.p.end : row.p.via)}{" "}
                  {train.km != null && (
                    <>
                      {" "}
                      · {train.km} km {t("by rail", "रेल दूरी")}
                    </>
                  )}
                </span>
                <span>
                  {time(train.dep)} → {time(train.arr)} IST
                </span>
                {train.offline && (
                  <small>
                    {t(
                      "Community schedule · Verify on IRCTC",
                      "सामुदायिक समय · IRCTC पर जाँचें",
                    )}
                  </small>
                )}
                {obs ? (
                  <strong>
                    RailRadar ·{" "}
                    {r?.risk === "Unknown"
                      ? t("Last known", "अंतिम जानकारी")
                      : obs.status}{" "}
                    ·{" "}
                    {Math.max(
                      0,
                      Math.floor((clock - Date.parse(obs.stamp)) / 60000),
                    )}{" "}
                    min {t("old", "पुराना")} · +{obs.delay} min{" "}
                    {"lastStation" in obs && !!obs.lastStation && (
                      <>
                        {" "}
                        · {t("Last reported", "पिछला स्टेशन")}{" "}
                        {String(obs.lastStation)}
                      </>
                    )}{" "}
                    · {time(obs.stamp)}
                  </strong>
                ) : (
                  row.liveEnabled !== undefined && (
                    <small>
                      {t("Live delay unavailable", "लाइव देरी उपलब्ध नहीं")}
                    </small>
                  )
                )}
              </article>
            );
          })}
          <p>
            {row.phase} · {t("Last saved snapshot", "अंतिम रिकॉर्ड")}{" "}
            {time(r?.assessed || row.updated)} IST
          </p>
          <p>
            {row.first.name} {row.first.number} · {time(row.first.arr)} →{" "}
            {row.second.name} {row.second.number} · {time(row.second.dep)}
          </p>
        </>
      )}
      {!r ? (
        <p>
          {row?.liveEnabled === false
            ? t(
                "Live feed disconnected. Use NTES to check position and delay.",
                "लाइव सेवा बंद है। स्थिति और देरी NTES पर देखें।",
              )
            : t(
                "Awaiting monitoring window or first update.",
                "पहले अपडेट की प्रतीक्षा है।",
              )}
        </p>
      ) : (
        <>
          <h2 className="risk" data-risk={r.risk}>
            {r.risk === "Unknown"
              ? t("Insufficient data", "अपर्याप्त जानकारी")
              : r.risk === "Missed"
                ? t("Missed connection projected", "कनेक्शन छूटने का अनुमान")
                : tr(r.risk)}
          </h2>
          {r.fog && (
            <p>
              {t(
                "Reduced visibility limits confidence. No delay minutes were added for weather.",
                "कम दृश्यता से अनिश्चितता है। मौसम के लिए देरी नहीं जोड़ी गई।",
              )}{" "}
              {r.weatherStamp && time(r.weatherStamp)} · Open-Meteo
            </p>
          )}
          <p>
            {r.risk === "Safe"
              ? t(
                  "Check your platform again on arrival.",
                  "पहुँचने पर प्लेटफ़ॉर्म दोबारा जाँचें।",
                )
              : r.risk === "Unknown"
                ? t(
                    "Check NTES or ask station staff before relying on this transfer.",
                    "NTES या स्टेशन कर्मचारी से पुष्टि करें।",
                  )
                : r.risk === "Moderate Risk"
                  ? t(
                      "Confirm the platform now and keep another service in mind.",
                      "प्लेटफ़ॉर्म और विकल्प जाँचें।",
                    )
                  : t(
                      "Check alternative trains and speak to station staff. Do not rush across tracks.",
                      "दूसरी ट्रेन देखें और स्टेशन कर्मचारी से पूछें। पटरी पार न करें।",
                    )}
          </p>
          <p>{why[r.reason]}</p>
          {r.arrival && r.risk !== "Unknown" && (
            <>
              <h3>
                {r.available} − {r.required} − {r.spread} ={" "}
                {r.safetyMargin ?? r.margin - r.spread}{" "}
                {t("min margin", "मिनट शेष")}
              </h3>
              <p>
                {t(
                  "Available − required (with buffer) − uncertainty",
                  "उपलब्ध − आवश्यक − अनिश्चितता",
                )}{" "}
                · {t("Uncertainty", "अनिश्चितता")} ±{r.spread} min
              </p>
              <p>
                {t("Data confidence", "डेटा विश्वसनीयता")} · {tr(r.confidence)} ·{" "}
                {r.age} min {t("old at assessment", "पुराना")}
              </p>
              {[r.arrival, r.departure].map((v, i) => {
                const o = r.observations?.[i];
                return (
                  <details key={i}>
                    <summary>
                      {i ? t("Departure", "प्रस्थान") : t("Arrival", "आगमन")} ·{" "}
                      {time(v)} IST {o?.actual ? "✓" : "≈"}
                    </summary>
                    {time(
                      new Date(+new Date(v) - r.spread * 60000).toISOString(),
                    )}{" "}
                    –{" "}
                    {time(
                      new Date(+new Date(v) + r.spread * 60000).toISOString(),
                    )}
                    {o && (
                      <p>
                        {o.status} · +{o.delay} min · PF {o.platform || "—"} ·{" "}
                        {time(o.stamp)} ·{" "}
                        {o.actual
                          ? t("Observed", "दर्ज")
                          : t(
                              "Projected from current delay",
                              "वर्तमान देरी से अनुमानित",
                            )}
                      </p>
                    )}
                  </details>
                );
              })}
              {row &&
                row.phase === "active" &&
                r.risk !== "Unknown" &&
                Date.parse(r.departure) > clock && (
                  <p>
                    {t(
                      "Minutes to projected departure",
                      "अनुमानित प्रस्थान तक मिनट",
                    )}{" "}
                    · {Math.floor((Date.parse(r.departure) - clock) / 60000)}
                  </p>
                )}
            </>
          )}
          {!row && (
            <b>
              {r.alert
                ? t("Would trigger an alert", "सूचना सक्रिय होती")
                : t("No alert triggered", "सूचना सक्रिय नहीं हुई")}
            </b>
          )}
          {alt && r.alert && (
            <>
              <h3>
                {t(
                  "Alternative schedules · seats unverified",
                  "अन्य समय सारणी · सीट अपुष्ट",
                )}
              </h3>
              {r.alternatives == null
                ? t(
                    "Schedules unavailable. Check station codes and provider access.",
                    "समय सारणी उपलब्ध नहीं है।",
                  )
                : r.alternatives
                    .filter((x) => Date.parse(x.dep) > clock)
                    .map((x) => (
                      <p key={x.number + x.dep}>
                        {x.projected
                          ? t("Projected", "अनुमानित")
                          : x.offline
                            ? t(
                                "Community timetable · verify service",
                                "सामुदायिक समय सारणी · जाँचें",
                              )
                            : t("Scheduled", "निर्धारित")}{" "}
                        · {x.number} {x.name} · {time(x.dep)} → {time(x.arr)} ·{" "}
                        {x.start} → {x.end} ·{" "}
                        {x.wait != null && (
                          <>
                            {x.wait} min {t("wait", "प्रतीक्षा")} ·{" "}
                          </>
                        )}
                        {x.scheduledDep && (
                          <>
                            {t("Scheduled", "निर्धारित")} {time(x.scheduledDep)}{" "}
                            ·{" "}
                          </>
                        )}
                        {x.observedAt
                          ? time(x.observedAt)
                          : x.sourceDate || (x.fetched && time(x.fetched))}{" "}
                        · {x.slack}{" "}
                        {t("min spare after transfer", "मिनट अतिरिक्त")} ·{" "}
                        {duration(x.dep, x.arr)} · <Book />
                      </p>
                    ))}
              {r.alternatives &&
                !r.alternatives.some((x) => Date.parse(x.dep) > clock) &&
                t("No feasible departures found.", "कोई उपयुक्त ट्रेन नहीं मिली।")}
            </>
          )}
          {alt &&
            row &&
            !r.alert &&
            t(
              "Alternatives are checked when risk rises.",
              "जोखिम बढ़ने पर अन्य ट्रेनें जाँची जाएँगी।",
            )}
        </>
      )}
    </section>
  );
}
