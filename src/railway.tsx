import { useState, useEffect, useRef } from "react";
import {
  ArrowRightLeft,
  CalendarDays,
  Armchair,
  Search,
  RadioTower,
  Route,
  TicketCheck,
  ExternalLink,
  TrainFront,
  CloudFog,
  ArrowRight,
  RefreshCw,
  Map as MapIcon,
} from "lucide-react";
import { Combo } from "./Combo";
import { t, go, hi, error } from "./main";
import { api, time, type State, type Train, type Fields } from "./api";
import { dateIST, snapshot } from "./snapshot";
export const irctc = "https://www.irctc.co.in/nget/train-search",
  ntes = "https://enquiry.indianrail.gov.in/mntes/";
const pnr =
  "https://www.indianrail.gov.in/enquiry/PNR/PnrEnquiry.html?locale=en";
type Place = {
  name: string;
  code: string;
  city?: string;
  lat?: number;
  lon?: number;
};
type Stop = Place & {
  arr?: string;
  dep?: string;
  actualArr?: string;
  actualDep?: string;
  platform?: string;
  status?: string;
};
export type Run = {
  number: string;
  name: string;
  stops: Stop[];
  kind?: string;
  days?: number[];
  scheduled?: boolean;
  km?: number;
  stamp?: string;
  fresh?: boolean;
  status?: string;
  delay?: number;
  remaining?: number;
  eta?: string;
  last?: string;
  next?: string;
  expires?: string;
  source?: string;
  sourceDate?: string;
};
export type Config = {
  liveEnabled: boolean;
  buffer: number;
  interval: number;
  revision: string;
  significant: number;
};
const pending = new Map<string, Promise<unknown>>();
export function lookup<T>(op: string, params: object = {}): Promise<T> {
  const body = { ...params, op },
    key = JSON.stringify(body);
  if (!pending.has(key))
    pending.set(
      key,
      api<T>("rail", body).finally(() => pending.delete(key)),
    );
  return pending.get(key) as Promise<T>;
}
export function useConfig() {
  const [config, set] = useState<Config>();
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    function load() {
      lookup<Config>("config")
        .then((x) => {
          if (active) set(x);
        })
        .catch(() => {
          if (active) timer = setTimeout(load, 10000);
        });
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  return config;
}
export function duration(a: string, b: string) {
  const minutes = Math.round((Date.parse(b) - Date.parse(a)) / 60000);
  return (
    Math.floor(minutes / 60) + t("h ", "घं ") + (minutes % 60) + t("m", "मि")
  );
}
export function Pick({
  label,
  value,
  on,
  train = false,
}: {
  label: string;
  value: string;
  on: (code: string) => void;
  train?: boolean;
}) {
  const [q, set] = useState(""),
    [items, list] = useState<Place[]>([]),
    [msg, say] = useState(""),
    [retry, again] = useState(0),
    [chosen, choose] = useState<Place>();
  const selected = chosen?.code === value ? chosen : undefined;
  const query = q.trim();
  useEffect(() => {
    let active = true;
    list([]);
    say("");
    if (!query) return;
    say(t("Searching…", "खोज रहे हैं…"));
    const timer = setTimeout(
      () =>
        lookup<Place[]>(train ? "train" : "station", { q: query })
          .then((rows) => {
            if (!active) return;
            if (
              train &&
              /^\d{4,6}$/.test(query) &&
              !rows.some((r) => r.code === query)
            )
              rows = [
                ...rows,
                {
                  code: query,
                  name: t("Check provider by number", "नंबर से स्थिति जाँचें"),
                },
              ];
            list(rows);
            say(
              rows.length
                ? ""
                : t(
                    "No matches. Try another name or code.",
                    "कोई परिणाम नहीं। दूसरा नाम आज़माएँ।",
                  ),
            );
          })
          .catch(() => active && say(t("Search unavailable", "खोज उपलब्ध नहीं"))),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, retry, train]);
  const options = query
    ? items
    : selected
      ? [selected]
      : value
        ? [{ name: value, code: value }]
        : [];
  return (
    <Combo
      label={label}
      value={value}
      display={selected ? selected.name + " · " + value : value}
      train={train}
      placeholder={
        train
          ? t("Train name or number", "ट्रेन का नाम या नंबर")
          : t("Station or city", "स्टेशन या शहर")
      }
      onChange={(v) => {
        list([]);
        set(v);
      }}
      onChoose={(id) => {
        choose(options.find((x) => x.code === id));
        on(id);
      }}
      options={options.map((x) => ({
        id: x.code,
        label: x.name + " (" + x.code + ")",
      }))}
      message={
        query
          ? msg
          : t("Type a name or code to search", "खोजने के लिए नाम या कोड लिखें")
      }
      retry={
        msg === t("Search unavailable", "खोज उपलब्ध नहीं")
          ? () => again(retry + 1)
          : undefined
      }
    />
  );
}
function days(d?: number[]) {
  return d
    ?.map((i) =>
      new Intl.DateTimeFormat(hi ? "hi-IN" : "en-IN", {
        weekday: "short",
        timeZone: "UTC",
      }).format(Date.UTC(2024, 0, 1 + i)),
    )
    .join(" · ");
}
export function Source({ train }: { train: Train }) {
  return (
    <small>
      {train.offline ? (
        <>
          {" "}
          <a
            target="_blank"
            rel="noreferrer"
            href={
              "https://github.com/prasenjit-27/Indian-Railway-Data/tree/" +
              train.source
            }
          >
            {t("Community schedule", "सामुदायिक समय सारणी")} ·{" "}
            {train.sourceDate || train.source}
          </a>{" "}
          · {t("May be outdated. Verify on IRCTC.", "IRCTC पर पुष्टि करें।")}
        </>
      ) : (
        <>RailRadar {train.fetched && time(train.fetched)}</>
      )}
    </small>
  );
}
export function LiveLink({ train }: { train: Train }) {
  return (
    <a href={"#/live/" + encodeURIComponent(train.number) + "/" + train.origin}>
      {t("Live status", "लाइव स्थिति")} ↗
    </a>
  );
}
export function Book() {
  return (
    <a href={irctc} target="_blank" rel="noreferrer">
      {t("Book on IRCTC", "IRCTC पर बुक करें")} ↗
    </a>
  );
}
export function Weather({ codes }: { codes: string[] }) {
  const key = codes.filter(Boolean).join(",");
  const [data, set] = useState<
    Record<
      string,
      {
        stamp: string;
        temperature: number;
        humidity: number;
        visibility: number;
        fog: boolean;
      } | null
    >
  >({});
  useEffect(() => {
    if (!key) return;
    let active = true;
    for (const code of new Set(key.split(",")))
      lookup<NonNullable<(typeof data)[string]>>("weather", { code })
        .then((x) => active && set((old) => ({ ...old, [code]: x })))
        .catch(() => active && set((old) => ({ ...old, [code]: null })));
    return () => {
      active = false;
    };
  }, [key]);
  if (!key) return null;
  return (
    <aside className="weather">
      <strong>
        <CloudFog size={18} />
        {t("Station weather", "स्टेशन का मौसम")}
      </strong>
      {key.split(",").map((code, i) => {
        const w = data[code];
        return (
          <div key={code + i}>
            <b>{code}</b> ·{" "}
            {w === undefined ? (
              "…"
            ) : !w ? (
              t("Weather unavailable", "मौसम उपलब्ध नहीं")
            ) : (
              <>
                {" "}
                {w.temperature}°C · {w.humidity}% RH ·{" "}
                {w.visibility != null ? w.visibility + " m" : "—"}{" "}
                {t("visibility", "दृश्यता")} · {w.fog ? t("Fog", "कोहरा") : ""}{" "}
                {time(w.stamp)} IST
              </>
            )}
          </div>
        );
      })}
      <small>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{" "}
        ·{" "}
        {t(
          "Model estimates. Low visibility can slow trains. Check running reports for confirmed delays. Official warnings unavailable.",
          "मौसम अनुमान। कम दृश्यता में देरी संभव है। पुष्टि के लिए ट्रेन की स्थिति देखें। आधिकारिक चेतावनी उपलब्ध नहीं।",
        )}
      </small>
    </aside>
  );
}
export function Trip({ a, b }: { a: Train; b?: Train }) {
  return (
    <section className="trip col-span-full">
      <b>
        {duration(a.dep, b?.arr || a.arr)} ·{" "}
        {a.km && (!b || b.km)
          ? a.km + (b?.km || 0) + " km"
          : t("Route distance unavailable", "मार्ग दूरी उपलब्ध नहीं")}
      </b>
      {[a, b].map(
        (x, i) =>
          x && (
            <div key={i}>
              {i === 1 && (
                <p className="transfer">
                  {t("Change trains", "ट्रेन बदलें")} · {duration(a.arr, x.dep)}
                </p>
              )}
              <details>
                <summary>
                  {x.number} · {x.name} <small>{x.kind}</small>
                </summary>
                <p>
                  {days(x.days) || x.runDays?.join(" · ")}{" "}
                  {x.km ? " · " + x.km + " km" : ""}
                </p>
                <Source train={x} />
                <div className="actions">
                  <LiveLink train={x} />
                  <Book />
                </div>
              </details>
              <p>
                {x.fromName || x.start} · {time(x.dep)} → {x.toName || x.end} ·{" "}
                {time(x.arr)}
              </p>
            </div>
          ),
      )}
    </section>
  );
}
export function Home({
  data,
  signed,
  book = false,
}: {
  data?: State;
  signed: boolean;
  book?: boolean;
}) {
  const [start, from] = useState(""),
    [end, to] = useState(""),
    [day, date] = useState(dateIST(Date.now())),
    [travel, choose] = useState(""),
    [rows, set] = useState<Train[]>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false),
    [query, filter] = useState(""),
    [swap, flip] = useState(false);
  const ref = useRef(0),
    request = useRef(crypto.randomUUID());
  const active = data?.rows.filter((x) => x.phase === "active") || [];
  const alerts = active.filter(
    (x) => snapshot(x.report, x.phase, Date.now())?.alert,
  );
  function clear() {
    request.current = crypto.randomUUID();
    ref.current++;
    set(undefined);
    say("");
    wait(false);
    filter("");
  }
  async function search() {
    clear();
    const n = ref.current;
    if (!start || !end || start === end) {
      say(
        t(
          "Select two different stations from the suggestions.",
          "सूची से दो अलग स्टेशन चुनें।",
        ),
      );
      return;
    }
    wait(true);
    try {
      const results = await lookup<Train[]>("between", { start, end, day });
      if (n === ref.current) {
        set(results);
        if (!results.length)
          say(
            t(
              "No direct services found for this date. Try a connection.",
              "सीधी ट्रेन नहीं मिली। कनेक्शन आज़माएँ।",
            ),
          );
      }
    } catch (e) {
      if (n === ref.current) say(error(e));
    } finally {
      if (n === ref.current) wait(false);
    }
  }
  async function save(x: Train) {
    if (!signed) {
      go("login");
      return;
    }
    wait(true);
    try {
      const row = await api<{ id: string }>("save", {
        direct: true,
        start,
        end,
        day,
        one: x.number,
        requestId: request.current,
      });
      go("track/" + row.id);
    } catch (e) {
      say(error(e));
    } finally {
      wait(false);
    }
  }
  const matches = rows?.filter(
    (x) =>
      (x.name + " " + x.number)
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (!travel || !x.classes?.length || x.classes.includes(travel)),
  );
  return (
    <main className={"railHome " + (book ? "bookOnly" : "")}>
      {!book && (
        <div className="land">
          <div className="wrap">
            <div className="kicker">
              <CloudFog size={20} />
              {t("WINTER TRAVEL ASSISTANT", "सर्दियों में यात्रा सहायक")}
            </div>
            <h1>
              {t("Never miss", "अपनी अगली")}
              <br />
              {t("your ", "ट्रेन ")}
              <em>{t("connection.", "न चूकें।")}</em>
            </h1>
            <p>
              {t(
                "Find trains, track fog delays and protect your next connection.",
                "ट्रेन खोजें, कोहरे से हुई देरी देखें और अगली ट्रेन समय पर पकड़ें।",
              )}
            </p>
            <a className="demoLaunch btn" href="#/simulator">
              {t("Explore guest simulator", "अतिथि सिम्युलेटर आज़माएँ")}{" "}
              <ArrowRight size={16} />
            </a>
          </div>
        </div>
      )}
      <div className="wrap travelBody">
        {book && <h1>{t("Book train", "ट्रेन बुक करें")}</h1>}
        <form
          className="finder"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <div className="tabs">
            <b>
              <TrainFront />
              {t("Search trains", "ट्रेन खोजें")}
            </b>
            <a href="#/planner">
              <Route />
              {t("Plan connection", "कनेक्शन बनाएँ")}
            </a>
          </div>
          <div className="searchLine">
            <Pick
              key={"f" + swap}
              label={t("From station", "प्रस्थान स्टेशन")}
              value={start}
              on={(v) => {
                from(v);
                clear();
              }}
            />
            <button
              className="link exchange"
              type="button"
              aria-label={t("Swap stations", "स्टेशन बदलें")}
              onClick={() => {
                from(end);
                to(start);
                flip(!swap);
                clear();
              }}
            >
              <ArrowRightLeft size={18} />
            </button>
            <Pick
              key={"t" + swap}
              label={t("To station", "गंतव्य स्टेशन")}
              value={end}
              on={(v) => {
                to(v);
                clear();
              }}
            />
            <label>
              {t("Journey date", "यात्रा तारीख")}
              <div className="withIcon">
                <CalendarDays />
                <input
                  required
                  type="date"
                  min={dateIST(Date.now())}
                  value={day}
                  onChange={(e) => {
                    date(e.target.value);
                    clear();
                  }}
                />
              </div>
            </label>
            <label>
              {t("Travel class", "यात्रा श्रेणी")}
              <div className="withIcon">
                <Armchair />
                <select value={travel} onChange={(e) => choose(e.target.value)}>
                  <option value="">{t("All classes", "सभी श्रेणियाँ")}</option>
                  {["1A", "2A", "3A", "3E", "SL", "CC", "EC", "2S"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
            </label>
            <button className="orange" disabled={busy}>
              <Search size={18} />
              {busy
                ? t("Searching…", "खोज रहे हैं…")
                : t("Search trains", "ट्रेन खोजें")}
            </button>
          </div>
          {msg && (
            <p role="status">
              {msg}{" "}
              <button type="button" className="link" onClick={search}>
                ↻
              </button>
            </p>
          )}
        </form>
        {rows && (
          <section className="results">
            <div className="railHead">
              <h2>
                {start} → {end}
              </h2>
              <a href={"#/planner/new/" + start + "/" + end + "/" + day}>
                {t("Find connections", "कनेक्शन खोजें")} →
              </a>
            </div>
            <p>
              {t(
                "Scheduled times · IST · Classes and seats must be confirmed on IRCTC.",
                "निर्धारित समय · IST · श्रेणी व सीट की पुष्टि IRCTC पर करें।",
              )}
            </p>
            {rows.length > 0 && (
              <>
                <Source train={rows[0]} />
                <input
                  aria-label={t("Filter trains", "ट्रेन छाँटें")}
                  type="search"
                  placeholder={t("Train name or number", "ट्रेन का नाम या नंबर")}
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                />
              </>
            )}
            {matches?.map((x) => (
              <article key={x.number}>
                <div>
                  <b>
                    {x.number} · {x.name}
                  </b>
                  <p>
                    {x.kind} · {days(x.days) || x.runDays?.join(" ")} ·{" "}
                    {x.classes?.join(" ") ||
                      t("Class unreported", "श्रेणी अज्ञात")}
                  </p>
                </div>
                <div>
                  {time(x.dep)} → {time(x.arr)}
                  <p>
                    {duration(x.dep, x.arr)} {x.km ? " · " + x.km + " km" : ""}{" "}
                    · {x.count ?? "—"} {t("intermediate stops", "बीच के स्टेशन")}
                  </p>
                </div>
                <div className="actions">
                  <LiveLink train={x} />
                  <Book />
                  <button
                    className="link"
                    disabled={busy || Date.parse(x.dep) <= Date.now()}
                    onClick={() => save(x)}
                  >
                    {Date.parse(x.dep) <= Date.now()
                      ? t("Scheduled departure passed", "निर्धारित समय बीता")
                      : signed
                        ? t("Save journey", "यात्रा सहेजें")
                        : t("Sign in to save", "सहेजने के लिए साइन इन")}
                  </button>
                </div>
              </article>
            ))}
            {!!rows.length && !matches?.length && (
              <p>{t("No matching services.", "कोई ट्रेन नहीं मिली।")}</p>
            )}
            <Weather codes={[start, end]} />
          </section>
        )}
        <section className="quick">
          <a href="#/live">
            <RadioTower />
            {t("Live train status", "लाइव ट्रेन स्थिति")}
          </a>
          <a href="#/planner">
            <Route />
            {t("Plan a journey", "यात्रा बनाएँ")}
          </a>
          <a href={pnr} target="_blank" rel="noreferrer">
            <TicketCheck />
            {t("PNR status", "PNR स्थिति")}
            <ExternalLink size={14} />
          </a>
          <a href={irctc} target="_blank" rel="noreferrer">
            <TrainFront />
            {t("Book on IRCTC", "IRCTC बुकिंग")}
            <ExternalLink size={14} />
          </a>
        </section>
        {signed && (
          <section className="results">
            <h2>{t("My journeys", "मेरी यात्राएँ")}</h2>
            {alerts.map((x) => (
              <a className="issue" key={x.id} href={"#/alternatives/" + x.id}>
                {x.report?.risk} · {x.first.name} →
              </a>
            ))}
            {active.map((x) => (
              <p key={x.id}>
                <a href={"#/track/" + x.id}>
                  {x.first.name} · {time(x.first.dep)} → {String(x.p.end)}
                </a>
              </p>
            ))}
            {!active.length && (
              <a href="#/dashboard">
                {t("View saved journeys", "सहेजी यात्राएँ देखें")}
              </a>
            )}
          </section>
        )}
        <div className="protect" id="how">
          <div>
            <h2>
              {t("Will you make your connection?", "क्या आपकी अगली ट्रेन मिलेगी?")}
            </h2>
            <p>
              {t(
                "Try different delays and platform changes before you travel.",
                "यात्रा से पहले अलग-अलग देरी और प्लेटफ़ॉर्म बदलाव आज़माएँ।",
              )}
            </p>
          </div>
          <a className="btn" href="#/simulator">
            {t("Try simulator", "सिम्युलेटर आज़माएँ")} <ArrowRight size={17} />
          </a>
        </div>
        <footer>
          {t(
            "Independent travel assistant. Bookings and PNR enquiries open official railway websites.",
            "स्वतंत्र यात्रा सहायक। बुकिंग और PNR आधिकारिक वेबसाइट पर खुलेंगे।",
          )}
        </footer>
      </div>
    </main>
  );
}
function RailMap({ run }: { run: Run }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let map: import("leaflet").Map | undefined;
    import("leaflet").then((L) => {
      if (disposed || !container.current) return;
      const points = run.stops.filter((s) => s.lat && s.lon);
      if (!points.length) return;
      map = L.map(container.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(map);
      const route = L.polyline(
        points.map((s) => [s.lat!, s.lon!]),
        { dashArray: "5 6", color: "#385c99" },
      ).addTo(map);
      map.fitBounds(route.getBounds(), { padding: [20, 20], maxZoom: 12 });
      points.forEach((s) => {
        const label = document.createElement("span");
        label.textContent = s.name + " · " + s.code;
        L.circleMarker([s.lat!, s.lon!], {
          radius: s.code === run.last ? 9 : 5,
          color: s.code === run.last ? "#e6620b" : "#143465",
          fillOpacity: 0.9,
        })
          .bindTooltip(label)
          .addTo(map!);
      });
    });
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [run]);
  return (
    <>
      <div className="railMap" ref={container} />
      <small>
        {t(
          "Station coordinates connected schematically. Highlight marks the reported station, not GPS.",
          "स्टेशनों की अनुमानित रेखा। चिह्न रिपोर्ट किया स्टेशन है, GPS नहीं।",
        )}
      </small>
    </>
  );
}
function decodeTrain(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
export function Live() {
  const [clock, tick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);
  const [, , number, origin] = location.hash.split("/");
  const [train, set] = useState(number ? decodeTrain(number) : ""),
    [day, date] = useState(origin || dateIST(Date.now())),
    [run, show] = useState<Run>(),
    [schedule, plan] = useState<Run>(),
    [busy, wait] = useState(false),
    [msg, say] = useState(""),
    [revision, retry] = useState(0),
    [map, toggle] = useState(false);
  const config = useConfig();
  useEffect(() => {
    show(undefined);
    plan(undefined);
  }, [train, day]);
  useEffect(() => {
    say("");
    wait(false);
    if (!train || !day || !config) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>,
      attempt = 0;
    lookup<Run>("route", { number: train, day })
      .then((x) => active && plan(x))
      .catch(() => {});
    async function load() {
      wait(true);
      try {
        const result = await lookup<Run>("live", { number: train, day });
        if (active) {
          attempt = 0;
          show(result);
          say("");
        }
      } catch {
        if (active) {
          attempt++;
          show((old) => (old ? { ...old, fresh: false } : undefined));
          say(
            t(
              "Live report unavailable. Check NTES or retry.",
              "लाइव जानकारी नहीं मिली। NTES देखें या पुनः प्रयास करें।",
            ),
          );
        }
      } finally {
        if (active) {
          wait(false);
          timer = setTimeout(
            load,
            config!.interval * 1000 * 2 ** Math.min(attempt, 3),
          );
        }
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [train, day, revision, config]);
  const view = run || schedule;
  return (
    <section className="panel grid gap-5">
      <div className="railStops">
        <Pick
          key={number}
          label={t("Train name or number", "ट्रेन नाम या नंबर")}
          value={train}
          on={set}
          train
        />
        <label>
          {t("Train origin date · IST", "मूल प्रस्थान तारीख · IST")}
          <input
            type="date"
            value={day}
            onChange={(e) => date(e.target.value)}
          />
        </label>
        <button
          className="self-end"
          disabled={!train || busy}
          onClick={() => retry(revision + 1)}
        >
          <RefreshCw size={17} className={busy ? "animate-spin" : ""} />
          {t("Refresh", "अपडेट करें")}
        </button>
      </div>
      <div className="railHead">
        <p role="status">
          {!config
            ? t(
                "Waiting for rail service. Reload if unavailable.",
                "रेल सेवा की प्रतीक्षा है।",
              )
            : busy
              ? t("Checking running report…", "स्थिति देख रहे हैं…")
              : msg ||
                (!train
                  ? t("Select a train to view its route.", "मार्ग के लिए ट्रेन चुनें।")
                  : "")}
        </p>
        <a href={ntes} target="_blank" rel="noreferrer">
          {t("Open NTES", "NTES खोलें")} ↗
        </a>
      </div>
      {view && (
        <>
          <h2>
            {view.number} · {view.name}
          </h2>
          {run ? (
            <div className="ticketBar">
              <div>
                <b>
                  {run.fresh && Date.parse(run.expires!) > clock
                    ? t("Latest report", "हाल की रिपोर्ट")
                    : t("Last known · stale or inactive", "पुरानी जानकारी")}{" "}
                  · {run.status}
                </b>
                <p>
                  RailRadar · {time(run.stamp!)} IST ·{" "}
                  {Math.max(
                    0,
                    Math.floor((clock - Date.parse(run.stamp!)) / 60000),
                  )}{" "}
                  min {t("old", "पुराना")} · {t("Delay", "देरी")}{" "}
                  {run.delay ?? "—"} min
                </p>
              </div>
              <div>
                {t("Last reported", "अंतिम रिपोर्ट")} {run.last || "—"} →{" "}
                {t("Next", "अगला")} {run.next || "—"}
                <p>
                  {t("Remaining", "शेष")} {run.remaining ?? "—"} km ·{" "}
                  {t("Projected arrival", "अनुमानित आगमन")}{" "}
                  {run.eta && run.fresh && Date.parse(run.expires!) > clock
                    ? time(run.eta)
                    : "—"}
                </p>
              </div>
            </div>
          ) : (
            <p>
              {t(
                "Community timetable only · running unconfirmed",
                "केवल सामुदायिक समय सारणी",
              )}{" "}
              · {view.sourceDate || view.source} · {view.kind} ·{" "}
              {days(view.days)} {view.km ? " · " + view.km + " km" : ""}{" "}
              {view.scheduled === false &&
                t(
                  "No scheduled run on this date.",
                  "इस तारीख को सेवा निर्धारित नहीं है।",
                )}
            </p>
          )}
          {run && (
            <progress
              className="w-full"
              value={run.stops.filter((s) => s.actualDep || s.actualArr).length}
              max={run.stops.length}
            />
          )}
          {view.stops.some((x) => x.lat && x.lon) && (
            <button className="link w-fit" onClick={() => toggle(!map)}>
              <MapIcon size={18} />
              {map
                ? t("Hide map", "मानचित्र छिपाएँ")
                : t("Show route map", "मार्ग मानचित्र")}
            </button>
          )}
          {map && <RailMap run={view} />}
          <div className="routeLine">
            {view.stops.map((s, i) => {
              const delay =
                (Date.parse(s.actualArr || s.actualDep || "") -
                  Date.parse(s.actualArr ? s.arr || "" : s.dep || "")) /
                60000;
              return (
                <details
                  key={s.code + i}
                  open={!!run && s.code === run.last}
                  data-phase={
                    run && s.code === run.last
                      ? "current"
                      : s.actualArr || s.actualDep
                        ? "done"
                        : "future"
                  }
                >
                  <summary>
                    {s.name} · {s.code}{" "}
                    <span>
                      {s.arr ? time(s.arr) : s.dep ? time(s.dep) : "—"}{" "}
                      {Number.isFinite(delay) && (
                        <b
                          className={
                            delay >= (config?.significant ?? Infinity)
                              ? "issue"
                              : ""
                          }
                        >
                          {Math.round(delay)} min
                        </b>
                      )}
                    </span>
                  </summary>
                  <p>
                    {t(
                      "Arrival · scheduled / actual",
                      "आगमन · निर्धारित / वास्तविक",
                    )}{" "}
                    {s.arr ? time(s.arr) : "—"} /{" "}
                    {s.actualArr ? time(s.actualArr) : "—"}
                  </p>
                  <p>
                    {t(
                      "Departure · scheduled / actual",
                      "प्रस्थान · निर्धारित / वास्तविक",
                    )}{" "}
                    {s.dep ? time(s.dep) : "—"} /{" "}
                    {s.actualDep ? time(s.actualDep) : "—"} · PF{" "}
                    {s.platform || "—"}
                  </p>
                </details>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
export function Suggestions({
  p,
  apply,
}: {
  p: Fields;
  apply: (v: Fields) => void;
}) {
  const [rows, set] =
      useState<{ first: Train; second: Train; via: string }[]>(),
    [busy, wait] = useState(false),
    [msg, say] = useState("");
  useEffect(() => {
    let active = true;
    set(undefined);
    say("");
    wait(false);
    if (!p.start || !p.end || !p.day || p.via) return;
    wait(true);
    const timer = setTimeout(
      () =>
        lookup<NonNullable<typeof rows>>("suggest", p)
          .then((x) => active && set(x))
          .catch((e) => active && say(error(e)))
          .finally(() => active && wait(false)),
      400,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [p]);
  if (!busy && !msg && !rows) return null;
  return (
    <section className="col-span-full suggestions">
      <b>
        {t(
          "Suggested connections · community timetable",
          "सुझाए गए कनेक्शन · सामुदायिक समय सारणी",
        )}
      </b>
      {busy
        ? " …"
        : msg ||
          (!rows?.length
            ? t(" No feasible transfer found.", " उपयुक्त ट्रेन नहीं मिली।")
            : rows.map((x) => (
                <button
                  key={x.via}
                  type="button"
                  className="link"
                  onClick={() =>
                    apply({
                      ...p,
                      via: x.via,
                      one: x.first.number,
                      two: x.second.number,
                      next: x.second.dep.slice(0, 10),
                    })
                  }
                >
                  {x.first.toName} · {x.first.number} → {x.second.number} ·{" "}
                  {time(x.first.dep)} – {time(x.second.arr)} ·{" "}
                  {duration(x.first.arr, x.second.dep)} {t("transfer", "बदलाव")}
                </button>
              )))}
    </section>
  );
}
