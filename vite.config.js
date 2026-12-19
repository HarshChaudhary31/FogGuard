import { spawn } from "node:child_process";
import tailwindcss from "@tailwindcss/vite";
import { loadEnv } from "vite";
import { configuration, publicKey } from "./src/config.ts";
export default ({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  for (const [name, value] of Object.entries(env)) {
    if (
      value &&
      (/SERVICE_ROLE|SECRET|PASSWORD|PRIVATE_KEY|RAILRADAR|AWS_ACCESS|ACCESS_TOKEN|DATABASE_URL|DB_URL|POSTGRES/i.test(
        name,
      ) ||
        value.startsWith("sb_secret_") ||
        (["VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_ANON_KEY"].includes(
          name,
        ) &&
          !publicKey(value)))
    )
      throw Error("Refusing to expose a private credential. Check " + name);
  }
  if (
    command === "build" &&
    (process.env.VERCEL || env.VITE_API_URL || env.VITE_APP_URL)
  ) {
    const cfg = configuration(
      env.VITE_SUPABASE_URL,
      env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY,
      env.VITE_API_URL,
    );
    if (process.env.VERCEL && (cfg.missing.length || cfg.url === "/api"))
      throw Error(
        "Vercel requires public Supabase settings and an absolute HTTPS VITE_API_URL",
      );
    if (cfg.url.startsWith("https://")) {
      const api = new URL(cfg.url);
      if (api.hostname.endsWith(".onrender.com") && api.pathname !== "/api")
        throw Error("Render VITE_API_URL must end in /api");
    }
    if (env.VITE_API_URL && !cfg.url)
      throw Error("Invalid production VITE_API_URL");
    if (
      env.VITE_APP_URL &&
      (!configuration("", "", env.VITE_APP_URL).url ||
        env.VITE_APP_URL.trim().startsWith("/"))
    )
      throw Error("Invalid production VITE_APP_URL");
  }
  const local =
    command === "serve" &&
    process.env.FOGGUARD_TEST !== "1" &&
    !isPreview &&
    mode === "development" &&
    loadEnv(mode, process.cwd(), "FOGGUARD_").FOGGUARD_LOCAL_ACCOUNTS === "1" &&
    !env.VITE_API_URL &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(env.VITE_SUPABASE_URL);
  return {
    plugins: [
      tailwindcss(),
      local && {
        name: "fogguard-local-accounts",
        configureServer(server) {
          const child = spawn("python3", ["backend/local_accounts.py"], {
            stdio: "inherit",
            env: {
              ...process.env,
              RAILRADAR_KEY:
                loadEnv(mode, process.cwd(), "RAILRADAR_").RAILRADAR_KEY || "",
              SUPABASE_URL: env.VITE_SUPABASE_URL,
              SUPABASE_PUBLIC_KEY:
                env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY,
            },
          });
          const stop = () => child.kill();
          process.once("exit", stop);
          server.httpServer?.once("close", () => {
            process.off("exit", stop);
            stop();
          });
        },
      },
    ],
    build: {
      rollupOptions: {
        output: { manualChunks: { supabase: ["@supabase/supabase-js"] } },
      },
    },
    define: {
      global: "globalThis",
      ...(local
        ? { "import.meta.env.VITE_API_URL": JSON.stringify("/api") }
        : {}),
    },
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        ...(local
          ? {
              "^/api/(state|save|cancel|delete|stations|trains|alerts)$":
                "http://127.0.0.1:8788",
            }
          : {}),
        "/api": "http://127.0.0.1:8787",
      },
    },
  };
};
