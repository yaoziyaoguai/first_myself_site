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

  it("cross-dissolves optical channels on hover and supports click-to-pin persistence", () => {
    const { container } = render(<HeroOpticalStage directions={directions} />);
    const stage = container.querySelector<HTMLElement>(".hero-optical-stage")!;
    const items = screen.getAllByRole("listitem");

    expect(stage).toHaveAttribute("data-channel", "bench");
    expect(stage).toHaveTextContent("OPTICAL BENCH · 264° OKLCH");

    // Hovering 01 / Data Reliability switches channel to lineage
    fireEvent.pointerEnter(items[0]!);
    expect(stage).toHaveAttribute("data-channel", "lineage");
    expect(stage).toHaveTextContent("CH.01 // STRATA LINEAGE");
    expect(
      container.querySelector('.hero-optical-channel-plate[data-domain="lineage"]'),
    ).toHaveAttribute("data-active", "true");

    // Leaving stage without pinning restores bench
    fireEvent.pointerLeave(stage);
    expect(stage).toHaveAttribute("data-channel", "bench");

    // Clicking 02 / AI Evaluation pins eval channel across pointerLeave
    fireEvent.click(items[1]!);
    fireEvent.pointerLeave(stage);
    expect(stage).toHaveAttribute("data-channel", "eval");
    expect(items[1]).toHaveAttribute("data-pinned", "true");
    expect(stage).toHaveTextContent("CH.02 // DIFFRACTION MATRIX");

    // Clicking pinned item again unpins back to bench
    fireEvent.click(items[1]!);
    expect(stage).toHaveAttribute("data-channel", "bench");
  });

  it("streams live Vernier X/Y coordinates inside SpotlightSurfaces and restores spec on exit", () => {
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

    // Move pointer to (400, 100) inside stage -> nx = +0.5 (+6.3mm), ny = -0.5 -> Y+6.3mm
    fireEvent.pointerMove(stage, {
      pointerType: "mouse",
      clientX: 400,
      clientY: 100,
    });
    callbacks.shift()!(16);

    expect(readout.textContent).toBe("X+06.3 · Y+06.3");

    fireEvent.pointerLeave(container.firstElementChild!, {
      pointerType: "mouse",
    });
    callbacks.shift()!(32);
    expect(readout.textContent).toBe("VERNIER 0.01MM");
  });
});
