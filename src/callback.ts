export function redirectUrl(flow: string, origin: string, configured?: string) {
  const target = new URL(configured?.trim() || origin);
  if (
    target.protocol !== "https:" &&
    !(
      target.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)
    )
  )
    throw Error("Invalid app URL");
  target.search = "";
  target.hash = "";
  if (!target.pathname.endsWith("/")) target.pathname += "/";
  if (flow === "recovery" || flow === "oauth")
    target.searchParams.set("flow", flow);
  return target.href;
}
export function callbackParams(url: URL) {
  const fragment = url.hash.slice(1);
  const params = new URLSearchParams(url.search);
  const extra = fragment.startsWith("/") ? fragment.split("?")[1] : fragment;
  for (const [k, v] of new URLSearchParams(extra))
    if (!params.has(k)) params.set(k, v);
  return params;
}
