import { Blob } from "node:buffer";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clampReportedIframeHeight,
  InteractiveHtmlEmbed,
  RESIZE_BURST_MAX_CHANGES,
  RESIZE_COOLDOWN_MS,
} from "@/components/InteractiveHtmlEmbed";
import {
  clearArticlePresentationCache,
  getArticlePresentationCacheStats,
  MarkdownArticle,
  MAX_PRESENTATION_TREE_CACHE,
  MAX_PRESENTATION_TREE_MARKDOWN_CHARS,
} from "@/components/MarkdownArticle";
import { canonicalFence } from "@/lib/interactive-html/marker";

const SHA = "a".repeat(64);
const MARKER = {
  version: 1 as const,
  id: "demo",
  sha256: SHA,
  caption: "排队延迟",
  summary: "拖动滑块",
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  clearArticlePresentationCache();
  document.documentElement.classList.remove("dark");
  delete document.documentElement.dataset.theme;
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function markdownWithMarkers(): string {
  return [
    "前言",
    "",
    canonicalFence(MARKER),
    "",
    "中间段落",
    "",
    canonicalFence({ ...MARKER, id: "second", caption: "第二个块" }),
    "",
    "结尾",
  ].join("\n");
}

describe("InteractiveHtmlEmbed", () => {
  it("切换版本后忽略旧 HEAD 的迟到结果", async () => {
    let resolveRequest!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const { rerender } = render(
      <InteractiveHtmlEmbed marker={MARKER} blogId="42" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "启动交互" }));
    rerender(
      <InteractiveHtmlEmbed
        marker={{ ...MARKER, sha256: "b".repeat(64) }}
        blogId="42"
      />,
    );
    await act(async () => resolveRequest(new Response("", { status: 200 })));
    expect(document.querySelector("iframe")).toBeNull();
    expect(
      screen.getByRole("button", { name: "启动交互" }),
    ).toBeInTheDocument();
  });

  it("HEAD 超时终止请求并显示可重试错误", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, { signal }: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    fireEvent.click(screen.getByRole("button", { name: "启动交互" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("超时");
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
  });

  it("宿主 Escape 收起后聚焦尺寸按钮，aria-controls 指向实际内容", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await user.click(await screen.findByRole("button", { name: "放大显示" }));
    const button = screen.getByRole("button", { name: "收回原尺寸" });
    expect(
      document
        .getElementById(button.getAttribute("aria-controls")!)
        ?.querySelector("iframe"),
    ).not.toBeNull();
    screen.getByRole("button", { name: "停止交互" }).focus();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "放大显示" })).toHaveFocus();
  });

  it("初始只渲染标题/说明/启动按钮，不发任何请求", () => {
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    expect(screen.getByText("排队延迟")).toBeInTheDocument();
    expect(screen.getByText("拖动滑块")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "启动交互" }),
    ).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("点击后才 HEAD 探测并挂载沙箱 iframe", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);

    await user.click(screen.getByRole("button", { name: "启动交互" }));

    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/blog/42/interactive-html/${SHA}/view`);
    expect(init).toMatchObject({ method: "HEAD", cache: "no-store" });
    const iframe = document.querySelector("iframe")!;
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe.getAttribute("src")).toBe(
      `/api/blog/42/interactive-html/${SHA}/view`,
    );
  });

  it("在 iframe 加载与宿主明暗主题切换时单向广播 host-theme 且不重建实例", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    const iframe = await waitFor(() => {
      const node = document.querySelector("iframe");
      expect(node).not.toBeNull();
      return node!;
    });

    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      configurable: true,
      value: { postMessage: postMessageSpy },
    });

    fireEvent.load(iframe);
    expect(postMessageSpy).toHaveBeenLastCalledWith(
      { type: "host-theme", theme: "light" },
      "*",
    );

    await act(async () => {
      document.documentElement.classList.add("dark");
    });
    await waitFor(() =>
      expect(postMessageSpy).toHaveBeenLastCalledWith(
        { type: "host-theme", theme: "dark" },
        "*",
      ),
    );
    expect(document.querySelector("iframe")).toBe(iframe);
  });

  it("严格校验 event.source、用 rAF 合并 interactive-resize 高度并在 1 秒内高频震荡时自动触发熔断锁", async () => {
    expect(clampReportedIframeHeight(-20)).toBeNull();
    expect(clampReportedIframeHeight(Number.NaN)).toBeNull();
    expect(clampReportedIframeHeight("500")).toBeNull();
    expect(clampReportedIframeHeight(120)).toBe(260);
    expect(clampReportedIframeHeight(518.4)).toBe(518);
    expect(clampReportedIframeHeight(9_999)).toBe(1_400);

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const onLayoutChange = vi.fn();
    const user = userEvent.setup();
    render(
      <InteractiveHtmlEmbed
        marker={MARKER}
        blogId="42"
        sourceOffset={128}
        onLayoutChange={onLayoutChange}
      />,
    );
    expect(document.querySelector(".interactive-html")).toHaveAttribute(
      "data-source-offset",
      "128",
    );

    await user.click(screen.getByRole("button", { name: "启动交互" }));
    const iframe = await waitFor(() => {
      const node = document.querySelector("iframe");
      expect(node).not.toBeNull();
      return node!;
    });

    const trustedWindow = { postMessage: vi.fn() } as unknown as Window;
    const untrustedWindow = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(iframe, "contentWindow", {
      configurable: true,
      value: trustedWindow,
    });

    // 伪造来源的 postMessage 必须被彻底忽略
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: untrustedWindow,
          data: { type: "interactive-resize", height: 520 },
        }),
      );
    });
    expect(iframe.classList.contains("interactive-html__frame--sized")).toBe(
      false,
    );

    // 真实沙箱来源的高度被接受并钳制到安全区间
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: trustedWindow,
          data: { type: "interactive-resize", height: 5_000 },
        }),
      );
    });
    expect(iframe.classList.contains("interactive-html__frame--sized")).toBe(
      true,
    );
    expect(
      iframe.style.getPropertyValue("--interactive-reported-height"),
    ).toBe("1400px");

    // 正常回缩高度（如收起 <details>）：高度平滑回退
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: trustedWindow,
          data: { type: "interactive-resize", height: 480 },
        }),
      );
    });
    expect(
      iframe.style.getPropertyValue("--interactive-reported-height"),
    ).toBe("480px");

    let fakeNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    // 模拟恶意或错误 100vh 子文档在 1 秒窗口内持续高频震荡（600 ↔ 640 连续多帧跳变）
    act(() => {
      for (let i = 0; i < RESIZE_BURST_MAX_CHANGES + 10; i++) {
        const nextH = i % 2 === 0 ? 600 + i : 640 + i;
        window.dispatchEvent(
          new MessageEvent("message", {
            source: trustedWindow,
            data: { type: "interactive-resize", height: nextH },
          }),
        );
      }
    });
    const lockedAt = iframe.style.getPropertyValue(
      "--interactive-reported-height",
    );
    expect(lockedAt).toBe("653px");

    // 2 秒冷却期内继续发送新高度必须被忽略，保持在熔断时刻的高度不再抖动
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: trustedWindow,
          data: { type: "interactive-resize", height: 999 },
        }),
      );
    });
    expect(
      iframe.style.getPropertyValue("--interactive-reported-height"),
    ).toBe(lockedAt);

    // 冷却期（2 秒）结束后自动放行正常高度同步（兼容流式纵横比图解拖拽恢复）
    fakeNow += RESIZE_COOLDOWN_MS + 50;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: trustedWindow,
          data: { type: "interactive-resize", height: 720 },
        }),
      );
    });
    expect(
      iframe.style.getPropertyValue("--interactive-reported-height"),
    ).toBe("720px");
    dateNowSpy.mockRestore();
  });

  it("原位放大只改尺寸类名，不重建 iframe；preview 模式放大不写入跨栏偏移", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" mode="preview" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );

    const wrapper = document.querySelector<HTMLElement>(".interactive-html")!;
    const before = document.querySelector("iframe");
    await user.click(screen.getByRole("button", { name: "放大显示" }));

    expect(screen.getByRole("button", { name: "收回原尺寸" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      document.querySelector(".interactive-html--expanded"),
    ).not.toBeNull();
    // preview 模式下只走 CSS 纵向增高，不写入跨双栏的 --interactive-wide-offset
    expect(wrapper.style.getPropertyValue("--interactive-wide-offset")).toBe("");
    expect(document.querySelector("iframe")).toBe(before);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "收回原尺寸" }));
    expect(document.querySelector("iframe")).toBe(before);
    expect(document.querySelector(".interactive-html--expanded")).toBeNull();
  });

  it("展开时在视口内增加阅读宽度，调整视口与收回后保留 iframe", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    vi.stubGlobal("innerWidth", 1440);
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    const wrapper = document.querySelector<HTMLElement>(".interactive-html")!;
    const iframe = document.querySelector("iframe");
    const parentBounds = vi
      .spyOn(wrapper.parentElement!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(385, 0, 734, 900));
    await user.click(screen.getByRole("button", { name: "放大显示" }));
    expect(wrapper.style.getPropertyValue("--interactive-wide-width")).toBe(
      "1120px",
    );
    expect(wrapper.style.getPropertyValue("--interactive-wide-offset")).toBe(
      "-225px",
    );
    vi.stubGlobal("innerWidth", 768);
    parentBounds.mockReturnValue(new DOMRect(32, 0, 704, 900));
    fireEvent(window, new Event("resize"));
    expect(wrapper.style.getPropertyValue("--interactive-wide-width")).toBe(
      "704px",
    );
    vi.stubGlobal("innerWidth", 390);
    parentBounds.mockReturnValue(new DOMRect(24, 0, 342, 900));
    fireEvent(window, new Event("resize"));
    expect(wrapper.style.getPropertyValue("--interactive-wide-width")).toBe(
      "350px",
    );
    expect(document.querySelector("iframe")).toBe(iframe);
    await user.click(screen.getByRole("button", { name: "收回原尺寸" }));
    expect(wrapper.style.getPropertyValue("--interactive-wide-width")).toBe("");
    expect(wrapper.style.getPropertyValue("--interactive-wide-offset")).toBe(
      "",
    );
    expect(document.querySelector("iframe")).toBe(iframe);
  });

  it("停止交互销毁 iframe 并明示状态重置", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );

    await user.click(screen.getByRole("button", { name: "停止交互" }));
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.getByText(/重置内部状态/)).toBeInTheDocument();
  });

  it("hash 或文章端点变化时销毁旧实例并重新等待启动", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    const { rerender } = render(
      <InteractiveHtmlEmbed marker={MARKER} blogId="42" />,
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );

    rerender(
      <InteractiveHtmlEmbed
        marker={{ ...MARKER, sha256: "b".repeat(64) }}
        blogId="42"
      />,
    );

    await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
    expect(
      screen.getByRole("button", { name: "启动交互" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("资源不可用时给出提示且不挂载 iframe", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("不可用");
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
  });

  it("重试最多两次，第三次成功后恢复", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "重试" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "重试" }));

    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("缺少 hash 时不发请求并提示未绑定", async () => {
    const user = userEvent.setup();
    render(
      <InteractiveHtmlEmbed
        marker={{ version: 1, id: "x", caption: "说明" }}
        blogId="42"
      />,
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("尚未绑定");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("网络异常给出可重试提示", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<InteractiveHtmlEmbed marker={MARKER} blogId="42" />);
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("网络请求失败");
  });
});

describe("MarkdownArticle 互动块接入与零深拷贝缓存隔离", () => {
  beforeEach(() => vi.stubGlobal("Blob", Blob));

  it("只把合法 marker 渲染为受控块，其余代码围栏保持普通代码", async () => {
    const markdown = [
      canonicalFence(MARKER),
      "",
      "```js",
      "console.log(1)",
      "```",
      "",
      "```interactive-html",
      "not json",
      "```",
    ].join("\n");
    render(await MarkdownArticle({ markdown, blogId: "42" }));

    expect(document.querySelectorAll(".interactive-html")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "启动交互" }),
    ).toBeInTheDocument();
    expect(screen.getByText("not json")).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("region", { name: "可横向滚动的代码" })
        .some((region) => region.textContent?.includes("console.log(1)")),
    ).toBe(true);
  });

  it("命中 HAST 渲染缓存时，三次交替 view/preview 请求互不污染且受篇数与字符预算双重约束", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    const markdown = canonicalFence(MARKER);

    // 1. 公开 view 渲染并落缓存
    const first = render(
      await MarkdownArticle({
        markdown,
        title: "同一标题",
        blogId: "101",
        interactiveMode: "view",
      }),
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/blog/101/interactive-html/${SHA}/view`,
      expect.objectContaining({ method: "HEAD" }),
    );
    first.unmount();

    // 2. 命中缓存切换为作者 preview 与不同 blogId
    const second = render(
      await MarkdownArticle({
        markdown,
        title: "同一标题",
        blogId: "202",
        interactiveMode: "preview",
      }),
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/blog/202/interactive-html/${SHA}/preview`,
      expect.objectContaining({ method: "HEAD" }),
    );
    second.unmount();

    // 3. 再次回到匿名 view 命中同一缓存树，证明基准树 properties 未被前一次 preview 变异污染
    const third = render(
      await MarkdownArticle({
        markdown,
        title: "同一标题",
        blogId: "101",
        interactiveMode: "view",
      }),
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/blog/101/interactive-html/${SHA}/view`,
      expect.objectContaining({ method: "HEAD" }),
    );
    third.unmount();

    // 4. 验证篇数上限（16 篇）与 Markdown 源码预算（384 KiB）双重 LRU 淘汰
    for (let i = 0; i < MAX_PRESENTATION_TREE_CACHE + 6; i++) {
      await MarkdownArticle({
        markdown: `# 标题 ${i}\n\n${"段落内容 ".repeat(6_000)}`,
        title: `标题 ${i}`,
      });
    }
    const stats = getArticlePresentationCacheStats();
    expect(stats.entries).toBeLessThanOrEqual(MAX_PRESENTATION_TREE_CACHE);
    expect(stats.markdownChars).toBeLessThanOrEqual(
      MAX_PRESENTATION_TREE_MARKDOWN_CHARS,
    );
  });

  it("多个 marker 各自独立，块间普通段落不影响数量", async () => {
    render(await MarkdownArticle({ markdown: markdownWithMarkers(), blogId: "42" }));
    expect(document.querySelectorAll(".interactive-html")).toHaveLength(2);
    expect(screen.getByText("中间段落")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "启动交互" })).toHaveLength(2);
  });

  it("在块前插入普通段落时不从 DOM 移走运行中的互动块", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user = userEvent.setup();
    const markdown = ["原有前言", "", canonicalFence(MARKER), "", "结尾"].join(
      "\n",
    );
    const { rerender } = render(
      await MarkdownArticle({ markdown, blogId: "42" }),
    );
    await user.click(screen.getByRole("button", { name: "启动交互" }));
    await waitFor(() =>
      expect(document.querySelector("iframe")).not.toBeNull(),
    );

    const wrapper = document.querySelector(".interactive-html")!;
    const iframe = document.querySelector("iframe")!;
    const parent = wrapper.parentElement!;
    const removed: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) removed.push(...record.removedNodes);
    });
    observer.observe(parent, { childList: true });

    rerender(
      await MarkdownArticle({ markdown: `新增前置段落\n\n${markdown}`, blogId: "42" }),
    );
    observer.disconnect();

    expect(document.querySelector(".interactive-html")).toBe(wrapper);
    expect(document.querySelector("iframe")).toBe(iframe);
    expect(removed).not.toContain(wrapper);
  });

  it("marker 不会把 HTML 写进 RSC 之外的正文文本", async () => {
    render(await MarkdownArticle({ markdown: markdownWithMarkers(), blogId: "42" }));
    expect(document.body.textContent).not.toContain(SHA);
  });
});
