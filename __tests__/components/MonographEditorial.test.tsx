import { Blob } from "node:buffer";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MarkdownArticle } from "@/components/MarkdownArticle";

async function renderArticle(markdown: string, title?: string) {
  return render(await MarkdownArticle({ markdown, title }));
}

describe("MonographEditorial", () => {
  beforeAll(() => vi.stubGlobal("Blob", Blob));
  afterAll(() => vi.unstubAllGlobals());

  it("transforms GFM callouts into structured monograph callout blocks while keeping plain blockquotes intact", async () => {
    const { container } = await renderArticle(
      [
        "> [!IMPORTANT] 核心口径约束",
        "> 必须在同一时间窗内对齐曝光与点击事件。",
        "",
        "> [!WARNING]",
        "> 切勿在渲染热路径上同步扫描全表。",
        "",
        "> 这是一段常规工程引文。",
      ].join("\n"),
    );

    const callouts = container.querySelectorAll(".monograph-callout");
    expect(callouts).toHaveLength(2);
    expect(callouts[0]).toHaveAttribute("data-callout", "important");
    expect(
      callouts[0]?.querySelector(".monograph-callout__header"),
    ).toHaveTextContent("核心口径约束");
    expect(callouts[0]).toHaveTextContent("必须在同一时间窗内对齐曝光与点击事件。");

    expect(callouts[1]).toHaveAttribute("data-callout", "warning");
    expect(
      callouts[1]?.querySelector(".monograph-callout__header"),
    ).toHaveTextContent("WARNING · 边界警示");

    const plainQuotes = container.querySelectorAll(
      "blockquote:not(.monograph-callout)",
    );
    expect(plainQuotes).toHaveLength(1);
    expect(plainQuotes[0]).toHaveTextContent("这是一段常规工程引文。");
  });

  it("supports zero-text-pollution line numbers, code directives, and diff optics", async () => {
    const { container } = await renderArticle(
      [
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
    expect(codeBlocks).toHaveLength(2);

    const tsBlock = codeBlocks[0]!;
    expect(tsBlock).toHaveClass("shiki-code--numbered");
    // CSS counter pseudo-elements never pollute copied textContent, and directives are stripped
    expect(tsBlock.textContent).toBe(
      "const alpha = 1;\nconst legacy = 2;\nconst next = 3;\n",
    );
    expect(tsBlock.querySelectorAll(".line--highlighted")).toHaveLength(1);
    expect(tsBlock.querySelectorAll(".line--diff-remove")).toHaveLength(1);
    expect(tsBlock.querySelectorAll(".line--diff-add")).toHaveLength(1);

    const diffBlock = codeBlocks[1]!;
    expect(diffBlock.querySelectorAll(".line--diff-remove")).toHaveLength(1);
    expect(diffBlock.querySelectorAll(".line--diff-add")).toHaveLength(1);
  });

  it("folds code blocks exceeding 36 lines and expands/collapses them cleanly on demand", async () => {
    const user = userEvent.setup();
    const fortyLines = Array.from(
      { length: 40 },
      (_, idx) => `const step_${idx + 1} = ${idx + 1};`,
    ).join("\n");

    const { container } = await renderArticle(`\`\`\`ts\n${fortyLines}\n\`\`\``);
    const wrapper = container.querySelector<HTMLElement>(".article-code")!;
    expect(wrapper).toHaveAttribute("data-collapsed", "true");

    const expandBtn = screen.getByRole("button", {
      name: "展开全部 40 行代码",
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(expandBtn);
    expect(wrapper).not.toHaveAttribute("data-collapsed");

    const collapseBtn = screen.getByRole("button", {
      name: "收起长代码",
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseBtn);
    expect(wrapper).toHaveAttribute("data-collapsed", "true");
  });
});
