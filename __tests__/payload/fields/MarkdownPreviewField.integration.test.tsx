import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { canonicalFence } from "@/lib/interactive-html/marker";
import { preflightInteractiveHtmlFile } from "@/payload/fields/MarkdownPreviewField/interactive";

const { mockUseField, mockUseDocumentInfo } = vi.hoisted(() => ({
  mockUseField: vi.fn(),
  mockUseDocumentInfo: vi.fn(() => ({ id: undefined as number | undefined })),
}));

vi.mock("@payloadcms/ui", () => ({
  useField: mockUseField,
  useDocumentInfo: mockUseDocumentInfo,
  FieldLabel: () => null,
  FieldDescription: () => null,
  FieldError: () => null,
}));

import { MarkdownPreviewField } from "@/payload/fields/MarkdownPreviewField";

function makeHtmlFile(name: string, content: string): File {
  const bytes = new TextEncoder().encode(content);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new File([buffer], name, { type: "text/html" });
}

function mockScrollGeometry(
  element: Element,
  values: { scrollHeight: number; clientHeight: number; scrollTop?: number },
) {
  let scrollTop = values.scrollTop ?? 0;
  Object.defineProperties(element, {
    scrollHeight: { configurable: true, value: values.scrollHeight },
    clientHeight: { configurable: true, value: values.clientHeight },
    scrollTop: {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    },
  });
}

