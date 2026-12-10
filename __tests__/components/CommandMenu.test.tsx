import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandMenu } from "@/components/CommandMenu";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/blog/langfuse-ingest"),
  useRouter: vi.fn(() => ({ push: pushMock })),
}));

const routes = [
  { href: "/", label: "首页" },
  { href: "/blog", label: "文章" },
  { href: "/projects", label: "项目" },
] as const;

describe("CommandMenu", () => {
  beforeEach(() => {
    pushMock.mockReset();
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

  it("harvests current article sections & Copilot action, supports # section mode, and highlights query matches", async () => {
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

    await user.click(screen.getByRole("button", { name: "搜索文章" }));

    const contextList = await screen.findByRole("list", { name: "当前页速达" });
    expect(
      within(contextList).getByRole("button", {
        name: /向 Article Copilot 提问本文/,
      }),
    ).toBeInTheDocument();
    expect(
      within(contextList).getByRole("button", { name: /架构边界/ }),
    ).toBeInTheDocument();

    // Typing # enters section-only mode and highlights matching substring
    const searchInput = screen.getByRole("searchbox", { name: "按关键词搜索" });
    await user.type(searchInput, "#背压");

    expect(
      screen.queryByRole("list", { name: "导航与快捷操作" }),
    ).not.toBeInTheDocument();
    const matchedBtn = within(
      screen.getByRole("list", { name: "当前页速达" }),
    ).getByRole("button", { name: /背压阈值/ });
    expect(matchedBtn.querySelector("mark.command-highlight")).toHaveTextContent(
      "背压",
    );

    await user.click(matchedBtn);
    await waitFor(() => {
      expect(targetHeading.scrollIntoView).toHaveBeenCalled();
    });
    expect(targetHeading).toHaveAttribute("data-heading-flash", "true");
  });
});
