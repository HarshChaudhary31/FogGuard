import { useEffect, useRef, useState } from "react";
import { ArrowRight, BellRing, ShieldCheck, TrainFront } from "lucide-react";
import { api, time, type Report } from "./api";
import { t, error } from "./main";
import { dateIST } from "./snapshot";
import { transition, notify, type Memory } from "./alerts";
import "./demo.css";

function initial() {
  const day = dateIST(Date.now());
  return {
    start: "Pine Vale",
    via: "Orchard Junction",
    end: "Lake Hill",
    one: "FG-A · Alpine Local",
    two: "FG-B · Lake Express",
    arrival: day + "T18:00",
    departure: day + "T18:45",
    first: 0,
    second: 0,
    age: 2,
    age2: 2,
    walk: 5,
    change: 7,
    access: 0,
    buffer: 5,
    extra: 0,
    inPlatform: "2",
    outPlatform: "4",
    missing: false,
  };
}
type Input = ReturnType<typeof initial>;
type Assessment = Report & {
  clock: string;
  transfer: number;
  buffer: number;
  change: number;
  known: boolean;
  staleAfter: number;
  freshFor: number;
  significant: number;
  cooldown: number;
  safetyMargin: number;
};
const scenarios: [string, string, Partial<Input>][] = [
  ["Safe", "सुरक्षित", {}],
  ["Tight", "कम समय", { first: 19 }],
  ["Missed", "छूटी", { first: 50 }],
  ["Missing updates", "अपडेट नहीं", { missing: true }],
  ["Stale updates", "पुराना डेटा", { age: 40 }],
  [
    "Platform change",
    "प्लेटफ़ॉर्म बदला",
    { first: 19, change: 15, outPlatform: "9" },
  ],
  ["Alternative service", "अन्य ट्रेन", { first: 32 }],
];
export function Demo() {
  const [p, set] = useState(initial),
    [selected, select] = useState(0),
    [result, show] = useState<Assessment>(),
    [issue, say] = useState(""),
    [retry, again] = useState(0);
  const [log, record] = useState<string[]>([]),
    history = useRef<Memory>({});
  const [permission, permit] = useState(
    typeof Notification === "undefined"
      ? "unsupported"
      : (Notification.permission as string),
  );
  useEffect(() => {
    let alive = true;
    show(undefined);
    say("");
    if (
      Object.values(p).some(
        (x) => typeof x === "number" && !Number.isFinite(x),
      ) ||
      [p.start, p.via, p.end, p.one, p.two, p.arrival, p.departure].some(
        (x) => !x.trim(),
      )
    ) {
      say(
        t(
          "Complete both legs and minute fields.",
          "दोनों यात्राएँ और सभी मिनट भरें।",
        ),
      );
      return;
    }
    if (
      new Set([p.start, p.via, p.end].map((x) => x.trim().toLowerCase()))
        .size !== 3 ||
      p.one.trim().toLowerCase() === p.two.trim().toLowerCase()
    ) {
      say(
        t(
          "Choose three distinct stations and two different trains.",
          "तीन अलग स्टेशन व दो अलग ट्रेनें चुनें।",
        ),
      );
      return;
    }
    if (p.departure <= p.arrival) {
      say(
        t(
          "Departure must follow arrival. For overnight transfers select the next date.",
          "प्रस्थान आगमन के बाद रखें। आधी रात के बाद अगली तारीख चुनें।",
        ),
      );
      return;
    }
    const timer = setTimeout(
      () =>
        api<Assessment>("simulate", { ...p, demo: true })
          .then((r) => {
            if (!alive) return;
            show(r);
            const { memory, reason } = transition(
              history.current,
              { ...r, first: p.first, second: p.second },
              Date.now(),
            );
            history.current = memory;
            if (reason) {
              const messages: Record<string, string> = {
                departure: t(
                  "The connecting train’s expected departure changed.",
                  "अगली ट्रेन का अनुमानित प्रस्थान बदला।",
                ),
                platform: t(
                  "Platform change adds transfer time.",
                  "प्लेटफ़ॉर्म बदलने से अधिक समय लगेगा।",
                ),
                delay: t(
                  "The incoming delay has increased.",
                  "पहली ट्रेन की देरी बढ़ी।",
                ),
                missing: t(
                  "Running updates lost. Confirm before travelling.",
                  "स्थिति उपलब्ध नहीं। यात्रा से पहले पुष्टि करें।",
                ),
                stale: t(
                  "Reports are stale. Check station information.",
                  "जानकारी पुरानी है। स्टेशन पर जाँचें।",
                ),
                order: t(
                  "The onward train may leave before you arrive.",
                  "पहुंचने से पहले अगली ट्रेन छूट सकती है।",
                ),
                tight: t(
                  "Too little time to transfer. Check alternatives.",
                  "समय कम है। विकल्प देखें।",
                ),
              };
              const message =
                severity(r) +
                " · " +
                (messages[reason] ||
                  t(
                    "Little safety margin remains after transfer.",
                    "बदलाव के बाद बहुत कम अतिरिक्त समय बचा है।",
                  ));
              record((old) => [message, ...old].slice(0, 8));
              if (
                !notify(
                  t("Simulation · ", "सिम्युलेशन · ") + message,
                  "fogguard-demo",
                )
              )
                permit("unsupported");
            }
          })
          .catch((e) => {
            if (alive) say(error(e));
          }),
      160,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [p, retry]);
  function field(k: keyof Input, label: string, type = "number") {
    return (
      <label>
        {label}
        <input
          type={type}
          min={type === "number" ? 0 : undefined}
          max={type === "number" ? 10080 : undefined}
          value={Number.isNaN(p[k]) ? "" : String(p[k])}
          onChange={(e) => {
            select(-1);
            set({
              ...p,
              [k]: type === "number" ? e.target.valueAsNumber : e.target.value,
            });
          }}
        />
      </label>
    );
  }
  const r = result;
  return (
    <div className="demo">
      <div className="demoIntro">
        <b>
          <TrainFront size={20} />
          {t("Guest simulation", "अतिथि सिम्युलेशन")}
        </b>
        {t(
          "Fictional trains and stations · IST · No tickets or emails",
          "काल्पनिक ट्रेनें और स्टेशन · IST · कोई टिकट या ईमेल नहीं",
        )}
      </div>
      <div className="scenario">
        {scenarios.map(([en, hi, values], i) => (
          <button
            key={en}
            aria-pressed={selected === i}
            onClick={() => {
              select(i);
              set({ ...initial(), ...values });
            }}
          >
            {t(en, hi)}
          </button>
        ))}
      </div>
      <div className="workbench">
        <section className="panel controls">
          <h2>{t("Your connection", "आपका कनेक्शन")}</h2>
          <div className="demoRoute">
            {p.start}
            <ArrowRight size={16} />
            <strong>{p.via}</strong>
            <ArrowRight size={16} />
            {p.end}
          </div>
          <details>
            <summary>
              {t("Edit trains and stations", "ट्रेन और स्टेशन बदलें")}
            </summary>
            <div className="pairs">
              {field("one", t("First train", "पहली ट्रेन"), "text")}
              {field("two", t("Second train", "दूसरी ट्रेन"), "text")}
              {field("start", t("Origin", "प्रस्थान"), "text")}
              {field("end", t("Destination", "गंतव्य"), "text")}
              {field("via", t("Shared interchange", "बदलाव स्टेशन"), "text")}
            </div>
          </details>
          <div className="pairs">
            {field(
              "arrival",
              t("Scheduled arrival", "निर्धारित आगमन"),
              "datetime-local",
            )}
            {field(
              "departure",
              t("Scheduled departure", "निर्धारित प्रस्थान"),
              "datetime-local",
            )}
            {field("first", t("Inbound delay (min)", "पहली देरी (मिनट)"))}
            {field("second", t("Onward delay (min)", "दूसरी देरी (मिनट)"))}
            {field("inPlatform", t("Arrival platform", "आगमन प्लेटफ़ॉर्म"), "text")}
            {field(
              "outPlatform",
              t("Departure platform", "प्रस्थान प्लेटफ़ॉर्म"),
              "text",
            )}
            {field("walk", t("Walking (min)", "पैदल (मिनट)"))}
            {field("change", t("Change platforms (min)", "बदलाव (मिनट)"))}
            {field("access", t("Mobility allowance", "सहायता समय"))}
            {field("buffer", t("Safety buffer", "सुरक्षा समय"))}
            {field("age", t("Inbound report age", "पहली रिपोर्ट की उम्र"))}
            {field("age2", t("Onward report age", "दूसरी रिपोर्ट की उम्र"))}
            {field("extra", t("Extra uncertainty", "अतिरिक्त अनिश्चितता"))}
            <label className="missing">
              <input
                type="checkbox"
                checked={p.missing}
                onChange={(e) => {
                  set({ ...p, missing: e.target.checked });
                  select(-1);
                }}
              />
              {t("Missing reports", "रिपोर्ट नहीं")}
            </label>
          </div>
          <small>
            {t(
              "All allowances and report ages are in minutes. Transfer times are editable estimates. Leave unknown platforms blank.",
              "समय मिनटों में है। बदलाव समय अनुमान है। अज्ञात प्लेटफ़ॉर्म खाली रखें।",
            )}
          </small>
          <a href="#/simulator/manual">
            {t("Open manual calculator", "मैन्युअल कैलकुलेटर खोलें")} →
          </a>
        </section>
        <div className="readout">
          {issue ? (
            <div role="alert" className="panel">
              {issue}{" "}
              <button className="link" onClick={() => again(retry + 1)}>
                {t("Retry", "दोबारा प्रयास")}
              </button>
            </div>
          ) : !r ? (
            <div className="panel" role="status">
              {t("Calculating…", "गणना जारी…")}
            </div>
          ) : (
            <>
              <section
                className="panel verdict"
                data-level={r.risk}
                aria-live="polite"
              >
                <div className="railHead">
                  <h2>
                    <ShieldCheck />
                    {severity(r)}
                  </h2>
                  <strong>
                    {r.risk === "Unknown"
                      ? "—"
                      : (r.safetyMargin > 0 ? "+" : "") +
                        r.safetyMargin +
                        " min"}
                  </strong>
                </div>
                <p>
                  {r.reason === "missing"
                    ? t(
                        "No reports. Neither delay is assumed to be zero.",
                        "रिपोर्ट नहीं है। समय पर चलना नहीं माना गया।",
                      )
                    : r.reason === "stale"
                      ? t(
                          "Stale reports. Verify both trains before relying on this transfer.",
                          "पुरानी रिपोर्ट। दोनों ट्रेनें जाँचें।",
                        )
                      : r.risk === "Safe"
                        ? t(
                            "Time looks sufficient. Confirm platforms before changing trains.",
                            "समय पर्याप्त लगता है। प्लेटफ़ॉर्म की पुष्टि करें।",
                          )
                        : r.risk === "Moderate Risk"
                          ? t(
                              "Little spare time. Confirm the platform and keep a backup ready.",
                              "कम समय। प्लेटफ़ॉर्म और विकल्प जाँचें।",
                            )
                          : t(
                              "You may miss this connection. Prioritize a later service.",
                              "ट्रेन छूट सकती है। अगला विकल्प देखें।",
                            )}
                </p>
                {[p.one, p.two].map((name, i) => {
                  const age = i ? p.age2 : p.age;
                  return (
                    <article key={i}>
                      <b>{name}</b>
                      <strong>
                        {p.missing ? "—" : time(i ? r.departure : r.arrival)}
                      </strong>
                      <small>
                        {p.missing
                          ? t("Unavailable", "अनुपलब्ध")
                          : t("Simulated", "काल्पनिक") +
                            " · " +
                            time(
                              new Date(
                                Date.parse(r.clock) - age * 60000,
                              ).toISOString(),
                            ) +
                            " IST · " +
                            age +
                            " min · " +
                            (age >= r.staleAfter
                              ? t("Stale", "पुराना")
                              : age > r.freshFor
                                ? t("Limited", "सीमित")
                                : t("Fresh", "हाल का"))}
                      </small>
                    </article>
                  );
                })}
                <p>
                  {r.transfer} {t("min transfer", "मिनट बदलाव")} · {r.change}{" "}
                  {t("min for platform change", "मिनट प्लेटफ़ॉर्म बदलाव")} ·{" "}
                  {r.buffer} {t("min buffer", "मिनट सुरक्षा")}
                </p>
                {r.reason === "stale" && (
                  <small>
                    {t(
                      "Last known calculation only. Do not rely on these times.",
                      "केवल अंतिम अनुमान। इस समय पर निर्भर न रहें।",
                    )}
                  </small>
                )}
                {!p.missing && (
                  <div className="math">
                    <b>
                      {r.available} − {r.transfer} − {r.buffer} − {r.spread} ={" "}
                      {r.safetyMargin} min
                    </b>
                    <small>
                      {t(
                        "Available − transfer − buffer − uncertainty",
                        "उपलब्ध − बदलाव − सुरक्षा − अनिश्चितता",
                      )}
                    </small>
                    <small>
                      {t(
                        "Uncertainty includes report age, unknown platforms and your extra allowance.",
                        "अनिश्चितता में रिपोर्ट की उम्र, अज्ञात प्लेटफ़ॉर्म और अतिरिक्त समय शामिल हैं।",
                      )}
                    </small>
                  </div>
                )}
              </section>
              {r.alert && (
                <section className="panel backup">
                  <h3>{t("Next feasible services", "अगली संभव ट्रेनें")}</h3>
                  <p>
                    {p.via} → {p.end}
                  </p>
                  {r.alternatives?.length ? (
                    r.alternatives.map((x) => (
                      <article key={x.number}>
                        <b>
                          {x.number} · {x.name}
                        </b>
                        <strong>{time(x.dep)}</strong>
                        <small>
                          {time(x.arr)} {t("arrival", "आगमन")} · {x.wait} min{" "}
                          {t("wait", "प्रतीक्षा")} · {x.slack} min{" "}
                          {t(
                            "after transfer and uncertainty",
                            "बदलाव और अनिश्चितता के बाद",
                          )}
                        </small>
                      </article>
                    ))
                  ) : (
                    <p>
                      {t(
                        "No feasible services in this timetable.",
                        "कोई उपयुक्त सेवा नहीं।",
                      )}
                    </p>
                  )}
                  <small>
                    {t(
                      "Fictional schedule · No seat information",
                      "काल्पनिक समय सारणी · सीट जानकारी नहीं",
                    )}
                  </small>
                </section>
              )}
            </>
          )}
          <section className="panel log">
            <h3>
              <BellRing size={18} />
              {t("Simulation alerts", "सिम्युलेशन सूचनाएँ")}
            </h3>
            {log.length ? (
              log.map((v, i) => <p key={i}>{v}</p>)
            ) : (
              <p>
                {t("No warnings this session.", "इस सत्र में कोई चेतावनी नहीं।")}
              </p>
            )}
            {permission === "default" && (
              <button
                className="link"
                onClick={async () => {
                  try {
                    permit(await Notification.requestPermission());
                  } catch {
                    permit("unsupported");
                  }
                }}
              >
                {t("Enable browser notifications", "ब्राउज़र सूचना चालू करें")}
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
function severity(r: Report) {
  return r.risk === "Safe"
    ? t("Safe", "सुरक्षित")
    : r.risk === "Moderate Risk"
      ? t("At risk", "जोखिम")
      : r.risk === "Unknown"
        ? t("Unverified", "अपुष्ट")
        : t("Critical", "गंभीर");
}
