import { JourneyWarnings } from "./JourneyWarnings";
import { Demo } from "./Demo";
import { Account } from "./Account";
import { snapshot } from "./snapshot";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  TrainFront,
  ArrowRight,
  CheckCircle2,
  Globe2,
  Moon,
  Sun,
  Menu,
  X,
} from "lucide-react";
import { api, client, restore, logout, validatedUser, type State } from "./api";
import { Planner, Result } from "./planner";
import "@fontsource-variable/manrope";
import "./style.css";
import "leaflet/dist/leaflet.css";
import "./travel.css";
import { Home, Live, Trip, Weather } from "./railway";
export const hi = localStorage.lang === "hi";
export const t = (a: string, b: string) => (hi ? b : a);
document.documentElement.lang = hi ? "hi" : "en";
const titles: Record<string, string> = {
  home: t("Home", "होम"),
  book: t("Book train", "ट्रेन बुक करें"),
  live: t("Live train status", "लाइव ट्रेन स्थिति"),
  risk: t("Connection risk", "कनेक्शन का जोखिम"),
  login: t("Sign in", "साइन इन"),
  register: t("Create account", "खाता बनाएं"),
  verify: t("Verify email", "ईमेल सत्यापन"),
  forgot: t("Forgot password", "पासवर्ड भूल गए"),
  reset: t("Reset password", "पासवर्ड बदलें"),
  dashboard: t("My journeys", "मेरी यात्राएँ"),
  planner: t("Plan a journey", "यात्रा की योजना"),
  simulator: t("Connection simulator", "कनेक्शन सिम्युलेटर"),
  track: t("Journey tracking", "यात्रा की स्थिति"),
  alternatives: t("Alternative trains", "अन्य ट्रेनें"),
  settings: t("Profile & settings", "प्रोफ़ाइल और सेटिंग्स"),
  history: t("Journey history", "यात्रा इतिहास"),
  alerts: t("Notifications", "सूचनाएँ"),
};
const states: Record<string, string> = {
  active: "सक्रिय",
  completed: "पूरी हुई",
  cancelled: "रद्द",
  Off: "बंद",
  Confirmed: "पुष्टि हुई",
  Pending: "लंबित",
  Submitted: "भेजा गया",
  Unconfirmed: "अपुष्ट",
};
const translated = (s: string) => (hi ? states[s] || s : s);
const errors: Record<string, string> = {
  localAlerts: t(
    "Email alerts require the AWS journey service.",
    "ईमेल अलर्ट के लिए AWS यात्रा सेवा ज़रूरी है।",
  ),
  backend: t(
    "Your account is signed in. Journey services are unavailable right now.",
    "आप साइन इन हैं। यात्रा सेवा अभी उपलब्ध नहीं है।",
  ),
  auth: t("Please sign in again.", "फिर से साइन इन करें।"),
  provider: t(
    "Railway data unavailable. Check provider configuration or retry.",
    "रेल डेटा उपलब्ध नहीं है। फिर कोशिश करें।",
  ),
  invalid: t(
    "Check your dates, stations and transfer time. Refresh if the journey changed.",
    "तारीख, स्टेशन और समय जाँचें। बदलाव होने पर रीफ़्रेश करें।",
  ),
  failed: t(
    "Service unavailable. Please try again.",
    "सेवा उपलब्ध नहीं है। फिर कोशिश करें।",
  ),
};
export const error = (e: unknown) =>
  errors[(e as Error).message] || errors.failed;
