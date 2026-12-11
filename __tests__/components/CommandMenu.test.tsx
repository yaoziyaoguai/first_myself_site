import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommandMenu,
  resetCommandDialogLoaderForTesting,
} from "@/components/CommandMenu";
import {
  highlightMatch,
  resetCommandArticlesCacheForTesting,
} from "@/components/CommandMenuDialog";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/blog/langfuse-ingest"),
  useRouter: vi.fn(() => ({ push: pushMock, prefetch: vi.fn() })),
}));

const routes = [
  { href: "/", label: "首页" },
  { href: "/blog", label: "文章" },
  { href: "/projects", label: "项目" },
] as const;

describe("CommandMenu", () => {
  beforeEach(() => {
    pushMock.mockReset();
    resetCommandDialogLoaderForTesting();
    resetCommandArticlesCacheForTesting();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => [
          {
            slug: "langfuse-ingest",
            title: "Langfuse OTel 双路压测手记",
            excerpt: "Kafka 削峰与退避边界",
            tags: ["Observability"],
          },
          {
            slug: "agent-eval-gate",
            title: "Agent 评测门禁设计",
            excerpt: "可复现回归矩阵",
            tags: ["Evaluation"],
          },
        ],
      })),
    );
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(16);
      return 1;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("guards window/document '/' keydown without TypeError, harvests sections, and hands finalFocus to target heading ([P1-3])", async () => {
    const user = userEvent.setup();
    const copilotClick = vi.fn();

    render(
      <div>
        <CommandMenu routes={routes} />
        <button
          type="button"
          className="blog-agent-trigger"
          onClick={copilotClick}
        >
          问问本文
        </button>
        <div id="article-content">
          <h2 id="架构边界" tabIndex={-1}>
            架构边界
          </h2>
          <h3 id="背压阈值" tabIndex={-1}>
            背压阈值
          </h3>
        </div>
      </div>,
    );

    const targetHeading = document.getElementById("背压阈值")!;
    targetHeading.scrollIntoView = vi.fn();

    // Dispatching '/' directly on window (event.target === window, NOT an Element) must not throw TypeError
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "/", bubbles: true }),
      );
    });

    const contextList = await screen.findByRole("list", { name: "当前页速达" });
    expect(
      within(contextList).getByRole("button", {
        name: /向 Article Copilot 提问本文/,
      }),
    ).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: "按关键词搜索" });
    await user.type(searchInput, "#背压");

    expect(
      screen.queryByRole("list", { name: "导航与快捷操作" }),
    ).not.toBeInTheDocument();
    const matchedBtn = within(
      screen.getByRole("list", { name: "当前页速达" }),
    ).getByRole("button", { name: /背压阈值/ });
    expect(
      matchedBtn.querySelector("mark.command-highlight"),
    ).toHaveTextContent("背压");

    await user.click(matchedBtn);
    await waitFor(() => {
      expect(targetHeading.scrollIntoView).toHaveBeenCalled();
      expect(targetHeading).toHaveFocus();
    });
    expect(targetHeading).toHaveAttribute("data-heading-flash", "true");
  });

  it("aligns highlightMatch across NFKC fullwidth characters without off-by-one slicing ([P2-4])", () => {
    const { container } = render(
      <span>{highlightMatch("前缀 Ｌａｎｇｆｕｓｅ 双路压测", "langfuse")}</span>,
    );
    const mark = container.querySelector("mark.command-highlight");
    expect(mark).toHaveTextContent("Ｌａｎｇｆｕｓｅ");
    expect(container.textContent).toBe("前缀 Ｌａｎｇｆｕｓｅ 双路压测");
  });

  it("does not warm the index on a metered connection but still opens on demand", async () => {
    vi.stubGlobal("navigator", Object.create(navigator, {
      connection: { value: { saveData: true } },
    }));
    render(<CommandMenu routes={routes} />);
    const trigger = screen.getByRole("button", { name: "搜索文章" });
    fireEvent.pointerEnter(trigger);
    fireEvent.pointerDown(trigger);
    fireEvent.focus(trigger);
    await vi.dynamicImportSettled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    await screen.findByRole("list", { name: "文章与笔记" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent hover prefetch + open into 1 request, then revalidates Revision 2 on reopen with once-encoded article links", async () => {
    const user = userEvent.setup();
    const revision1 = [
      {
        slug: "rev-article",
        title: "第一版标题",
        excerpt: "初始摘要",
        tags: ["Ops"],
      },
      {
        slug: "to-be-retracted",
        title: "即将撤回的旧文章",
        excerpt: "撤回前可见",
        tags: ["Draft"],
      },
    ];
    const revision2 = [
      {
        slug: "rev-article",
        title: "第二版更新后标题",
        excerpt: "更新后摘要",
        tags: ["Ops"],
      },
      {
        slug: "percent-100%",
        title: "新增百分号文章",
        excerpt: "100% 编码验证",
        tags: ["Routing"],
      },
      {
        slug: "literal-%20",
        title: "新增字面量百分号二十文章",
        excerpt: "单次编码验证",
        tags: ["Routing"],
      },
      {
        slug: "design#2",
        title: "新增井号文章",
        excerpt: "防片段截断",
        tags: ["Routing"],
      },
    ];

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => revision1,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => revision2,
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommandMenu routes={routes} />);
    const trigger = screen.getByRole("button", { name: "搜索文章" });

    // 先触发悬停预热，再立即点击打开：并发/紧邻预热必须合并为同 1 次请求
    fireEvent.pointerEnter(trigger);
    await user.click(trigger);

    const list1 = await screen.findByRole("list", { name: "文章与笔记" });
    expect(within(list1).getByText("第一版标题")).toBeInTheDocument();
    expect(within(list1).getByText("即将撤回的旧文章")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 关闭弹窗，随后在同一标签页再次打开：必须重新请求 Revision 2，且绝不死循环重复请求
    await user.click(screen.getByRole("button", { name: "关闭搜索" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("searchbox", { name: "按关键词搜索" }),
      ).not.toBeInTheDocument();
    });

    await user.click(trigger);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const list2 = await screen.findByRole("list", { name: "文章与笔记" });
    await waitFor(() => {
      expect(within(list2).getByText("第二版更新后标题")).toBeInTheDocument();
    });
    expect(within(list2).queryByText("第一版标题")).not.toBeInTheDocument();
    expect(
      within(list2).queryByText("即将撤回的旧文章"),
    ).not.toBeInTheDocument();

    expect(
      within(list2).getByRole("link", { name: /新增百分号文章/ }),
    ).toHaveAttribute("href", "/blog/percent-100%25");
    expect(
      within(list2).getByRole("link", { name: /新增字面量百分号二十文章/ }),
    ).toHaveAttribute("href", "/blog/literal-%2520");
    expect(
      within(list2).getByRole("link", { name: /新增井号文章/ }),
    ).toHaveAttribute("href", "/blog/design%232");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("recovers cleanly on dialog reopen after an initial /api/article-index failure", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            slug: "recovered-post",
            title: "故障恢复后可见文章",
            excerpt: "第二次打开成功加载",
            tags: ["Resilience"],
          },
        ],
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommandMenu routes={routes} />);
    const trigger = screen.getByRole("button", { name: "搜索文章" });

    await user.click(trigger);
    expect(
      await screen.findByText("暂时无法读取文章。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("没有找到匹配结果。"),
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "关闭搜索" }));
    await waitFor(() => {
      expect(
        screen.queryByText("暂时无法读取文章。"),
      ).not.toBeInTheDocument();
    });

    await user.click(trigger);
    const list = await screen.findByRole("list", { name: "文章与笔记" });
    expect(
      within(list).getByText("故障恢复后可见文章"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("暂时无法读取文章。"),
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
