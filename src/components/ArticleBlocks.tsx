import type { Element } from "hast";
import type { ReactNode } from "react";
import { CodeExpandGate } from "@/components/CodeExpandGate";

const COLLAPSE_THRESHOLD_LINES = 36;

/**
 * 在渲染阶段即把 HAST <pre> 的标量元数据抽离为纯原始值，
 * 避免生产 JSX 缓存通过 React props.node 间接钉住整棵 Shiki HAST 代码子树。
 */
export function readCodeBlockMeta(node: Element): {
  language: string;
  lineCount: number;
} {
  return {
    language: String(node.properties["data-language"] ?? "TEXT"),
    lineCount: Number(node.properties["data-lines"] ?? 1),
  };
}

export function ArticleCodeBlock({
  language,
  lineCount,
  children,
  action,
  sourceOffset,
}: {
  language: string;
  lineCount: number;
  children: ReactNode;
  action?: ReactNode;
  sourceOffset?: number;
}) {
  // 仅在前台阅读器（传入了复制 action）对超长代码块默认折叠，后台双栏预览保持全展开以对齐滚动锚点。
  const collapsible = Boolean(action) && lineCount > COLLAPSE_THRESHOLD_LINES;

  return (
    <div
      className="article-code"
      data-lang={language.toLowerCase()}
      data-collapsible={collapsible ? "true" : undefined}
      data-source-offset={sourceOffset}
    >
      <div className="article-code-toolbar">
        <span className="article-code-lang">
          <i className="article-code-lang-dot" aria-hidden="true" />
          {language}
        </span>
        <span>{lineCount} 行</span>
        {action}
      </div>
      <pre tabIndex={0} role="region" aria-label="可横向滚动的代码">
        {children}
      </pre>
      {collapsible && <CodeExpandGate totalLines={lineCount} />}
    </div>
  );
}

export function ArticleTable({
  children,
  sourceOffset,
}: {
  children: ReactNode;
  sourceOffset?: number;
}) {
  return (
    <div
      aria-label="可横向滚动的表格"
      className="article-table-scroll"
      role="region"
      tabIndex={0}
      data-source-offset={sourceOffset}
    >
      <table>{children}</table>
    </div>
  );
}
