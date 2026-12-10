"use client";

import {
  canonicalFence,
  extractInteractiveMarkers,
  INTERACTIVE_HTML_ID_PATTERN,
  INTERACTIVE_HTML_LIMITS,
  type ExtractedMarker,
  type InteractiveHtmlMarker,
} from "@/lib/interactive-html/marker";
import {
  validateAndAdaptPublicHtmlBytes,
  type ProfileIssue,
} from "@/lib/interactive-html/profileCore";

/**
 * 后台“插入与管理互动内容”的共享逻辑。
 *
 * 1. 全链路统一按 LF 归一化 Markdown 源文本，确保 <textarea> 光标偏移、
 *    sourceLines 双栏映射与 AST Marker 区间共享同一套精确 UTF-16 坐标系，
 *    杜绝 CRLF 粘贴或存量文本导致插入劈裂正文或定位偏移。
 * 2. 上传前在浏览器本地执行 UTF-8 解码、去前导全部 BOM、CRLF 归一化、
 *    生成器隐藏 `#am-source` 自动剥离与全部 HTML/CSS 静态审查，零网络往返
 *    即时给出具体错误码与行号。
 * 3. 使用最终规范字节计算 Web Crypto SHA-256，与服务端 `adapt: false`
 *    独立复核保持逐字节一致。
 */

export type ReplaceFieldConflict = "caption" | "summary";

export type ReplaceBaselineMetadata = {
  caption: string;
  summary?: string;
};

export type ClientPreflightResult =
  | {
      ok: true;
      bytes: Uint8Array;
      byteLength: number;
      sha256: string;
      normalizations: string[];
      adaptations: string[];
    }
  | {
      ok: false;
      message: string;
      issues: ProfileIssue[];
    };

export type InsertResult =
  | {
      ok: true;
      markdown: string;
      id: string;
      sha256: string;
      byteLength: number;
      normalizations: string[];
      adaptations: string[];
      cursorAfter: number;
      resolvedCaption: string;
      resolvedSummary: string;
      conflicts: ReplaceFieldConflict[];
    }
  | {
      ok: false;
      message: string;
      issues?: ProfileIssue[];
    };

export type UploadInput = {
  blogId: string | number;
  file: File;
  caption: string;
  summary?: string;
  /** 可选：指定新块自定义 id，或原地更新模式下的目标已有 id。 */
  targetId?: string;
  /** 操作模式：insert 在光标处插入新块；replace 原地替换文中已有 targetId 的代码块。 */
  mode?: "insert" | "replace";
  /** 切换到「更新已有块」时面板读取的基线元数据，用于区分面板显式编辑与仅沿用旧块快照。 */
  baselineMetadata?: ReplaceBaselineMetadata;
  /** 文章当前正文，用于解析已有块、生成不冲突 id 或定位原地替换区间。 */
  currentMarkdown: string;
  /** 上传完成合并瞬间读取最新正文，防止网络等待期间作者在编辑器输入的内容被旧快照覆盖。 */
  getCurrentMarkdown?: () => string;
  /** 插入位置（基于 LF 归一化正文的 UTF-16 偏移），insert 模式下默认追加到末尾。 */
  offset?: number;
  /** 上传完成时若正文已发生编辑，用于读取最新光标位置。 */
  getCursorOffset?: () => number | undefined;
};

export function normalizeMarkdownLineEndings(markdown: string): string {
  return markdown.replace(/\r\n?/g, "\n");
}

