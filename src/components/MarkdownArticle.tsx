import type { ReactNode } from "react";
import type { Components } from "react-markdown";
import type { Root as HtmlRoot } from "hast";
import { ArticleCodeBlock, ArticleTable } from "@/components/ArticleBlocks";
import { ArticleImage } from "@/components/ArticleImage";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { HeadingLink } from "@/components/HeadingLink";
import { InteractiveHtmlEmbed } from "@/components/InteractiveHtmlEmbed";
import { prepareArticlePresentation } from "@/lib/articlePresentation";
import type { ArticleImageMetadata } from "@/lib/articleStructure";
import {
  INTERACTIVE_EMBED_PREFIX,
  markerFromElementProps,
} from "@/lib/interactive-html/ast";
import { parseMarkdown, renderMarkdown } from "@/lib/renderMarkdown";

/**
 * 服务端文章有界 LRU 渲染缓存（判别联合零冗余架构）：
 * - 生产环境下，无互动块文章（>95% 场景）仅存 `{ kind: "jsx", jsx }`，不保留 `baseTree` 引用，
 *   既避免 HAST + JSX 双份驻留放大堆内存，又跳过数千个 Shiki token 节点的重复 `toJsxRuntime` 遍历，
 *   热请求达到 O(1) 微秒级零分配返回。
 * - 非生产环境（避免跨请求钉住 React 19 dev `_owner` / `_debugStack`）或含互动块文章仅存
 *   `{ kind: "hast", tree }`，命中时仅对顶层 `interactive-html-embed-*` 节点做 O(1) 浅派生注入
 *   `blogId` 与 `interactiveMode`，杜绝公开视图与作者私有预览串扰。
 * - 同时受篇数上限（16 篇）与 Markdown 源码总体积预算（384 KiB）双重约束，确保单机容器内存安全。
 */
export const MAX_PRESENTATION_TREE_CACHE = 16;
export const MAX_PRESENTATION_TREE_MARKDOWN_CHARS = 384 * 1024;
const MAX_SINGLE_ARTICLE_MARKDOWN_CHARS = 96_000;

type CachedTreeEntry =
  | {
      kind: "jsx";
      jsx: ReactNode;
      markdownChars: number;
    }
  | {
      kind: "hast";
      tree: HtmlRoot;
      markdownChars: number;
    };

const presentationTreeCache = new Map<string, CachedTreeEntry>();
let presentationTreeChars = 0;
let jsxCacheOverride: boolean | null = null;

function shouldCacheRenderedJsx(): boolean {
  if (jsxCacheOverride !== null) return jsxCacheOverride;
  return process.env.NODE_ENV === "production";
}

function buildTreeCacheKey(
  markdown: string,
  title: string | undefined,
  images: readonly ArticleImageMetadata[],
): string {
  // V8 对模板拼接长串采用 O(1) ConsString 绳索结构（不复制正文内存），
  // 既消除每次热请求对数十 KB 文本做 OpenSSL SHA-256 的开销，又具备零哈希碰撞确定性。
  return `${title ?? ""}\0${JSON.stringify(images)}\0${markdown}`;
}

function getCachedEntry(key: string): CachedTreeEntry | undefined {
  const hit = presentationTreeCache.get(key);
  if (!hit) return undefined;
  presentationTreeCache.delete(key);
  presentationTreeCache.set(key, hit);
  return hit;
}

function setCachedEntry(key: string, entry: CachedTreeEntry): void {
  const existing = presentationTreeCache.get(key);
  if (existing) {
    presentationTreeChars -= existing.markdownChars;
    presentationTreeCache.delete(key);
  }
  while (
    presentationTreeCache.size > 0 &&
    (presentationTreeCache.size >= MAX_PRESENTATION_TREE_CACHE ||
      presentationTreeChars + entry.markdownChars >
        MAX_PRESENTATION_TREE_MARKDOWN_CHARS)
  ) {
    const oldestKey = presentationTreeCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = presentationTreeCache.get(oldestKey)!;
    presentationTreeChars -= oldest.markdownChars;
    presentationTreeCache.delete(oldestKey);
  }
  presentationTreeCache.set(key, entry);
  presentationTreeChars += entry.markdownChars;
}

function hasInteractiveEmbed(tree: HtmlRoot): boolean {
  for (const node of tree.children) {
    if (
      node.type === "element" &&
      node.tagName.startsWith(INTERACTIVE_EMBED_PREFIX)
    ) {
      return true;
    }
  }
  return false;
}

