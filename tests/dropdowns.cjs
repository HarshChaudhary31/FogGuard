const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
async function test() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [1440, 375]) {
      const mobile = width === 375;
      const p = await browser.newPage({
        viewport: { width, height: 840 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(8500);
      await p.route("**/*", (r) =>
        new URL(r.request().url()).hostname === "127.0.0.1"
          ? r.continue()
          : r.abort(),
      );
      await p.goto("http://127.0.0.1:5173/#/planner");
      await p.getByLabel("Theme").click();
      await p.locator("body.dark").waitFor();
      const press = (l) => (mobile ? l.tap() : l.click());
      const combo = (name) => p.getByRole("combobox", { name, exact: true });
      const menu = p.getByRole("listbox");
      async function checkSpacing() {
        const fields = await p.locator(".fgField input").evaluateAll((inputs) =>
          inputs.map((input) => {
            const box = input.getBoundingClientRect();
            const left = input.previousElementSibling.getBoundingClientRect();
            const right = input.nextElementSibling.getBoundingClientRect();
            const style = getComputedStyle(input);
            return {
              start: box.left + parseFloat(style.paddingLeft) - left.right,
              end: right.left - box.right + parseFloat(style.paddingRight),
              centered: [left, right].every(
                (icon) =>
                  Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2) <
                  1,
              ),
              overflow: style.textOverflow,
            };
          }),
        );
        assert.equal(fields.length, 5);
        for (const field of fields) {
          assert.ok(
            field.start >= 10 && field.end >= 10 && field.centered,
            JSON.stringify(field),
          );
          assert.equal(field.overflow, "ellipsis");
        }
      }
      await checkSpacing();
      async function inside() {
        await checkSpacing();
        const box = await menu.boundingBox();
        assert.ok(
          box &&
            box.x >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y >= 0 &&
            box.y + box.height <= 841,
          JSON.stringify(box),
        );
      }
      for (const [label, code] of [
        ["Boarding station", "GZB"],
        ["Change trains at", "HPU"],
        ["Destination", "AMRO"],
      ]) {
        const field = combo(label);
        await field.fill(code);
        const option = p
          .getByRole("option")
          .filter({ hasText: "(" + code + ")" })
          .first();
        await option.waitFor();
        await inside();
        if (mobile) await press(option);
        else await field.press("Enter");
        await menu.waitFor({ state: "hidden" });
        assert.ok((await field.inputValue()).includes(code));
      }
      const day = new Date(Date.now() + 2 * 86400000)
        .toISOString()
        .slice(0, 10);
      await p.getByLabel("Boarding date").fill(day);
      await p.getByLabel("Connection departure date").fill(day);
      for (const label of ["First train", "Second train"]) {
        const field = combo(label);
        await press(field);
        const options = menu.locator("button:enabled");
        await options.first().waitFor();
        await inside();
        await field.fill("zzzz-no-service");
        await menu.getByText("No train matches your search.").waitFor();
        await field.press("Escape");
        await menu.waitFor({ state: "hidden" });
        await press(field);
        await press(p.locator("h1"));
        await menu.waitFor({ state: "hidden" });
        await press(field);
        await options.first().waitFor();
        assert.ok((await options.first().innerText()).includes("IST"));
        if (mobile) await press(options.first());
        else {
          await field.press("ArrowDown");
          await field.press("ArrowUp");
          await field.press("Enter");
        }
        await menu.waitFor({ state: "hidden" });
        const text = await field.inputValue();
        assert.ok(text.includes(" · "));
        await press(field);
        await menu.locator('[aria-selected="true"]').waitFor();
        await field.fill(text.split(" · ")[0]);
        assert.equal(await options.count(), 1);
        await field.press("Escape");
        assert.equal(await field.inputValue(), text);
      }
      await checkSpacing();
      const mode = p.getByLabel("Tracking mode");
      await mode.selectOption("manual");
      await p.getByLabel("First train delay (minutes)").fill("50");
      await p.getByLabel("Second train delay (minutes)").fill("0");
      await p.locator(".riskBoard[data-level=critical]").waitFor();
      await p.locator(".riskBoard").scrollIntoViewIfNeeded();
      await p.screenshot({
        path: "/private/tmp/fg-dashboard-" + width + ".png",
        timeout: 30000,
      });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(errors, []);
      console.log(
        width,
        "dark mode, station and train selection, arrow keys, Escape, outside click, selected option, search, viewport bounds and risk banner passed",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
