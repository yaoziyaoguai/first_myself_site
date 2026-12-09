import { createHash } from "node:crypto";
import type { Element, Root } from "hast";
import { bundledLanguages, createHighlighter, type BundledLanguage } from "shiki";
import { decorateArticleStructure, type ArticleCover } from "./articleStructure";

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

function highlightCacheKey(language: string, source: string): string {
  const digest = createHash("sha256").update(source).digest("hex");
  return `${language}:${source.length}:${digest}`;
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

export function getHighlightCacheStats(): { entries: number; sourceChars: number } {
  return { entries: highlightAstCache.size, sourceChars: highlightCacheChars };
}

export async function prepareArticlePresentation(tree: Root, cover?: ArticleCover) {
  const fences = decorateArticleStructure(tree, cover).filter(
    (fence): fence is typeof fence & { language: BundledLanguage } =>
      Object.hasOwn(bundledLanguages, fence.language),
  );
  if (fences.length === 0) return;

  const uncached: Array<{
    code: Element;
    source: string;
    language: BundledLanguage;
    cacheKey: string | null;
  }> = [];

  for (const { code, source, language } of fences) {
    if (source.length <= MAX_SINGLE_FENCE_CHARS) {
      const key = highlightCacheKey(language, source);
      const cachedChildren = getCachedHighlight(key);
      if (cachedChildren) {
        code.children = cachedChildren;
        code.properties.className = ["shiki-code"];
        continue;
      }
      uncached.push({ code, source, language, cacheKey: key });
    } else {
      uncached.push({ code, source, language, cacheKey: null });
    }
  }

  if (uncached.length === 0) return;

  if (highlighter === undefined) {
    highlighter = createHighlighter({
      themes: Object.values(themes),
      langs: ["sql", "typescript", "tsx", "python", "bash", "json"],
    }).catch((error: unknown) => {
      highlighter = undefined;
      throw error;
    });
  }
  const engine = await highlighter;
  await engine.loadLanguage(...new Set(uncached.map(({ language }) => language)));
  for (const { code, source, language, cacheKey } of uncached) {
    const result = engine.codeToHast(source, { lang: language, themes, defaultColor: false });
    const pre = result.children[0] as Element;
    const highlightedChildren = (pre.children[0] as Element).children;
    if (cacheKey) setCachedHighlight(cacheKey, highlightedChildren, source.length);
    code.children = highlightedChildren;
    code.properties.className = ["shiki-code"];
  }
}
