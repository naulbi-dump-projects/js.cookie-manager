import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const source = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const [html, css, ui] = await Promise.all(["popup.html", "popup.css", "popup-ui.js"].map(source));
const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
  .replace('<img class="brand__logo" src="icons/icon128.png"', '<img class="brand__logo"')
  .replace("</body>", '<script type="module" src="/fixture.js"></script></body>');
const files = new Map([
  ["/", ["text/html", fixture]], ["/popup.css", ["text/css", css]],
  ["/popup-ui.js", ["text/javascript", ui]], ["/fixture.js", ["text/javascript", `
    import { bindChoiceMenu, createStatus } from "./popup-ui.js";
    const $ = id => document.getElementById(id);
    window.showNotice = createStatus($("toast"));
    bindChoiceMenu($("formatDropdown"), $("formatBtn"), $("formatMenu"), item => {
      for (const other of item.parentElement.children)
        other.setAttribute("aria-checked", String(other === item));
    });
    const outside = document.createElement("button");
    outside.id = "outside"; outside.textContent = "Next";
    $("formatDropdown").after(outside);
  `]]
]);
let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
});
after(async () => { await browser?.close(); });

async function popup(t, viewport) {
  const page = await browser.newPage({ viewport, serviceWorkers: "block" });
  t.after(() => page.close());
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = url.origin === "http://popup.test" && files.get(url.pathname);
    return file ? route.fulfill({ contentType: file[0], body: file[1] }) : route.abort();
  });
  await page.goto("http://popup.test/");
  await page.waitForFunction(() => typeof window.showNotice === "function");
  return page;
}

for (const [width, height] of [[400, 580], [320, 420], [280, 300]]) {
  for (const theme of ["light", "dark"]) {
    test(`status does not cover the menu: ${width}×${height}, ${theme}`, async t => {
      const page = await popup(t, { width, height });
      await page.evaluate(theme => { document.body.dataset.theme = theme; }, theme);
      const button = page.locator("#formatBtn");
      await button.focus();
      await button.press("ArrowDown");
      await page.evaluate(() => window.showNotice("Example error: " + "x".repeat(140), "error"));
      const last = page.getByRole("menuitemradio").last();
      await last.focus();
      await last.scrollIntoViewIfNeeded();
      const bounds = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const status = document.getElementById("toast");
        const pane = document.querySelector(".panel-scroll");
        const row = document.activeElement;
        const s = box(status), p = box(pane), r = box(row);
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          contained: s.left >= 0 && s.right <= innerWidth && s.bottom <= innerHeight,
          nonoverlap: p.bottom <= s.top && r.bottom <= s.top + 1,
          wraps: status.scrollWidth === status.clientWidth && s.height > 30,
          pageFits: document.documentElement.scrollWidth <= innerWidth,
          lastItemClickable: row.contains(hit)
        };
      });
      assert.deepEqual(bounds, {
        contained: true, nonoverlap: true, wraps: true, pageFits: true, lastItemClickable: true
      });
    });
  }
}

test("new feedback replaces old feedback without stealing focus", async t => {
  const page = await popup(t, { width: 320, height: 420 });
  await page.clock.install();
  await page.locator("#themeToggle").focus();
  await page.evaluate(() => window.showNotice("First", "success"));
  await page.clock.runFor(2500);
  await page.evaluate(() => window.showNotice("Second", "error"));
  await page.clock.runFor(2000);
  const status = page.getByRole("status");
  assert.equal(await status.textContent(), "Second");
  assert.equal(await status.getAttribute("data-kind"), "error");
  assert.equal(await page.evaluate(() => document.activeElement.id), "themeToggle");
  await page.clock.runFor(8001);
  assert.equal(await status.textContent(), "");
  assert.equal(await status.evaluate(el => el.getBoundingClientRect().height), 0);
});

test("menu keyboard selection, Escape, Tab and outside click", async t => {
  const page = await popup(t, { width: 400, height: 580 });
  const button = page.locator("#formatBtn"), items = page.getByRole("menuitemradio");
  const active = () => page.evaluate(() => document.activeElement.id);
  const selected = () => items.evaluateAll(rows => rows.indexOf(document.activeElement));
  await button.focus();
  await button.press("ArrowUp");
  assert.equal(await selected(), 3);
  await page.keyboard.press("Home"); assert.equal(await selected(), 0);
  await page.keyboard.press("ArrowUp"); assert.equal(await selected(), 3);
  await page.keyboard.press("ArrowDown"); assert.equal(await selected(), 0);
  await page.keyboard.press("End"); assert.equal(await selected(), 3);
  await page.keyboard.press("Enter");
  assert.equal(await active(), "formatBtn");
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  await button.press("Space");
  assert.equal(await selected(), 3);
  assert.equal(await items.last().getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape"); assert.equal(await active(), "formatBtn");
  await button.press("ArrowDown"); await page.keyboard.press("Tab");
  assert.equal(await active(), "outside");
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  await button.click(); await page.locator("#themeToggle").click();
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  assert.equal(await active(), "themeToggle");
});
