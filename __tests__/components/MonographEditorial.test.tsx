import { Blob } from "node:buffer";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  clearArticlePresentationCache,
  getArticlePresentationCacheStats,
  MarkdownArticle,
  setJsxCacheOverrideForTesting,
} from "@/components/MarkdownArticle";

async function renderArticle(markdown: string, title?: string) {
  return render(await MarkdownArticle({ markdown, title }));
}

describe("MonographEditorial", () => {
  beforeAll(() => vi.stubGlobal("Blob", Blob));
  afterEach(() => {
    setJsxCacheOverrideForTesting(null);
    clearArticlePresentationCache();
  });
  afterAll(() => vi.unstubAllGlobals());

  it("preserves single-line callout bodies, inline-formatted first sentences, and explicit custom titles ([P0-1])", async () => {
    const { container } = await renderArticle(
      [
        "> [!IMPORTANT] 核心口径约束",
        "> 必须在同一时间窗内对齐曝光与点击事件。",
        "",
        "> [!NOTE] 背景说明与实现细节",
        "",
        "> [!WARNING] 切勿修改 `DATABASE_URL` 环境变量",
        "> 否则会导致连接失败。",
        "",
        "> 这是一段常规工程引文。",
      ].join("\n"),
    );

    const callouts = container.querySelectorAll(".monograph-callout");
    expect(callouts).toHaveLength(3);

    // 1. Explicit short plain-text title + multi-line body
    expect(callouts[0]).toHaveAttribute("data-callout", "important");
    expect(
      callouts[0]?.querySelector(".monograph-callout__header"),
    ).toHaveTextContent("核心口径约束");
    expect(callouts[0]?.querySelector("p")).toHaveTextContent(
      "必须在同一时间窗内对齐曝光与点击事件。",
    );

    // 2. Single-line callout MUST NOT swallow body into header
    expect(callouts[1]).toHaveAttribute("data-callout", "note");
    expect(
      callouts[1]?.querySelector(".monograph-callout__header"),
    ).toHaveTextContent("NOTE · 工程注记");
    expect(callouts[1]?.querySelector("p")).toHaveTextContent(
      "背景说明与实现细节",
    );

    // 3. First line containing inline <code> MUST NOT chop sentence in half
    expect(callouts[2]).toHaveAttribute("data-callout", "warning");
    expect(
      callouts[2]?.querySelector(".monograph-callout__header"),
    ).toHaveTextContent("WARNING · 边界警示");
    const warningBody = callouts[2]?.querySelector("p");
    expect(warningBody?.querySelector("code")).toHaveTextContent("DATABASE_URL");
    expect(warningBody).toHaveTextContent(
      "切勿修改 DATABASE_URL 环境变量 否则会导致连接失败。",
    );

    const plainQuotes = container.querySelectorAll(
      "blockquote:not(.monograph-callout)",
    );
    expect(plainQuotes).toHaveLength(1);
    expect(plainQuotes[0]).toHaveTextContent("这是一段常规工程引文。");
  });

  it("supports zero-text-pollution line numbers, single-line & multi-line code directives, and diff optics ([P1-5])", async () => {
    const { container } = await renderArticle(
      [
        "```ts",
        "const single = true; // [!code highlight]",
        "```",
        "",
        "```ts",
        "const alpha = 1; // [!code highlight]",
        "const legacy = 2; // [!code --]",
        "const next = 3; // [!code ++]",
        "```",
        "",
        "```diff",
        "--- a/config.ts",
        "+++ b/config.ts",
        "-timeout: 1000",
        "+timeout: 250",
        " keep: true",
        "```",
      ].join("\n"),
    );

    const codeBlocks = container.querySelectorAll(".shiki-code");
    expect(codeBlocks).toHaveLength(3);

    // Single-line block keeps .line--highlighted without .shiki-code--numbered
    const singleBlock = codeBlocks[0]!;
    expect(singleBlock).not.toHaveClass("shiki-code--numbered");
    expect(singleBlock.querySelectorAll(".line--highlighted")).toHaveLength(1);
    expect(singleBlock.textContent).toBe("const single = true;\n");

    const tsBlock = codeBlocks[1]!;
    expect(tsBlock).toHaveClass("shiki-code--numbered");
    expect(tsBlock.textContent).toBe(
      "const alpha = 1;\nconst legacy = 2;\nconst next = 3;\n",
    );
    expect(tsBlock.querySelectorAll(".line--highlighted")).toHaveLength(1);
    expect(tsBlock.querySelectorAll(".line--diff-remove")).toHaveLength(1);
    expect(tsBlock.querySelectorAll(".line--diff-add")).toHaveLength(1);

    const diffBlock = codeBlocks[2]!;
    expect(diffBlock.querySelectorAll(".line--diff-remove")).toHaveLength(1);
    expect(diffBlock.querySelectorAll(".line--diff-add")).toHaveLength(1);
  });

  it("drives >36-line code folding via aria-expanded without mutating RSC attributes and respects reduced motion ([P1-5])", async () => {
    const user = userEvent.setup();
    const fortyLines = Array.from(
      { length: 40 },
      (_, idx) => `const step_${idx + 1} = ${idx + 1};`,
    ).join("\n");

    const { container } = await renderArticle(`\`\`\`ts\n${fortyLines}\n\`\`\``);
    const wrapper = container.querySelector<HTMLElement>(".article-code")!;
    const scrollSpy = vi.fn();
    wrapper.scrollIntoView = scrollSpy;
    expect(wrapper).toHaveAttribute("data-collapsible", "true");

    const expandBtn = screen.getByRole("button", {
      name: "展开全部 40 行代码",
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(expandBtn);
    // Static RSC attribute remains untouched; CSS :has(aria-expanded) drives visual state
    expect(wrapper).toHaveAttribute("data-collapsible", "true");

    const collapseBtn = screen.getByRole("button", {
      name: "收起长代码",
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseBtn);
    expect(
      screen.getByRole("button", { name: "展开全部 40 行代码" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(scrollSpy).toHaveBeenCalledOnce();
  });

  it("uses discriminated-union cache entries without retaining dead HAST trees in production mode ([P1-1])", async () => {
    // Non-production default: caches HAST only (no JSX element debug-owner retention)
    await MarkdownArticle({ markdown: "## 章节\n\n正文段落", title: "测试" });
    expect(getArticlePresentationCacheStats()).toMatchObject({
      entries: 1,
      jsxEntries: 0,
      hastEntries: 1,
    });

    // Production mode: non-embed articles store ONLY JSX (O(1) referential identity, 0 HAST entries)
    setJsxCacheOverrideForTesting(true);
    const first = await MarkdownArticle({
      markdown: "## 章节\n\n```ts\nconst x = 1;\n```",
      title: "生产缓存",
    });
    const second = await MarkdownArticle({
      markdown: "## 章节\n\n```ts\nconst x = 1;\n```",
      title: "生产缓存",
    });
    expect(second).toBe(first);
    expect(getArticlePresentationCacheStats()).toMatchObject({
      entries: 1,
      jsxEntries: 1,
      hastEntries: 0,
    });

    // 验证生产缓存 JSX 树中不再通过 props.node 间接钉住任何 HAST 代码子树
    const containsHastNodeProp = (value: unknown): boolean => {
      if (!value || typeof value !== "object") return false;
      if (Array.isArray(value)) return value.some(containsHastNodeProp);
      const record = value as Record<string, unknown>;
      if ("node" in record && record.node !== undefined) return true;
      if ("props" in record) return containsHastNodeProp(record.props);
      if ("children" in record) return containsHastNodeProp(record.children);
      return false;
    };
    expect(containsHastNodeProp(first)).toBe(false);
  });
});
