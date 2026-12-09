import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";

describe("SpotlightSurfaces", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cancels any pending requestAnimationFrame on unmount without touching detached DOM", () => {
    let scheduledCallback: FrameRequestCallback | null = null;
    const cancelSpy = vi.fn();

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      scheduledCallback = cb;
      return 77;
    });
    vi.stubGlobal("cancelAnimationFrame", cancelSpy);

    const { container, unmount } = render(
      <SpotlightSurfaces className="home-shell">
        <div className="spotlight-card" data-testid="card">
          内容卡片
        </div>
      </SpotlightSurfaces>,
    );

    const card = container.querySelector(".spotlight-card")!;
    const rectSpy = vi.spyOn(card, "getBoundingClientRect");

    fireEvent.pointerMove(card, {
      pointerType: "mouse",
      clientX: 120,
      clientY: 80,
    });
    expect(scheduledCallback).not.toBeNull();

    // 在下一帧到来前卸载组件（如点击卡片立即跳转路由）
    unmount();
    expect(cancelSpy).toHaveBeenCalledWith(77);
    expect(rectSpy).not.toHaveBeenCalled();
  });
});
