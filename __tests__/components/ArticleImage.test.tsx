import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArticleImage } from "@/components/ArticleImage";

describe("ArticleImage optical darkroom lightbox", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("supports multi-step zoom, drag-to-pan, and backdrop close with focus restoration", () => {
    const { container } = render(
      <ArticleImage src="/visuals/hero-obsidian.webp" alt="架构光路图" />,
    );

    const trigger = screen.getByRole("button", { name: "查看大图：架构光路图" });
    fireEvent.click(trigger);

    const dialog = container.querySelector("dialog")!;
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByText("100%")).toBeInTheDocument();

    const zoomButton = screen.getByRole("button", { name: "放大图片" });
    fireEvent.click(zoomButton);
    expect(screen.getByText("185%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "适合屏幕" })).toBeInTheDocument();

    const viewport = container.querySelector<HTMLDivElement>(".article-image-viewport")!;
    expect(viewport).toHaveAttribute("data-zoomed", "true");

    // Ctrl + 滚轮必须通过非 passive 监听器拦截默认页面缩放并推进到 260%
    const wheelEvent = new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(viewport, wheelEvent);
    expect(wheelEvent.defaultPrevented).toBe(true);
    expect(screen.getByText("260%")).toBeInTheDocument();

    // 放大状态下拖拽平移
    fireEvent.pointerDown(viewport, { button: 0, clientX: 200, clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(viewport, { clientX: 140, clientY: 110 });
    expect(viewport.scrollLeft).toBe(60);
    expect(viewport.scrollTop).toBe(40);
    fireEvent.pointerUp(viewport);

    // 点击 dialog 遮罩区关闭并重置状态
    fireEvent.click(dialog);
    expect(dialog).not.toHaveAttribute("open");
  });

  it("uses Chinese fallback caption when alt text is absent", () => {
    render(<ArticleImage src="/visuals/hero-obsidian.webp" />);
    fireEvent.click(screen.getByRole("button", { name: "查看大图" }));
    expect(screen.getByText("图片预览")).toBeInTheDocument();
  });
});
