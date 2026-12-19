const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
async function test() {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1"
        ? r.continue()
        : r.abort(),
    );
    await p.goto("http://127.0.0.1:5173/");
    await p.locator(".finder").waitFor();
    for (const width of [1440, 375, 768]) {
      await p.setViewportSize({ width, height: 900 });
      if (width !== 768)
        await p.screenshot({
          timeout: 30000,
          path: "/private/tmp/fg" + width + ".png",
        });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      );
    }
    const pick = async (label, code) => {
      await p.getByLabel(label).first().fill(code);
      await p
        .locator(".fgOptions button")
        .filter({ hasText: "(" + code + ")" })
        .first()
        .click();
    };
    await pick("From station", "MAS");
    await pick("To station", "SBC");
    await p.locator(".orange").click();
    await p.locator(".results article").first().waitFor();
    console.log("MAS SBC", await p.locator(".results article").count());
    await p.locator(".tabs a").click();
    await pick("Boarding station", "GZB");
    await pick("Change trains at", "HPU");
    await pick("Destination", "AMRO");
    const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    for (const label of ["Boarding date", "Connection departure date"])
      await p.getByLabel(label).fill(day);
    await p.waitForTimeout(500);
    for (const label of ["First train", "Second train"]) {
      const combo = p.getByRole("combobox", { name: label, exact: true });
      await combo.click();
      await p.locator(".trainOptions button:enabled").first().click();
      await p.locator(".trainOptions").waitFor({ state: "hidden" });
    }
    await p.locator(".trip").waitFor();
    console.log(await p.locator(".trip").innerText());
    const monitor = p.locator(".connectionMonitor");
    await monitor.getByText(/Live running status unavailable/).waitFor();
    await monitor.getByLabel("Tracking mode").selectOption("manual");
    const delays = monitor.locator(".monitorLegs input[type=number]");

    await delays.first().fill("0");
    await monitor.locator('[data-risk="Unknown"]').waitFor();
    await delays.last().fill("0");
    await monitor.locator('[data-risk="Safe"]').waitFor();
    assert.equal(await monitor.getByRole("slider").count(), 2);
    await monitor.getByRole("slider").first().press("End");
    await monitor.locator('[data-risk="Missed"]').waitFor();
    assert.equal(await delays.first().inputValue(), "300");
    await delays.first().fill("345");
    await delays.last().fill("345");
    await monitor.locator('[data-risk="Safe"]').waitFor();
    assert.equal(await delays.first().inputValue(), "345");
    await monitor.getByRole("slider").first().press("Home");
    await delays.last().fill("0");
    await monitor.getByRole("slider").last().press("ArrowRight");
    assert.equal(await delays.last().inputValue(), "1");
    await delays.last().fill("0");
    await monitor.getByRole("checkbox").check();
    await monitor.locator('[data-risk="Safe"]').waitFor();
    await delays.first().fill("50");
    await monitor.locator(".riskToast").waitFor();
    await monitor.locator(".nextService b").first().waitFor();
    console.log(
      "Manual recommendation",
      await monitor.locator(".nextService b").first().innerText(),
    );
    await delays.last().fill("55");
    await monitor.locator('[data-risk="Safe"]').waitFor();
    await p.setViewportSize({ width: 375, height: 900 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await monitor.getByLabel("Tracking mode").selectOption("auto");
    await monitor.getByText(/Unable to assess connection risk/).waitFor();
    assert.equal(await monitor.locator("[role=alert]").count(), 0);
    await monitor.getByRole("button", { name: /Switch to Manual/ }).click();
    assert.equal(await delays.first().inputValue(), "50");
    assert.equal(await delays.last().inputValue(), "55");
    await monitor.locator('[data-risk="Safe"]').waitFor();
    await p.locator(".trip summary").first().click();
    await p.locator('.trip a[href^="#/live"]').first().click();
    await p.locator(".routeLine details").first().waitFor();
    console.log("route stops", await p.locator(".routeLine details").count());
    for (const width of [375, 1440]) {
      await p.setViewportSize({ width, height: 900 });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    const train = p.getByLabel("Train name or number").first();
    const number = await train.inputValue();
    await train.fill("Express");
    await p
      .locator(".fgOptions button")
      .filter({ hasText: /express/i })
      .first()
      .waitFor();
    await pick("Train name or number", number);
    await p.locator(".routeLine summary").first().waitFor();
    await p.getByText(/Live report unavailable/).waitFor();
    await p.getByText("Show route map").click();
    await p.locator(".leaflet-overlay-pane path").first().waitFor();
    await p.goto("http://127.0.0.1:5173/#/dashboard");
    await p.locator("h1").filter({ hasText: "Sign in" }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
