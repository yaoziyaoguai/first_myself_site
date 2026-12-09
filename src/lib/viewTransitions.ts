export type DomainVisualKind = "lineage" | "eval" | "harness";

/**
 * 将任意中文或 URL slug 稳定映射为合法 CSS <custom-ident>（用于 view-transition-name）。
 * 采用 FNV-1a 32-bit 哈希，保证同一篇文章在列表页与详情页生成完全一致的共享过渡名，
 * 且绝不产生非法字符或前导数字。
 */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function articleTitleTransitionName(slug: string): string {
  const normalized = safeDecodeSlug(slug);
  return `vt-post-title-${fnv1aHex(normalized)}`;
}

export function seriesTitleTransitionName(slug: string): string {
  const normalized = safeDecodeSlug(slug);
  return `vt-series-title-${fnv1aHex(normalized)}`;
}

function safeDecodeSlug(slug: string): string {
  try {
    return decodeURIComponent(slug).trim();
  } catch {
    return slug.trim();
  }
}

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

/**
 * 在支持 View Transitions API 且用户未开启减弱动态效果时，为页内筛选/Tab 切换提供平滑重排。
 */
function ignoreSkippedViewTransition(error: unknown) {
  if (
    error instanceof DOMException &&
    (error.name === "AbortError" || error.name === "InvalidStateError")
  ) {
    return;
  }
  throw error;
}

export function runSoftViewTransition(update: () => void): void {
  if (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    const transition = document.startViewTransition(update);
    if (transition && typeof transition.ready?.catch === "function") {
      void transition.ready.catch(ignoreSkippedViewTransition);
    }
    if (transition && typeof transition.finished?.catch === "function") {
      void transition.finished.catch(ignoreSkippedViewTransition);
    }
    return;
  }
  update();
}
