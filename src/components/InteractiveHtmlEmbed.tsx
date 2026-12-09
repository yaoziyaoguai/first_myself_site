"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Maximize2, Minimize2, RotateCcw, Square } from "lucide-react";
import type { InteractiveHtmlMarker } from "@/lib/interactive-html/marker";

/**
 * 前台/后台共用的受控互动块。
 *
 * 初始 SSR 只有说明和按钮：没有 iframe、没有 HTML 字节、没有预取。
 * 点击后才 HEAD 取状态、再 GET 加载。原位放大复用同一个 wrapper 与
 * iframe（只改尺寸），不重新创建实例、不搬到弹窗。
 *
 * 零权限双向增强契约（不授予 allow-same-origin）：
 * 1. 宿主在 iframe 加载及根主题（html.dark / data-theme="dark"）切换时，向
 *    iframe.contentWindow 单向广播 `{ type: "host-theme", theme: "light" | "dark" }`。
 *    注：在系统浅色 + 站点手动 .dark 下，由于无 allow-same-origin 的 iframe 无法预读
 *    父页状态，首次绘制到接收 host-theme 之间存在一帧标准过渡，外框衬垫使用主题背景减缓对比。
 * 2. 内嵌图解通过 `window.parent.postMessage({ type: "interactive-resize", height }, "*")`
 *    上报自身实际内容盒高（如 `document.body.getBoundingClientRect().height`）；
 *    宿主严格校验 `event.source === iframeRef.current?.contentWindow`、将高度钳制在
 *    `[260, 1400]` 整数像素内、用 `requestAnimationFrame` 合并同帧上报，并配备 1 秒窗口
 *    高频跳变冷却熔断（超阈值冷却 2 秒后自动放行，既阻断 `100vh` 震荡又兼容流式纵横比拖拽）。
 */

type LoadState = "idle" | "loading" | "ready" | "error" | "stopped";
export type HostThemeMode = "light" | "dark";

export type InteractiveHtmlEmbedProps = {
  marker: InteractiveHtmlMarker;
  blogId?: string | number | null;
  mode?: "view" | "preview";
  sourceOffset?: number;
  onLayoutChange?: () => void;
};

const RETRY_LIMIT = 2;
const MIN_REPORTED_HEIGHT = 260;
const MAX_REPORTED_HEIGHT = 1_400;
export const RESIZE_BURST_WINDOW_MS = 1_000;
export const RESIZE_BURST_MAX_CHANGES = 16;
export const RESIZE_COOLDOWN_MS = 2_000;

function readCurrentHostTheme(): HostThemeMode {
  if (typeof document === "undefined") return "light";
  const root = document.documentElement;
  if (root.classList.contains("dark") || root.dataset.theme === "dark") {
    return "dark";
  }
  return "light";
}

export function clampReportedIframeHeight(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(
    Math.min(MAX_REPORTED_HEIGHT, Math.max(MIN_REPORTED_HEIGHT, value)),
  );
}

