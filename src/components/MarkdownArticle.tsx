import type { Components } from "react-markdown";
import { createHash } from "node:crypto";
import type { Root as HtmlRoot } from "hast";
import { ArticleCodeBlock, ArticleTable } from "@/components/ArticleBlocks";
import { ArticleImage } from "@/components/ArticleImage";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { HeadingLink } from "@/components/HeadingLink";
import { InteractiveHtmlEmbed } from "@/components/InteractiveHtmlEmbed";
import { prepareArticlePresentation } from "@/lib/articlePresentation";
import type { ArticleCover } from "@/lib/articleStructure";
import { INTERACTIVE_EMBED_PREFIX, markerFromElementProps } from "@/lib/interactive-html/ast";
import { parseMarkdown, renderMarkdown } from "@/lib/renderMarkdown";

/**
 * 服务端文章整篇 HAST 渲染树有界 LRU 缓存：
 * - 下游 toJsxRuntime 与代码块/图片/表格组件全部严格只读，严禁执行全树 structuredClone
 *   （避免 25KB 代码长文产生 ~10ms 同步克隆开销）。
 * - 命中时仅对 0–4 个顶层 interactive-html-embed-* 节点做 O(1) 浅克隆注入当次请求的
 *   blogId 与 interactiveMode，既保证缓存基准树零变异，又杜绝公开视图与作者私有预览串扰。
 * - 同时受篇数上限（16 篇）与 Markdown 源码总体积预算（384 KiB，极端全代码长文最坏 V8 HAST 堆约 ~37 MiB，
 *   常规图文混合 < 15 MiB）双重约束，确保阿里云单机 ECS 容器内存安全。
 */
export const MAX_PRESENTATION_TREE_CACHE = 16;
export const MAX_PRESENTATION_TREE_MARKDOWN_CHARS = 384 * 1024;
const MAX_SINGLE_ARTICLE_MARKDOWN_CHARS = 96_000;

type CachedTreeEntry = {
  tree: HtmlRoot;
  markdownChars: number;
};

const presentationTreeCache = new Map<string, CachedTreeEntry>();
let presentationTreeChars = 0;

function buildTreeCacheKey(
  markdown: string,
  title?: string,
  cover?: ArticleCover,
): string {
  const digest = createHash("sha256")
    .update(title ?? "")
    .update("\0")
    .update(cover?.url ?? "")
    .update("\0")
    .update(`${cover?.width ?? ""}x${cover?.height ?? ""}`)
    .update("\0")
    .update(markdown)
    .digest("hex");
  return `${markdown.length}:${digest}`;
}

function getCachedTree(key: string): HtmlRoot | undefined {
  const hit = presentationTreeCache.get(key);
  if (!hit) return undefined;
  presentationTreeCache.delete(key);
  presentationTreeCache.set(key, hit);
  return hit.tree;
}

function setCachedTree(key: string, tree: HtmlRoot, markdownChars: number): void {
  const existing = presentationTreeCache.get(key);
  if (existing) {
    presentationTreeChars -= existing.markdownChars;
    presentationTreeCache.delete(key);
  }
  while (
    presentationTreeCache.size > 0 &&
    (presentationTreeCache.size >= MAX_PRESENTATION_TREE_CACHE ||
      presentationTreeChars + markdownChars > MAX_PRESENTATION_TREE_MARKDOWN_CHARS)
  ) {
    const oldestKey = presentationTreeCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = presentationTreeCache.get(oldestKey)!;
    presentationTreeChars -= oldest.markdownChars;
    presentationTreeCache.delete(oldestKey);
  }
  presentationTreeCache.set(key, { tree, markdownChars });
  presentationTreeChars += markdownChars;
}

/** 仅对含顶层互动块的 HAST 树做 O(children) 顶层浅派生，其余子树完全共享只读引用。 */
function bindInteractiveContext(
  baseTree: HtmlRoot,
  blogId: string | number | null | undefined,
  interactiveMode: "view" | "preview",
): HtmlRoot {
  let hasEmbed = false;
  for (const node of baseTree.children) {
    if (node.type === "element" && node.tagName.startsWith(INTERACTIVE_EMBED_PREFIX)) {
      hasEmbed = true;
      break;
    }
  }
  if (!hasEmbed) return baseTree;

  return {
    ...baseTree,
    children: baseTree.children.map((node) =>
      node.type === "element" && node.tagName.startsWith(INTERACTIVE_EMBED_PREFIX)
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

export function getArticlePresentationCacheStats(): {
  entries: number;
  markdownChars: number;
} {
  return {
    entries: presentationTreeCache.size,
    markdownChars: presentationTreeChars,
  };
}

const components = {
  h2: ({ node, id, ...props }) => {
    void node;
    return (
      <div className="article-heading">
        <h2 {...props} id={id} />
        <HeadingLink id={id!} />
      </div>
    );
  },
  pre: ({ children, node }) => (
    <ArticleCodeBlock node={node!} action={<CopyCodeButton />}>
      {children}
    </ArticleCodeBlock>
  ),
  table: ({ children }) => <ArticleTable>{children}</ArticleTable>,
  "article-image": ({ node, ...props }) => {
    void node;
    return <ArticleImage {...props} />;
  },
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
  cover,
  blogId,
  interactiveMode = "view",
}: {
  markdown: string;
  title?: string;
  cover?: ArticleCover;
  blogId?: string | number | null;
  interactiveMode?: "view" | "preview";
}) {
  const cacheable = markdown.length <= MAX_SINGLE_ARTICLE_MARKDOWN_CHARS;
  const cacheKey = cacheable ? buildTreeCacheKey(markdown, title, cover) : null;

  let baseTree = cacheKey ? getCachedTree(cacheKey) : undefined;
  if (!baseTree) {
    baseTree = parseMarkdown(markdown, title);
    await prepareArticlePresentation(baseTree, cover);
    if (cacheKey) setCachedTree(cacheKey, baseTree, markdown.length);
  }

  const renderTree = bindInteractiveContext(baseTree, blogId, interactiveMode);
  return renderMarkdown(renderTree, components, ArticleInteractiveHtmlEmbed);
}
