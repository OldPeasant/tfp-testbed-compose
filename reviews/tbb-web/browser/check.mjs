// Browser check of tbb-web (evidence, not part of the app or the check).
// Drives the frontend (web image on :18191, API on :18080) in Chromium and takes screenshots.
// Run: docker run --rm --network host -v "$PWD:/work:z" -w /work mcr.microsoft.com/playwright:v1.65.2-noble \
//        sh -c "mkdir -p /out && npm i playwright@1.65.2 && node check.mjs"
/* global document */
import { chromium } from "playwright";

const WEB = "http://127.0.0.1:18191";
const out = "/out";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
await page.emulateMedia({ reducedMotion: "reduce" });
const log = (...a) => console.log(...a);
page.on("console", (m) => log("console:", m.type(), m.text()));
page.on("pageerror", (e) => log("pageerror:", e.message));

// List
await page.goto(`${WEB}/`);
await page.waitForSelector("tbody tr");
const rows = await page.locator("tbody tr").count();
const first = await page.locator("tbody tr td.slug").first().textContent();
log("list rows:", rows, "first:", first, "pager:", await page.locator(".pager-pos").textContent());
await page.screenshot({ path: `${out}/list.png`, fullPage: true });
await page.click('.pager [rel="next"]');
await page.waitForFunction(() => document.querySelector(".pager-pos")?.textContent === "Page 2 of 3");
log("page 2 first:", await page.locator("tbody tr td.slug").first().textContent());
await page.click('.pager [rel="next"]');
await page.waitForFunction(() => document.querySelector(".pager-pos")?.textContent === "Page 3 of 3");
log("page 3 rows:", await page.locator("tbody tr").count());

// Create: success
await page.click('a[data-route="create"]');
await page.fill("#url", "https://example.com/browser-check/long/address");
await page.fill("#slug", `bc-${Date.now().toString(36)}`);
await page.click("button[type=submit]");
await page.waitForSelector(".created-link");
const shortUrl = await page.locator(".created-short a").textContent();
log("created:", shortUrl);
await page.screenshot({ path: `${out}/create-ok.png`, fullPage: true });

// Create: API errors
await page.fill("#url", "ftp://nope");
await page.click("button[type=submit]");
await page.waitForSelector("#url-error:not([hidden])");
log("invalid_url shown:", await page.locator("#url-error").textContent());
await page.fill("#url", "https://example.com/x");
await page.fill("#slug", "seed-001");
await page.click("button[type=submit]");
await page.waitForSelector("#slug-error:not([hidden])");
log("invalid_slug shown:", await page.locator("#slug-error").textContent());
await page.screenshot({ path: `${out}/create-error.png`, fullPage: true });

// Hit the new link a few times, then its stats
const slug = shortUrl.split("/r/")[1];
for (let i = 0; i < 3; i++) await page.request.get(shortUrl, { maxRedirects: 0 });
await page.goto(`${WEB}/#/links/${slug}`);
await page.waitForSelector(".bars .bar");
log("new link stats: total", await page.locator(".total-hits").textContent(),
  "bars", await page.locator(".bars .bar").count(),
  "today", await page.locator(".bar-today").getAttribute("data-hits"));
await page.screenshot({ path: `${out}/stats-new.png`, fullPage: true });

// Stats of a seed link
await page.goto(`${WEB}/#/links/seed-050`);
await page.waitForSelector(".bars .bar");
log("seed-050 stats: total", await page.locator(".total-hits").textContent(),
  "last hit", await page.locator(".last-hit").textContent(),
  "bars", await page.locator(".bars .bar").count());
await page.screenshot({ path: `${out}/stats-seed.png`, fullPage: true });

// Mobile list
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${WEB}/`);
await page.waitForSelector("tbody tr");
await page.screenshot({ path: `${out}/list-mobile.png`, fullPage: true });

await browser.close();
