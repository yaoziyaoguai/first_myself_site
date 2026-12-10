import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalFence } from "@/lib/interactive-html/marker";
import { preparePublicHtml } from "@/lib/interactive-html/profile";
import {
  inspectInteractiveMarkdown,
  preflightInteractiveHtmlFile,
  replaceMarkerInMarkdown,
  updateMarkerMetadataInMarkdown,
  uploadAndInsert,
} from "@/payload/fields/MarkdownPreviewField/interactive";
import { InteractiveInsertPanel } from "@/payload/fields/MarkdownPreviewField/InteractiveInsertPanel";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeHtmlFile(name: string, content: string | Uint8Array): File {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new File([buffer], name, {
    type: "text/html",
  });
}

describe("后台交互 HTML 本地预检、CRLF 偏移对齐与状态机稳健性", () => {
  it("本地自动剥离 BOM、CRLF 与 Answer me with HTML 隐藏 #am-source，并产出与服务端一致的 SHA-256（解耦 normalizations 与 adaptations）", async () => {
    const rawHtml = [
      "\uFEFF<!doctype html>",
      "<html><head><meta charset=\"utf-8\">",
      "<meta name=\"generator\" content=\"Answer me with HTML 0.4.8\">",
      "</head><body>",
      "<textarea id=\"am-source\">私密草稿原文</textarea>",
      "<button data-am=\"copy\">复制原文</button>",
      "<p>公开演示</p>",
      "</body></html>",
    ].join("\r\n");

    const file = makeHtmlFile("demo.html", rawHtml);
    const preflight = await preflightInteractiveHtmlFile(file);

    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    expect(preflight.normalizations).toEqual([
      "移除 UTF-8 BOM",
      "统一 CRLF/CR 换行符为 LF",
    ]);
    expect(preflight.adaptations).toEqual([
      expect.stringContaining("清空隐藏源文 #am-source"),
      "移除生成器专用复制按钮 [data-am=copy]",
    ]);

    const serverCheck = preparePublicHtml(preflight.bytes, { adapt: false });
    expect(serverCheck.ok).toBe(true);
    if (!serverCheck.ok) return;
    expect(serverCheck.value.sha256).toBe(preflight.sha256);
    expect(serverCheck.value.adaptations).toEqual([]);
    expect(serverCheck.value.html).not.toContain("私密草稿原文");
  });

  it("纯 BOM 文件与多 BOM 文件在本地预检与服务端 adapt:false 之间 100% 一致", async () => {
    // 1. 纯 UTF-8 BOM 空文件：本地预检必须直接以 INTERACTIVE_EMPTY 拒绝
    const pureBom = makeHtmlFile("empty-bom.html", new Uint8Array([0xef, 0xbb, 0xbf]));
    const pureBomCheck = await preflightInteractiveHtmlFile(pureBom);
    expect(pureBomCheck.ok).toBe(false);
    if (!pureBomCheck.ok) {
      expect(pureBomCheck.issues.map((i) => i.code)).toContain("INTERACTIVE_EMPTY");
    }

    // 2. 双 BOM 开头合法 HTML：本地预检彻底剥离所有前导 BOM，产出字节能一次性通过服务端 adapt:false
    const doubleBom = makeHtmlFile(
      "double-bom.html",
      "\uFEFF\uFEFF<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>ok</p></body></html>\n",
    );
    const doubleBomCheck = await preflightInteractiveHtmlFile(doubleBom);
    expect(doubleBomCheck.ok).toBe(true);
    if (!doubleBomCheck.ok) return;
    const serverVerify = preparePublicHtml(doubleBomCheck.bytes, { adapt: false });
    expect(serverVerify.ok).toBe(true);
    if (serverVerify.ok) {
      expect(serverVerify.value.sha256).toBe(doubleBomCheck.sha256);
    }
  });

  it("CRLF 正文在按浏览器 textarea LF 光标偏移插入互动块时绝不劈裂正文，且统一输出规范 LF 换行", async () => {
    const crlfMarkdown = "第一行\r\n第二行\r\n第三行\r\n第四行";
    // WHATWG <textarea> 将 CRLF 归一化为 LF 后，"第一行\n第二行\n第三行" 末尾的 selectionStart 为 11
    const browserSelectionStartAtEndOfLine3 = "第一行\n第二行\n第三行".length;
    expect(browserSelectionStartAtEndOfLine3).toBe(11);

    const cleanFile = makeHtmlFile(
      "clean.html",
      "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>ok</p></body></html>\n",
    );
    const preflight = await preflightInteractiveHtmlFile(cleanFile);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          sha256: preflight.sha256,
          byteLength: preflight.byteLength,
          profileVersion: 1,
        }),
        { status: 201 },
      ),
    );

    const inserted = await uploadAndInsert({
      blogId: 42,
      file: cleanFile,
      caption: "CRLF 对齐测试",
      currentMarkdown: crlfMarkdown,
      offset: browserSelectionStartAtEndOfLine3,
    });

    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    expect(inserted.markdown).not.toContain("\r");
    // "第三行" 必须完整保留在代码块之前，"第四行" 完整保留在代码块之后，绝不从中间劈开
    expect(inserted.markdown).toContain("第一行\n第二行\n第三行\n\n```interactive-html\n");
    expect(inserted.markdown).toMatch(/```\n\n第四行$/);

    // 验证定位源码偏移在同一 LF 坐标系下精确命中 fence 起点
    const inspection = inspectInteractiveMarkdown(inserted.markdown);
    expect(inspection.markers).toHaveLength(1);
    expect(
      inserted.markdown.slice(
        inspection.markers[0]!.start,
        inspection.markers[0]!.end,
      ),
    ).toMatch(/^```interactive-html\n[\s\S]+\n```$/);
  });

  it("对违规外部脚本、CSS @import 与禁止标签在本地直接给出错误码和行号且零网络请求", async () => {
    const unsafeHtml = [
      "<!doctype html>",
      "<html><head><style>@import url(https://evil.example/a.css);</style></head>",
      "<body><script src=\"https://evil.example/x.js\"></script><form></form></body></html>",
    ].join("\n");

    const result = await uploadAndInsert({
      blogId: 42,
      file: makeHtmlFile("unsafe.html", unsafeHtml),
      caption: "危险示例",
      currentMarkdown: "# 标题",
    });

    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    if (result.ok) return;
    const codes = (result.issues ?? []).map((item) => item.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "INTERACTIVE_CSS_IMPORT",
        "INTERACTIVE_REMOTE_SCRIPT",
        "INTERACTIVE_FORBIDDEN_ELEMENT",
      ]),
    );
  });

  it("支持原地替换文中已有互动块的 SHA-256 版本与仅更新元数据，不影响前后正文", async () => {
    const oldSha = "1".repeat(64);
    const secondSha = "2".repeat(64);
    const initialMarkdown = [
      "前置段落",
      "",
      canonicalFence({
        version: 1,
        id: "timeline-v1",
        sha256: oldSha,
        caption: "旧标题",
        summary: "旧说明",
      }),
      "",
      "中间段落",
      "",
      canonicalFence({
        version: 1,
        id: "second-block",
        sha256: secondSha,
        caption: "第二个块",
      }),
      "",
      "结尾段落",
    ].join("\n");

    const metaOnly = updateMarkerMetadataInMarkdown(
      initialMarkdown,
      "timeline-v1",
      { caption: "新标题", summary: "新说明" },
    );
    expect(metaOnly.ok).toBe(true);
    if (!metaOnly.ok) return;
    expect(metaOnly.markdown).toContain(`"sha256":"${oldSha}"`);
    expect(metaOnly.markdown).toContain(`"caption":"新标题"`);
    expect(metaOnly.markdown).toContain(`"id":"second-block"`);

    const cleanFile = makeHtmlFile(
      "timeline-v2.html",
      "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>v2</p></body></html>\n",
    );
    const preflight = await preflightInteractiveHtmlFile(cleanFile);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          sha256: preflight.sha256,
          byteLength: preflight.byteLength,
          profileVersion: 1,
        }),
        { status: 201 },
      ),
    );

    const replaced = await uploadAndInsert({
      blogId: 42,
      file: cleanFile,
      caption: "升级后标题",
      summary: "升级后说明",
      mode: "replace",
      targetId: "timeline-v1",
      currentMarkdown: metaOnly.markdown,
    });

    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.markdown).toContain(`"id":"timeline-v1"`);
    expect(replaced.markdown).toContain(`"sha256":"${preflight.sha256}"`);
    expect(replaced.markdown).not.toContain(oldSha);
    expect(replaced.markdown).toContain("前置段落");
    expect(replaced.markdown).toContain("中间段落");
    expect(replaced.markdown).toContain(`"id":"second-block"`);
  });

  it("replaceMarkerInMarkdown 找不到目标 id 时安全拒绝且不破坏原文本", () => {
    const res = replaceMarkerInMarkdown("# 普通文章", "missing-id", {
      version: 1,
      id: "missing-id",
      sha256: "a".repeat(64),
      caption: "测试",
    });
    expect(res.ok).toBe(false);
  });

  it("替换模式下若作者手动删光正文全部 Marker 并插入新块，面板保持在「上传并插入」绝不回弹到空标题替换模式", async () => {
    const existingSha = "c".repeat(64);
    const markdownWithBlock = canonicalFence({
      version: 1,
      id: "delivery-demo",
      sha256: existingSha,
      caption: "交付证据链",
    });

    const onInserted = vi.fn();
    const user = userEvent.setup();

    const { rerender } = render(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown={markdownWithBlock}
        onInserted={onInserted}
      />,
    );

    await user.click(screen.getByRole("button", { name: "插入互动内容" }));
    await user.click(screen.getByRole("button", { name: "替换/编辑" }));
    expect(
      screen.getByRole("button", { name: "更新标题与说明" }),
    ).toBeInTheDocument();

    // 作者在左侧编辑器删光全部 Marker
    rerender(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown="# 只剩普通标题"
        onInserted={onInserted}
      />,
    );

    // 面板自动回退到插入新块模式
    expect(
      screen.getByRole("button", { name: "上传并插入" }),
    ).toBeInTheDocument();

    // 紧接着选择新文件并插入新块
    const newFile = makeHtmlFile(
      "fresh.html",
      "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>fresh</p></body></html>\n",
    );
    const preflight = await preflightInteractiveHtmlFile(newFile);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          sha256: preflight.sha256,
          byteLength: preflight.byteLength,
          profileVersion: 1,
        }),
        { status: 201 },
      ),
    );

    const fileInput = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    fireEvent.change(fileInput, { target: { files: [newFile] } });
    await screen.findByText(/本地预检通过/);

    const captionInput = screen.getByLabelText("标题（读者可见，必填）");
    await user.clear(captionInput);
    await user.type(captionInput, "全新图解");
    await user.click(screen.getByRole("button", { name: "上传并插入" }));

    expect(onInserted).toHaveBeenCalledTimes(1);
    const insertedMarkdown = onInserted.mock.calls[0]![0] as string;

    // 新块写入正文后 markers.length 变为 1，面板必须保持在插入模式（绝不弹回空标题的「更新标题与说明」）
    rerender(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown={insertedMarkdown}
        onInserted={onInserted}
      />,
    );
    expect(
      screen.getByRole("button", { name: "上传并插入" }),
    ).toBeInTheDocument();
  });

  it("连续快速选择不同文件时，按递增序号丢弃迟到的旧预检结果，防止旧合法文件覆盖新非法文件报错", async () => {
    let resolveSlowGood!: (buf: ArrayBuffer) => void;
    const slowGoodBytes = new TextEncoder().encode(
      "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>good</p></body></html>\n",
    );
    const slowGoodBuffer = new ArrayBuffer(slowGoodBytes.byteLength);
    new Uint8Array(slowGoodBuffer).set(slowGoodBytes);

    const slowGoodFile = makeHtmlFile("good.html", slowGoodBytes);
    vi.spyOn(slowGoodFile, "arrayBuffer").mockImplementationOnce(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveSlowGood = resolve;
        }),
    );

    const fastBadFile = makeHtmlFile(
      "bad.html",
      "<!doctype html><html><body><script src=\"https://evil.example/x.js\"></script></body></html>",
    );

    const user = userEvent.setup();
    render(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown="# 标题"
        onInserted={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "插入互动内容" }));
    const fileInput = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;

    // 先选慢速合法文件 A，紧接着选快速违规文件 B
    fireEvent.change(fileInput, { target: { files: [slowGoodFile] } });
    fireEvent.change(fileInput, { target: { files: [fastBadFile] } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "INTERACTIVE_REMOTE_SCRIPT",
    );
    expect(screen.getByRole("button", { name: "上传并插入" })).toBeDisabled();

    // 随后慢速合法文件 A 才完成读取：必须被序号守卫丢弃，绝不能覆盖 B 的错误状态或解锁提交按钮
    await act(async () => {
      resolveSlowGood(slowGoodBuffer);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "INTERACTIVE_REMOTE_SCRIPT",
    );
    expect(screen.getByRole("button", { name: "上传并插入" })).toBeDisabled();
  });

  it("上传互动图等待网络返回期间作者继续编辑正文时，合并结果完整保留新增正文且绝不回退旧快照", async () => {
    const cleanFile = makeHtmlFile(
      "concurrent.html",
      "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>concurrent</p></body></html>\n",
    );
    const preflight = await preflightInteractiveHtmlFile(cleanFile);
    expect(preflight.ok).toBe(true);
    if (!preflight.ok) return;

    let resolveUpload!: (res: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveUpload = resolve;
        }),
    );

    const onInserted = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown={"# 原始标题\n\n第一段"}
        onInserted={onInserted}
      />,
    );

    await user.click(screen.getByRole("button", { name: "插入互动内容" }));
    const fileInput = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    fireEvent.change(fileInput, { target: { files: [cleanFile] } });
    await screen.findByText(/本地预检通过/);

    await user.type(
      screen.getByLabelText("标题（读者可见，必填）"),
      "并发上传图解",
    );
    await user.click(screen.getByRole("button", { name: "上传并插入" }));
    expect(screen.getByRole("button", { name: "上传中…" })).toBeDisabled();

    // 上传请求在途期间，作者继续在正文编辑器中输入了新段落
    rerender(
      <InteractiveInsertPanel
        blogId={42}
        currentMarkdown={"# 原始标题\n\n第一段\n\n上传等待期间新增的关键结论段落"}
        onInserted={onInserted}
      />,
    );

    await act(async () => {
      resolveUpload(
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

    expect(onInserted).toHaveBeenCalledTimes(1);
    const mergedMarkdown = onInserted.mock.calls[0]![0] as string;
    expect(mergedMarkdown).toContain("上传等待期间新增的关键结论段落");
    expect(mergedMarkdown).toContain(`"sha256":"${preflight.sha256}"`);
    expect(mergedMarkdown).toContain(`"caption":"并发上传图解"`);
  });
});
