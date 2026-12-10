import type { Element, ElementContent, Root, Text } from "hast";
import { visit } from "unist-util-visit";

export type ArticleCover = { url: string; width?: number; height?: number };

export type CalloutKind = "note" | "tip" | "important" | "warning" | "caution";

export type CodeFenceDecoration = {
  code: Element;
  source: string;
  language: string;
  highlightedLines: number[];
  diffAddLines: number[];
  diffRemoveLines: number[];
};

const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: "NOTE · 工程注记",
  tip: "TIP · 实践经验",
  important: "IMPORTANT · 核心约束",
  warning: "WARNING · 边界警示",
  caution: "CAUTION · 风险提示",
};

const CODE_DIRECTIVE_RE =
  /\s*(?:\/\/|#|--|\/\*)\s*\[!code\s+(highlight|\+\+|--)\]\s*(?:\*\/)?\s*$/;

function extractCodeDirectives(rawSource: string): {
  cleanSource: string;
  highlightedLines: number[];
  diffAddLines: number[];
  diffRemoveLines: number[];
} {
  if (!rawSource.includes("[!code")) {
    return {
      cleanSource: rawSource,
      highlightedLines: [],
      diffAddLines: [],
      diffRemoveLines: [],
    };
  }

  const hasTrailingNewline = rawSource.endsWith("\n");
  const body = hasTrailingNewline ? rawSource.slice(0, -1) : rawSource;
  const lines = body.split("\n");
  const highlightedLines: number[] = [];
  const diffAddLines: number[] = [];
  const diffRemoveLines: number[] = [];

  const cleaned = lines.map((line, index) => {
    const match = line.match(CODE_DIRECTIVE_RE);
    if (!match) return line;
    const kind = match[1];
    if (kind === "highlight") highlightedLines.push(index);
    else if (kind === "++") diffAddLines.push(index);
    else if (kind === "--") diffRemoveLines.push(index);
    return line.slice(0, match.index ?? line.length);
  });

  return {
    cleanSource: cleaned.join("\n") + (hasTrailingNewline ? "\n" : ""),
    highlightedLines,
    diffAddLines,
    diffRemoveLines,
  };
}

function decorateCalloutBlockquote(blockquote: Element): void {
  const firstParagraphIndex = blockquote.children.findIndex(
    (child) => child.type === "element" && child.tagName === "p",
  );
  if (firstParagraphIndex === -1) return;

  const firstParagraph = blockquote.children[firstParagraphIndex] as Element;
  const firstChild = firstParagraph.children[0];
  if (!firstChild || firstChild.type !== "text") return;

  const match = firstChild.value.match(
    /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*([^\n]*))?(?:\n|$)/i,
  );
  if (!match) return;

  const kind = match[1].toLowerCase() as CalloutKind;
  const customTitle = match[2]?.trim();
  const remainder = firstChild.value.slice(match[0].length);

  if (remainder.length > 0) {
    firstParagraph.children[0] = { type: "text", value: remainder };
  } else {
    firstParagraph.children.shift();
    if (
      firstParagraph.children[0]?.type === "element" &&
      firstParagraph.children[0].tagName === "br"
    ) {
      firstParagraph.children.shift();
    }
  }

  // 若首段仅包含 [!NOTE] 标记而无后续文字，移除空段落避免多余顶距
  const hasVisibleContent = firstParagraph.children.some(
    (node) => node.type !== "text" || node.value.trim().length > 0,
  );
  if (!hasVisibleContent) {
    blockquote.children.splice(firstParagraphIndex, 1);
  }

  const headerNode: ElementContent = {
    type: "element",
    tagName: "div",
    properties: { className: ["monograph-callout__header"] },
    children: [
      {
        type: "element",
        tagName: "span",
        properties: {
          className: ["monograph-callout__glyph"],
          "aria-hidden": "true",
        },
        children: [],
      },
      {
        type: "element",
        tagName: "span",
        properties: { className: ["monograph-callout__title"] },
        children: [{ type: "text", value: customTitle || CALLOUT_LABELS[kind] }],
      },
    ],
  };

  const existingClasses = Array.isArray(blockquote.properties.className)
    ? (blockquote.properties.className as string[])
    : [];
  blockquote.properties = {
    ...blockquote.properties,
    className: [...existingClasses, "monograph-callout"],
    "data-callout": kind,
  };
  blockquote.children.unshift(headerNode);
}

export function decorateArticleStructure(
  tree: Root,
  cover?: ArticleCover,
): CodeFenceDecoration[] {
  let firstImage = true;
  const fences: CodeFenceDecoration[] = [];

  visit(tree, "element", (node) => {
    if (node.tagName === "blockquote") {
      decorateCalloutBlockquote(node);
      return;
    }

    if (node.tagName === "img") {
      node.properties.loading = firstImage ? "eager" : "lazy";
      node.properties.decoding = "async";
      if (cover && cover.url === node.properties.src) {
        node.properties.width = cover.width;
        node.properties.height = cover.height;
      }
      firstImage = false;
      return;
    }

    if (node.tagName !== "pre") return;
    const code = node.children[0] as Element;
    const textNode = code.children[0] as Text | undefined;
    const rawSource = textNode?.value ?? "";
    const {
      cleanSource,
      highlightedLines,
      diffAddLines,
      diffRemoveLines,
    } = extractCodeDirectives(rawSource);

    if (textNode && cleanSource !== rawSource) {
      textNode.value = cleanSource;
    }

    const languageClass = (code.properties.className as string[] | undefined)
      ?.find((name) => name.startsWith("language-"));
    const language = languageClass?.slice("language-".length) ?? "text";
    const lineCount = cleanSource.replace(/\n$/, "").split("\n").length;
    node.properties["data-language"] = language.toUpperCase();
    node.properties["data-lines"] = lineCount;

    fences.push({
      code,
      source: cleanSource,
      language: language.toLowerCase(),
      highlightedLines,
      diffAddLines,
      diffRemoveLines,
    });
  });

  // 空白节点保留在普通段落之间，图注只消费与图片紧邻的段落。
  const children = tree.children;
  for (let index = 0; index < children.length; index++) {
    const paragraph = children[index];
    if (
      paragraph.type !== "element" ||
      paragraph.tagName !== "p" ||
      paragraph.children.length !== 1
    ) {
      continue;
    }
    const image = paragraph.children[0];
    if (image.type !== "element" || image.tagName !== "img") continue;

    const captionIndex =
      children[index + 1]?.type === "text" ? index + 2 : index + 1;
    const next = children[captionIndex];
    const leading = next?.type === "element" ? next.children[0] : undefined;
    const captionText =
      leading?.type === "element" ? leading.children[0] : leading;
    const isCaption =
      next?.type === "element" &&
      next.tagName === "p" &&
      captionText?.type === "text" &&
      /^(?:图\s*\d+|Figure\s+\d+)[：:.\s]/i.test(captionText.value);
    const alt = String(image.properties.alt ?? "").trim();
    const content: Element["children"] = [
      { ...image, tagName: "article-image" },
    ];
    if (isCaption) {
      content.push({ ...next, tagName: "figcaption" });
      children.splice(index + 1, captionIndex - index);
    } else if (alt) {
      content.push({
        type: "element",
        tagName: "figcaption",
        properties: {},
        children: [{ type: "text", value: alt }],
      });
    }
    children[index] = {
      ...paragraph,
      tagName: "figure",
      properties: { className: ["article-figure"] },
      children: content,
    };
  }

  return fences;
}
