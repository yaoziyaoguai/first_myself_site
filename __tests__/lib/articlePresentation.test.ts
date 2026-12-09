// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHighlighter } from "shiki";
import {
  getHighlightCacheStats,
  MAX_HIGHLIGHT_CACHE_SOURCE_CHARS,
  prepareArticlePresentation,
  resetHighlightCacheForTesting,
} from "@/lib/articlePresentation";
import { parseMarkdown } from "@/lib/renderMarkdown";

vi.mock("shiki", async (importOriginal) => {
  const shiki = await importOriginal<typeof import("shiki")>();
  return { ...shiki, createHighlighter: vi.fn(shiki.createHighlighter) };
});

describe("article presentation", () => {
  beforeEach(() => {
    resetHighlightCacheForTesting();
  });

  it("shares an initialization across concurrent requests and retries initialization after a rejection", async () => {
    const initialize = vi.mocked(createHighlighter);
    const failed = new Error("grammar import unavailable");
    initialize.mockRejectedValueOnce(failed);
    const article = () => parseMarkdown("~~~sql\nSELECT 1;\n~~~");
    const results = await Promise.allSettled([
      prepareArticlePresentation(article()),
      prepareArticlePresentation(article()),
    ]);
    expect(results).toEqual([
      { status: "rejected", reason: failed },
      { status: "rejected", reason: failed },
    ]);
    expect(initialize).toHaveBeenCalledTimes(1);

    const tree = article();
    await prepareArticlePresentation(tree);
    expect(initialize).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree)).toContain("--shiki-light:");
  });

  it("hits the bounded highlight AST cache without re-tokenizing and evicts oldest entries by source character budget", async () => {
    const firstTree = parseMarkdown("~~~sql\nSELECT 'cached_token_check';\n~~~");
    await prepareArticlePresentation(firstTree);
    expect(getHighlightCacheStats().entries).toBe(1);

    const secondTree = parseMarkdown("~~~sql\nSELECT 'cached_token_check';\n~~~");
    await prepareArticlePresentation(secondTree);
    // 命中缓存时直接复用只读子节点数组，零 structuredClone、零二次分词
    const firstPre = firstTree.children[0] as { children: Array<{ children: unknown }> };
    const secondPre = secondTree.children[0] as { children: Array<{ children: unknown }> };
    expect(secondPre.children[0]?.children).toBe(firstPre.children[0]?.children);

    // 构造多块接近 30KB 的代码推进总字符预算超过 512 KiB，验证严格受字节/字符预算约束
    for (let i = 0; i < 20; i++) {
      const padding = "a".repeat(28_000);
      const block = parseMarkdown(`~~~json\n{"idx":${i},"pad":"${padding}"}\n~~~`);
      await prepareArticlePresentation(block);
    }
    const stats = getHighlightCacheStats();
    expect(stats.sourceChars).toBeLessThanOrEqual(MAX_HIGHLIGHT_CACHE_SOURCE_CHARS);
    expect(stats.entries).toBeLessThan(20);
  });
});
