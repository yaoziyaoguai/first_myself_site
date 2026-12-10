import { describe, expect, it } from "vitest";
import { resolveDomainVisual } from "@/lib/viewTransitions";

describe("viewTransitions domain routing", () => {
  it("routes engineering topics deterministically across lineage, eval, and harness plates", () => {
    expect(resolveDomainVisual("Apache Doris 数据血缘与口径治理", 0)).toBe("lineage");
    expect(resolveDomainVisual("智能座舱记忆 Benchmark 评测矩阵", 0)).toBe("eval");
    expect(resolveDomainVisual("my-first-agent 本地 CLI Agent Harness", 0)).toBe("harness");

    expect(resolveDomainVisual("通用笔记", 0)).toBe("lineage");
    expect(resolveDomainVisual("通用笔记", 1)).toBe("eval");
    expect(resolveDomainVisual("通用笔记", 2)).toBe("harness");
  });
});
