// Isolated browser responses for the two feeds. Risk still runs in the local Python API.
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
async function test() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(8000);
    const origin = "http://127.0.0.1:5173/";
    await p.clock.install();
    const day = "2031-01-02";
    const trains = [
      {
        start: "GZB",
        end: "HPU",
        dep: day + "T10:00:00+05:30",
        arr: day + "T11:20:00+05:30",
        number: "TEST-A",
        name: "Fixture A",
        origin: "2031-01-01",
      },
      {
        start: "HPU",
        end: "AMRO",
        dep: day + "T12:00:00+05:30",
        arr: day + "T13:00:00+05:30",
        number: "TEST-B",
        name: "Fixture B",
        origin: day,
      },
    ];
    const calls = [0, 0],
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", async (r) => {
      const url = r.request().url();
      if (!url.startsWith(origin)) return r.abort();
      if (!url.endsWith("/api/rail")) return r.continue();
      const x = r.request().postDataJSON();
      let json;
      if (x.op === "config")
        json = { interval: 120, buffer: 5, liveEnabled: true };
      else if (x.op === "between")
        json =
          x.start === "GZB"
            ? [trains[0]]
            : [
                { ...trains[1], dep: day + "T10:59:00+05:30", number: "EARLY" },
                trains[1],
              ];
      else if (x.op === "live") {
        const i = trains.findIndex((t) => t.number === x.number),
          n = ++calls[i];
        assert.equal(x.day, trains[i].origin);
        if (n === 4 && i === 1)
          return r.fulfill({ status: 503, json: { error: "provider" } });
        const stamp = await p.evaluate(() => Date.now());
        json = {
          ...trains[i],
          stamp: new Date(stamp - 5000).toISOString(),
          expires: new Date(stamp + 300000).toISOString(),
          fresh: n !== 5,
          delay: i ? (n >= 3 ? 35 : 0) : n >= 2 ? 35 : 0,
          status: "Running",
          stops: [
            { code: trains[i].start, platform: "1" },
            { code: trains[i].end, platform: "2" },
          ],
        };
      } else if (x.op === "station") json = [{ name: x.q, code: x.q }];
      else if (x.op === "weather")
        return r.fulfill({ status: 503, json: { error: "provider" } });
      else json = [];
      await r.fulfill({ json });
    });
    await p.goto(origin + "#/planner");
    for (const [label, code] of [
      ["Boarding station", "GZB"],
      ["Change trains at", "HPU"],
      ["Destination", "AMRO"],
    ]) {
      await p.getByLabel(label).fill(code);
      await p
        .locator(".fgOptions button")
        .filter({ hasText: "(" + code + ")" })
        .first()
        .click();
    }
    await p.getByLabel("Boarding date").fill(day);
    await p.getByLabel("Connection departure date").fill(day);
    await p.getByLabel("First train", { exact: true }).click();
    await p
      .locator(".trainOptions button")
      .filter({ hasText: "TEST-A" })
      .click();
    await p.getByLabel("Second train", { exact: true }).click();
    assert.ok(
      await p
        .locator(".trainOptions button")
        .filter({ hasText: "EARLY" })
        .isDisabled(),
    );
    await p
      .locator(".trainOptions button")
      .filter({ hasText: "TEST-B" })
      .click();
    const m = p.locator(".connectionMonitor");
    const risk = (x) => m.locator('[data-risk="' + x + '"]').waitFor();
    await risk("Safe");
    assert.deepEqual(calls, [1, 1]);
    assert.equal(await m.getByText(/Expected ·/).count(), 4);
    const refresh = m.getByRole("button", { name: /Refresh status/ });
    assert.ok(await refresh.isDisabled());
    await p.clock.fastForward(61000);
    assert.deepEqual(calls, [1, 1]);
    await refresh.click();
    await risk("High Risk");
    await m
      .getByRole("alert")
      .filter({ hasText: "First train delay increased" })
      .waitFor();
    assert.deepEqual(calls, [2, 2]);
    await p.clock.fastForward(121000);
    await risk("Safe");
    await m
      .getByRole("alert")
      .filter({ hasText: "Connecting departure changed" })
      .waitFor();
    await p.clock.fastForward(121000);
    await m.getByText("Update unavailable", { exact: false }).waitFor();
    await m.getByText(/Unable to assess connection risk/).waitFor();
    assert.equal(await m.getByText(/Last report · RailRadar/).count(), 2);
    await m
      .getByText(/Last known delay/)
      .first()
      .waitFor();
    assert.ok(await refresh.isDisabled());
    await p.clock.fastForward(121000);
    await m
      .getByText(/Stale or inactive/)
      .first()
      .waitFor();
    assert.deepEqual(calls, [5, 4]);
    await m.getByLabel("Tracking mode").selectOption("manual");
    const delays = m.locator(".monitorLegs input[type=number]");
    await delays.last().fill("0");
    for (const [one, two, name, margin, message] of [
      [0, 0, "Safe", 27, "Your connection is likely safe."],
      [20, 0, "Moderate Risk", 7, "Warning: Your connection is at risk."],
      [
        35,
        0,
        "High Risk",
        -8,
        "Critical Warning: You are likely to miss your connecting train.",
      ],
      [35, 25, "Safe", 17, "Your connection is likely safe."],
    ]) {
      await delays.first().fill(String(one));
      await delays.last().fill(String(two));
      await risk(name);
      await m
        .locator(".riskHeadline h3")
        .filter({ hasText: message })
        .waitFor();
      assert.equal(
        await m.locator(".marginValue b").innerText(),
        margin + " min",
      );
      console.log(name, margin);
      if (name === "Moderate Risk" || name === "High Risk") {
        await m.locator(".riskToast").waitFor();
        await p.clock.fastForward(5000);
        assert.equal(await m.locator(".riskToast").count(), 0);
        await risk(name);
      }
    }
    await m.getByLabel("Extra uncertainty").fill("10");
    await risk("Moderate Risk");
    await m.getByLabel("Walking time").fill("12");
    await risk("High Risk");
    await m.getByLabel("Platform change").fill("4");
    await m.locator(".marginValue b").filter({ hasText: "-1 min" }).waitFor();
    assert.equal(await m.locator(".riskToast").count(), 1);
    await m.getByLabel("Accessibility allowance").fill("3");
    await m.locator(".marginValue b").filter({ hasText: "-4 min" }).waitFor();
    await p.clock.fastForward(125000);
    assert.deepEqual(calls, [5, 4]);
    assert.deepEqual(errors, []);
    console.log(
      "Isolated Auto mode passed: origin dates, invalid connection, both delay changes, escalation, outage, stale status, backoff and manual pause",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
