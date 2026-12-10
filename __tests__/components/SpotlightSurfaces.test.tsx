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

    // 确认同一帧内先集中读完所有 getBoundingClientRect，再开始写入 style，避免回流抖动
    const ops: string[] = [];
    const rects = [
      ["stage", stage, new DOMRect(0, 0, 400, 200)],
      ["left", leftCard, new DOMRect(0, 0, 200, 120)],
      ["right", rightCard, new DOMRect(216, 0, 200, 120)],
      ["far", farCard, new DOMRect(600, 500, 200, 120)],
    ] as const;

    for (const [label, el, rect] of rects) {
      vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => {
        ops.push(`read:${label}`);
        return rect;
      });
      const origSet = el.style.setProperty.bind(el.style);
      vi.spyOn(el.style, "setProperty").mockImplementation((prop, value, priority) => {
        ops.push(`write:${label}:${prop}`);
        return origSet(prop, value, priority);
      });
    }

    // 鼠标停在左卡右边缘 (195, 60)，距右卡左边缘仅 21px (< 140px)
    fireEvent.pointerMove(leftCard, {
      pointerType: "mouse",
      clientX: 195,
      clientY: 60,
    });
    callbacks.shift()!(16);

    const firstWriteIndex = ops.findIndex((op) => op.startsWith("write:"));
    const lastReadIndex = ops.findLastIndex((op) => op.startsWith("read:"));
    expect(firstWriteIndex).toBeGreaterThan(lastReadIndex);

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

  it("short-circuits pointer tracking under prefers-reduced-motion and ignores hidden zero-sized cards", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );

    const { container } = render(
      <SpotlightSurfaces className="home-shell">
        <div className="spotlight-card" data-testid="card" />
      </SpotlightSurfaces>,
    );
    const card = container.querySelector<HTMLElement>("[data-testid='card']")!;

    fireEvent.pointerMove(card, { pointerType: "mouse", clientX: 50, clientY: 50 });
    expect(callbacks).toHaveLength(0);

    // 取消减弱动态后，隐藏 Tab 中的零尺寸卡片（0x0）也应被跳过
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 0, 0));
    fireEvent.pointerMove(card, { pointerType: "mouse", clientX: 50, clientY: 50 });
    callbacks.shift()!(16);
    expect(card.style.getPropertyValue("--spot-opacity")).toBe("");
  });
});
