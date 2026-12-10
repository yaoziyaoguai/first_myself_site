// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderRssFeed, articlePath, seriesPath } from "@/lib/discovery";

const mocks = vi.hoisted(() => ({
  findBlogPostBySlugForViewer: vi.fn(),
  findRssFeedXmlForVisitor: vi.fn(),
}));

vi.mock("@/lib/visitorContentCache", () => ({
  findBlogPostBySlugForViewer: mocks.findBlogPostBySlugForViewer,
  findRssFeedXmlForVisitor: mocks.findRssFeedXmlForVisitor,
}));

import ArticleOpenGraphImage from "@/app/(main)/blog/[slug]/opengraph-image";
import ArticleTwitterImage from "@/app/(main)/blog/[slug]/twitter-image";
import { GET as getRssFeed } from "@/app/rss.xml/route";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function expectValidPng(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_SIGNATURE);
}

describe("single-segment path helpers, OG/Twitter share images, and RSS retraction headers", () => {
  const articlesByRawSlug = new Map([
    [
      "中文条目",
      {
        title: "中文条目实测标题",
        slug: "中文条目",
        publishedDate: "2026-08-20T00:00:00.000Z",
        readingTime: "约 4 分钟",
      },
    ],
    [
      "percent-100%",
      {
        title: "百分号样本标题",
        slug: "percent-100%",
        publishedDate: "2026-08-21T00:00:00.000Z",
        readingTime: "约 5 分钟",
      },
    ],
    [
      "literal-%20",
      {
        title: "字面量百分号二十标题",
        slug: "literal-%20",
        publishedDate: "2026-08-22T00:00:00.000Z",
        readingTime: "约 6 分钟",
      },
    ],
    [
      "design#2",
      {
        title: "井号样本标题",
        slug: "design#2",
        publishedDate: "2026-08-23T00:00:00.000Z",
        readingTime: "约 3 分钟",
      },
    ],
  ]);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findBlogPostBySlugForViewer.mockImplementation(
      async (_viewer: unknown, slug: string) =>
        articlesByRawSlug.get(slug) ?? null,
    );
  });

  it("encodes raw DB slugs exactly once in articlePath and seriesPath", () => {
    expect(articlePath("中文条目")).toBe(
      "/blog/%E4%B8%AD%E6%96%87%E6%9D%A1%E7%9B%AE",
    );
    expect(articlePath("percent-100%")).toBe("/blog/percent-100%25");
    expect(articlePath("literal-%20")).toBe("/blog/literal-%2520");
    expect(articlePath("design#2")).toBe("/blog/design%232");
    expect(seriesPath("series-100%")).toBe("/blog/series/series-100%25");
  });

  it("renders valid PNGs for percent-100%, literal-%20, design#2, and Chinese slugs on both OpenGraph and Twitter routes without double-decoding", async () => {
    for (const rawSlug of [
      "percent-100%",
      "literal-%20",
      "design#2",
      "中文条目",
    ]) {
      const ogRes = await ArticleOpenGraphImage({
        params: Promise.resolve({ slug: rawSlug }),
      });
      await expectValidPng(ogRes);

      const twRes = await ArticleTwitterImage({
        params: Promise.resolve({ slug: rawSlug }),
      });
      await expectValidPng(twRes);
    }

    expect(mocks.findBlogPostBySlugForViewer).toHaveBeenCalledWith(
      null,
      "percent-100%",
    );
    expect(mocks.findBlogPostBySlugForViewer).toHaveBeenCalledWith(
      null,
      "literal-%20",
    );
    expect(mocks.findBlogPostBySlugForViewer).not.toHaveBeenCalledWith(
      null,
      "literal- ",
    );

    const missingOg = await ArticleOpenGraphImage({
      params: Promise.resolve({ slug: "missing-article" }),
    });
    expect(missingOg.status).toBe(404);

    const missingTw = await ArticleTwitterImage({
      params: Promise.resolve({ slug: "missing-article" }),
    });
    expect(missingTw.status).toBe(404);
  });

  it("serves /rss.xml with Cache-Control: no-store and drops retracted articles immediately after cache refresh", async () => {
    const publicPosts = [
      {
        title: "待撤回独特样本标题-9871",
        slug: "retract-rss-sample",
        excerpt: "待撤回独特摘要-9871",
        publishedDate: "2026-08-25T00:00:00.000Z",
        status: "published",
        visibility: "public",
        contentMarkdown: "## 待撤回独特章节-9871\n\n正文",
      },
      {
        title: "常驻公开文章",
        slug: "evergreen-post",
        excerpt: "常驻摘要",
        publishedDate: "2026-08-20T00:00:00.000Z",
        status: "published",
        visibility: "public",
        contentMarkdown: "## 常驻章节\n\n正文",
      },
    ];

    mocks.findRssFeedXmlForVisitor.mockResolvedValueOnce(
      renderRssFeed(publicPosts),
    );
    const beforeRetract = await getRssFeed();
    const beforeXml = await beforeRetract.text();

    expect(beforeRetract.status).toBe(200);
    expect(beforeRetract.headers.get("Cache-Control")).toBe("no-store");
    expect(beforeXml).toContain("待撤回独特样本标题-9871");
    expect(beforeXml).toContain("待撤回独特摘要-9871");
    expect(beforeXml).toContain("待撤回独特章节-9871");

    // 撤回为 draft / private 并触发 tags: ["content"] 失效后，服务端缓存刷新，HTTP 层无 300s/3600s 残留
    mocks.findRssFeedXmlForVisitor.mockResolvedValueOnce(
      renderRssFeed([
        { ...publicPosts[0]!, status: "draft" },
        publicPosts[1]!,
      ]),
    );
    const afterRetract = await getRssFeed();
    const afterXml = await afterRetract.text();

    expect(afterRetract.status).toBe(200);
    expect(afterRetract.headers.get("Cache-Control")).toBe("no-store");
    expect(afterXml).not.toContain("待撤回独特样本标题-9871");
    expect(afterXml).not.toContain("待撤回独特摘要-9871");
    expect(afterXml).not.toContain("待撤回独特章节-9871");
    expect(afterXml).toContain("常驻公开文章");
  });
});
