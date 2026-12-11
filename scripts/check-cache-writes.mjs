import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

// 只允许在 CI 临时样本库上执行。先核验服务端也提供了预期的样本，再创建首个管理员。
const site = new URL(process.env.NEXT_PUBLIC_SERVER_URL);
const database = new URL(process.env.DATABASE_URL);
assert.equal(site.protocol, "http:");
assert.equal(site.hostname, "127.0.0.1");
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.pathname, "/archive_browser");
const slug = "browser-post-26";
const article = `/blog/${slug}`;
const target = { targetId: "26", targetType: "blog" };
const readers = ["cache-reader-a", "cache-reader-b"];

async function request(path, { method = "GET", body, headers, status = 200 } = {}) {
  const response = await fetch(new URL(path, site), {
    method,
    redirect: "error",
    headers: { origin: site.origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, `${method} ${path}: ${response.status}`);
  return response;
}

async function checkPublic(visible) {
  const paths = [article, "/", "/blog", "/api/article-index", "/rss.xml", "/sitemap.xml"];
  await Promise.all(paths.map(async (path) => {
    const response = await request(path, { status: path === article && !visible ? 404 : 200 });
    const text = await response.text();
    assert.equal(text.includes(path === article ? "正文 26" : slug), visible, path);
    if (!visible) assert.ok(!text.includes("归档样本 26"), path);
  }));
}

await checkPublic(true);
const fixture = await (await request("/api/blog/26")).json();
assert.equal(fixture.slug, slug);
const registration = await request("/api/users/first-register", {
  method: "POST",
  body: { email: "cache-check@example.invalid", password: randomUUID(), role: "admin" },
});
const { user, token } = await registration.json();
assert.equal(user.role, "admin");
assert.ok(token);
const admin = { authorization: `JWT ${token}`, cookie: `payload-token=${token}` };

async function changeVisibility(visibility) {
  await request("/api/blog/26", { method: "PATCH", headers: admin, body: { visibility } });
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const archive = await browser.newPage();
  await archive.goto(new URL("/blog", site).href);
  const link = archive.locator(`.article-row[href="${article}"]`);
  await Promise.all([
    archive.waitForResponse((response) =>
      new URL(response.url()).pathname === article &&
      response.request().headers()["next-router-prefetch"] === "1"),
    link.hover(),
  ]);
  await changeVisibility("private");
  await checkPublic(false);
  await request("/api/blog/26", { status: 404 });
  const signedIn = await request(article, { headers: admin });
  assert.ok((await signedIn.text()).includes("正文 26"));
  await link.click();
  await archive.locator("#missing-title").waitFor();
  await archive.waitForFunction(() => document.title.includes("文章未找到") &&
    !document.body.innerText.includes("归档样本 26"));
  assert.ok(!(await archive.locator("body").innerText()).includes("正文 26"));
  await changeVisibility("public");
  await checkPublic(true);
  console.log("Visibility, prefetched navigation, authenticated access and republication passed");

  const pages = await Promise.all(readers.map((userAgent) => browser.newPage({ userAgent })));
  const content = "匿名互动缓存检查";
  async function checkReaders(count, showComment) {
    await Promise.all(pages.map(async (page, index) => {
      await page.goto(new URL(article, site).href);
      const like = page.locator("button.reader-action[aria-pressed]");
      await like.locator(".like-count").waitFor();
      assert.equal(await like.locator(".like-count").textContent(), String(count));
      assert.equal(await like.getAttribute("aria-pressed"), String(index === 0 && count === 1));
      assert.equal(await page.getByText(content, { exact: true }).count(), showComment ? 1 : 0);
    }));
  }
  await checkReaders(0, false);
  const write = { method: "POST", headers: { "user-agent": readers[0] }, status: 201 };
  await request("/api/likes", { ...write, body: target });
  const comment = await request("/api/comments", { ...write, body: { ...target, content } });
  const { id } = await comment.json();
  await checkReaders(1, true);
  await request(`/api/comments?id=${id}`, { method: "PATCH", headers: admin, body: {} });
  await checkReaders(1, false);
  console.log("Per-reader likes, shared counts, comment creation and soft deletion passed");
} finally {
  await browser.close();
}
