import { callbackParams, redirectUrl } from "./callback";
import { createClient, type Session } from "@supabase/supabase-js";
import { configuration } from "./config";
const { projectUrl, publishable, url, missing } = configuration(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY,
  import.meta.env.VITE_API_URL,
);
export const configIssues = missing.filter((k) => k !== "VITE_API_URL");
if (import.meta.env.DEV && missing.length)
  console.warn(
    "FogGuard missing or invalid configuration:",
    missing.join(", "),
  );
export const client = configIssues.length
  ? null
  : createClient(projectUrl, publishable, {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    });
const callback = (flow: string) =>
  redirectUrl(flow, location.origin, import.meta.env.VITE_APP_URL);
export async function validatedUser(session: Session | null) {
  if (!client || !session?.access_token || !session.user?.id) return null;
  const { data, error } = await client.auth.getUser(session.access_token);
  return !error &&
    data.user?.email_confirmed_at &&
    data.user.id === session.user.id
    ? data.user.id
    : null;
}
export async function restore() {
  if (!client) return null;
  const params = callbackParams(new URL(location.href));
  const code = params.get("code"),
    flowId = params.get("sb_flow_id");
  const recovery =
    params.get("flow") === "recovery" || params.get("type") === "recovery";
  if (
    [
      "code",
      "error",
      "error_code",
      "error_description",
      "access_token",
      "refresh_token",
      "token_hash",
      "flow",
    ].some((k) => params.has(k))
  ) {
    history.replaceState(null, "", location.pathname);
    if (
      params.has("error") ||
      params.has("error_code") ||
      params.has("error_description")
    )
      throw Error("link");
    if (!code) {
      // A legacy implicit response must never replace this browser's session.
      if (
        !recovery &&
        params.get("access_token") &&
        params.get("type") === "signup"
      ) {
        const { data, error } = await client.auth.getUser(
          params.get("access_token")!,
        );
        if (!error && data.user?.email_confirmed_at)
          return { session: null, verified: true };
      }
      throw Error("link");
    }
    const { data, error } = await client.auth.exchangeCodeForSession(
      code,
      flowId ? { flowId } : undefined,
    );
    if (error || !data.session) throw Error("link");
    if (params.get("flow") === "oauth") {
      location.hash = "#/login";
      return { session: data.session, verified: false };
    }
    if (recovery) location.hash = "#/reset";
    return { session: data.session, verified: !recovery };
  }
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return { session: data.session, verified: false };
}
export async function logout() {
  if (!client) return;
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw error;
}
export async function auth(mode: string, email: string, password: string) {
  if (!client) throw Error("config");
  const service = client.auth;
  const options = { emailRedirectTo: callback("confirm") };
  if (mode === "register") {
    const { data, error } = await service.signUp({ email, password, options });
    if (error) throw error;
    if (data.session?.access_token && data.session.user?.id) return "dashboard";
    if (
      !data.session &&
      data.user &&
      !data.user.email_confirmed_at &&
      data.user.identities?.length !== 0
    )
      return "verify";
    throw Error("session");
  }
  if (mode === "login") {
    const { data, error } = await service.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    if (!data.session?.access_token || !data.session.user?.id)
      throw Error("session");
    return "dashboard";
  }
  if (mode === "resend") {
    const { error } = await service.resend({ type: "signup", email, options });
    if (error) throw error;
    return "verify";
  }
  if (mode === "forgot") {
    const { error } = await service.resetPasswordForEmail(email, {
      redirectTo: callback("recovery"),
    });
    if (error) throw error;
    return "forgot";
  }
  if (mode === "reset") {
    const { error } = await service.updateUser({ password });
    if (error) throw error;
    await logout();
    return "login";
  }
  throw Error("invalid");
}
export async function api<T>(path: string, input: object = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const guest = path === "simulate" || path === "rail";
  if (!guest) {
    if (!client) throw Error("auth");
    if (!url) throw Error("backend");
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) throw Error("auth");
    headers.Authorization = "Bearer " + data.session.access_token;
  }
  const res = await fetch((url || "/api") + "/" + path, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(import.meta.env.PROD ? 90000 : 25000),
  });
  if (!guest && [401, 403].includes(res.status)) {
    if (client) {
      const { data } = await client.auth.getSession();
      if (
        data.session &&
        headers.Authorization === "Bearer " + data.session.access_token
      ) {
        await logout();
        window.dispatchEvent(new Event("fog-expired"));
      }
    }
    throw Error("auth");
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "failed");
  return data;
}
export type Train = {
  number: string;
  name: string;
  dep: string;
  arr: string;
  km?: number;
  origin: string;
  start: string;
  end: string;
  days?: number[];
  runDays?: string[];
  kind?: string;
  classes?: string[];
  source?: string;
  sourceDate?: string;
  count?: number;
  fetched?: string;
  fromName?: string;
  toName?: string;
  offline?: boolean;
  wait?: number;
  scheduledDep?: string;
  observedAt?: string;
  projected?: boolean;
  slack: number;
};
export type Report = {
  fog?: boolean;
  weatherStamp?: string;
  assessed?: string;
  expiresAt?: string;
  risk: string;
  reason: string;
  confidence: string;
  age: number;
  margin: number;
  safetyMargin?: number;
  first?: number;
  second?: number;
  change?: number;
  significant?: number;
  cooldown?: number;
  buffer: number;
  required: number;
  available: number;
  arrival: string;
  departure: string;
  spread: number;
  alert: boolean;
  alternatives?: Train[] | null;
  observations?: {
    delay: number;
    stamp: string;
    platform: string;
    status: string;
    actual: boolean;
  }[];
};
export type Fields = Record<string, string | number | boolean>;
export type Row = {
  id: string;
  version: number;
  phase: string;
  updated: string;
  p: Fields;
  first: Train;
  second: Train;
  liveEnabled?: boolean;
  running?: ({
    delay: number;
    stamp: string;
    lastStation?: string;
    status: string;
  } | null)[];
  report?: Report;
  message: string;
  delivery: string;
};
export type State = {
  email: string;
  subscription: string;
  emailAlertsAvailable?: boolean;
  rows: Row[];
};
export const time = (v: string) =>
  new Date(v).toLocaleString(
    document.documentElement.lang === "hi" ? "hi-IN" : "en-IN",
    {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    },
  );

export async function googleLogin() {
  if (!client) throw Error("config");
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback("oauth") },
  });
  if (error) throw error;
}
