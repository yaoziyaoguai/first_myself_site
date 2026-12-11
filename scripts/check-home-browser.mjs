import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.argv[2];
const admin = await fetch(new URL("/admin/login", base), { redirect: "manual" });
assert.ok(admin.status < 400, `Admin login returned ${admin.status}`);
assert.equal(admin.headers.get("accept-ch"), "Sec-CH-Prefers-Color-Scheme");
assert.equal(admin.headers.get("critical-ch"), "Sec-CH-Prefers-Color-Scheme");

async function checkHome(page, touch) {
  const theme = touch ? "dark" : "light";
  const visuals = [];
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith("/visuals/")) {
      if (!response.ok()) failures.push(`${path} ${response.status()}`);
      visuals.push(path);
    }
  });
  // 已保存的偏好与系统相反，确保只下载用户选中的主图。
  await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
  const home = await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(home.status(), 200);
  assert.equal(home.headers()["accept-ch"], undefined);
  assert.equal(home.headers()["critical-ch"], undefined);
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation")[0].redirectCount), 0);
  assert.deepEqual(visuals, [`/visuals/hero-${touch ? "obsidian" : "titanium"}.avif`]);

  // 阻塞首次通道请求，确认旧图在新图到达前仍可见。
  const button = page.locator(".home-direction-btn").first();
  const gate = Promise.withResolvers();
  await page.route("**/visuals/domain-*", async (route) => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  await Promise.all([
    page.waitForRequest("**/visuals/domain-*"),
    touch ? button.tap() : button.click(),
  ]);
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  const opacity = await page.locator(".hero-optical-plate").evaluate(async (plate) => {
    await Promise.all(plate.getAnimations().map((animation) => animation.finished));
    return getComputedStyle(plate).opacity;
  });
  assert.equal(opacity, "1");
  gate.resolve();

  const grid = page.locator(".home-learning-grid");
  const height = await grid.evaluate((node) => node.offsetHeight);
  await grid.scrollIntoViewIfNeeded();
  const domains = ["lineage", "eval", "harness"].map((kind) => `/visuals/domain-${kind}-${theme}.avif`);
  await page.waitForFunction((paths) => paths.every((path) =>
    performance.getEntriesByName(new URL(path, location.href).href).length > 0), domains);
  assert.deepEqual(new Set(visuals.slice(1)), new Set(domains));
  assert.equal(await grid.evaluate((node) => node.offsetHeight), height);

  const featured = page.locator(".home-project");
  const titles = ["Data Agent", "帧间 Frame", "执笔 Zhibi", "观市"];
  assert.deepEqual(await featured.locator("h3").allTextContents(), titles);
  const total = Number(await page.locator(".home-telemetry-value").last().innerText());
  const zhibi = featured.filter({ hasText: "执笔 Zhibi" });
  assert.equal(await zhibi.getAttribute("href"), "/projects#zhibi");
  if (touch) await zhibi.tap();
  else await zhibi.click();
  await page.waitForURL(new URL("/projects#zhibi", base).href);
  await page.locator("#zhibi h2").waitFor();
  const projects = page.locator(".project-dossier");
  assert.equal(await projects.count(), 16);
  assert.equal(total, await projects.count());
  assert.deepEqual((await projects.locator("h2").allTextContents()).slice(0, 4), titles);
  assert.equal(await page.locator("#zhibi a[href*='github.com']").count(), 0);
  assert.deepEqual(failures, []);
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      colorScheme: touch ? "light" : "dark",
      isMobile: touch,
      hasTouch: touch,
    });
    await checkHome(page, touch);
    await page.close();
    console.log(`Home passed in ${touch ? "mobile touch" : "desktop"} Chrome.`);
  }
  const page = await browser.newPage({ javaScriptEnabled: false });
  const images = new Set();
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (response.ok() && path.startsWith("/visuals/domain-")) images.add(path);
  });
  await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(images.size, 3, "All learning cards need graphics without JavaScript");
  console.log("Home passed with JavaScript disabled.");
} finally {
  await browser.close();
}
