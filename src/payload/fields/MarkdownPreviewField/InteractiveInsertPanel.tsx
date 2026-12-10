"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canonicalFence } from "@/lib/interactive-html/marker";
import type { ProfileIssue } from "@/lib/interactive-html/profileCore";
import {
  inspectInteractiveMarkdown,
  preflightInteractiveHtmlFile,
  updateMarkerMetadataInMarkdown,
  uploadAndInsert,
  type ClientPreflightResult,
  type ReplaceFieldConflict,
} from "./interactive";

/**
 * “插入与管理互动内容”工作台面板。
 *
 * - 实时解析正文中的全部 `interactive-html` Marker；当文中全部 Marker 被删除时，
 *   通过派生 `effectiveMode` 自动回退到 `insert` 模式，绝不出现替换模式死锁。
 * - 选择或拖拽 `.html` 文件时使用单调递增 `preflightSeqRef` 消除异步预检竞态。
 * - 「更新已有块」模式下记录目标块的基线 `caption` / `summary`，仅覆写面板内实际改动的字段，
 *   同字段并发冲突时保留作者当前 Markdown 内容并明确提示。
 */

export type InteractiveInsertPanelProps = {
  blogId?: string | number | null;
  currentMarkdown: string;
  /** 可选：直接读取受控编辑器 DOM 的实时最新正文，用于异步上传返回时的无损合并。 */
  getCurrentMarkdown?: () => string;
  disabled?: boolean;
  /** 在提交时读取光标位置（渲染期不读取 ref）。 */
  getCursorOffset?: () => number | undefined;
  /** 定位编辑器光标到指定源码区间。 */
  onFocusRange?: (start: number, end: number) => void;
  onInserted: (markdown: string, info: { cursorAfter: number }) => void;
};

function formatKilobytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KiB`;
}

function formatConflictLabels(conflicts: readonly ReplaceFieldConflict[]): string {
  return conflicts
    .map((field) => (field === "caption" ? "标题（caption）" : "说明（summary）"))
    .join("与");
}

export function InteractiveInsertPanel({
  blogId,
  currentMarkdown,
  getCurrentMarkdown,
  disabled,
  getCursorOffset,
  onFocusRange,
  onInserted,
}: InteractiveInsertPanelProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"insert" | "replace">("insert");
  const [customId, setCustomId] = useState("");
  const [selectedExistingId, setSelectedExistingId] = useState("");
  const [caption, setCaption] = useState("");
  const [summary, setSummary] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preflight, setPreflight] = useState<ClientPreflightResult | null>(
    null,
  );
  const [preflighting, setPreflighting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
    issues?: ProfileIssue[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preflightSeqRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestMarkdownRef = useRef(currentMarkdown);
  const replaceBaselineRef = useRef<{
    id: string;
    caption: string;
    summary: string;
  } | null>(null);

  useLayoutEffect(() => {
    latestMarkdownRef.current = currentMarkdown;
  }, [currentMarkdown]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const inspection = useMemo(
    () => inspectInteractiveMarkdown(currentMarkdown),
    [currentMarkdown],
  );
  // 若作者在左侧编辑器删光了全部 Marker，自动回退为插入新块模式，杜绝状态机锁死。
  const effectiveMode =
    inspection.markers.length === 0 ? "insert" : mode;
  const activeReplaceTarget = useMemo(
    () =>
      inspection.markers.find(
        ({ marker }) => marker.id === selectedExistingId,
      ) ?? inspection.markers[0],
    [inspection.markers, selectedExistingId],
  );

  const resetFile = useCallback(() => {
    preflightSeqRef.current += 1;
    setFile(null);
    setPreflight(null);
    setPreflighting(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const resetAll = useCallback(() => {
    replaceBaselineRef.current = null;
    setMode("insert");
    setCustomId("");
    setCaption("");
    setSummary("");
    resetFile();
  }, [resetFile]);

  const handleSelectFile = useCallback(async (picked: File | null) => {
    const seq = preflightSeqRef.current + 1;
    preflightSeqRef.current = seq;
    setFile(picked);
    setPreflight(null);
    setMessage(null);
    if (!picked) {
      setPreflighting(false);
      return;
    }
    setPreflighting(true);
    const checked = await preflightInteractiveHtmlFile(picked);
    if (preflightSeqRef.current !== seq) return;
    setPreflight(checked);
    setPreflighting(false);
  }, []);

  const switchToReplace = useCallback(
    (targetId: string) => {
      const liveSource = getCurrentMarkdown
        ? getCurrentMarkdown()
        : latestMarkdownRef.current;
      const liveMarkers = inspectInteractiveMarkdown(liveSource).markers;
      const found =
        liveMarkers.find(({ marker }) => marker.id === targetId) ??
        inspection.markers.find(({ marker }) => marker.id === targetId);
      setMode("replace");
      setSelectedExistingId(targetId);
      if (found) {
        const nextCaption = found.marker.caption;
        const nextSummary = found.marker.summary ?? "";
        replaceBaselineRef.current = {
          id: found.marker.id,
          caption: nextCaption,
          summary: nextSummary,
        };
        setCaption(nextCaption);
        setSummary(nextSummary);
      }
      setMessage(null);
      setOpen(true);
    },
    [getCurrentMarkdown, inspection.markers],
  );

  const submitMetadataOnly = useCallback(() => {
    const target = activeReplaceTarget;
    if (!target) {
      setMessage({ kind: "error", text: "当前正文没有可更新的互动块。" });
      return;
    }
    const liveSource = getCurrentMarkdown
      ? getCurrentMarkdown()
      : latestMarkdownRef.current;
    const baseline =
      replaceBaselineRef.current?.id === target.marker.id
        ? {
            caption: replaceBaselineRef.current.caption,
            summary: replaceBaselineRef.current.summary,
          }
        : undefined;
    const updated = updateMarkerMetadataInMarkdown(
      liveSource,
      target.marker.id,
      { caption, summary, baseline },
    );
    if (!updated.ok) {
      setMessage({ kind: "error", text: updated.message });
      return;
    }
    replaceBaselineRef.current = {
      id: target.marker.id,
      caption: updated.resolvedCaption,
      summary: updated.resolvedSummary,
    };
    setCaption(updated.resolvedCaption);
    setSummary(updated.resolvedSummary);
    if (updated.conflicts.length > 0) {
      const conflictFields = formatConflictLabels(updated.conflicts);
      setMessage({
        kind: "warn",
        text: `检测到 ${conflictFields} 同时在面板与正文中被修改为不同内容，已保留当前正文中的 ${conflictFields}，避免覆盖手写修改。`,
      });
    } else {
      setMessage({
        kind: "ok",
        text: `已更新互动块 "${target.marker.id}" 的标题与说明，保存文章后生效。`,
      });
    }
    onInserted(updated.markdown, { cursorAfter: updated.cursorAfter });
  }, [
    activeReplaceTarget,
    caption,
    getCurrentMarkdown,
    onInserted,
    summary,
  ]);

  const submit = useCallback(async () => {
    if (effectiveMode === "replace" && !file) {
      submitMetadataOnly();
      return;
    }
    if (blogId === undefined || blogId === null) {
      setMessage({
        kind: "error",
        text: "请先保存草稿获得文章 ID，再插入互动内容。",
      });
      return;
    }
    if (!file) {
      setMessage({ kind: "error", text: "请选择已审查的公开副本（.html）。" });
      return;
    }
    const targetId =
      effectiveMode === "replace"
        ? activeReplaceTarget?.marker.id
        : customId;
    const baselineMetadata =
      effectiveMode === "replace" &&
      targetId &&
      replaceBaselineRef.current?.id === targetId
        ? {
            caption: replaceBaselineRef.current.caption,
            summary: replaceBaselineRef.current.summary,
          }
        : undefined;

    setBusy(true);
    setMessage(null);
    let result: Awaited<ReturnType<typeof uploadAndInsert>>;
    try {
      result = await uploadAndInsert({
        blogId,
        file,
        caption,
        summary,
        mode: effectiveMode,
        targetId,
        baselineMetadata,
        currentMarkdown: getCurrentMarkdown
          ? getCurrentMarkdown()
          : latestMarkdownRef.current,
        getCurrentMarkdown: () =>
          getCurrentMarkdown ? getCurrentMarkdown() : latestMarkdownRef.current,
        offset: getCursorOffset?.(),
        getCursorOffset,
      });
    } finally {
      setBusy(false);
    }

    if (!result.ok) {
      setMessage({
        kind: "error",
        text: result.message,
        issues: result.issues,
      });
      return;
    }

    const notes = [...result.normalizations, ...result.adaptations];
    const adaptedNote =
      notes.length > 0 ? `（自动完成：${notes.join("、")}）` : "";

    if (effectiveMode === "replace") {
      replaceBaselineRef.current = {
        id: result.id,
        caption: result.resolvedCaption,
        summary: result.resolvedSummary,
      };
      setCaption(result.resolvedCaption);
      setSummary(result.resolvedSummary);

      if (result.conflicts.length > 0) {
        const conflictFields = formatConflictLabels(result.conflicts);
        setMessage({
          kind: "warn",
          text: `已更新互动块 "${result.id}" → ${result.sha256.slice(0, 12)}…${adaptedNote}；检测到 ${conflictFields} 在上传期间同时在面板与正文中被修改为不同内容，已保留当前正文中的 ${conflictFields}，避免覆盖手写修改。`,
        });
      } else {
        setMessage({
          kind: "ok",
          text: `已更新互动块 "${result.id}" → ${result.sha256.slice(0, 12)}…${adaptedNote}，保存草稿后生效。`,
        });
      }
      resetFile();
    } else {
      setMessage({
        kind: "ok",
        text: `已插入互动内容（${result.id}）${adaptedNote}，保存草稿后生效。`,
      });
      resetAll();
    }
    onInserted(result.markdown, { cursorAfter: result.cursorAfter });
  }, [
    activeReplaceTarget,
    blogId,
    caption,
    customId,
    effectiveMode,
    file,
    getCurrentMarkdown,
    getCursorOffset,
    onInserted,
    resetAll,
    resetFile,
    submitMetadataOnly,
    summary,
  ]);

  const copyFence = useCallback(
    async (id: string) => {
      const found = inspection.markers.find(({ marker }) => marker.id === id);
      if (!found || !found.marker.sha256) return;
      try {
        await navigator.clipboard.writeText(canonicalFence(found.marker));
        setCopiedId(id);
        if (copyTimerRef.current !== null) {
          clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          setCopiedId((current) => (current === id ? null : current));
        }, 1_800);
      } catch {
        setMessage({ kind: "error", text: "浏览器未授予剪贴板写入权限。" });
      }
    },
    [inspection.markers],
  );

  return (
    <div className="mpf-interactive">
      <div className="mpf-interactive__bar">
        <button
          type="button"
          className="mpf-interactive__toggle"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "收起互动内容" : "插入互动内容"}
        </button>
        <span className="mpf-interactive__counter">
          文中互动块：{inspection.markers.length} / 4
        </span>
        {inspection.errors.length > 0 && (
          <span className="mpf-interactive__badge-error" role="status">
            发现 {inspection.errors.length} 处 Marker 语法错误
          </span>
        )}
      </div>

      {inspection.errors.length > 0 && (
        <ul
          className="mpf-interactive__diagnostics"
          aria-label="正文互动块语法诊断"
        >
          {inspection.errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      {open ? (
        <div className="mpf-interactive__panel">
          {inspection.markers.length > 0 && (
            <div className="mpf-interactive__existing">
              <div className="mpf-interactive__existing-head">
                <span>当前正文已引用的互动块</span>
                <div
                  className="mpf-interactive__mode-switch"
                  role="group"
                  aria-label="操作模式"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveMode === "insert"}
                    disabled={busy || disabled}
                    onClick={() => {
                      replaceBaselineRef.current = null;
                      setMode("insert");
                      setMessage(null);
                    }}
                  >
                    插入新块
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveMode === "replace"}
                    disabled={busy || disabled}
                    onClick={() => {
                      const first = inspection.markers[0];
                      if (first) switchToReplace(first.marker.id);
                    }}
                  >
                    更新已有块
                  </button>
                </div>
              </div>
              <ul className="mpf-interactive__marker-list">
                {inspection.markers.map(({ marker, start, end }) => (
                  <li key={marker.id} className="mpf-interactive__marker-item">
                    <div className="mpf-interactive__marker-meta">
                      <code>{marker.id}</code>
                      <span>{marker.caption}</span>
                      {marker.sha256 && (
                        <code className="mpf-interactive__sha">
                          {marker.sha256.slice(0, 10)}…
                        </code>
                      )}
                    </div>
                    <div className="mpf-interactive__marker-actions">
                      {onFocusRange && (
                        <button
                          type="button"
                          onClick={() => onFocusRange(start, end)}
                        >
                          定位源码
                        </button>
                      )}
                      {marker.sha256 && (
                        <button
                          type="button"
                          onClick={() => void copyFence(marker.id)}
                        >
                          {copiedId === marker.id ? "已复制" : "复制 Fence"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy || disabled}
                        onClick={() => switchToReplace(marker.id)}
                      >
                        替换/编辑
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mpf-interactive__hint">
            支持上传单文件离线 <code>.html</code>（本地会自动剥离{" "}
            <code>Answer me with HTML</code> 隐藏源文、BOM 与 CRLF，并预检全部静态安全规则）。原始生成文件保持不变；公开文章与 Agent ready 索引要求全部资源就绪。
          </p>

          {effectiveMode === "replace" ? (
            <label className="mpf-interactive__field">
              <span>选择要更新的互动块 ID</span>
              <select
                value={activeReplaceTarget?.marker.id ?? ""}
                disabled={busy || disabled}
                onChange={(event) => switchToReplace(event.target.value)}
              >
                {inspection.markers.map(({ marker }) => (
                  <option key={marker.id} value={marker.id}>
                    {marker.id} — {marker.caption}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="mpf-interactive__field">
              <span>互动块 ID（可选，留空自动编号如 interactive-1）</span>
              <input
                type="text"
                value={customId}
                maxLength={48}
                placeholder="例如：delivery-timeline"
                disabled={busy || disabled}
                onChange={(event) => setCustomId(event.target.value)}
              />
            </label>
          )}

          <div
            className={`mpf-interactive__dropzone${dragging ? " mpf-interactive__dropzone--active" : ""}`}
            onDragOver={(event) => {
              if (busy || disabled) return;
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (busy || disabled) return;
              const dropped = event.dataTransfer.files?.[0] ?? null;
              void handleSelectFile(dropped);
            }}
          >
            <label className="mpf-interactive__field">
              <span>
                {effectiveMode === "replace"
                  ? "新版本公开副本（.html，留空可仅保存下方标题与说明）"
                  : "公开副本（.html，支持拖拽文件到此区域）"}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".html,text/html"
                disabled={busy || disabled}
                onChange={(event) =>
                  void handleSelectFile(event.target.files?.[0] ?? null)
                }
              />
            </label>
          </div>

          {preflighting ? (
            <p className="mpf-interactive__hint" role="status">
              正在执行本地静态安全审查…
            </p>
          ) : preflight ? (
            preflight.ok ? (
              <div
                className="mpf-interactive__preflight mpf-interactive__preflight--ok"
                role="status"
              >
                <p>
                  本地预检通过 · 规范体积{" "}
                  <strong>{formatKilobytes(preflight.byteLength)}</strong> ·
                  SHA-256 <code>{preflight.sha256.slice(0, 16)}…</code>
                </p>
                {preflight.normalizations.length + preflight.adaptations.length >
                  0 && (
                  <p>
                    自动规范化：
                    {[
                      ...preflight.normalizations,
                      ...preflight.adaptations,
                    ].join("；")}
                  </p>
                )}
              </div>
            ) : (
              <div
                className="mpf-interactive__preflight mpf-interactive__preflight--error"
                role="alert"
              >
                <p>本地静态审查未通过（共 {preflight.issues.length} 项）：</p>
                <ul>
                  {preflight.issues.slice(0, 8).map((item, idx) => (
                    <li key={`${item.code}-${idx}`}>
                      <code>{item.code}</code>：{item.message}
                      {item.line !== undefined ? `（第 ${item.line} 行）` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : null}

          <label className="mpf-interactive__field">
            <span>标题（读者可见，必填）</span>
            <input
              type="text"
              value={caption}
              maxLength={200}
              disabled={busy || disabled}
              onChange={(event) => setCaption(event.target.value)}
            />
          </label>
          <label className="mpf-interactive__field">
            <span>说明（读者与 Agent 可见，可选）</span>
            <textarea
              value={summary}
              maxLength={1000}
              rows={2}
              disabled={busy || disabled}
              onChange={(event) => setSummary(event.target.value)}
            />
          </label>
          <div className="mpf-interactive__actions">
            <button
              type="button"
              disabled={
                busy ||
                preflighting ||
                disabled ||
                (preflight !== null && !preflight.ok)
              }
              onClick={() => void submit()}
            >
              {busy
                ? "上传中…"
                : effectiveMode === "replace"
                  ? file
                    ? "上传新版本并替换"
                    : "更新标题与说明"
                  : "上传并插入"}
            </button>
          </div>
          {message ? (
            <div
              className={`mpf-interactive__message mpf-interactive__message--${message.kind}`}
              role={message.kind === "ok" ? "status" : "alert"}
            >
              <p>{message.text}</p>
              {message.issues && message.issues.length > 1 && (
                <ul>
                  {message.issues.slice(0, 8).map((item, idx) => (
                    <li key={`${item.code}-${idx}`}>
                      <code>{item.code}</code>：{item.message}
                      {item.line !== undefined ? `（第 ${item.line} 行）` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default InteractiveInsertPanel;
