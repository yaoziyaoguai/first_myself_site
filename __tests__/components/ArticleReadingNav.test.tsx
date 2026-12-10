import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArticleReadingNav } from "@/components/ArticleReadingNav";

let frame: FrameRequestCallback;
beforeEach(() => {
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback) => {
      frame = callback;
      return 1;
    }),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn();
    disconnect = vi.fn();
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function Article({
  headings = ["中文标题", "中文标题-2", "恢复"],
}: {
  headings?: string[];
}) {
  return (
    <div className="site-shell">
      <header className="site-nav" />
      <ArticleReadingNav articleSlug="real-article" />
      <div id="article-content">
        {headings.map((id, index) => index === 1
          ? <h3 key={id} id={id} tabIndex={-1}>{id}</h3>
          : <h2 key={id} id={id} tabIndex={-1}>{id}</h2>
        )}
        <pre>{"## 不应当进入目录"}</pre>
      </div>
    </div>
  );
}

describe("ArticleReadingNav", () => {
  it("uses rendered, including repeated, heading IDs including H3 section links", () => {
    const { unmount } = render(<Article />);
    act(() => frame(0));
    const nav = screen.getByRole("navigation", { name: "本文目录" });
    expect(
      within(nav).getByRole("link", { name: /中文标题-2/ }),
    ).toHaveAttribute("href", `#${encodeURIComponent("中文标题-2")}`);
    expect(within(nav).queryByText("不应当进入目录")).not.toBeInTheDocument();
    unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("closes the mobile disclosure and transfers focus to the chosen heading", async () => {
    const user = userEvent.setup();
    const { container } = render(<Article />);
    act(() => frame(0));
    const details = container.querySelector("details")!;
    details.open = true;
    await user.click(within(details).getByRole("link", { name: /恢复/ }));
    expect(details.open).toBe(false);
    expect(document.getElementById("恢复")).toHaveFocus();
  });

  it("does not add a directory to a short note", () => {
    render(<Article headings={["一个章节"]} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("uses the article bottom for progress and only reveals a scrolled-away dock on upward movement or an endpoint", () => {
    let scrollY = 0;
    vi.stubGlobal("scrollY", 0);
    vi.stubGlobal("innerHeight", 800);
    const { container } = render(<Article />);
    const content = document.getElementById("article-content")!;
    vi.spyOn(content, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, -scrollY, 400, 3000));
    act(() => frame(0));
    const shell = container.querySelector(".site-shell")!;
    function scrollTo(next: number) {
      act(() => {
        scrollY = next;
        vi.stubGlobal("scrollY", next);
        window.dispatchEvent(new Event("scroll"));
        frame(0);
      });
    }
    scrollTo(300);
    const laser = container.querySelector<HTMLElement>(".reading-progress-laser")!;
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "14");
    expect(screen.getByText("READ 14%")).toBeInTheDocument();
    expect(Number(laser.style.getPropertyValue("--reading-progress"))).toBeCloseTo(300 / 2200, 3);
    expect(shell).toHaveAttribute("data-dock-hidden");
    scrollTo(295);
    expect(shell).toHaveAttribute("data-dock-hidden");
    scrollTo(288);
    expect(shell).not.toHaveAttribute("data-dock-hidden");
    scrollTo(700);
    expect(shell).toHaveAttribute("data-dock-hidden");
    scrollTo(2200);
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "100");
    expect(Number(laser.style.getPropertyValue("--reading-progress"))).toBe(1);
    expect(shell).not.toHaveAttribute("data-dock-hidden");
  });

  it("batches all geometry reads before DOM writes on scroll frames", () => {
    const ops: string[] = [];
    vi.stubGlobal("scrollY", 250);
    vi.stubGlobal("innerHeight", 800);
    const { container } = render(<Article />);
    act(() => frame(0));

    const content = document.getElementById("article-content")!;
    const nav = container.querySelector<HTMLElement>(".site-nav")!;
    const shell = container.querySelector<HTMLElement>(".site-shell")!;
    const laser = container.querySelector<HTMLElement>(".reading-progress-laser")!;

    vi.spyOn(content, "getBoundingClientRect").mockImplementation(() => {
      ops.push("read:content");
      return new DOMRect(0, -250, 400, 3000);
    });
    vi.spyOn(nav, "getBoundingClientRect").mockImplementation(() => {
      ops.push("read:nav");
      return new DOMRect(0, 0, 1200, 60);
    });
    for (const heading of content.querySelectorAll<HTMLElement>(":is(h2, h3)[id]")) {
      vi.spyOn(heading, "getBoundingClientRect").mockImplementation(() => {
        ops.push(`read:heading:${heading.id}`);
        return new DOMRect(0, 200, 400, 32);
      });
    }
    const origSetProp = laser.style.setProperty.bind(laser.style);
    vi.spyOn(laser.style, "setProperty").mockImplementation((prop, val, pri) => {
      ops.push(`write:laser:${prop}`);
      return origSetProp(prop, val, pri);
    });
    const origToggle = shell.toggleAttribute.bind(shell);
    vi.spyOn(shell, "toggleAttribute").mockImplementation((name, force) => {
      ops.push(`write:shell:${name}`);
      return origToggle(name, force);
    });

    act(() => {
      window.dispatchEvent(new Event("scroll"));
      frame(16);
    });

    const lastRead = ops.findLastIndex((op) => op.startsWith("read:"));
    const firstWrite = ops.findIndex((op) => op.startsWith("write:"));
    expect(lastRead).toBeGreaterThan(-1);
    expect(firstWrite).toBeGreaterThan(lastRead);
  });
});
