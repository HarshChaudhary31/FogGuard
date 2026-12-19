// Public settings only. Never print keys, tokens, or full responses.
import { loadEnv } from "vite";
import { publicKey } from "../src/config.ts";
const env = loadEnv("production", process.cwd(), "VITE_");
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
if (
  !publicKey(key || "") ||
  !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(env.VITE_SUPABASE_URL || "")
)
  throw Error("Check the public Supabase project URL and publishable key");
const response = await fetch(
  new URL("/auth/v1/settings", env.VITE_SUPABASE_URL),
  {
    headers: { apikey: key },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  },
);
if (!response.ok)
  throw Error("Cannot verify Auth settings. HTTP " + response.status);
const settings = await response.json();
if (
  settings.mailer_autoconfirm !== false ||
  !settings.external?.email ||
  settings.disable_signup !== false
) {
  console.error(
    "Release blocked. Enable email signup and Confirm email under Supabase Authentication → Providers → Email.",
  );
  process.exitCode = 1;
} else console.log("Email signup requires confirmation.");
if (env.VITE_GOOGLE_AUTH === "true" && !settings.external?.google) {
  console.error("Google OAuth is disabled on the server.");
  process.exitCode = 1;
}
