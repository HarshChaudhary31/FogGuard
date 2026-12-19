import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  FlaskConical,
  LoaderCircle,
  Mail,
  LockKeyhole,
  CheckCircle2,
  Info,
  CloudFog,
} from "lucide-react";
import { client, googleLogin, auth, configIssues } from "./api";
import { t, go } from "./main";
import "./account.css";

function Password({ login, issue }: { login: boolean; issue?: string }) {
  const [visible, set] = useState(false),
    [strength, measure] = useState(0);
  const levels = [
    t("Weak", "कमज़ोर"),
    t("Fair", "ठीक"),
    t("Good", "अच्छा"),
    t("Strong", "मज़बूत"),
  ];
  return (
    <div>
      <div className="field-top">
        <label htmlFor="password">{t("Password", "पासवर्ड")}</label>
        {login && (
          <a href="#/forgot">{t("Forgot password?", "पासवर्ड भूल गए?")}</a>
        )}
      </div>
      <div className="account-input">
        <LockKeyhole />
        <input
          id="password"
          name="password"
          type={visible ? "text" : "password"}
          required
          autoComplete={login ? "current-password" : "new-password"}
          placeholder={
            login
              ? t("Enter your password", "पासवर्ड दर्ज करें")
              : t("At least 8 characters", "कम से कम 8 अक्षर")
          }
          aria-invalid={!!issue}
          aria-describedby={issue ? "password-issue" : undefined}
          onChange={(e) => {
            const v = e.target.value;
            measure(
              !v
                ? 0
                : v.length < 8
                  ? 1
                  : Math.min(
                      4,
                      2 +
                        Number(v.length >= 12) +
                        Number(
                          /[a-z]/.test(v) &&
                            /[A-Z]/.test(v) &&
                            /[^a-zA-Z]/.test(v),
                        ),
                    ),
            );
          }}
        />
        <button
          type="button"
          className="link"
          aria-label={
            visible
              ? t("Hide password", "पासवर्ड छिपाएँ")
              : t("Show password", "पासवर्ड दिखाएँ")
          }
          aria-pressed={visible}
          onClick={() => set(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {!login && (
        <div className="strength" aria-live="polite">
          <span>
            <i style={{ width: strength * 25 + "%" }} data-score={strength} />
          </span>
          {strength
            ? levels[strength - 1]
            : t("Password strength", "पासवर्ड की मज़बूती")}
        </div>
      )}
      {issue && (
        <small id="password-issue" className="issue">
          {issue}
        </small>
      )}
    </div>
  );
}

export function Account({
  mode,
  title,
  expired,
  badLink,
}: {
  mode: string;
  title: string;
  expired: boolean;
  badLink: boolean;
}) {
  const [email, setEmail] = useState(""),
    [busy, wait] = useState(false),
    [issue, setIssue] = useState<Record<string, string>>({}),
    [notice, notify] = useState({ page: "", text: "" });
  const lock = useRef(false),
    form = useRef<HTMLFormElement>(null),
    active = useRef(mode);
  active.current = mode;
  const login = mode === "login",
    register = mode === "register",
    reset = mode === "reset",
    verify = mode === "verify";
  useEffect(() => {
    setIssue({});
    notify((n) => (n.page === mode ? n : { page: "", text: "" }));
  }, [mode]);
  const description: Record<string, string> = {
    login: t(
      "Sign in to track your journeys and manage alerts.",
      "यात्रा की स्थिति और सूचनाओं के लिए साइन इन करें।",
    ),
    register: t(
      "Save your journeys and get connection alerts.",
      "यात्राएँ सहेजें और कनेक्शन सूचनाएँ पाएँ।",
    ),
    verify: t(
      "Open the confirmation link in your email using this browser. Already verified? Sign in below.",
      "इसी ब्राउज़र में ईमेल का लिंक खोलें। सत्यापन हो गया है तो साइन इन करें।",
    ),
    forgot: t(
      "Enter your registered email to receive a password reset link.",
      "रीसेट लिंक के लिए अपना ईमेल दर्ज करें।",
    ),
    reset: t("Choose a new password for your account.", "नया पासवर्ड चुनें।"),
  };
  const [remaining, count] = useState(0);
  useEffect(() => {
    if (!verify) return;
    const tick = () =>
      count(
        Math.max(
          0,
          Math.ceil(
            (Number(sessionStorage.resendUntil || 0) - Date.now()) / 1000,
          ),
        ),
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [verify]);
  async function submit() {
    if (verify && Number(sessionStorage.resendUntil) > Date.now()) return;
    if (lock.current || configIssues.length || !form.current) return;
    const password = String(new FormData(form.current).get("password") || ""),
      address = email.trim();
    const invalid: Record<string, string> = {};
    if (!reset && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
      invalid.email = t("Enter a valid email address.", "सही ईमेल दर्ज करें।");
    if (login && !password)
      invalid.password = t("Enter your password.", "अपना पासवर्ड दर्ज करें।");
    if ((register || reset) && password.length < 8)
      invalid.password = t("Use at least 8 characters.", "कम से कम 8 अक्षर रखें।");
    setIssue(invalid);
    notify({ page: "", text: "" });
    if (Object.keys(invalid).length) {
      form.current
        .querySelector<HTMLInputElement>(
          '[name="' + Object.keys(invalid)[0] + '"]',
        )
        ?.focus();
      return;
    }
    lock.current = true;
    wait(true);
    try {
      const page = await auth(verify ? "resend" : mode, address, password);
      if (verify) {
        sessionStorage.resendUntil = Date.now() + 60000;
        count(60);
      }
      if (active.current !== mode) return;
      if (page === "forgot")
        notify({
          page,
          text: t(
            "If your account exists, open the reset link in this browser.",
            "खाता होने पर ईमेल का लिंक इसी ब्राउज़र में खोलें।",
          ),
        });
      if (verify)
        notify({
          page,
          text: t(
            "If confirmation is pending, check your inbox and spam folder.",
            "यदि सत्यापन बाकी है तो इनबॉक्स और स्पैम देखें।",
          ),
        });
      if (reset)
        notify({
          page,
          text: t(
            "Password updated. Sign in again.",
            "पासवर्ड बदल गया। फिर साइन इन करें।",
          ),
        });
      // Only the validated auth listener can open the dashboard.
      if (page !== "dashboard") go(page);
    } catch (e) {
      if (active.current !== mode) return;
      const code = (e as { code?: string }).code || "";
      if (code === "email_not_confirmed") {
        go("verify");
        return;
      }
      const messages: Record<string, string> = {
        invalid_credentials: t(
          "Email or password is incorrect.",
          "ईमेल या पासवर्ड गलत है।",
        ),
        user_already_exists: t(
          "This email is already registered. Try signing in.",
          "ईमेल पहले से पंजीकृत है। साइन इन करें।",
        ),
        email_exists: t(
          "This email is already registered. Try signing in.",
          "ईमेल पहले से पंजीकृत है। साइन इन करें।",
        ),
        weak_password: t(
          "Choose a stronger password with letters, numbers and symbols.",
          "अक्षर, अंक और चिह्न वाला पासवर्ड चुनें।",
        ),
        same_password: t("Choose a different password.", "अलग पासवर्ड चुनें।"),
        over_email_send_rate_limit: t(
          "Please wait before requesting another email.",
          "फिर ईमेल माँगने से पहले थोड़ा रुकें।",
        ),
        over_request_rate_limit: t(
          "Too many attempts. Please try again later.",
          "कुछ समय बाद फिर कोशिश करें।",
        ),
      };
      setIssue({
        form:
          messages[code] ||
          t(
            "We couldn’t complete your request. Please try again later.",
            "अनुरोध पूरा नहीं हुआ। फिर कोशिश करें।",
          ),
      });
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  return (
    <div className="account-shell">
      <aside className="account-art">
        <span>
          <CloudFog size={22} /> {t("FOGGUARD", "फ़ॉगगार्ड")}
        </span>
        <h2>
          {t("Never miss", "अपनी अगली")}
          <br />
          {t("your connection.", "ट्रेन न चूकें।")}
        </h2>
      </aside>
      <section className="account-side">
        <h1>{login ? t("Sign in", "साइन इन") : title}</h1>
        <p>{description[mode]}</p>
        {!!configIssues.length && (
          <div className="setup" role="status">
            <Info size={18} />
            {t(
              "Account services are temporarily unavailable. You can still explore the guest simulator.",
              "खाता सेवा अभी उपलब्ध नहीं है। अतिथि सिम्युलेटर आज़माएँ।",
            )}
          </div>
        )}
        {badLink && login && (
          <p className="issue" role="alert">
            {t(
              "This link expired, was already used, or opened in another browser. Try signing in or request a new link.",
              "लिंक अमान्य है। नया लिंक माँगें।",
            )}
            <br />
            <a href="#/verify">
              {t("Resend verification link", "सत्यापन लिंक फिर भेजें")}
            </a>
          </p>
        )}
        {notice.page === mode ? (
          <p className="success" role="status">
            <CheckCircle2 size={16} />
            {notice.text}
          </p>
        ) : (
          expired &&
          login && (
            <p role="status">
              {t(
                "Your session expired. Please sign in again.",
                "सत्र समाप्त हुआ। फिर साइन इन करें।",
              )}
            </p>
          )
        )}
        <form
          key={mode}
          ref={form}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onInput={(e) => {
            const name = (e.target as HTMLInputElement).name;
            setIssue((prev) => ({ ...prev, [name]: "", form: "" }));
          }}
        >
          {!reset && (
            <div>
              <label htmlFor="email">{t("Email address", "ईमेल पता")}</label>
              <div className="account-input">
                <Mail />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("Enter your email", "ईमेल दर्ज करें")}
                  aria-invalid={!!issue.email}
                  aria-describedby={issue.email ? "email-issue" : undefined}
                />
              </div>
              {issue.email && (
                <small className="issue" id="email-issue">
                  {issue.email}
                </small>
              )}
            </div>
          )}
          {(register || login || reset) && (
            <Password login={login} issue={issue.password} />
          )}
          {issue.form && (
            <div role="alert" className="issue">
              {issue.form}
            </div>
          )}
          <button
            type="submit"
            className="auth-submit"
            disabled={
              busy || !!configIssues.length || (verify && remaining > 0)
            }
            aria-busy={busy}
          >
            {busy ? (
              <LoaderCircle size={18} className="animate-spin" />
            ) : (
              <>
                {verify
                  ? t("Resend verification link", "सत्यापन लिंक फिर भेजें") +
                    (remaining ? " · " + remaining + "s" : "")
                  : mode === "forgot"
                    ? t("Send reset link", "रीसेट लिंक भेजें")
                    : title}
                <ArrowRight size={18} />
              </>
            )}
          </button>
          {login && client && import.meta.env.VITE_GOOGLE_AUTH === "true" && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (lock.current) return;
                lock.current = true;
                wait(true);
                try {
                  await googleLogin();
                } catch {
                  setIssue({
                    form: t(
                      "Google sign-in unavailable. Try email.",
                      "Google साइन इन उपलब्ध नहीं है। ईमेल आज़माएँ।",
                    ),
                  });
                  lock.current = false;
                  wait(false);
                }
              }}
            >
              {t("Continue with Google", "Google से जारी रखें")}
            </button>
          )}
        </form>
        <p className="auth-switch">
          {login
            ? t("New to FogGuard? ", "नए हैं? ")
            : register
              ? t("Already have an account? ", "पहले से खाता है? ")
              : ""}
          <a href={login ? "#/register" : "#/login"}>
            {login ? t("Create account", "खाता बनाएँ") : t("Sign in", "साइन इन")}
          </a>
        </p>
        <div className="auth-divider">{t("or", "या")}</div>
        <a className="guest-link" href="#/simulator">
          <FlaskConical size={18} />
          {t("Explore Guest Simulator", "अतिथि सिम्युलेटर आज़माएँ")}
        </a>
      </section>
    </div>
  );
}