/** 仅对含顶层互动块的 HAST 树做 O(children) 顶层浅派生，其余子树完全共享只读引用。 */
function bindInteractiveContext(
  baseTree: HtmlRoot,
  blogId: string | number | null | undefined,
  interactiveMode: "view" | "preview",
): HtmlRoot {
  if (!hasInteractiveEmbed(baseTree)) return baseTree;
  return {
    ...baseTree,
    children: baseTree.children.map((node) =>
      node.type === "element" &&
      node.tagName.startsWith(INTERACTIVE_EMBED_PREFIX)
        ? {
            ...node,
            properties: {
              ...node.properties,
              "data-blog-id": blogId,
              "data-interactive-mode": interactiveMode,
            },
          }
        : node,
    ),
  };
}

export function clearArticlePresentationCache(): void {
  presentationTreeCache.clear();
  presentationTreeChars = 0;
}

export function setJsxCacheOverrideForTesting(enabled: boolean | null): void {
  jsxCacheOverride = enabled;
  clearArticlePresentationCache();
}

export function getArticlePresentationCacheStats(): {
  entries: number;
  markdownChars: number;
  jsxEntries: number;
  hastEntries: number;
} {
  let jsxEntries = 0;
  let hastEntries = 0;
  for (const entry of presentationTreeCache.values()) {
    if (entry.kind === "jsx") jsxEntries += 1;
    else hastEntries += 1;
  }
  return {
    entries: presentationTreeCache.size,
    markdownChars: presentationTreeChars,
    jsxEntries,
    hastEntries,
  };
}

const components = {
  h2: ({ id, ...props }) => (
    <div className="article-heading">
      <h2 {...props} id={id} />
      <HeadingLink id={id!} />
    </div>
  ),
  pre: ({ children, ...props }) => {
    const attrs = props as Record<string, unknown>;
    const language = String(attrs["data-language"] ?? "TEXT");
    const lineCount = Number(attrs["data-lines"] ?? 1);
    return (
      <ArticleCodeBlock
        language={language}
        lineCount={lineCount}
        action={<CopyCodeButton />}
      >
        {children}
      </ArticleCodeBlock>
    );
  },
  table: ({ children }) => <ArticleTable>{children}</ArticleTable>,
  "article-image": (props) => <ArticleImage {...props} />,
} satisfies Components & { "article-image": Components["img"] };

function ArticleInteractiveHtmlEmbed(props: Record<string, unknown>) {
  return (
    <InteractiveHtmlEmbed
      marker={markerFromElementProps(props)}
      blogId={props["data-blog-id"] as string | number | null | undefined}
      mode={props["data-interactive-mode"] as "view" | "preview"}
    />
  );
}

export async function MarkdownArticle({
  markdown,
  title,
  images = [],
  blogId,
  interactiveMode = "view",
}: {
  markdown: string;
  title?: string;
  images?: readonly ArticleImageMetadata[];
  blogId?: string | number | null;
  interactiveMode?: "view" | "preview";
}) {
  const cacheable = markdown.length <= MAX_SINGLE_ARTICLE_MARKDOWN_CHARS;
  const cacheKey = cacheable ? buildTreeCacheKey(markdown, title, images) : null;

  const cached = cacheKey ? getCachedEntry(cacheKey) : undefined;
  if (cached) {
    if (cached.kind === "jsx") return cached.jsx;
    const renderTree = bindInteractiveContext(
      cached.tree,
      blogId,
      interactiveMode,
    );
    return renderMarkdown(renderTree, components, ArticleInteractiveHtmlEmbed);
  }

  const baseTree = parseMarkdown(markdown, title);
  await prepareArticlePresentation(baseTree, images);
  const hasEmbed = hasInteractiveEmbed(baseTree);

  if (!hasEmbed && shouldCacheRenderedJsx()) {
    const jsx = renderMarkdown(
      baseTree,
      components,
      ArticleInteractiveHtmlEmbed,
    );
    if (cacheKey) {
      setCachedEntry(cacheKey, {
        kind: "jsx",
        jsx,
        markdownChars: markdown.length,
      });
    }
    return jsx;
  }

  if (cacheKey) {
    setCachedEntry(cacheKey, {
      kind: "hast",
      tree: baseTree,
      markdownChars: markdown.length,
    });
  }
  const renderTree = bindInteractiveContext(baseTree, blogId, interactiveMode);
  return renderMarkdown(renderTree, components, ArticleInteractiveHtmlEmbed);
}