export const go = (s: string) => (location.hash = "/" + s);
function App() {
  const [hash, change] = useState(location.hash),
    [dark, toggle] = useState(localStorage.theme === "dark"),
    [open, menu] = useState(false),
    [data, fill] = useState<State>(),
    [msg, say] = useState(""),
    [rev, refresh] = useState(0),
    [expiredSession, setExpired] = useState(false);
  const [user, identify] = useState<string | null | undefined>(undefined),
    [verified, showVerified] = useState(false),
    [badLink, failLink] = useState(false);
  const signed = !!user,
    [, page = "", id] = hash.split("/"),
    account = ["login", "register", "verify", "forgot", "reset"].includes(page),
    priv =
      !!page &&
      !account &&
      !["simulator", "book", "live"].includes(page) &&
      !(page === "planner" && (!id || id === "new"));
  const row = data?.rows.find((r) => r.id === id && r.p);
  useEffect(() => {
    let alive = true;
    let previous: string | null = null;
    let revision = 0;
    let unsubscribe: (() => void) | undefined;
    restore()
      .then((result) => {
        if (alive) {
          if (!client) identify(null);
          showVerified(!!result?.verified);
          change(location.hash);
        }
      })
      .catch((e) => {
        failLink(e.message === "link");
        go("login");
        identify(null);
      })
      .finally(() => {
        if (!alive || !client) return;
        const { data } = client.auth.onAuthStateChange((event, session) => {
          const current = ++revision;
          if (event === "SIGNED_OUT" || !session) {
            previous = null;
            fill(undefined);
            identify(null);
            return;
          }
          if (previous !== session.user?.id) {
            fill(undefined);
            identify(undefined);
          }
          // Run outside the Supabase auth lock. Ignore results after logout or refresh.
          setTimeout(async () => {
            if (!alive || current !== revision) return;
            const id = await validatedUser(session).catch(() => null);
            if (!alive || current !== revision) return;
            if (!id) {
              fill(undefined);
              setExpired(true);
              go("login");
            }
            previous = id;
            identify(id);
          }, 0);
        });
        unsubscribe = () => data.subscription.unsubscribe();
      });
    const expired = () => {
      fill(undefined);
      setExpired(true);
      go("login");
      change("#/login");
    };
    window.addEventListener("fog-expired", expired);
    window.onhashchange = () => {
      if (
        /[#?&](code|error|error_code|error_description|access_token|refresh_token|token_hash)=/.test(
          location.hash,
        )
      )
        return location.reload();
      menu(false);
      showVerified(false);
      change(location.hash);
      window.scrollTo(0, 0);
    };
    return () => {
      alive = false;
      unsubscribe?.();
      window.removeEventListener("fog-expired", expired);
    };
  }, []);
  useEffect(() => {
    document.body.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    say("");
    if (user === undefined) return;
    if (verified) {
      const timer = setTimeout(() => go(signed ? "dashboard" : "login"), 2000);
      return () => clearTimeout(timer);
    }
    if (!signed && page === "reset") {
      go("login");
      return;
    }
    if (signed && account && page !== "reset" && page !== "forgot") {
      go("dashboard");
      return;
    }
    if (!priv && !(signed && !account && page !== "simulator")) return;
    if (signed) setExpired(false);
    if (!signed) {
      go("login");
      return;
    }
    let active = true;
    const load = () =>
      api<State>("state")
        .then((d) => {
          if (active) {
            fill(d);
            say("");
          }
        })
        .catch((e) => {
          if (active) {
            fill(undefined);
            say(error(e));
          }
        });
    load();
    const timer = setInterval(load, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hash, rev, signed, priv, account, user, page, verified]);
  async function act(path: string, p: object) {
    try {
      await api(path, p);
      refresh(rev + 1);
      if (path === "cancel" || path === "delete") go("history");
    } catch (e) {
      say(error(e));
    }
  }
  const rows = data?.rows.filter((r) =>
    page === "alerts"
      ? r.message
      : r.p &&
        (!(page === "risk" || page === "alternatives") || r.second) &&
        (page === "history" ? r.phase !== "active" : r.phase === "active"),
  );
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <a href="#/" className="brand">
            <span>
              <TrainFront size={25} />
            </span>
            Fog<span>Guard</span>
          </a>
          <nav className={open ? "open" : ""}>
            {["home", "book", "planner", "live", "dashboard"].map((k) => (
              <a
                key={k}
                href={"#/" + (k === "home" ? "" : k)}
                className={(page || "home") === k ? "active" : ""}
                onClick={() => menu(false)}
              >
                {titles[k]}
              </a>
            ))}
            <details
              className="more"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  e.currentTarget.open = false;
              }}
            >
              <summary>{t("More", "अन्य")}</summary>
              <div>
                {[
                  "risk",
                  "alternatives",
                  "alerts",
                  "settings",
                  "history",
                  "simulator",
                ].map((k) => (
                  <a
                    key={k}
                    href={"#/" + k}
                    onClick={(e) => {
                      e.currentTarget.closest("details")!.open = false;
                      menu(false);
                    }}
                  >
                    {titles[k]}
                  </a>
                ))}
              </div>
            </details>
          </nav>
          <div className="tools flex items-center">
            <button
              className="link"
              onClick={() => {
                localStorage.lang = hi ? "en" : "hi";
                location.reload();
              }}
            >
              <Globe2 size={17} />
              {hi ? "EN" : "हिंदी"}
            </button>
            <button
              className="link"
              aria-label="Theme"
              onClick={() => toggle(!dark)}
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            {signed ? (
              <button
                onClick={async () => {
                  try {
                    await logout();
                  } catch {
                    say(errors.failed);
                    return;
                  }
                  fill(undefined);
                  go("");
                }}
              >
                {t("Sign out", "बाहर")}
              </button>
            ) : (
              <a className="btn" href="#/login">
                {titles.login}
                <ArrowRight size={16} />
              </a>
            )}
            <button
              aria-label="Menu"
              className="link mobile"
              onClick={() => menu(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {signed && (
        <JourneyWarnings key={user} data={data} history={page === "alerts"} />
      )}
      {user === undefined || (priv && !signed) ? (
        <main className="wrap animate-pulse" aria-busy="true">
          …
        </main>
      ) : verified ? (
        <main className="account-page">
          <section
            className="panel narrow grid gap-4 text-center"
            role="status"
          >
            <CheckCircle2 size={46} className="mx-auto text-teal-600" />
            <h1>{t("Email verified", "ईमेल सत्यापित हुआ")}</h1>
            <p>
              {signed
                ? t(
                    "Your account is ready. Opening your journeys…",
                    "आपकी यात्राएँ खुल रही हैं…",
                  )
                : t(
                    "Sign in to continue to your journeys.",
                    "जारी रखने के लिए साइन इन करें।",
                  )}
            </p>
            <a className="btn" href={signed ? "#/dashboard" : "#/login"}>
              {signed ? titles.dashboard : titles.login}
              <ArrowRight size={18} />
            </a>
          </section>
        </main>
      ) : !page || page === "book" ? (
        <Home key={page} signed={signed} data={data} book={page === "book"} />
      ) : (
        <main className={account ? "account-page" : "wrap grid gap-5"}>
          {account ? (
            <Account
              mode={page}
              title={titles[page]}
              expired={expiredSession}
              badLink={badLink}
            />
          ) : (
            <>
              <h1>{titles[page]}</h1>
              {page === "live" && <Live key={hash} />}
              {msg && (
                <p role="alert">
                  {msg} <button onClick={() => refresh(rev + 1)}>↻</button>
                </p>
              )}
              {priv && !data && !msg && (
                <div className="panel animate-pulse h-44" />
              )}
              {page === "simulator" && id !== "manual" ? (
                <Demo />
              ) : page === "simulator" ||
                (page === "planner" && (!id || id === "new" || row)) ? (
                <Planner
                  signed={signed}
                  key={hash}
                  sim={page === "simulator"}
                  row={row}
                />
              ) : (
                data &&
                priv && (
                  <>
                    {page === "settings" ? (
                      <section className="panel profile">
                        <div className="ticketBar">
                          <h2>{data.email}</h2>
                          <a className="btn" href="#/forgot">
                            {t("Reset password", "पासवर्ड बदलें")}
                          </a>
                        </div>
                        <p>
                          {t("Email alerts", "ईमेल सूचनाएँ")} ·{" "}
                          {data.emailAlertsAvailable === false
                            ? t("Requires AWS", "AWS आवश्यक है")
                            : translated(data.subscription)}
                        </p>
                        {data.subscription === "Pending" && (
                          <p>
                            {t(
                              "Confirm the SNS link in your inbox.",
                              "ईमेल में SNS लिंक की पुष्टि करें।",
                            )}
                          </p>
                        )}
                        <button
                          disabled={data.emailAlertsAvailable === false}
                          onClick={() =>
                            act("alerts", {
                              enable: data.subscription === "Off",
                            })
                          }
                        >
                          {data.subscription === "Off"
                            ? t("Enable alerts", "शुरू करें")
                            : t("Disable alerts", "बंद करें")}
                        </button>
                      </section>
                    ) : id ? (
                      row ? (
                        <>
                          <h3>
                            {String(row.p.start)} →{" "}
                            {row.p.via ? String(row.p.via) + " → " : ""}
                            {String(row.p.end)}
                          </h3>
                          <Trip a={row.first} b={row.second} />
                          <Weather
                            codes={[row.p.start, row.p.via, row.p.end]
                              .filter(Boolean)
                              .map(String)}
                          />
                          {row.second && (
                            <Result
                              r={row.report}
                              row={row}
                              alt={page === "alternatives"}
                            />
                          )}
                          <div className="flex flex-wrap gap-4">
                            {row.second && (
                              <a
                                href={
                                  "#/" +
                                  (page === "track"
                                    ? "alternatives"
                                    : "track") +
                                  "/" +
                                  id
                                }
                              >
                                {page === "track"
                                  ? titles.alternatives
                                  : titles.track}
                              </a>
                            )}
                            {row.phase !== "active" && (
                              <button
                                className="link"
                                onClick={() =>
                                  confirm(
                                    t(
                                      "Permanently delete this journey from history?",
                                      "यात्रा इतिहास से हमेशा के लिए हटाएँ?",
                                    ),
                                  ) &&
                                  act("delete", { id, version: row.version })
                                }
                              >
                                {t("Delete from history", "इतिहास से हटाएँ")}
                              </button>
                            )}
                            {row.phase === "active" && (
                              <>
                                {row.second && (
                                  <a href={"#/planner/" + id}>
                                    {t("Edit", "बदलें")}
                                  </a>
                                )}
                                <button
                                  className="link"
                                  onClick={() =>
                                    confirm(
                                      t("Cancel journey?", "यात्रा रद्द करें?"),
                                    ) &&
                                    act("cancel", { id, version: row.version })
                                  }
                                >
                                  {t("Cancel journey", "यात्रा रद्द करें")}
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      ) : (
                        errors.invalid
                      )
                    ) : (
                      <>
                        {page === "dashboard" && (
                          <a className="btn w-fit" href="#/planner">
                            {titles.planner} +
                          </a>
                        )}
                        {!rows?.length && (
                          <p>
                            {t("Nothing here yet.", "अभी कोई रिकॉर्ड नहीं है।")}
                          </p>
                        )}
                        {rows?.map((x) =>
                          x.p ? (
                            <a
                              key={x.id}
                              className="panel"
                              href={
                                (page === "alternatives" && x.second
                                  ? "#/alternatives/"
                                  : "#/track/") + x.id
                              }
                            >
                              {String(x.p.start)} →{" "}
                              {x.p.via ? String(x.p.via) + " → " : ""}
                              {String(x.p.end)} · {String(x.p.day)}{" "}
                              <p>
                                {x.first.name}{" "}
                                {x.second && " → " + x.second.name} ·{" "}
                                {translated(x.phase)}
                                {x.report?.assessed && (
                                  <>
                                    {" "}
                                    · {t("Last assessment", "पिछला आकलन")}{" "}
                                    {
                                      snapshot(x.report, x.phase, Date.now())
                                        ?.risk
                                    }{" "}
                                    (
                                    {new Date(x.report.assessed).toLocaleString(
                                      hi ? "hi-IN" : "en-IN",
                                      { timeZone: "Asia/Kolkata" },
                                    )}{" "}
                                    IST)
                                  </>
                                )}
                              </p>
                            </a>
                          ) : (
                            <section
                              key={x.id}
                              className="panel whitespace-pre-line"
                            >
                              {x.message}
                              <p>
                                {translated(x.delivery)} · {x.updated}
                              </p>
                            </section>
                          ),
                        )}
                      </>
                    )}
                  </>
                )
              )}
            </>
          )}
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
