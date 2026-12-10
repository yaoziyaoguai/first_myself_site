export type DomainVisualKind = "lineage" | "eval" | "harness";

/**
 * 按语义关键词或索引把工程方向/项目稳定映射到三大精密光学装置图谱：
 * - lineage: 数据工程 / 可靠性 / 管道 / 网站与媒体流水线
 * - eval: AI 评测 / Benchmark / 记忆与推理评估
 * - harness: Agent 系统 / Harness / 工具闭环 / CLI Runtime
 */
export function resolveDomainVisual(
  text: string,
  fallbackIndex = 0,
): DomainVisualKind {
  const normalized = text.toLowerCase();
  if (
    /harness|agent|runtime|tool|cli|执行|编排|智能体/.test(normalized) &&
    !/benchmark|评测|eval/.test(normalized)
  ) {
    return "harness";
  }
  if (/eval|benchmark|评测|oracle|记忆|评分|回归/.test(normalized)) {
    return "eval";
  }
  if (/data|lineage|doris|kafka|pipeline|数据|血缘|口径|video|site/.test(normalized)) {
    return "lineage";
  }
  const cycle: readonly DomainVisualKind[] = ["lineage", "eval", "harness"];
  return cycle[Math.abs(fallbackIndex) % cycle.length];
}
