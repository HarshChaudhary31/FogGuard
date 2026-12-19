export function publicKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  try {
    const parts = key.split(".");
    return (
      parts.length === 3 &&
      JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))).role ===
        "anon"
    );
  } catch {
    return false;
  }
}
export function configuration(project = "", key = "", api = "") {
  const projectUrl = project.trim().replace(/\/+$/, ""),
    publishable = key.trim(),
    url = api.trim().replace(/\/+$/, "");
  const missing: string[] = [];
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(projectUrl))
    missing.push("VITE_SUPABASE_URL");
  if (!publicKey(publishable)) missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");
  try {
    const u = new URL(url);
    if (
      u.protocol !== "https:" ||
      /^(?:.*\.)?localhost\.?$|^127\.|^0\.0\.0\.0$|^\[::1\]$/i.test(
        u.hostname,
      ) ||
      u.username ||
      u.password ||
      u.search ||
      u.hash
    )
      throw Error();
  } catch {
    if (url !== "/api") missing.push("VITE_API_URL");
  }
  return {
    projectUrl,
    publishable,
    url: missing.includes("VITE_API_URL") ? "" : url,
    missing,
  };
}
