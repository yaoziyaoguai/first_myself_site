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

  it("illuminates adjacent cards across grid seams within 140px and drives hero optical parallax", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const { container } = render(
      <SpotlightSurfaces className="home-shell">
        <div className="hero-optical-stage" data-testid="stage" />
        <div className="spotlight-card" data-testid="left-card" />
        <div className="spotlight-card" data-testid="right-card" />
        <div className="spotlight-card" data-testid="far-card" />
      </SpotlightSurfaces>,
    );

    const stage = container.querySelector<HTMLElement>("[data-testid='stage']")!;
    const leftCard = container.querySelector<HTMLElement>("[data-testid='left-card']")!;
    const rightCard = container.querySelector<HTMLElement>("[data-testid='right-card']")!;
    const farCard = container.querySelector<HTMLElement>("[data-testid='far-card']")!;

    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
    vi.spyOn(leftCard, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 120));
    vi.spyOn(rightCard, "getBoundingClientRect").mockReturnValue(new DOMRect(216, 0, 200, 120));
    vi.spyOn(farCard, "getBoundingClientRect").mockReturnValue(new DOMRect(600, 500, 200, 120));

    // 鼠标停在左卡右边缘 (195, 60)，距右卡左边缘仅 21px (< 140px)
    fireEvent.pointerMove(leftCard, {
      pointerType: "mouse",
      clientX: 195,
      clientY: 60,
    });
    callbacks.shift()!(16);

    expect(leftCard.style.getPropertyValue("--spot-opacity")).toBe("1");
    expect(leftCard.style.getPropertyValue("--spot-x")).toBe("195px");
    expect(Number(rightCard.style.getPropertyValue("--spot-opacity"))).toBeGreaterThan(0.8);
    expect(rightCard.style.getPropertyValue("--spot-x")).toBe("-21px");
    expect(farCard.style.getPropertyValue("--spot-opacity")).toBe("0");
    expect(Number(stage.style.getPropertyValue("--stage-px"))).toBeCloseTo(-0.025, 2);
    expect(Number(stage.style.getPropertyValue("--stage-py"))).toBeCloseTo(-0.4, 2);

    // 鼠标移出容器时平滑归零
    fireEvent.pointerLeave(container.firstElementChild!, { pointerType: "mouse" });
    callbacks.shift()!(32);
    expect(leftCard.style.getPropertyValue("--spot-opacity")).toBe("0");
    expect(rightCard.style.getPropertyValue("--spot-opacity")).toBe("0");
    expect(stage.style.getPropertyValue("--stage-px")).toBe("0");
  });
});
