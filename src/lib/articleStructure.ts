import type { Element, ElementContent, Root, Text } from "hast";
import { visit } from "unist-util-visit";
import { SITE_URL } from "@/content/siteDefaults";

export type ArticleImageMetadata = { url: string; width?: number; height?: number };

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

const SENTENCE_PUNCTUATION_RE = /[。！？；，、.!?;,:]$/;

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

function hasNonWhitespaceNodes(nodes: readonly ElementContent[]): boolean {
  return nodes.some((node) => {
    if (node.type === "text") return node.value.trim().length > 0;
    return node.type === "element";
  });
}

function decorateCalloutBlockquote(blockquote: Element): void {
  const firstParagraphIndex = blockquote.children.findIndex(
    (child) => child.type === "element" && child.tagName === "p",
  );
  if (firstParagraphIndex === -1) return;

  const firstParagraph = blockquote.children[firstParagraphIndex] as Element;
  const firstChild = firstParagraph.children[0];
  if (!firstChild || firstChild.type !== "text") return;

  const markerMatch = firstChild.value.match(
    /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i,
  );
  if (!markerMatch) return;

  const kind = markerMatch[1].toLowerCase() as CalloutKind;
  const afterMarker = firstChild.value.slice(markerMatch[0].length);
  const newlineIndex = afterMarker.indexOf("\n");

  const hasSubsequentBlocks = blockquote.children
    .slice(firstParagraphIndex + 1)
    .some(
      (node) =>
        (node.type === "element") ||
        (node.type === "text" && node.value.trim().length > 0),
    );

  // 判断首行是否为纯文本短标题（且其后确有独立正文）：
  // 1) 若首行在遇到 \n 之前就出现了 <code>/<strong>/<a> 等行内元素（newlineIndex === -1 且 children.length > 1），
  //    说明首行本身就是含格式的完整正文句，绝不能从中间劈成标题；
  // 2) 若整块 Callout 只有单行文字（无后续换行也无后续段落/列表块），首行即正文，不能吞入标题导致正文为空；
  // 3) 若首行以句号/逗号等正文标点结尾或超过 40 字，同样视作正文首句。
  let customTitle = "";

  if (newlineIndex !== -1) {
    const line1Plain = afterMarker.slice(0, newlineIndex).trim();
    const restInFirstText = afterMarker.slice(newlineIndex + 1);
    const hasBodyAfterLine1 =
      restInFirstText.trim().length > 0 ||
      hasNonWhitespaceNodes(firstParagraph.children.slice(1)) ||
      hasSubsequentBlocks;

    const looksLikeTitle =
      line1Plain.length > 0 &&
      line1Plain.length <= 40 &&
      !SENTENCE_PUNCTUATION_RE.test(line1Plain) &&
      hasBodyAfterLine1;

    if (line1Plain.length === 0 || looksLikeTitle) {
      customTitle = line1Plain;
      if (restInFirstText.length > 0) {
        firstParagraph.children[0] = { type: "text", value: restInFirstText };
      } else {
        firstParagraph.children.shift();
      }
    } else {
      // 首行是长正文句，仅剥离 [!TYPE] 前缀，完整保留整句与换行后内容
      firstParagraph.children[0] = { type: "text", value: afterMarker };
    }
  } else if (
    firstParagraph.children.length === 1 &&
    afterMarker.trim().length === 0
  ) {
    // 形如 `> [!NOTE]\n>\n> 第二段正文`：首段仅含标记
    firstParagraph.children.shift();
  } else if (
    firstParagraph.children[1]?.type === "element" &&
    firstParagraph.children[1].tagName === "br"
  ) {
    // 硬换行 `<br>` 场景
    const line1Plain = afterMarker.trim();
    const hasBodyAfterBr =
      hasNonWhitespaceNodes(firstParagraph.children.slice(2)) ||
      hasSubsequentBlocks;
    const looksLikeTitle =
      line1Plain.length > 0 &&
      line1Plain.length <= 40 &&
      !SENTENCE_PUNCTUATION_RE.test(line1Plain) &&
      hasBodyAfterBr;
    if (line1Plain.length === 0 || looksLikeTitle) {
      customTitle = line1Plain;
      firstParagraph.children.splice(0, 2);
    } else {
      firstParagraph.children[0] = { type: "text", value: afterMarker };
    }
  } else if (
    firstParagraph.children.length === 1 &&
    hasSubsequentBlocks &&
    afterMarker.trim().length <= 40 &&
    !SENTENCE_PUNCTUATION_RE.test(afterMarker.trim())
  ) {
    // 形如 `> [!IMPORTANT] 核心口径约束\n>\n> 正文第二段`
    customTitle = afterMarker.trim();
    firstParagraph.children.shift();
  } else {
    // 单行批注（`> [!NOTE] 背景说明`）或首行含 `<code>`/`<strong>` 的批注：仅剥离 `[!TYPE] ` 前缀，完整保留正文！
    if (afterMarker.length > 0) {
      firstParagraph.children[0] = { type: "text", value: afterMarker };
    } else {
      firstParagraph.children.shift();
    }
  }

  if (!hasNonWhitespaceNodes(firstParagraph.children)) {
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
  images: readonly ArticleImageMetadata[] = [],
): CodeFenceDecoration[] {
  const origin = new URL(process.env.NEXT_PUBLIC_SERVER_URL ?? SITE_URL).origin;
  const imageKey = (src: string) => src.startsWith(origin + "/") ? src.slice(origin.length) : src;
  const mediaByUrl = new Map(images.map((image) => [imageKey(image.url), image]));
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
      const src = node.properties.src;
      const image = typeof src === "string" ? mediaByUrl.get(imageKey(src)) : undefined;
      if (image?.width && image.height) {
        node.properties.width = image.width;
        node.properties.height = image.height;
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
