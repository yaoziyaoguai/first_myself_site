import { afterEach, describe, expect, it, vi } from "vitest";
import {
  articleTitleTransitionName,
  resolveDomainVisual,
  runSoftViewTransition,
  seriesTitleTransitionName,
} from "@/lib/viewTransitions";

describe("viewTransitions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps Chinese and URL-encoded slugs to identical valid CSS custom-idents", () => {
    const raw = "智能座舱-agent-治理";
    const encoded = encodeURIComponent(raw);

    const a = articleTitleTransitionName(raw);
    const b = articleTitleTransitionName(encoded);
    expect(a).toBe(b);
    expect(a).toMatch(/^vt-post-title-[0-9a-f]{8}$/);

    const seriesIdent = seriesTitleTransitionName(raw);
    expect(seriesIdent).toMatch(/^vt-series-title-[0-9a-f]{8}$/);
    expect(seriesIdent).not.toBe(a);
  });

  it("routes engineering topics deterministically across lineage, eval, and harness plates", () => {
    expect(resolveDomainVisual("Apache Doris 数据血缘与口径治理", 0)).toBe("lineage");
    expect(resolveDomainVisual("智能座舱记忆 Benchmark 评测矩阵", 0)).toBe("eval");
    expect(resolveDomainVisual("my-first-agent 本地 CLI Agent Harness", 0)).toBe("harness");

    expect(resolveDomainVisual("通用笔记", 0)).toBe("lineage");
    expect(resolveDomainVisual("通用笔记", 1)).toBe("eval");
    expect(resolveDomainVisual("通用笔记", 2)).toBe("harness");
  });

  it("wraps updates in document.startViewTransition only when motion is allowed", () => {
    const startSpy = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: startSpy,
    });
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );

    let count = 0;
    runSoftViewTransition(() => {
      count += 1;
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(count).toBe(1);

    // prefers-reduced-motion: reduce 下跳过 startViewTransition，直接同步更新
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    runSoftViewTransition(() => {
      count += 1;
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(count).toBe(2);

    delete (document as Partial<Document>).startViewTransition;
  });
});
