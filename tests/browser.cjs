process.env.FOGGUARD_TEST = "1";
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const base = "http://127.0.0.1:5198/";
const widths = [375, 390, 768, 1024, 1440];
async function check(p, width) {
  await p.setViewportSize({ width, height: 840 });
  const measured = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(
    measured <= width,
    `${p.url()} width ${width} overflows to ${measured}`,
  );
}
async function run() {
  const b = await chromium.launch({ channel: "chrome" });
  let server, guestServer;
  const { createServer } = await import("vite");
  guestServer = await createServer({
    server: { host: "127.0.0.1", port: 5198, strictPort: true },
    envFile: false,
    define: {
      "import.meta.env.VITE_SUPABASE_URL": '""',
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '""',
      "import.meta.env.VITE_API_URL": '""',
    },
  });
  await guestServer.listen();
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(15000);
    await p.route("**/*", (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1"
        ? r.continue()
        : r.abort(),
    );
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("requestfailed", (r) => {
      if (!r.failure().errorText.includes("ABORTED")) errors.push(r.url());
    });
    p.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource/.test(m.text()))
        errors.push(m.text());
    });
    const text = (s) => p.getByText(s, { exact: true }).first();
    const click = async (s) => {
      if (
        !(await p
          .getByText(s, { exact: true })
          .filter({ visible: true })
          .count()) &&
        ["Notifications", "Profile & settings", "Journey history"].includes(s)
      )
        await p.locator(".more summary").click();
      await p
        .getByText(s, { exact: true })
        .filter({ visible: true })
        .first()
        .click();
    };
    const label = (s) => p.getByLabel(s).first();
    const fill = (s, v) => label(s).fill(String(v));
    const view = async (s) => {
      await p.locator("h1").filter({ hasText: s }).waitFor();
      for (const w of widths) await check(p, w);
    };
    await p.goto(base);
    await view("Never miss");
    assert.ok(
      await p.evaluate(async () => {
        const img = new Image();
        img.src = "/rail.png";
        await img.decode();
        return img.naturalWidth > 0;
      }),
    );
    await p.keyboard.press("Tab");
    assert.ok(
      await p.evaluate(() => document.activeElement.matches(":focus-visible")),
    );
    await p.locator("#how").scrollIntoViewIfNeeded();
    await p.waitForTimeout(650);
    assert.ok(await p.evaluate(() => scrollY > 0));
    await label("Theme").click();
    await p.locator("body.dark").waitFor();
    await click("हिंदी");
    await view("अपनी अगली");
    await click("EN");
    await view("Never miss");
    await label("Theme").click();
    await click("Try simulator");
    await view("Connection simulator");
    const verdict = async (value) =>
      p.locator(".verdict h2").filter({ hasText: value }).waitFor();
    await verdict("Safe");
    await fill("Inbound delay", 19);
    await verdict("At risk");
    await fill("Inbound delay", 32);
    await verdict("Critical");
    await p.locator(".backup article").first().waitFor();
    assert.equal(await p.locator(".log p").count(), 2);
    await fill("Inbound delay", 33);
    await p.waitForTimeout(380);
    assert.equal(await p.locator(".log p").count(), 2);
    for (const [name, status] of [
      ["Safe", "Safe"],
      ["Tight", "At risk"],
      ["Missed", "Critical"],
      ["Missing updates", "Unverified"],
      ["Stale updates", "Unverified"],
      ["Platform change", "Critical"],
      ["Alternative service", "Critical"],
    ]) {
      await p
        .locator(".scenario button")
        .filter({ hasText: name })
        .first()
        .click();
      await verdict(status);
      await p.waitForTimeout(300);
      await verdict(status);
    }
    for (const width of widths) await check(p, width);
    await p.screenshot({ path: "/private/tmp/fg-verdict.png", timeout: 30000 });
    await click("हिंदी");
    await verdict("सुरक्षित");
    await check(p, 375);
    await p.screenshot({ path: "/private/tmp/fg-mobile.png", timeout: 30000 });
    await click("EN");
    await verdict("Safe");
    await check(p, 1440);
    await p.locator(".controls a").click();
    await label("Both platforms known").waitFor();
    for (const [key, v] of Object.entries({
      "Scheduled arrival": "2031-01-01T23:50",
      "Scheduled departure": "2031-01-02T00:35",
      "First train delay": 0,
      "Connecting train delay": 0,
      "Update age": 0,
      "Walking time": 5,
      "Platform change": 5,
      "Accessibility allowance": 0,
    }))
      await fill(key, v);
    await label("Both platforms known").check();
    for (const [field, n, risk] of [
      ["First train delay", 0, "Safe"],
      ["First train delay", 21, "Moderate Risk"],
      ["First train delay", 30, "High Risk"],
      ["First train delay", 50, "Missed connection projected"],
      ["Connecting train delay", 50, "Safe"],
      ["Update age", 30, "Insufficient data"],
      ["Update age", 0, "Safe"],
      ["Accessibility allowance", 30, "High Risk"],
      ["Accessibility allowance", 0, "Safe"],
      ["Platform change", 35, "High Risk"],
    ]) {
      await fill(field, n);
      await text(risk).waitFor();
    }
    await text("Would trigger an alert").waitFor();
    await label("Updates unavailable").check();
    await text("Insufficient data").waitFor();
    await text("No alert triggered").waitFor();
    await label("Updates unavailable").uncheck();
    await text("High Risk").waitFor();
    await p.locator("main summary").first().click();
    await view("Connection simulator");
    await p.goto(base + "#/dashboard");
    await view("Sign in");
    await p.getByText(/Account services are temporarily unavailable/).waitFor();
    assert.ok(await p.locator("form [type=submit]").isDisabled());
    assert.doesNotMatch(
      await p.locator("body").innerText(),
      /VITE_|Cognito|Supabase/,
    );
    for (const w of [1440, 375]) {
      await check(p, w);
      await p.screenshot({
        path: "/private/tmp/auth-" + w + ".png",
        fullPage: true,
      });
    }
    await label("Theme").click();
    await p.locator("body.dark").waitFor();
    await p.screenshot({ path: "/private/tmp/auth-dark.png", fullPage: true });
    await label("Theme").click();
    await click("Explore Guest Simulator");
    await view("Connection simulator");
    console.log(
      "Public routes, guest API, language, theme, focus, simulator and responsive checks passed",
    );

    server = await createServer({
      server: { host: "127.0.0.1", port: 5199, strictPort: true },
      define: {
        "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY":
          '"sb_publishable_browserfixture"',
        "import.meta.env.VITE_SUPABASE_URL": '"https://fixture.supabase.co"',
        "import.meta.env.VITE_API_URL": '"/api"',
      },
    });
    await server.listen();
    const origin = "http://127.0.0.1:5199/";
    let rows = [],
      subscription = "Off",
      expired = false,
      duplicate = true,
      wrong = true,
      unverified = true,
      badLogin = true;
    const calls = [];
    const email = "qa@example.org";
    const token =
      "e30." +
      Buffer.from(
        JSON.stringify({
          sub: "test",
          email,
          exp: Math.floor(Date.now() / 1000) + 3600,
          iat: Math.floor(Date.now() / 1000),
        }),
      ).toString("base64url") +
      ".x";
    const user = {
      id: "test",
      email,
      email_confirmed_at: new Date().toISOString(),
      role: "authenticated",
      identities: [{ provider: "email" }],
    };
    const session = {
      user,
      access_token: token,
      refresh_token: "fixture",
      expires_in: 3600,
      token_type: "bearer",
    };
    let instant = false;
    await p.route("https://fixture.supabase.co/**", async (r) => {
      const url = new URL(r.request().url()),
        path = url.pathname.split("/").pop(),
        grant = url.searchParams.get("grant_type");
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
      };
      if (r.request().method() === "OPTIONS")
        return r.fulfill({ headers, status: 200, body: "" });
      if (["signup", "resend", "recover"].includes(path))
        assert.equal(
          url.searchParams.get("redirect_to"),
          origin + (path === "recover" ? "?flow=recovery" : ""),
        );
      calls.push(grant || path);
      let json = {},
        status = 200;
      const fail = (code) => {
        status = 400;
        json = { code, error_code: code, message: code };
      };
      if (path === "signup") {
        if (duplicate) {
          duplicate = false;
          fail("user_already_exists");
        } else json = instant ? session : { ...user, email_confirmed_at: null };
      } else if (grant === "password" && badLogin) {
        badLogin = false;
        fail("invalid_credentials");
      } else if (grant === "password" && unverified) {
        unverified = false;
        fail("email_not_confirmed");
      } else if (grant === "pkce" && wrong) {
        wrong = false;
        fail("flow_state_expired");
      } else if (path === "token") json = session;
      else if (path === "user") json = user;
      return r.fulfill({ headers, json, status });
    });
    const trains = ["A", "B"].map((k, i) => ({
      number: String(i + 1),
      name: k + " Service",
      arr: i ? "2031-01-01T14:00:00+05:30" : "2031-01-01T12:00:00+05:30",
      dep: i ? "2031-01-01T13:00:00+05:30" : "2031-01-01T11:00:00+05:30",
    }));
    await p.route(origin + "api/**", async (r) => {
      const x = r.request().postDataJSON(),
        action = r.request().url().split("/").pop();
      if (action === "rail")
        return r.fulfill({
          json:
            x.op === "config"
              ? { buffer: 5, interval: 120 }
              : x.op === "station"
                ? [{ code: x.q, name: x.q + " station" }]
                : x.op === "between"
                  ? [trains[x.start === "A" ? 0 : 1]]
                  : [],
        });
      assert.equal(r.request().headers().authorization, "Bearer " + token);
      if (expired) return r.fulfill({ status: 401, json: { error: "auth" } });
      let json = {};
      if (action === "state") json = { rows, email, subscription };
      if (action === "stations") json = [{ code: x.q, name: x.q + " station" }];
      if (action === "trains") json = [trains[x.start === "A" ? 0 : 1]];
      if (action === "alerts") subscription = x.enable ? "Pending" : "Off";
      if (action === "save") {
        json = {
          id: "j#local",
          phase: "active",
          version: 1,
          p: x,
          first: trains[0],
          second: trains[1],
          updated: new Date().toISOString(),
        };
        rows = [json];
      }
      if (action === "cancel") rows[0].phase = "cancelled";
      if (action === "delete") rows = [];
      return r.fulfill({ json });
    });
    await p.goto(origin + "#/register");
    await view("Create account");
    const submit = () => p.locator("form button[type=submit]").click();
    await fill("Email", "invalid");
    await fill("Password", "weak");
    await submit();
    assert.equal(calls.length, 0);
    await fill("Email", email);
    await fill("Password", "short");
    await submit();
    assert.equal(calls.length, 0);
    await fill("Password", "Example1!");
    assert.equal(await p.locator("form input").count(), 2);
    await text("Good").waitFor();
    await label("Show password").click();
    assert.equal(await p.locator("#password").getAttribute("type"), "text");
    await label("Hide password").click();
    await p.locator("form").evaluate((f) => {
      f.requestSubmit();
      f.requestSubmit();
    });
    await text("This email is already registered. Try signing in.").waitFor();
    assert.equal(calls.length, 1);
    await submit();
    await view("Verify email");
    await click("Resend verification link");
    await p.getByText(/If confirmation is pending/).waitFor();
    assert.ok(await p.locator("form [type=submit]").isDisabled());
    await p.evaluate(() => sessionStorage.removeItem("resendUntil"));
    await p.goto(origin + "?flow=confirm&code=expired");
    await view("Sign in");
    await p.getByText(/This link expired/).waitFor();
    await fill("Email", email);
    await fill("Password", "Example1!");
    await submit();
    await text("Email or password is incorrect.").waitFor();
    await submit();
    await view("Verify email");
    await click("Resend verification link");
    await p.getByText(/If confirmation is pending/).waitFor();
    assert.ok(await p.locator("form [type=submit]").isDisabled());
    await p.evaluate(() => sessionStorage.removeItem("resendUntil"));
    await p.goto(origin + "#error=access_denied&error_code=otp_expired");
    await view("Sign in");
    await p.getByText(/This link expired/).waitFor();
    await click("Resend verification link");
    await view("Verify email");
    await fill("Email", email);
    await submit();
    await p.getByText(/If confirmation is pending/).waitFor();
    assert.ok(await p.locator("form [type=submit]").isDisabled());
    await p.evaluate(() => sessionStorage.removeItem("resendUntil"));
    await p.goto(origin + "?code=verified#/verify");
    await view("Email verified");
    assert.ok(!p.url().includes("code="));
    await view("My journeys");
    await click("Sign out");
    await view("Never miss");
    await click("Sign in");
    await click("Forgot password?");
    await view("Forgot password");
    await fill("Email", email);
    await submit();
    await p.getByText(/If your account exists/).waitFor();
    await p.goto(origin + "?flow=recovery&code=recover");
    await view("Reset password");
    await fill("Password", "Example2!");
    await submit();
    await view("Sign in");
    await fill("Email", email);
    await fill("Password", "Example2!");
    await submit();
    await view("My journeys");
    await p.reload();
    await text("Nothing here yet.").waitFor();
    console.log(
      "Supabase SDK browser flows passed with isolated HTTP fixtures:",
      calls.join(", "),
    );
    await click("Plan a journey");
    await view("Plan a journey");
    for (const [name, v] of [
      ["Boarding station", "A"],
      ["Change trains at", "B"],
      ["Destination", "C"],
    ]) {
      await fill(name, v);
      await click(v + " station (" + v + ")");
    }
    await fill("Boarding date", "2031-01-01");
    await fill("Connection departure date", "2031-01-01");
    for (const label of ["First train", "Second train"]) {
      await p.getByRole("combobox", { name: label, exact: true }).click();
      await p.locator(".trainOptions button:enabled").first().click();
    }
    for (const k of [
      "Walking time",
      "Platform change",
      "Accessibility allowance",
    ])
      await fill(k, 5);
    await click("Save journey");
    await view("Journey tracking");
    await click("Alternative trains");
    await view("Alternative trains");
    await click("Journey tracking");
    await click("Edit");
    await view("Plan a journey");
    await fill("Walking time", 7);
    await click("Save journey");
    await view("Journey tracking");
    assert.equal(rows[0].p.walk, 7);
    p.once("dialog", (d) => d.dismiss());
    await click("Cancel journey");
    assert.equal(rows[0].phase, "active");
    p.once("dialog", (d) => d.accept());
    await click("Cancel journey");
    await view("Journey history");
    await p.getByText(/cancelled/).waitFor();
    await click("Notifications");
    await view("Notifications");
    await text("Nothing here yet.").waitFor();
    await click("Profile & settings");
    await view("Profile & settings");
    await click("Enable alerts");
    await click("Disable alerts");
    await text("Enable alerts").waitFor();
    await click("Sign out");
    await view("Never miss");
    await click("Sign in");
    await fill("Email", email);
    await fill("Password", "Example2!");
    await submit();
    await view("My journeys");
    await click("Journey history");
    await p.getByText(/cancelled/).waitFor();
    await p.locator("a.panel").first().click();
    p.once("dialog", (d) => d.accept());
    await click("Delete from history");
    await text("Nothing here yet.").waitFor();
    assert.equal(rows.length, 0);
    expired = true;
    await click("My journeys");
    await view("Sign in");
    expired = false;
    instant = true;
    await click("Create account");
    await view("Create account");
    await fill("Email", email);
    await fill("Password", "Example2!");
    await submit();
    await view("My journeys");
    assert.deepEqual(errors, []);
    console.log(
      "Private screens, cancel dialog, logout, re-login, unauthorized redirect and console checks passed",
    );
  } catch (e) {
    console.error(
      (await b.contexts()[0]?.pages()[0]?.locator("body").innerText())?.slice(
        -500,
      ),
    );
    throw e;
  } finally {
    await b.close();
    await server?.close();
    await guestServer?.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
