import type { Root as HtmlRoot } from "hast";
import type { Heading, Root } from "mdast";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { toString } from "mdast-util-to-string";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { createArticleHeadingSlugger } from "@/lib/articleHeadings";
import {
  INTERACTIVE_EMBED_PREFIX,
  remarkInteractiveHtml,
} from "@/lib/interactive-html/ast";

function normalizeTitle(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\p{P}\p{S}\s]+/gu, "");
}

export function remarkArticleHeadings(title?: string) {
  return (tree: Root) => {
    const idFor = createArticleHeadingSlugger();
    let first = true;
    function assign(node: Heading) {
      const text = toString(node, {
        includeHtml: false,
        includeImageAlt: false,
      });
      const id = idFor(text);
      node.data = { hProperties: { id, tabIndex: -1 } };
      if (node.depth === 1 && title) {
        if (first && normalizeTitle(text) === normalizeTitle(title)) {
          node.children = [];
          node.data = {
            hName: "span",
            hProperties: { id, ariaHidden: "true" },
          };
        } else {
          node.depth = 2;
        }
      }
      first = false;
    }

    // 正文的顶层标题与 Agent 引用使用同一套编号。
    for (const node of tree.children) {
      if (node.type === "heading") assign(node);
    }
    visit(tree, "heading", (node, _index, parent) => {
      if (parent !== tree) assign(node);
    });
  };
}

// 模块级预冻结双阶段编译器：彻底消除每次解析克隆 unified 插件链的初始化开销
const frozenMarkdownParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkInteractiveHtml)
  .freeze();

const frozenHastTransformer = unified()
  .use(remarkRehype, { allowDangerousHtml: true })
  .freeze();

export function parseMarkdown(markdown: string, title?: string): HtmlRoot {
  const mdast = frozenMarkdownParser.runSync(
    frozenMarkdownParser.parse(markdown),
  ) as Root;
  remarkArticleHeadings(title)(mdast);
  const tree = frozenHastTransformer.runSync(mdast) as HtmlRoot;

  visit(tree, (node, index, parent) => {
    // 保留 Markdown 原有的原始 HTML 文本和链接协议过滤。
    if (node.type === "raw" && parent && index !== undefined) {
      parent.children[index] = { type: "text", value: node.value };
    } else if (node.type === "element") {
      if (node.tagName === "a" && typeof node.properties.href === "string") {
        node.properties.href = defaultUrlTransform(node.properties.href);
      }
      if (node.tagName === "img" && typeof node.properties.src === "string") {
        node.properties.src = defaultUrlTransform(node.properties.src);
      }
    }
  });
  return tree;
}

export function renderMarkdown(
  tree: HtmlRoot,
  components: Components,
  embed: (props: Record<string, unknown>) => React.ReactNode,
  options?: { passNode?: boolean },
) {
  let embedMap: Record<string, typeof embed> | null = null;
  for (const node of tree.children) {
    if (
      node.type === "element" &&
      node.tagName.startsWith(INTERACTIVE_EMBED_PREFIX)
    ) {
      if (!embedMap) embedMap = {};
      embedMap[node.tagName] = embed;
    }
  }
  // 仅后台双栏预览需要 passNode 透传 node.position 锚点；前台渲染关闭 passNode，
  // 防止生产 JSX 缓存通过 ReactElement.props.node 间接钉住整棵 Shiki HAST 子树。
  return toJsxRuntime(tree, {
    Fragment,
    jsx,
    jsxs,
    passKeys: true,
    passNode: options?.passNode ?? false,
    components: embedMap ? { ...components, ...embedMap } : components,
  });
}
