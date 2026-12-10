import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeroOpticalStage } from "@/components/HeroOpticalStage";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";

const directions = [
  { label: "数据工程", detail: "口径与血缘" },
  { label: "AI 评测", detail: "基准与回归" },
  { label: "Agent 系统", detail: "状态与护栏" },
] as const;

describe("HeroOpticalStage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes accessible aria-pressed buttons, cross-dissolves on mouse hover, and unpins cleanly on touch without deadlock ([P1-2])", () => {
    const { container } = render(<HeroOpticalStage directions={directions} />);
    const stage = container.querySelector<HTMLElement>(".hero-optical-stage")!;
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "false");

    expect(stage).toHaveAttribute("data-channel", "bench");
    expect(stage).toHaveTextContent("OPTICAL BENCH · 264° OKLCH");

    // Desktop mouse hover switches channel to lineage
    fireEvent.pointerEnter(buttons[0]!, { pointerType: "mouse" });
    expect(stage).toHaveAttribute("data-channel", "lineage");
    expect(stage).toHaveTextContent("CH.01 // STRATA LINEAGE");
    expect(
      container.querySelector('.hero-optical-channel-plate[data-domain="lineage"]'),
    ).toHaveAttribute("data-active", "true");

    // Leaving stage with mouse restores bench
    fireEvent.pointerLeave(stage, { pointerType: "mouse" });
    expect(stage).toHaveAttribute("data-channel", "bench");

    // Touch tap sequence: pointerEnter(touch) + click pins eval, second tap unpins back to bench (no touch hover deadlock!)
    fireEvent.pointerEnter(buttons[1]!, { pointerType: "touch" });
    fireEvent.click(buttons[1]!);
    expect(stage).toHaveAttribute("data-channel", "eval");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveAttribute("data-pinned", "true");

    fireEvent.pointerEnter(buttons[1]!, { pointerType: "touch" });
    fireEvent.click(buttons[1]!);
    expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
    expect(stage).toHaveAttribute("data-channel", "bench");
  });

  it("streams live Vernier X/Y coordinates owned by HeroOpticalStage and restores spec on exit ([P2-1])", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const { container } = render(
      <SpotlightSurfaces className="home-shell">
        <HeroOpticalStage directions={directions} />
      </SpotlightSurfaces>,
    );

    const stage = container.querySelector<HTMLElement>(".hero-optical-stage")!;
    const readout = container.querySelector<HTMLElement>("[data-vernier-readout]")!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
      new DOMRect(100, 50, 400, 200),
    );

    fireEvent.pointerMove(stage, {
      pointerType: "mouse",
      clientX: 400,
      clientY: 100,
    });
    while (callbacks.length > 0) callbacks.shift()!(16);

    expect(readout.textContent).toBe("X+06.3 · Y+06.3");

    fireEvent.pointerLeave(stage, {
      pointerType: "mouse",
    });
    while (callbacks.length > 0) callbacks.shift()!(32);
    expect(readout.textContent).toBe("VERNIER 0.01MM");
  });

  it("does not overwrite bench readout with a stale hovered channel spec after mouse exit, and mounts channel plates lazily", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const { container } = render(<HeroOpticalStage directions={directions} />);
    const stage = container.querySelector<HTMLElement>(".hero-optical-stage")!;
    const readout = container.querySelector<HTMLElement>("[data-vernier-readout]")!;
    const buttons = screen.getAllByRole("button");

    // 初始首屏不提前挂载 3 张隐藏通道底板，避免与主图竞争带宽
    expect(container.querySelectorAll(".hero-optical-channel-plate")).toHaveLength(0);

    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
      new DOMRect(100, 50, 400, 200),
    );

    fireEvent.pointerMove(stage, { pointerType: "mouse", clientX: 250, clientY: 120 });
    fireEvent.pointerEnter(buttons[0]!, { pointerType: "mouse" });
    expect(container.querySelectorAll(".hero-optical-channel-plate")).toHaveLength(1);
    while (callbacks.length > 0) callbacks.shift()!(16);
    expect(readout.textContent).toMatch(/^X[+-]/);

    // 悬停通道后移出舞台：即使滞留 rAF 冲刷，读数也必须保持光学台默认规格而不是旧通道 λ 478NM
    fireEvent.pointerLeave(stage, { pointerType: "mouse" });
    while (callbacks.length > 0) callbacks.shift()!(32);
    expect(stage).toHaveAttribute("data-channel", "bench");
    expect(readout.textContent).toBe("VERNIER 0.01MM");
  });
});
