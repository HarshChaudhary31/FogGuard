import test from "node:test";
import assert from "node:assert/strict";
import { snapshot, dateIST } from "../src/snapshot.ts";
const now = Date.parse("2031-03-01T18:30:00Z");
const r = {
  risk: "Safe",
  alert: false,
  expiresAt: new Date(now + 60000).toISOString(),
  departure: new Date(now + 90000).toISOString(),
};
test("IST date rolls at 18:30 UTC", () => {
  assert.equal(dateIST(now - 1), "2031-03-01");
  assert.equal(dateIST(now), "2031-03-02");
});
test("fresh snapshot is preserved", () =>
  assert.equal(snapshot(r, "active", now), r));
test("expiry boundary hides safe status", () =>
  assert.equal(snapshot(r, "active", now + 60000).risk, "Unknown"));
test("invalid expiry fails closed", () =>
  assert.equal(
    snapshot({ ...r, expiresAt: "bad" }, "active", now).risk,
    "Unknown",
  ));
test("elapsed departure is no longer current", () =>
  assert.equal(
    snapshot({ ...r, departure: new Date(now).toISOString() }, "active", now)
      .risk,
    "Unknown",
  ));
test("archived assessment remains historical", () =>
  assert.equal(snapshot(r, "completed", now + 100000), r));
test("guest output is independent of wall clock", () =>
  assert.equal(snapshot(r, undefined, now + 100000), r));
import { configuration } from "../src/config.ts";
test("missing settings fail closed", () =>
  assert.deepEqual(configuration().missing, [
    "VITE_SUPABASE_URL",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "VITE_API_URL",
  ]));
const project = "https://fixture.supabase.co",
  key = "sb_publishable_test";
test("validate issuer and normalize API URL", () => {
  assert.deepEqual(configuration("bad", key, "https://example.org").missing, [
    "VITE_SUPABASE_URL",
  ]);
  const c = configuration(project, key, "https://example.org/");
  assert.deepEqual(c.missing, []);
  assert.equal(c.url, "https://example.org");
});
test("invalid endpoints blocked", () => {
  for (const x of ["http://example.org", "x", "https://example.org/?x=1"])
    assert.ok(configuration(project, key, x).missing.includes("VITE_API_URL"));
});
test("allow legacy anon and reject secret roles", () => {
  const legacy = (role) =>
    "e30." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".x";
  for (const k of [legacy("service_role"), "sb_secret_bad", "x"])
    assert.ok(configuration(project, k, "/api").missing.length);
  assert.deepEqual(configuration(project, legacy("anon"), "/api").missing, []);
});
import { redirectUrl, callbackParams } from "../src/callback.ts";
test("confirmation uses only the app root on local and deployed origins", () => {
  for (const base of [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "https://app.example.org",
  ]) {
    assert.equal(redirectUrl("confirm", base), base + "/");
    assert.equal(redirectUrl("recovery", base), base + "/?flow=recovery");
  }
  assert.equal(
    redirectUrl(
      "confirm",
      "http://localhost:5173",
      "https://app.example.org/fog/#/login",
    ),
    "https://app.example.org/fog/",
  );
});
test("read callback parameters before the hash router", () => {
  for (const path of [
    "?code=value#/verify",
    "#code=value",
    "#/verify?code=value",
  ]) {
    assert.equal(
      callbackParams(new URL("https://example.org/" + path)).get("code"),
      "value",
    );
  }
  assert.equal(
    callbackParams(new URL("https://example.org/#error_code=otp_expired")).get(
      "error_code",
    ),
    "otp_expired",
  );
  assert.equal(
    callbackParams(new URL("https://example.org/#/track/j#abc")).size,
    0,
  );
});
import { transition } from "../src/alerts.ts";
test("warnings suppress duplicates and prioritize critical changes", () => {
  const safe = { risk: "Safe", reason: "enough", first: 0, change: 0 };
  const tight = { ...safe, risk: "Moderate Risk", reason: "small", first: 19 };
  const high = { ...tight, risk: "High Risk", reason: "tight", first: 32 };
  let state = transition({}, safe, 0);
  assert.equal(state.reason, undefined);
  state = transition(state.memory, tight, 1);
  assert.equal(state.reason, "delay");
  assert.equal(transition(state.memory, tight, 2).reason, undefined);
  state = transition(state.memory, high, 3);
  assert.equal(state.reason, "tight");
  assert.equal(transition(state.memory, high, 4000000).reason, undefined);
});
test("platform, stale and missing report transitions", () => {
  const previous = { risk: "Safe", reason: "enough", first: 0, change: 0 };
  assert.equal(
    transition({ previous }, { ...previous, change: 10 }, 1).reason,
    "platform",
  );
  for (const reason of ["missing", "stale"]) {
    const next = { risk: "Unknown", reason };
    const a = transition({ previous }, next, 1);
    assert.equal(a.reason, reason);
    assert.equal(transition(a.memory, next, 6000000).reason, undefined);
  }
});
test("departure changes are reported once, with critical escalation during cooldown", () => {
  const first = { risk: "Safe", reason: "enough", second: 0 };
  const reading = { ...first, second: 8 };
  const one = transition({ previous: first }, reading, 1000);
  assert.equal(one.reason, "departure");
  assert.equal(transition(one.memory, reading, 4000000).reason, undefined);
  assert.equal(
    transition(
      one.memory,
      { ...reading, risk: "High Risk", reason: "tight" },
      1500,
    ).reason,
    "tight",
  );
});
test("no delay increase on recovery or unchanged readings, even after cooldown", () => {
  const previous = { risk: "Safe", reason: "enough", first: 25 };
  const memory = { previous, notified: { ...previous, first: 0 }, last: 1 };
  for (const first of [25, 20])
    assert.equal(
      transition(memory, { ...previous, first }, 4000000).reason,
      undefined,
    );
  const stale = { risk: "Unknown", reason: "stale" };
  const lost = transition(memory, stale, 10);
  assert.equal(lost.reason, "stale");
  assert.equal(transition(lost.memory, stale, 11).reason, undefined);
});
test("production URL validation rejects loopback", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"])
    assert.equal(configuration("", "", "https://" + host + "/api").url, "");
});