export function resolveReplacedMarkerMetadata(input: {
  panelCaption: string;
  panelSummary: string;
  latestCaption: string;
  latestSummary: string;
  baseline?: ReplaceBaselineMetadata;
}): {
  caption: string;
  summary: string;
  conflicts: ReplaceFieldConflict[];
} {
  const baseCaption = (input.baseline?.caption ?? input.latestCaption).trim();
  const baseSummary = (input.baseline?.summary ?? input.latestSummary).trim();
  const panelCaption = input.panelCaption.trim();
  const panelSummary = input.panelSummary.trim();
  const latestCaption = input.latestCaption.trim();
  const latestSummary = input.latestSummary.trim();

  const conflicts: ReplaceFieldConflict[] = [];

  const panelCaptionChanged = panelCaption !== baseCaption;
  const markdownCaptionChanged = latestCaption !== baseCaption;
  let resolvedCaption: string;
  if (panelCaptionChanged && !markdownCaptionChanged) {
    resolvedCaption = panelCaption;
  } else if (!panelCaptionChanged && markdownCaptionChanged) {
    resolvedCaption = latestCaption;
  } else if (
    panelCaptionChanged &&
    markdownCaptionChanged &&
    panelCaption !== latestCaption
  ) {
    resolvedCaption = latestCaption;
    conflicts.push("caption");
  } else {
    resolvedCaption = latestCaption;
  }

  const panelSummaryChanged = panelSummary !== baseSummary;
  const markdownSummaryChanged = latestSummary !== baseSummary;
  let resolvedSummary: string;
  if (panelSummaryChanged && !markdownSummaryChanged) {
    resolvedSummary = panelSummary;
  } else if (!panelSummaryChanged && markdownSummaryChanged) {
    resolvedSummary = latestSummary;
  } else if (
    panelSummaryChanged &&
    markdownSummaryChanged &&
    panelSummary !== latestSummary
  ) {
    resolvedSummary = latestSummary;
    conflicts.push("summary");
  } else {
    resolvedSummary = latestSummary;
  }

  return {
    caption: resolvedCaption,
    summary: resolvedSummary,
    conflicts,
  };
}

