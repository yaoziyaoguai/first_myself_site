import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  commandFailuresLeft: 0,
  agentFailuresLeft: 0,
}));

vi.mock("@/components/CommandMenuDialog", () => {
  if (state.commandFailuresLeft > 0) {
    state.commandFailuresLeft -= 1;
    throw new Error("ChunkLoadError: command dialog");
  }
  return {
    prefetchCommandArticles: vi.fn(async () => []),
    CommandMenuDialog: ({ open }: { open: boolean }) =>
      open ? <div role="dialog" aria-label="文章速查" /> : null,
  };
});

vi.mock("@/components/blog-agent/BlogAgentPanel", () => {
  if (state.agentFailuresLeft > 0) {
    state.agentFailuresLeft -= 1;
    throw new Error("ChunkLoadError: blog agent panel");
  }
  return {
    BlogAgentPanel: ({ isOpen }: { isOpen: boolean }) =>
      isOpen ? <div role="dialog" aria-label="文章问答" /> : null,
  };
});

import {
  CommandMenu,
  resetCommandDialogLoaderForTesting,
} from "@/components/CommandMenu";
import {
  BlogAgent,
  resetBlogAgentPanelLoaderForTesting,
} from "@/components/blog-agent/BlogAgent";

describe("lazy dialog chunk failure recovery", () => {
  beforeEach(() => {
    state.commandFailuresLeft = 0;
    state.agentFailuresLeft = 0;
    resetCommandDialogLoaderForTesting();
    resetBlogAgentPanelLoaderForTesting();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("resets CommandMenu open state and loader cache on chunk failure, then recovers on retry", async () => {
    state.commandFailuresLeft = 1;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<CommandMenu routes={[{ href: "/", label: "首页" }]} />);

    const trigger = screen.getByRole("button", { name: "搜索文章" });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });
    expect(screen.queryByRole("dialog", { name: "文章速查" })).not.toBeInTheDocument();

    // 第二次点击重新拉取分包并成功打开
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("dialog", { name: "文章速查" }),
    ).toBeInTheDocument();
  });

  it("resets BlogAgent open state and loader cache on chunk failure, then recovers on retry", async () => {
    state.agentFailuresLeft = 1;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<BlogAgent articleSlug="demo" articleTitle="示例文章" />);

    const trigger = screen.getByRole("button", {
      name: "问问这篇文章，打开文章 Agent",
    });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });
    expect(screen.queryByRole("dialog", { name: "文章问答" })).not.toBeInTheDocument();

    // 第二次点击重新拉取分包并成功打开
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("dialog", { name: "文章问答" }),
    ).toBeInTheDocument();
  });
});
