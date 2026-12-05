// Clicks through the built site.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = new URL("../dist", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".zip": "application/zip" };
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html");
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "content-type": types[extname(path)] }).end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = process.env.SITE_URL ?? `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("favicon") && errors.push(m.text()));
  const ready = () => page.waitForFunction(() => !document.body.dataset.busy && document.querySelectorAll("#slots li").length === 17, null, { timeout: 60000 });
  await page.goto(url);
  await ready();
  assert.match(await page.textContent("#who"), /level \d+/);
  assert.equal(await page.locator(".card").count(), 4);
  await page.click('[data-slot="chest"] .slot');
  await page.locator('[data-slot="chest"] .option').first().click();
  await page.waitForSelector("#reset:not([hidden])");
  await page.click("#reset");
  await page.getByRole("button", { name: "5", exact: true }).click();
  await ready();
  const level = Number(await page.textContent("#level"));
  await page.getByRole("button", { name: "Lower level" }).click();
  await ready();
  assert.equal(Number(await page.textContent("#level")), level - 1);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download addon" }).click();
  assert.equal((await download).suggestedFilename(), "Bulwark.zip");
  if (process.env.SHOTS) {
    await page.reload(); await ready(); await page.screenshot({ path: `${process.env.SHOTS}/desktop.png` });
    await page.setViewportSize({ width: 390, height: 900 }); await page.screenshot({ path: `${process.env.SHOTS}/phone.png` });
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "horizontal scroll");
  assert.deepEqual(errors, []);
  console.log("browser ok");
} finally { await browser.close(); server.close(); }