export function InteractiveHtmlEmbed({
  marker,
  blogId,
  mode = "view",
  sourceOffset,
  onLayoutChange,
}: InteractiveHtmlEmbedProps) {
  const [state, setState] = useState<LoadState>("idle");
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [loadedEndpoint, setLoadedEndpoint] = useState<string | null>(null);
  const [reportedHeight, setReportedHeight] = useState<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const resizeScheduledRef = useRef(false);
  const resizeFrameRef = useRef(0);
  const pendingHeightRef = useRef<number | null>(null);
  const committedHeightRef = useRef<number | null>(null);
  const resizeGuardRef = useRef({
    windowStart: 0,
    changes: 0,
    lockedUntil: 0,
  });
  const regionId = useId();
  const title = `${marker.caption}${marker.summary ? `：${marker.summary}` : ""}`;

  const endpoint =
    blogId !== undefined && blogId !== null && marker.sha256
      ? `/api/blog/${encodeURIComponent(String(blogId))}/interactive-html/${marker.sha256}/${mode}`
      : null;
  const previousEndpoint = useRef(endpoint);
  const readyEndpoint =
    state === "ready" && loadedEndpoint === endpoint ? loadedEndpoint : null;

  const resetResizeTracking = useCallback(() => {
    if (resizeScheduledRef.current) {
      cancelAnimationFrame(resizeFrameRef.current);
      resizeScheduledRef.current = false;
      resizeFrameRef.current = 0;
    }
    pendingHeightRef.current = null;
    committedHeightRef.current = null;
    resizeGuardRef.current = { windowStart: 0, changes: 0, lockedUntil: 0 };
  }, []);

  const postHostTheme = useCallback(() => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    targetWindow.postMessage(
      { type: "host-theme", theme: readCurrentHostTheme() },
      "*",
    );
  }, []);

  useEffect(() => {
    if (previousEndpoint.current !== endpoint) {
      previousEndpoint.current = endpoint;
      resetResizeTracking();
      setLoadedEndpoint(null);
      setReportedHeight(null);
      setState("idle");
      setExpanded(false);
      setAttempt(0);
      setMessage(null);
    }
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
      resetResizeTracking();
    };
  }, [endpoint, resetResizeTracking]);

  useEffect(() => {
    onLayoutChange?.();
  }, [state, expanded, reportedHeight, onLayoutChange]);

  // 监听宿主主题 class / data-theme 切换并无损同步给已运行的沙箱 iframe
  useEffect(() => {
    if (!readyEndpoint || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => postHostTheme());
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => observer.disconnect();
  }, [readyEndpoint, postHostTheme]);

  // 严格按 event.source === iframeRef.current?.contentWindow 接收高度上报，带 rAF 合并与 2 秒冷却熔断
  useEffect(() => {
    if (!readyEndpoint) return;
    const commitPendingHeight = () => {
      const nextHeight = pendingHeightRef.current;
      pendingHeightRef.current = null;
      const now = Date.now();
      const guard = resizeGuardRef.current;
      if (nextHeight === null || now < guard.lockedUntil) return;

      const previous = committedHeightRef.current;
      if (previous !== null && Math.abs(previous - nextHeight) < 2) {
        return;
      }
      if (now - guard.windowStart > RESIZE_BURST_WINDOW_MS) {
        guard.windowStart = now;
        guard.changes = 1;
      } else {
        guard.changes += 1;
        if (guard.changes > RESIZE_BURST_MAX_CHANGES) {
          guard.lockedUntil = now + RESIZE_COOLDOWN_MS;
          return;
        }
      }
      committedHeightRef.current = nextHeight;
      setReportedHeight(nextHeight);
    };

    const onMessage = (event: MessageEvent) => {
      const currentFrameWindow = iframeRef.current?.contentWindow;
      if (!currentFrameWindow || event.source !== currentFrameWindow) return;
      const payload = event.data;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return;
      }
      const record = payload as Record<string, unknown>;
      if (record.type === "interactive-ready") {
        postHostTheme();
        return;
      }
      if (
        record.type !== "interactive-resize" ||
        Date.now() < resizeGuardRef.current.lockedUntil
      ) {
        return;
      }
      const clamped = clampReportedIframeHeight(record.height);
      if (clamped === null) return;
      pendingHeightRef.current = clamped;
      if (!resizeScheduledRef.current) {
        resizeScheduledRef.current = true;
        resizeFrameRef.current = requestAnimationFrame(() => {
          resizeScheduledRef.current = false;
          resizeFrameRef.current = 0;
          commitPendingHeight();
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (resizeScheduledRef.current) {
        cancelAnimationFrame(resizeFrameRef.current);
        resizeScheduledRef.current = false;
        resizeFrameRef.current = 0;
      }
    };
  }, [readyEndpoint, postHostTheme]);

  const load = useCallback(async () => {
    if (!endpoint) {
      setState("error");
      setMessage("互动资源尚未绑定到当前文章。");
      return;
    }
    resetResizeTracking();
    setState("loading");
    setMessage(null);
    setReportedHeight(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15_000);
    try {
      const head = await fetch(endpoint, {
        method: "HEAD",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      // 编辑器可在请求中途切换版本；旧请求不能覆盖新块的等待状态。
      if (requestRef.current !== controller) return;
      if (controller.signal.aborted) throw new Error("request aborted");
      if (head.status === 404) {
        setState("error");
        setMessage(
          "互动内容当前不可用：文章可能已撤回、改为私有或移除了引用。",
        );
        return;
      }
      if (head.status === 503) {
        setState("error");
        setMessage("互动内容暂时无法读取，请稍后重试。");
        return;
      }
      if (!head.ok) {
        setState("error");
        setMessage("互动内容未能加载。");
        return;
      }
      setFrameKey((value) => value + 1);
      setLoadedEndpoint(endpoint);
      setState("ready");
    } catch {
      if (requestRef.current !== controller) return;
      setState("error");
      setMessage(
        timedOut
          ? "互动内容加载超时，请重试。"
          : "网络请求失败，请检查连接后重试。",
      );
    } finally {
      clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [endpoint, resetResizeTracking]);

  const retry = useCallback(() => {
    if (attempt >= RETRY_LIMIT) return;
    setAttempt((value) => value + 1);
    void load();
  }, [attempt, load]);

  const stop = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    resetResizeTracking();
    setLoadedEndpoint(null);
    setReportedHeight(null);
    setState("stopped");
    setExpanded(false);
    setAttempt(0);
    setMessage("已停止交互，重新启动会重置内部状态。");
  }, [resetResizeTracking]);

  const collapse = useCallback(() => {
    setExpanded(false);
    expandButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (state === "stopped") startButtonRef.current?.focus();
  }, [state]);

  useEffect(() => {
    if (mode === "preview") return;
    const wrapper = wrapperRef.current;
    const parent = wrapper?.parentElement;
    if (!expanded || !wrapper || !parent) return;
    // 前台阅读器在原位置展开到视口内的阅读宽度；后台双栏预览仅加高画布而不横向跨出分栏。
    const fitReadingWidth = () => {
      const bounds = parent.getBoundingClientRect();
      const gutter = window.innerWidth < 640 ? 20 : 40;
      const width = Math.max(
        bounds.width,
        Math.min(1120, window.innerWidth - gutter * 2),
      );
      wrapper.style.setProperty("--interactive-wide-width", `${width}px`);
      wrapper.style.setProperty(
        "--interactive-wide-offset",
        `${(window.innerWidth - width) / 2 - bounds.left}px`,
      );
    };
    fitReadingWidth();
    wrapper.scrollIntoView?.({ block: "start", behavior: "instant" });
    window.addEventListener("resize", fitReadingWidth);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(fitReadingWidth);
    observer?.observe(parent);
    return () => {
      window.removeEventListener("resize", fitReadingWidth);
      observer?.disconnect();
      wrapper.style.removeProperty("--interactive-wide-width");
      wrapper.style.removeProperty("--interactive-wide-offset");
    };
  }, [expanded, mode]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!wrapperRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      collapse();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [collapse, expanded]);

  return (
    <div
      ref={wrapperRef}
      className={`interactive-html${expanded ? " interactive-html--expanded" : ""}`}
      data-state={state}
      data-interactive-id={marker.id}
      data-source-offset={sourceOffset}
    >
      <div className="interactive-html__chrome">
        <span className="interactive-html__light" aria-hidden="true" />
        <span>Sandbox</span>
        {readyEndpoint !== null && (
          <div
            className="interactive-html__toolbar"
            role="group"
            aria-label="沙箱操作"
          >
            <button
              ref={expandButtonRef}
              type="button"
              className="interactive-html__control"
              aria-label={expanded ? "收回原尺寸" : "放大显示"}
              aria-expanded={expanded}
              aria-controls={regionId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? (
                <Minimize2 size={14} aria-hidden="true" />
              ) : (
                <Maximize2 size={14} aria-hidden="true" />
              )}
              {expanded ? "收回" : "放大"}
            </button>
            {attempt < RETRY_LIMIT && (
              <button
                type="button"
                className="interactive-html__control"
                aria-label="重新加载"
                onClick={retry}
              >
                <RotateCcw size={14} aria-hidden="true" />
                重载
              </button>
            )}
            <button
              type="button"
              className="interactive-html__control"
              aria-label="停止交互"
              onClick={stop}
            >
              <Square size={13} aria-hidden="true" />
              停止
            </button>
          </div>
        )}
      </div>
      <div className="interactive-html__header">
        <p className="interactive-html__caption">{marker.caption}</p>
        {marker.summary ? (
          <p className="interactive-html__summary">{marker.summary}</p>
        ) : null}
      </div>

      {loadedEndpoint === null && state !== "loading" && state !== "error" ? (
        <div className="interactive-html__starter">
          <button
            ref={startButtonRef}
            type="button"
            className="interactive-html__start"
            onClick={() => void load()}
          >
            启动交互
          </button>
          <span className="interactive-html__hint">
            点击后加载独立沙箱，不会读取本站数据。
          </span>
        </div>
      ) : null}

      {state === "loading" ? (
        <p className="interactive-html__status" role="status">
          正在加载互动内容…
        </p>
      ) : null}

      {state === "error" ? (
        <div className="interactive-html__status" role="alert">
          <p>{message}</p>
          {attempt < RETRY_LIMIT ? (
            <button
              type="button"
              className="interactive-html__start"
              onClick={retry}
            >
              重试
            </button>
          ) : null}
        </div>
      ) : null}

      {state === "stopped" ? (
        <p className="interactive-html__status" role="status">
          {message}
        </p>
      ) : null}

      {readyEndpoint !== null ? (
        <div id={regionId} className="interactive-html__frame-shell">
          <iframe
            ref={iframeRef}
            key={frameKey}
            className={`interactive-html__frame${reportedHeight !== null ? " interactive-html__frame--sized" : ""}`}
            src={readyEndpoint}
            title={title}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
            style={
              reportedHeight !== null
                ? ({
                    "--interactive-reported-height": `${reportedHeight}px`,
                  } as React.CSSProperties)
                : undefined
            }
            onLoad={() => {
              postHostTheme();
              onLayoutChange?.();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
