import assert from "node:assert/strict";
import { chromium } from "playwright";

async function checkArchive(page, touch) {
  const activate = (locator) => touch ? locator.tap() : locator.click();
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto(new URL("/blog", process.argv[2]).href);
  const articles = page.getByRole("tabpanel", { name: /全部文章/ });
  const tag = page.getByRole("button", { name: "交互验证 [2]" });
  const search = page.getByRole("searchbox", { name: "搜索文章" });
  const rows = articles.locator(".article-row");
  const count = (n) => articles.getByText(`${n} 篇文章`, { exact: true }).waitFor();
  await count(26);
  assert.equal(await rows.count(), 25);
  await activate(page.getByRole("button", { name: /加载更多文章/ }));
  await rows.nth(25).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("page"), "2");

  await activate(tag);
  await count(2);
  assert.equal(await tag.getAttribute("aria-pressed"), "true");
  assert.equal(await rows.count(), 2);
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get("tag"), "交互验证");
  assert.equal(params.has("page"), false);
  await search.fill("归档样本 1");
  await count(1);
  assert.equal(await articles.locator(".article-row-title").innerText(), "归档样本 1");
  await activate(page.getByRole("button", { name: "清空搜索关键词" }));
  await count(2);
  await search.fill("zzqa74029nomatch");
  await count(0);
  await activate(page.getByRole("button", { name: "清除筛选" }));
  await count(26);
  assert.equal(await search.inputValue(), "");
  assert.equal(new URL(page.url()).search, "");

  await activate(page.getByRole("tab", { name: /文章合集/ }));
  const series = page.getByRole("tabpanel", { name: /文章合集/ });
  const seriesLink = series.getByRole("link", { name: "浏览器测试合集" });
  await seriesLink.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("view"), "series");
  await search.fill("归档样本 2");
  await seriesLink.waitFor();
  await search.fill("zzqa74029nomatch");
  await series.getByText("没有符合当前关键词的合集。").waitFor();
  await page.goBack();
  await count(26);

  const rss = page.getByRole("contentinfo").getByRole("link", { name: "RSS", exact: true });
  const [feed, response] = await Promise.all([
    page.waitForEvent("popup"),
    page.context().waitForEvent("response", (r) =>
      new URL(r.url()).pathname === "/rss.xml" && r.request().isNavigationRequest()),
    activate(rss),
  ]);
  await feed.waitForLoadState("load");
  assert.equal(new URL(feed.url()).pathname, "/rss.xml");
  assert.equal(response.status(), 200);
  assert.match(response.headers()["content-type"], /^application\/rss\+xml/);
  const itemCount = await feed.evaluate(() => {
    const xml = document.documentElement.localName === "rss" ? document :
      new DOMParser().parseFromString(document.body.innerText, "application/xml");
    return xml.querySelectorAll("rss > channel > item").length;
  });
  assert.equal(itemCount, 26);
  assert.deepEqual(failures, []);
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({
      viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: touch,
      hasTouch: touch,
    });
    await checkArchive(await context.newPage(), touch);
    await context.close();
    console.log(`Archive and RSS passed in ${touch ? "mobile touch" : "desktop"} Chrome.`);
  }
} finally {
  await browser.close();
}
