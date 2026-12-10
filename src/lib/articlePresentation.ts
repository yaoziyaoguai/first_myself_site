import { createHash } from "node:crypto";
import type { Element, ElementContent, Root } from "hast";
import {
  bundledLanguages,
  createHighlighter,
  type BundledLanguage,
} from "shiki";
import {
  decorateArticleStructure,
  type ArticleImageMetadata,
  type CodeFenceDecoration,
} from "./articleStructure";

const themes = { light: "one-light", dark: "tokyo-night" } as const;
let highlighter: ReturnType<typeof createHighlighter> | undefined;

/**
 * 服务端有界 LRU 高亮 AST 缓存：
 * - 下游 HAST 渲染器对 code.children 严格只读，直接共享只读子节点数组，
 *   避免任何 structuredClone 深拷贝阻塞事件循环。
 * - 同时受条目上限（256 条）与源码总字符预算（512 KiB）双重约束，
 *   并在写入前先检查既有 key，杜绝并发 miss 误驱逐热缓存与单机容器堆膨胀。
 */
export const MAX_HIGHLIGHT_CACHE_ENTRIES = 256;
export const MAX_HIGHLIGHT_CACHE_SOURCE_CHARS = 512 * 1024;
const MAX_SINGLE_FENCE_CHARS = 32_768;

type CachedHighlightEntry = {
  children: Element["children"];
  sourceChars: number;
};

const highlightAstCache = new Map<string, CachedHighlightEntry>();
let highlightCacheChars = 0;

function serializeDirectiveKey(fence: CodeFenceDecoration): string {
  if (
    fence.highlightedLines.length === 0 &&
    fence.diffAddLines.length === 0 &&
    fence.diffRemoveLines.length === 0
  ) {
    return "";
  }
  return `|h:${fence.highlightedLines.join(",")}|+:${fence.diffAddLines.join(",")}|-:${fence.diffRemoveLines.join(",")}`;
}

function highlightCacheKey(fence: CodeFenceDecoration): string {
  const directiveSig = serializeDirectiveKey(fence);
  const digest = createHash("sha256")
    .update(fence.source)
    .update(directiveSig)
    .digest("hex");
  return `${fence.language}:${fence.source.length}:${digest}`;
}

function extractPlainText(node: ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type === "element") {
    return node.children.map(extractPlainText).join("");
  }
  return "";
}

function annotateHighlightedLines(
  children: Element["children"],
  fence: CodeFenceDecoration,
): void {
  const highlightSet = new Set(fence.highlightedLines);
  const addSet = new Set(fence.diffAddLines);
  const removeSet = new Set(fence.diffRemoveLines);
  const isDiffLang = fence.language === "diff";

  let lineIndex = 0;
  for (const child of children) {
    if (child.type !== "element") continue;
    const rawClass = child.properties.className ?? child.properties.class;
    const classes = Array.isArray(rawClass)
      ? rawClass.map(String)
      : typeof rawClass === "string"
        ? rawClass.split(/\s+/).filter(Boolean)
        : [];
    if (!classes.includes("line")) continue;

    if (highlightSet.has(lineIndex)) {
      classes.push("line--highlighted");
    }
    if (addSet.has(lineIndex)) {
      classes.push("line--diff-add");
    } else if (removeSet.has(lineIndex)) {
      classes.push("line--diff-remove");
    } else if (isDiffLang) {
      const text = extractPlainText(child);
      if (text.startsWith("+") && !text.startsWith("+++")) {
        classes.push("line--diff-add");
      } else if (text.startsWith("-") && !text.startsWith("---")) {
        classes.push("line--diff-remove");
      }
    }

    const restProps = { ...(child.properties as Record<string, unknown>) };
    delete restProps.class;
    child.properties = {
      ...(restProps as Element["properties"]),
      className: classes,
    };
    lineIndex += 1;
  }
}

function getCachedHighlight(key: string): Element["children"] | undefined {
  const hit = highlightAstCache.get(key);
  if (!hit) return undefined;
  highlightAstCache.delete(key);
  highlightAstCache.set(key, hit);
  return hit.children;
}

function setCachedHighlight(
  key: string,
  children: Element["children"],
  sourceChars: number,
): void {
  const existing = highlightAstCache.get(key);
  if (existing) {
    highlightCacheChars -= existing.sourceChars;
    highlightAstCache.delete(key);
  }
  while (
    highlightAstCache.size > 0 &&
    (highlightAstCache.size >= MAX_HIGHLIGHT_CACHE_ENTRIES ||
      highlightCacheChars + sourceChars > MAX_HIGHLIGHT_CACHE_SOURCE_CHARS)
  ) {
    const oldestKey = highlightAstCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = highlightAstCache.get(oldestKey)!;
    highlightCacheChars -= oldest.sourceChars;
    highlightAstCache.delete(oldestKey);
  }
  highlightAstCache.set(key, { children, sourceChars });
  highlightCacheChars += sourceChars;
}

export function resetHighlightCacheForTesting(): void {
  highlightAstCache.clear();
  highlightCacheChars = 0;
}

export function getHighlightCacheStats(): {
  entries: number;
  sourceChars: number;
} {
  return { entries: highlightAstCache.size, sourceChars: highlightCacheChars };
}

export async function prepareArticlePresentation(
  tree: Root,
  images?: readonly ArticleImageMetadata[],
) {
  const fences = decorateArticleStructure(tree, images).filter(
    (fence): fence is CodeFenceDecoration & { language: BundledLanguage } =>
      Object.hasOwn(bundledLanguages, fence.language),
  );
  if (fences.length === 0) return;

  const uncached: Array<{
    fence: CodeFenceDecoration & { language: BundledLanguage };
    cacheKey: string | null;
  }> = [];

  for (const fence of fences) {
    const lineCount = fence.source.replace(/\n$/, "").split("\n").length;
    const codeClasses = ["shiki-code"];
    if (lineCount >= 2) codeClasses.push("shiki-code--numbered");

    if (fence.source.length <= MAX_SINGLE_FENCE_CHARS) {
      const key = highlightCacheKey(fence);
      const cachedChildren = getCachedHighlight(key);
      if (cachedChildren) {
        fence.code.children = cachedChildren;
        fence.code.properties.className = codeClasses;
        continue;
      }
      uncached.push({ fence, cacheKey: key });
    } else {
      uncached.push({ fence, cacheKey: null });
    }
  }

  if (uncached.length === 0) return;

  if (highlighter === undefined) {
    highlighter = createHighlighter({
      themes: Object.values(themes),
      langs: ["sql", "typescript", "tsx", "python", "bash", "json", "diff"],
    }).catch((error: unknown) => {
      highlighter = undefined;
      throw error;
    });
  }
  const engine = await highlighter;
  await engine.loadLanguage(
    ...new Set(uncached.map(({ fence }) => fence.language)),
  );
  for (const { fence, cacheKey } of uncached) {
    const result = engine.codeToHast(fence.source, {
      lang: fence.language,
      themes,
      defaultColor: false,
    });
    const pre = result.children[0] as Element;
    const highlightedChildren = (pre.children[0] as Element).children;
    annotateHighlightedLines(highlightedChildren, fence);

    if (cacheKey) {
      setCachedHighlight(cacheKey, highlightedChildren, fence.source.length);
    }
    const lineCount = fence.source.replace(/\n$/, "").split("\n").length;
    fence.code.children = highlightedChildren;
    fence.code.properties.className =
      lineCount >= 2 ? ["shiki-code", "shiki-code--numbered"] : ["shiki-code"];
  }
}