describe("MarkdownPreviewField rendered anchor integration", () => {
  beforeEach(() => {
    mockUseDocumentInfo.mockReturnValue({ id: undefined });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the rendered heading aligned in both directions after image reflow", () => {
    const content = [
      "开头",
      "",
      "![diagram](/diagram.png)",
      "",
      "## 图片后锚点",
      "",
      "结尾",
    ].join("\n");
    const headingOffset = content.indexOf("## 图片后锚点");
    mockUseField.mockReturnValue({
      value: content,
      setValue: vi.fn(),
      showError: false,
      errorMessage: undefined,
      disabled: false,
    });

    const props = {
      field: { name: "contentMarkdown", type: "textarea" },
      path: "contentMarkdown",
    } as unknown as ComponentProps<typeof MarkdownPreviewField>;
    const { container } = render(<MarkdownPreviewField {...props} />);
    const textarea = container.querySelector(
      ".mpf-textarea",
    ) as HTMLTextAreaElement;
    const preview = container.querySelector(".mpf-preview") as HTMLDivElement;
    const sourceMarkers = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".mpf-source-map [data-source-offset]",
      ),
    );
    const previewMarkers = Array.from(
      preview.querySelectorAll<HTMLElement>("[data-source-offset]"),
    );
    const image = preview.querySelector("img") as HTMLImageElement;
    let headingPreviewTop = 900;

    for (const marker of sourceMarkers) {
      const offset = Number(marker.dataset.sourceOffset);
      Object.defineProperty(marker, "offsetTop", {
        configurable: true,
        value: offset === headingOffset ? 240 : Math.min(offset * 4, 600),
      });
    }
    for (const marker of previewMarkers) {
      const offset = Number(marker.dataset.sourceOffset);
      Object.defineProperty(marker, "offsetTop", {
        configurable: true,
        get: () =>
          offset === headingOffset
            ? headingPreviewTop
            : Math.min(offset * 10, 1_800),
      });
    }
    mockScrollGeometry(textarea, {
      scrollHeight: 1_100,
      clientHeight: 500,
      scrollTop: 240,
    });
    mockScrollGeometry(preview, {
      scrollHeight: 2_300,
      clientHeight: 500,
    });

    fireEvent.scroll(textarea);
    expect(preview.scrollTop).toBe(900);

    fireEvent.scroll(preview);
    expect(textarea.scrollTop).toBe(240);

    headingPreviewTop = 1_200;
    fireEvent.load(image);

    expect(preview.scrollTop).toBe(900);
    expect(textarea.scrollTop).toBeLessThan(240);
  });

  it("exposes exact data-source-offset on rendered interactive-html blocks for bidirectional scroll sync", () => {
    const marker = canonicalFence({
      version: 1,
      id: "scroll-anchor-demo",
      sha256: "d".repeat(64),
      caption: "锚点同步验证",
    });
    const content = `导语段落\n\n${marker}\n\n## 后续小节`;
    const expectedOffset = content.indexOf("```interactive-html");

    mockUseDocumentInfo.mockReturnValue({ id: 1 });
    mockUseField.mockReturnValue({
      value: content,
      setValue: vi.fn(),
      showError: false,
      errorMessage: undefined,
      disabled: false,
    });

    const props = {
      field: { name: "contentMarkdown", type: "textarea" },
      path: "contentMarkdown",
    } as unknown as ComponentProps<typeof MarkdownPreviewField>;
    const { container } = render(<MarkdownPreviewField {...props} />);
    const embed = container.querySelector(".mpf-preview .interactive-html");
    expect(embed).not.toBeNull();
    expect(embed).toHaveAttribute("data-source-offset", String(expectedOffset));
  });

  it("keeps a running interactive wrapper mounted when prose is inserted before it", async () => {
    const sha = "a".repeat(64);
    const marker = canonicalFence({
      version: 1,
      id: "stateful-demo",
      sha256: sha,
      caption: "状态演示",
    });
    let value = `原有前言\n\n${marker}\n\n结尾`;
    const setValue = vi.fn((next: string | null) => {
      value = next ?? "";
    });
    mockUseDocumentInfo.mockReturnValue({ id: 1 });
    mockUseField.mockImplementation(() => ({
      value,
      setValue,
      showError: false,
      errorMessage: undefined,
      disabled: false,
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("", { status: 200 })),
    );

    const props = {
      field: { name: "contentMarkdown", type: "textarea" },
      path: "contentMarkdown",
    } as unknown as ComponentProps<typeof MarkdownPreviewField>;
    const { container, rerender } = render(<MarkdownPreviewField {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await waitFor(() =>
      expect(container.querySelector("iframe")).not.toBeNull(),
    );

    const wrapper = container.querySelector(".interactive-html")!;
    const iframe = container.querySelector("iframe")!;
    const parent = wrapper.parentElement!;
    const removed: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) removed.push(...record.removedNodes);
    });
    observer.observe(parent, { childList: true });

    value = `新增前置段落\n\n${value}`;
    rerender(<MarkdownPreviewField {...props} />);
    observer.disconnect();

    expect(container.querySelector(".interactive-html")).toBe(wrapper);
    expect(container.querySelector("iframe")).toBe(iframe);
    expect(removed).not.toContain(wrapper);
  });

  it("preserves concurrently edited caption, summary, and added prose in the real editor textarea when replacing an interactive HTML asset", async () => {
    const oldSha = "1".repeat(64);
    const initialMarker = canonicalFence({
      version: 1,
      id: "arch-flow",
      sha256: oldSha,
      caption: "上传前旧图题",
      summary: "上传前旧说明",
    });
    let value = `# 架构复盘\n\n${initialMarker}\n\n原始结尾`;
    const props = {
      field: { name: "contentMarkdown", type: "textarea" },
      path: "contentMarkdown",
    } as unknown as ComponentProps<typeof MarkdownPreviewField>;

    const holder: { rerender?: (ui: React.ReactNode) => void } = {};
    const setValue = vi.fn((next: string | null) => {
      value = next ?? "";
      holder.rerender?.(<MarkdownPreviewField {...props} />);
    });
    mockUseDocumentInfo.mockReturnValue({ id: 77 });
    mockUseField.mockImplementation(() => ({
      value,
      setValue,
      showError: false,
      errorMessage: undefined,
      disabled: false,
    }));

    const nextHtml = makeHtmlFile(
      "arch-flow-v2.html",
      '<!doctype html><html><head><meta charset="utf-8"></head><body><p>v2</p></body></html>\n',
    );
    const preflight = await preflightInteractiveHtmlFile(nextHtml);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    let resolvePut!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePut = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const rendered = render(<MarkdownPreviewField {...props} />);
    holder.rerender = rendered.rerender;
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "插入互动内容" }));
    await user.click(screen.getByRole("button", { name: "替换/编辑" }));

    const fileInput = rendered.container.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    fireEvent.change(fileInput, { target: { files: [nextHtml] } });
    await screen.findByText(/本地预检通过/);

    await user.click(screen.getByRole("button", { name: "上传新版本并替换" }));
    expect(screen.getByRole("button", { name: "上传中…" })).toBeDisabled();

    // 上传尚未结束：作者直接在编辑器 <textarea> 中改写了同一互动块的 caption、summary 并新增普通正文段落
    const editorTextarea = rendered.container.querySelector<HTMLTextAreaElement>(
      ".mpf-textarea",
    )!;
    const editedDuringUpload = [
      "# 架构复盘",
      "",
      canonicalFence({
        version: 1,
        id: "arch-flow",
        sha256: oldSha,
        caption: "上传期间手写新图题",
        summary: "上传期间手写新说明",
      }),
      "",
      "原始结尾",
      "",
      "上传期间新增的压测结论段落",
    ].join("\n");
    fireEvent.change(editorTextarea, { target: { value: editedDuringUpload } });

    await act(async () => {
      resolvePut(
        new Response(
          JSON.stringify({
            sha256: preflight.sha256,
            byteLength: preflight.byteLength,
            profileVersion: 1,
          }),
          { status: 201 },
        ),
      );
    });

    await waitFor(() => expect(value).toContain(`"sha256":"${preflight.sha256}"`));
    expect(value).not.toContain(oldSha);
    expect(value).toContain(`"caption":"上传期间手写新图题"`);
    expect(value).toContain(`"summary":"上传期间手写新说明"`);
    expect(value).toContain("上传期间新增的压测结论段落");
  });

  it("keeps the author's current Markdown caption and alerts on conflict when both panel and textarea modify caption to different values during upload", async () => {
    const oldSha = "2".repeat(64);
    const initialMarker = canonicalFence({
      version: 1,
      id: "conflict-demo",
      sha256: oldSha,
      caption: "初始图题",
      summary: "初始说明",
    });
    let value = `导语\n\n${initialMarker}`;
    const props = {
      field: { name: "contentMarkdown", type: "textarea" },
      path: "contentMarkdown",
    } as unknown as ComponentProps<typeof MarkdownPreviewField>;

    const holder: { rerender?: (ui: React.ReactNode) => void } = {};
    const setValue = vi.fn((next: string | null) => {
      value = next ?? "";
      holder.rerender?.(<MarkdownPreviewField {...props} />);
    });
    mockUseDocumentInfo.mockReturnValue({ id: 88 });
    mockUseField.mockImplementation(() => ({
      value,
      setValue,
      showError: false,
      errorMessage: undefined,
      disabled: false,
    }));

    const nextHtml = makeHtmlFile(
      "conflict-v2.html",
      '<!doctype html><html><head><meta charset="utf-8"></head><body><p>conflict-v2</p></body></html>\n',
    );
    const preflight = await preflightInteractiveHtmlFile(nextHtml);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    let resolvePut!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolvePut = resolve;
          }),
      ),
    );

    const rendered = render(<MarkdownPreviewField {...props} />);
    holder.rerender = rendered.rerender;
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "插入互动内容" }));
    await user.click(screen.getByRole("button", { name: "替换/编辑" }));

    // 作者先在面板中修改了 caption 与 summary
    const panelCaptionInput = screen.getByLabelText("标题（读者可见，必填）");
    await user.clear(panelCaptionInput);
    await user.type(panelCaptionInput, "面板修改的图题");

    const panelSummaryInput = screen.getByLabelText(
      "说明（读者与 Agent 可见，可选）",
    );
    await user.clear(panelSummaryInput);
    await user.type(panelSummaryInput, "面板单方修改的新说明");

    const fileInput = rendered.container.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    fireEvent.change(fileInput, { target: { files: [nextHtml] } });
    await screen.findByText(/本地预检通过/);

    await user.click(screen.getByRole("button", { name: "上传新版本并替换" }));

    // 上传在途期间，作者又在 Markdown <textarea> 里将同一块的 caption 改为另一个值（summary 未在正文中改动）
    const editorTextarea = rendered.container.querySelector<HTMLTextAreaElement>(
      ".mpf-textarea",
    )!;
    fireEvent.change(editorTextarea, {
      target: {
        value: [
          "导语",
          "",
          canonicalFence({
            version: 1,
            id: "conflict-demo",
            sha256: oldSha,
            caption: "正文最终手写图题",
            summary: "初始说明",
          }),
        ].join("\n"),
      },
    });

    await act(async () => {
      resolvePut(
        new Response(
          JSON.stringify({
            sha256: preflight.sha256,
            byteLength: preflight.byteLength,
            profileVersion: 1,
          }),
          { status: 201 },
        ),
      );
    });

    // SHA-256 与仅面板单方修改的 summary 生效；同字段冲突的 caption 保留正文手写内容，并弹出冲突提示
    await waitFor(() => expect(value).toContain(`"sha256":"${preflight.sha256}"`));
    expect(value).toContain(`"caption":"正文最终手写图题"`);
    expect(value).toContain(`"summary":"面板单方修改的新说明"`);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveClass("mpf-interactive__message--warn");
    expect(alert).toHaveTextContent(/标题（caption）/);
    expect(alert).toHaveTextContent(/保留当前正文中的/);
  });
});