export function nextInteractiveId(markdown: string): string {
  const { markers } = extractInteractiveMarkers(
    normalizeMarkdownLineEndings(markdown),
    { allowLocalPath: false },
  );
  const used = new Set(markers.map(({ marker }) => marker.id));
  for (let index = 1; index < 10_000; index += 1) {
    const candidate = `interactive-${index}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error("无法分配互动块 id");
}

export function inspectInteractiveMarkdown(markdown: string): {
  markers: ExtractedMarker[];
  errors: string[];
  normalizedSource: string;
} {
  const normalizedSource = normalizeMarkdownLineEndings(markdown);
  const { markers, errors } = extractInteractiveMarkers(normalizedSource, {
    allowLocalPath: false,
  });
  return { markers, errors, normalizedSource };
}

function insertAt(
  normalizedMarkdown: string,
  offset: number,
  block: string,
): { markdown: string; cursorAfter: number } {
  const position = Math.min(Math.max(offset, 0), normalizedMarkdown.length);
  const before = normalizedMarkdown.slice(0, position);
  const after = normalizedMarkdown.slice(position);
  const leading =
    before.length === 0 || before.endsWith("\n\n")
      ? ""
      : before.endsWith("\n")
        ? "\n"
        : "\n\n";
  const trailing =
    after.length === 0 || after.startsWith("\n\n")
      ? ""
      : after.startsWith("\n")
        ? "\n"
        : "\n\n";
  const next = `${before}${leading}${block}${trailing}${after}`;
  return {
    markdown: next,
    cursorAfter: before.length + leading.length + block.length,
  };
}

/**
 * 原地替换正文中指定 id 的顶层 interactive-html 代码块。
 * 仅当文中确有该唯一合法 marker 时才执行替换。
 */
export function replaceMarkerInMarkdown(
  markdown: string,
  targetId: string,
  nextMarker: InteractiveHtmlMarker,
):
  | { ok: true; markdown: string; cursorAfter: number }
  | { ok: false; message: string } {
  const source = normalizeMarkdownLineEndings(markdown);
  const { markers } = extractInteractiveMarkers(source, {
    allowLocalPath: false,
  });
  const target = markers.find(({ marker }) => marker.id === targetId);
  if (!target) {
    return {
      ok: false,
      message: `当前正文中未找到 id 为 "${targetId}" 的合法互动块`,
    };
  }
  const block = canonicalFence(nextMarker);
  const before = source.slice(0, target.start);
  const after = source.slice(target.end);
  return {
    ok: true,
    markdown: `${before}${block}${after}`,
    cursorAfter: before.length + block.length,
  };
}

/**
 * 仅修改已有互动块的可见标题/说明（保留既有 sha256，不重新上传文件）。
 * 若传入 `baseline`，则按字段级变更判断，避免覆盖作者在 Markdown 中刚修改的另一字段或同字段冲突内容。
 */
export function updateMarkerMetadataInMarkdown(
  markdown: string,
  targetId: string,
  input: {
    caption: string;
    summary?: string;
    baseline?: ReplaceBaselineMetadata;
  },
):
  | {
      ok: true;
      markdown: string;
      cursorAfter: number;
      resolvedCaption: string;
      resolvedSummary: string;
      conflicts: ReplaceFieldConflict[];
    }
  | { ok: false; message: string } {
  const caption = input.caption.trim();
  if (!caption) return { ok: false, message: "请填写互动内容标题（caption）" };
  if ([...caption].length > 200) {
    return { ok: false, message: "标题最多 200 个字符" };
  }
  const summary = input.summary?.trim() ?? "";
  if (summary && [...summary].length > 1_000) {
    return { ok: false, message: "补充说明最多 1000 个字符" };
  }
  const source = normalizeMarkdownLineEndings(markdown);
  const { markers } = extractInteractiveMarkers(source, {
    allowLocalPath: false,
  });
  const target = markers.find(({ marker }) => marker.id === targetId);
  if (!target || !target.marker.sha256) {
    return {
      ok: false,
      message: `当前正文中未找到 id 为 "${targetId}" 的已绑定互动块`,
    };
  }

  const merged = input.baseline
    ? resolveReplacedMarkerMetadata({
        panelCaption: caption,
        panelSummary: summary,
        latestCaption: target.marker.caption,
        latestSummary: target.marker.summary ?? "",
        baseline: input.baseline,
      })
    : {
        caption,
        summary,
        conflicts: [] as ReplaceFieldConflict[],
      };

  const replaced = replaceMarkerInMarkdown(source, targetId, {
    version: 1,
    id: targetId,
    sha256: target.marker.sha256,
    caption: merged.caption,
    ...(merged.summary ? { summary: merged.summary } : {}),
  });
  if (!replaced.ok) return replaced;
  return {
    ...replaced,
    resolvedCaption: merged.caption,
    resolvedSummary: merged.summary,
    conflicts: merged.conflicts,
  };
}

async function computeWebSha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("当前浏览器环境不支持 Web Crypto（需使用安全上下文或 localhost 访问后台）");
  }
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 浏览器端公开副本预检与有界自动适配。
 * 对文件读取 I/O 与 WebCrypto 环境边界做显式错误转换。
 */
export async function preflightInteractiveHtmlFile(
  file: File,
): Promise<ClientPreflightResult> {
  if (!file.name.toLowerCase().endsWith(".html")) {
    return {
      ok: false,
      message: "请选择 .html 文件",
      issues: [
        { code: "INTERACTIVE_FILE_EXTENSION", message: "请选择 .html 文件" },
      ],
    };
  }
  let rawBytes: Uint8Array;
  try {
    rawBytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return {
      ok: false,
      message: "无法读取所选文件（请确认选择的是普通 .html 文件而非目录）",
      issues: [
        {
          code: "INTERACTIVE_FILE_READ_ERROR",
          message: "无法读取所选文件",
        },
      ],
    };
  }

  const validated = validateAndAdaptPublicHtmlBytes(rawBytes, { adapt: true });
  if (!validated.ok) {
    const first = validated.issues[0]!;
    const lineSuffix = first.line !== undefined ? `（第 ${first.line} 行）` : "";
    return {
      ok: false,
      message: `${first.message}${lineSuffix}`,
      issues: validated.issues,
    };
  }

  let sha256: string;
  try {
    sha256 = await computeWebSha256(validated.value.bytes);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "计算文件 SHA-256 摘要失败";
    return {
      ok: false,
      message,
      issues: [{ code: "INTERACTIVE_CRYPTO_UNAVAILABLE", message }],
    };
  }

  return {
    ok: true,
    bytes: validated.value.bytes,
    byteLength: validated.value.byteLength,
    sha256,
    normalizations: validated.value.normalizations,
    adaptations: validated.value.adaptations,
  };
}

async function readError(response: Response): Promise<{
  message: string;
  issues?: ProfileIssue[];
}> {
  try {
    const body = (await response.json()) as {
      error?: unknown;
      issues?: unknown;
    };
    const issues = Array.isArray(body.issues)
      ? body.issues.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const record = item as Record<string, unknown>;
          if (
            typeof record.code !== "string" ||
            typeof record.message !== "string"
          ) {
            return [];
          }
          return [
            {
              code: record.code,
              message: record.message,
              ...(typeof record.line === "number" ? { line: record.line } : {}),
            },
          ];
        })
      : undefined;
    if (issues && issues.length > 0) {
      const first = issues[0]!;
      const lineSuffix = first.line !== undefined ? `（第 ${first.line} 行）` : "";
      return { message: `${first.message}${lineSuffix}`, issues };
    }
    if (typeof body.error === "string") return { message: body.error };
  } catch {
    // 非 JSON 响应走通用 HTTP 状态文案。
  }
  return { message: `上传失败（HTTP ${response.status}）` };
}

export async function uploadAndInsert(
  input: UploadInput,
): Promise<InsertResult> {
  const mode = input.mode ?? "insert";
  const caption = input.caption.trim();
  if (!caption) return { ok: false, message: "请填写互动内容说明（caption）" };
  if ([...caption].length > 200) {
    return { ok: false, message: "说明最多 200 个字符" };
  }
  const summary = input.summary?.trim() ?? "";
  if (summary && [...summary].length > 1_000) {
    return { ok: false, message: "补充说明最多 1000 个字符" };
  }

  const normalizedMarkdown = normalizeMarkdownLineEndings(
    input.currentMarkdown,
  );
  const { markers } = extractInteractiveMarkers(normalizedMarkdown, {
    allowLocalPath: false,
  });
  const usedIds = new Set(markers.map(({ marker }) => marker.id));

  const requestedCustomId = mode === "insert" ? input.targetId?.trim() : undefined;
  let resolvedId: string;
  let effectiveReplaceBaseline: ReplaceBaselineMetadata | undefined;
  if (mode === "replace") {
    const targetId = input.targetId?.trim() ?? "";
    const initialTarget = markers.find(({ marker }) => marker.id === targetId);
    if (!targetId || !initialTarget) {
      return { ok: false, message: "请选择当前正文中已有的互动块进行更新" };
    }
    resolvedId = targetId;
    effectiveReplaceBaseline = input.baselineMetadata ?? {
      caption: initialTarget.marker.caption,
      summary: initialTarget.marker.summary ?? "",
    };
  } else {
    if (markers.length >= INTERACTIVE_HTML_LIMITS.maxBlocksPerArticle) {
      return {
        ok: false,
        message: `每篇文章最多 ${INTERACTIVE_HTML_LIMITS.maxBlocksPerArticle} 个互动块，请改用「更新已有块」`,
      };
    }
    if (requestedCustomId) {
      if (!INTERACTIVE_HTML_ID_PATTERN.test(requestedCustomId)) {
        return {
          ok: false,
          message:
            "自定义 id 必须以小写字母开头，仅含小写字母、数字与短横线（最长 48 位）",
        };
      }
      if (usedIds.has(requestedCustomId)) {
        return {
          ok: false,
          message: `互动块 id "${requestedCustomId}" 已存在，请更换 id 或切换到「更新已有块」`,
        };
      }
      resolvedId = requestedCustomId;
    } else {
      resolvedId = nextInteractiveId(normalizedMarkdown);
    }
  }

  const initialOffset = Math.min(
    Math.max(input.offset ?? normalizedMarkdown.length, 0),
    normalizedMarkdown.length,
  );

  const preflight = await preflightInteractiveHtmlFile(input.file);
  if (!preflight.ok) {
    return {
      ok: false,
      message: preflight.message,
      issues: preflight.issues,
    };
  }

  const uploadBody = new ArrayBuffer(preflight.bytes.byteLength);
  new Uint8Array(uploadBody).set(preflight.bytes);

  let response: Response;
  try {
    response = await fetch(
      `/api/blog/${encodeURIComponent(String(input.blogId))}/interactive-html/${preflight.sha256}`,
      {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Interactive-Request": "1",
        },
        body: uploadBody,
      },
    );
  } catch {
    return { ok: false, message: "网络请求失败，请重试；正文未被修改。" };
  }

  if (!response.ok) {
    const failure = await readError(response);
    return { ok: false, message: failure.message, issues: failure.issues };
  }

  let stored: { sha256?: unknown; byteLength?: unknown };
  try {
    stored = (await response.json()) as {
      sha256?: unknown;
      byteLength?: unknown;
    };
  } catch {
    return { ok: false, message: "服务端返回了无效的 JSON 响应" };
  }
  if (
    stored.sha256 !== preflight.sha256 ||
    typeof stored.byteLength !== "number"
  ) {
    return { ok: false, message: "服务端返回的元数据与本地不一致，请重新上传" };
  }

  // 上传落库完成后重新读取编辑器最新正文，避免网络往返期间作者新增或修改的正文被旧快照覆盖。
  const latestMarkdown = normalizeMarkdownLineEndings(
    input.getCurrentMarkdown ? input.getCurrentMarkdown() : input.currentMarkdown,
  );

  if (mode === "replace") {
    const latestExtracted = extractInteractiveMarkers(latestMarkdown, {
      allowLocalPath: false,
    });
    const latestTarget = latestExtracted.markers.find(
      ({ marker: item }) => item.id === resolvedId,
    );
    if (!latestTarget) {
      return {
        ok: false,
        message: `当前正文中未找到 id 为 "${resolvedId}" 的合法互动块`,
      };
    }

    const mergedMeta = resolveReplacedMarkerMetadata({
      panelCaption: caption,
      panelSummary: summary,
      latestCaption: latestTarget.marker.caption,
      latestSummary: latestTarget.marker.summary ?? "",
      baseline: effectiveReplaceBaseline,
    });

    const marker: InteractiveHtmlMarker = {
      version: 1,
      id: resolvedId,
      sha256: preflight.sha256,
      caption: mergedMeta.caption,
      ...(mergedMeta.summary ? { summary: mergedMeta.summary } : {}),
    };
    const replaced = replaceMarkerInMarkdown(
      latestMarkdown,
      resolvedId,
      marker,
    );
    if (!replaced.ok) return { ok: false, message: replaced.message };
    return {
      ok: true,
      markdown: replaced.markdown,
      id: resolvedId,
      sha256: preflight.sha256,
      byteLength: stored.byteLength,
      normalizations: preflight.normalizations,
      adaptations: preflight.adaptations,
      cursorAfter: replaced.cursorAfter,
      resolvedCaption: mergedMeta.caption,
      resolvedSummary: mergedMeta.summary,
      conflicts: mergedMeta.conflicts,
    };
  }

  const latestMarkers = extractInteractiveMarkers(latestMarkdown, {
    allowLocalPath: false,
  }).markers;
  if (latestMarkers.length >= INTERACTIVE_HTML_LIMITS.maxBlocksPerArticle) {
    return {
      ok: false,
      message: `每篇文章最多 ${INTERACTIVE_HTML_LIMITS.maxBlocksPerArticle} 个互动块，请改用「更新已有块」`,
    };
  }
  const latestUsedIds = new Set(latestMarkers.map(({ marker: item }) => item.id));
  if (requestedCustomId && latestUsedIds.has(requestedCustomId)) {
    return {
      ok: false,
      message: `互动块 id "${requestedCustomId}" 已存在，请更换 id 或切换到「更新已有块」`,
    };
  }
  if (!requestedCustomId && latestUsedIds.has(resolvedId)) {
    resolvedId = nextInteractiveId(latestMarkdown);
  }

  const marker: InteractiveHtmlMarker = {
    version: 1,
    id: resolvedId,
    sha256: preflight.sha256,
    caption,
    ...(summary ? { summary } : {}),
  };

  let effectiveOffset: number;
  if (latestMarkdown === normalizedMarkdown) {
    effectiveOffset = initialOffset;
  } else {
    const before0 = normalizedMarkdown.slice(0, initialOffset);
    const after0 = normalizedMarkdown.slice(initialOffset);
    if (after0.length > 0 && latestMarkdown.endsWith(after0)) {
      effectiveOffset = latestMarkdown.length - after0.length;
    } else if (initialOffset < normalizedMarkdown.length && latestMarkdown.startsWith(before0)) {
      effectiveOffset = initialOffset;
    } else {
      effectiveOffset = input.getCursorOffset?.() ?? latestMarkdown.length;
    }
  }

  const block = canonicalFence(marker);
  // 统一在最新 LF 归一化正文上切片插入，同时消除 CRLF 偏移失配与异步上传正文覆盖。
  const inserted = insertAt(latestMarkdown, effectiveOffset, block);
  return {
    ok: true,
    markdown: inserted.markdown,
    id: resolvedId,
    sha256: preflight.sha256,
    byteLength: stored.byteLength,
    normalizations: preflight.normalizations,
    adaptations: preflight.adaptations,
    cursorAfter: inserted.cursorAfter,
    resolvedCaption: caption,
    resolvedSummary: summary,
    conflicts: [],
  };
}
