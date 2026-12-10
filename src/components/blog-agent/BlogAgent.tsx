"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ComponentType,
} from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowDown, FileCode2, MoveDiagonal2, Send, Sparkles, X } from "lucide-react";
import { Dialog } from "@base-ui/react/dialog";
import type {
  BlogAgentCitation,
  BlogAgentConversationTurn,
  BlogAgentResponse,
} from "@/lib/blog-agent/types";
import { buildGitHubSource } from "@/lib/blog-agent/githubSource";
import { flashHeadingTarget } from "@/lib/headingFlash";

type AgentMarkdownComponent = ComponentType<{ content: string }>;
let cachedAgentMarkdown: AgentMarkdownComponent | null = null;
let agentMarkdownPromise: Promise<AgentMarkdownComponent> | null = null;

function preloadAgentMarkdown(): Promise<AgentMarkdownComponent> {
  if (cachedAgentMarkdown) return Promise.resolve(cachedAgentMarkdown);
  if (!agentMarkdownPromise) {
    agentMarkdownPromise = import("./SafeAgentMarkdown").then((mod) => {
      cachedAgentMarkdown = mod.SafeAgentMarkdown;
      return mod.SafeAgentMarkdown;
    });
  }
  return agentMarkdownPromise;
}

function DeferredAgentMarkdown({ content }: { content: string }) {
  const [Impl, setImpl] = useState<AgentMarkdownComponent | null>(
    () => cachedAgentMarkdown,
  );
  useEffect(() => {
    if (Impl) return;
    let cancelled = false;
    void preloadAgentMarkdown().then((Comp) => {
      if (!cancelled) setImpl(() => Comp);
    });
    return () => {
      cancelled = true;
    };
  }, [Impl]);
  if (Impl) return <Impl content={content} />;
  return (
    <div className="blog-agent-answer">
      <p>{content}</p>
    </div>
  );
}

type AgentPhase = "idle" | "loading" | "limited" | "failed";

type AgentTurn = {
  question: string;
  response: BlogAgentResponse;
};

type PanelSize = {
  width: number;
  height: number;
};

type PanelResizeStart = PanelSize & {
  pointerId: number;
  clientX: number;
  clientY: number;
  axis: "width" | "both";
};

type PanelStyle = CSSProperties & {
  "--blog-agent-panel-width": string;
  "--blog-agent-panel-height": string;
};

type AgentState = {
  isOpen: boolean;
  phase: AgentPhase;
  turns: AgentTurn[];
  pendingQuestion: string;
  lastQuestion: string;
};

type AgentAction =
  | { type: "open" }
  | { type: "close" }
  | { type: "clear" }
  | { type: "loading"; question: string }
  | { type: "completed"; question: string; response: BlogAgentResponse }
  | { type: "limited" }
  | { type: "failed" };

const MAX_STORED_TURNS = 8;
const MAX_CONTEXT_TURNS = 3;
const MAX_CONTEXT_ANSWER_LENGTH = 1_200;
const MAX_STORED_ANSWER_LENGTH = 6_000;
const MAX_STORED_HISTORY_CHARACTERS = 48_000;
const MAX_REQUEST_BODY_BYTES = 8 * 1024;
const PANEL_SIZE_STORAGE_KEY = "blog-agent-panel-size:v1";
const DESKTOP_MEDIA_QUERY = "(min-width: 80rem)";
const MIN_PANEL_WIDTH = 360;
const MIN_PANEL_HEIGHT = 352;
const MAX_PANEL_WIDTH = 800;
const MAX_PANEL_HEIGHT = 832;
const PANEL_VIEWPORT_GUTTER = 40;
const PANEL_BOTTOM_CLEARANCE = 104;

const INITIAL_STATE: AgentState = {
  isOpen: false,
  phase: "idle",
  turns: [],
  pendingQuestion: "",
  lastQuestion: "",
};

const SUGGESTED_QUESTIONS = [
  "这篇文章解决了什么问题？",
  "核心实现是什么？",
  "作者得出了什么结论？",
] as const;

function ArticleAgentOrbIcon() {
  return (
    <span
      className="blog-agent-trigger-orb"
      data-blog-agent-mascot="orb"
      aria-hidden="true"
    />
  );
}

function reducer(state: AgentState, action: AgentAction): AgentState {
  switch (action.type) {
    case "open":
      return { ...state, isOpen: true };
    case "close":
      return {
        ...state,
        isOpen: false,
        phase: "idle",
        pendingQuestion: "",
      };
    case "clear":
      return { ...INITIAL_STATE, isOpen: state.isOpen };
    case "loading":
      return {
        ...state,
        phase: "loading",
        pendingQuestion: action.question,
        lastQuestion: action.question,
      };
    case "completed":
      return {
        ...state,
        phase: "idle",
        pendingQuestion: "",
        turns: [...state.turns, {
          question: action.question,
          response: action.response,
        }].slice(-MAX_STORED_TURNS),
      };
    case "limited":
      return { ...state, phase: "limited", pendingQuestion: "" };
    case "failed":
      return { ...state, phase: "failed", pendingQuestion: "" };
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function parseGithubCitation(value: unknown): BlogAgentCitation["github"] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const source = buildGitHubSource(item);
  return source && item.url === source.url ? source : null;
}

function parseResponse(value: unknown, articleSlug: string): BlogAgentResponse | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.queryId !== "string" ||
    !(record.answer === null || typeof record.answer === "string") ||
    !isStringArray(record.citationIds) ||
    typeof record.insufficientEvidence !== "boolean" ||
    !record.usage ||
    typeof record.usage !== "object" ||
    Array.isArray(record.usage) ||
    typeof (record.usage as Record<string, unknown>).cached !== "boolean" ||
    !Array.isArray(record.citations)
  ) {
    return null;
  }
  const baseUrl = `/blog/${encodeURIComponent(articleSlug)}`;
  const citations = record.citations.flatMap((citation) => {
    if (!citation || typeof citation !== "object" || Array.isArray(citation)) return [];
    const item = citation as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      typeof item.heading !== "string" ||
      typeof item.url !== "string" ||
      !(item.url === baseUrl || item.url.startsWith(`${baseUrl}#`))
    ) {
      return [];
    }
    const github = item.github === undefined
      ? undefined
      : parseGithubCitation(item.github);
    if (item.github !== undefined && !github) return [];
    return [{
      id: item.id,
      heading: item.heading,
      url: item.url,
      ...(github ? { github } : {}),
    }];
  });
  if (citations.length !== record.citations.length) return null;
  const usageRecord = record.usage as Record<string, unknown>;
  const reason = usageRecord.reason;
  if (
    reason !== undefined &&
    reason !== "rate-limited" &&
    reason !== "provider-unavailable" &&
    reason !== "generation-disabled"
  ) {
    return null;
  }
  return {
    queryId: record.queryId,
    answer: record.answer,
    citationIds: record.citationIds,
    citations,
    insufficientEvidence: record.insufficientEvidence,
    usage: {
      cached: usageRecord.cached as boolean,
      ...(reason ? { reason } : {}),
    },
  };
}

function historyStorageKey(articleSlug: string): string {
  return `blog-agent-history:v1:${articleSlug}`;
}

function normalizePanelSize(size: PanelSize): PanelSize {
  return {
    width: Math.round(Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, size.width))),
    height: Math.round(Math.min(MAX_PANEL_HEIGHT, Math.max(MIN_PANEL_HEIGHT, size.height))),
  };
}

function clampPanelSize(size: PanelSize): PanelSize {
  const normalized = normalizePanelSize(size);
  const maxWidth = Math.max(
    MIN_PANEL_WIDTH,
    Math.min(MAX_PANEL_WIDTH, window.innerWidth - PANEL_VIEWPORT_GUTTER),
  );
  const maxHeight = Math.max(
    MIN_PANEL_HEIGHT,
    Math.min(MAX_PANEL_HEIGHT, window.innerHeight - PANEL_BOTTOM_CLEARANCE),
  );
  return {
    width: Math.min(maxWidth, normalized.width),
    height: Math.min(maxHeight, normalized.height),
  };
}

function readStoredPanelSize(): PanelSize | null {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(PANEL_SIZE_STORAGE_KEY) ?? "null",
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (
      typeof record.width !== "number" ||
      typeof record.height !== "number" ||
      !Number.isFinite(record.width) ||
      !Number.isFinite(record.height) ||
      record.width <= 0 ||
      record.height <= 0
    ) {
      return null;
    }
    return normalizePanelSize({ width: record.width, height: record.height });
  } catch {
    return null;
  }
}

function readStoredTurns(articleSlug: string): AgentTurn[] {
  try {
    const serialized = sessionStorage.getItem(historyStorageKey(articleSlug));
    if (!serialized || serialized.length > MAX_STORED_HISTORY_CHARACTERS) return [];
    const value: unknown = JSON.parse(serialized);
    if (!Array.isArray(value) || value.length > MAX_STORED_TURNS) return [];
    const turns: AgentTurn[] = [];
    for (const item of value) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const record = item as Record<string, unknown>;
      const question = typeof record.question === "string"
        ? record.question.trim()
        : "";
      const response = parseResponse(record.response, articleSlug);
      if (
        !question ||
        question.length > 500 ||
        !response ||
        (response.answer?.length ?? 0) > MAX_STORED_ANSWER_LENGTH ||
        (!response.answer && !response.insufficientEvidence)
      ) {
        return [];
      }
      turns.push({ question, response });
    }
    return turns;
  } catch {
    return [];
  }
}

function conversationContext(turns: AgentTurn[]): BlogAgentConversationTurn[] {
  return turns
    .flatMap((turn) => turn.response.answer
      ? [{
          question: turn.question,
          answer: turn.response.answer.slice(0, MAX_CONTEXT_ANSWER_LENGTH),
        }]
      : [])
    .slice(-MAX_CONTEXT_TURNS);
}

function requestBody(question: string, turns: AgentTurn[]): string {
  const history = conversationContext(turns);
  while (history.length > 0) {
    const serialized = JSON.stringify({ question, history });
    if (new TextEncoder().encode(serialized).byteLength <= MAX_REQUEST_BODY_BYTES) {
      return serialized;
    }
    history.shift();
  }
  return JSON.stringify({ question });
}

function ThinkingOrb() {
  return (
    <div
      className="blog-agent-thinking"
      role="status"
      aria-label="文章 Agent 正在思考"
    >
      <span className="blog-agent-orb" aria-hidden="true">
        <span />
      </span>
      <div className="blog-agent-thinking-copy">
        <strong>正在检索当前文章与代码依据</strong>
        <ul aria-label="检索范围">
          <li>当前文章的段落锚点</li>
          <li>已关联的固定版本源码</li>
        </ul>
      </div>
    </div>
  );
}

export function BlogAgent({
  articleSlug,
  articleTitle,
}: {
  articleSlug: string;
  articleTitle: string;
}) {
  const [state, dispatch] = useReducer(
    reducer,
    articleSlug,
    (slug): AgentState => ({
      ...INITIAL_STATE,
      turns: typeof window === "undefined" ? [] : readStoredTurns(slug),
    }),
  );
  const [draft, setDraft] = useState("");
  const [showLatest, setShowLatest] = useState(false);
  const [desktopLayout, setDesktopLayout] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [panelSize, setPanelSize] = useState<PanelSize | null>(() => (
    typeof window === "undefined" ? null : readStoredPanelSize()
  ));
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composerObserverRef = useRef<ResizeObserver | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const resizeStartRef = useRef<PanelResizeStart | null>(null);
  const requestSequence = useRef(0);
  const loadingRef = useRef(false);
  const followOutputRef = useRef(true);
  const storageKey = historyStorageKey(articleSlug);

  const resizeComposer = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const style = window.getComputedStyle(input);
    const lineHeight = Number.parseFloat(style.lineHeight) || 24;
    const padding = (Number.parseFloat(style.paddingTop) || 0)
      + (Number.parseFloat(style.paddingBottom) || 0);
    input.style.height = "0px";
    input.style.height = `${Math.max(lineHeight * 2 + padding,
      Math.min(input.scrollHeight, lineHeight * 6 + padding))}px`;
    if (bodyRef.current && followOutputRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, []);

  useLayoutEffect(resizeComposer, [draft, state.isOpen, resizeComposer]);

  const attachComposer = useCallback((input: HTMLTextAreaElement | null) => {
    composerObserverRef.current?.disconnect();
    inputRef.current = input;
    if (!input) return;
    resizeComposer();
    if (typeof ResizeObserver === "undefined") return;
    let width = input.getBoundingClientRect().width;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width !== width) {
        width = entry.contentRect.width;
        resizeComposer();
      }
    });
    observer.observe(input);
    composerObserverRef.current = observer;
  }, [resizeComposer]);

  const attachConversation = useCallback((body: HTMLDivElement | null) => {
    bodyRef.current = body;
    if (body && followOutputRef.current) body.scrollTop = body.scrollHeight;
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.(DESKTOP_MEDIA_QUERY);
    const update = () => {
      const nextDesktopLayout = media?.matches ?? window.innerWidth >= 1_280;
      if (!nextDesktopLayout) {
        resizeStartRef.current = null;
        setResizing(false);
      }
      setDesktopLayout(nextDesktopLayout);
    };
    update();
    media?.addEventListener?.("change", update);
    return () => media?.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!panelSize) return;
    try {
      sessionStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(panelSize));
    } catch {
      // 浏览器禁用或配额不足时仅降级为当前页面内尺寸，不影响问答。
    }
  }, [panelSize]);

  useLayoutEffect(() => {
    if (!state.isOpen || !desktopLayout || !panelSize) return;
    const shell = rootRef.current?.closest<HTMLElement>(".site-shell");
    if (!shell) return;
    shell.style.setProperty("--article-agent-width", `${panelSize.width}px`);
    return () => { shell.style.removeProperty("--article-agent-width"); };
  }, [state.isOpen, desktopLayout, panelSize]);

  useEffect(() => {
    const cancelResize = () => {
      resizeStartRef.current = null;
      setResizing(false);
    };
    window.addEventListener("blur", cancelResize);
    return () => window.removeEventListener("blur", cancelResize);
  }, []);

  const close = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    requestSequence.current += 1;
    loadingRef.current = false;
    resizeStartRef.current = null;
    setResizing(false);
    dispatch({ type: "close" });
  }, []);

  useEffect(() => {
    try {
      if (state.turns.length === 0) {
        sessionStorage.removeItem(storageKey);
        return;
      }
      const serialized = JSON.stringify(state.turns);
      if (serialized.length <= MAX_STORED_HISTORY_CHARACTERS) {
        sessionStorage.setItem(storageKey, serialized);
      }
    } catch {
      // 浏览器禁用或配额不足时仅降级为当前页面内历史，不影响问答。
    }
  }, [state.turns, storageKey]);

  useEffect(() => {
    if (!state.isOpen || !bodyRef.current || !followOutputRef.current) return;
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [state.isOpen, state.phase, state.turns.length]);

  const followLatest = () => {
    followOutputRef.current = true;
    setShowLatest(false);
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  };

  const trackReadingPosition = () => {
    const body = bodyRef.current;
    if (!body) return;
    const following = body.scrollHeight - body.clientHeight - body.scrollTop <= 48;
    // 只在进入/离开底部时更新界面，不把每次滚动都变成整段会话的重渲染。
    if (following !== followOutputRef.current) {
      followOutputRef.current = following;
      setShowLatest(!following);
    }
  };

  useEffect(() => () => {
    controllerRef.current?.abort();
    requestSequence.current += 1;
  }, []);

  const ask = useCallback(async (questionValue: string) => {
    const question = questionValue.trim();
    if (!question || question.length > 500 || loadingRef.current) return;

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const sequence = requestSequence.current + 1;
    requestSequence.current = sequence;
    loadingRef.current = true;
    followOutputRef.current = true;
    setShowLatest(false);
    setDraft(question);
    dispatch({ type: "loading", question });
    try {
      const response = await fetch(
        `/api/blog/${encodeURIComponent(articleSlug)}/agent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: requestBody(question, state.turns),
          signal: controller.signal,
        },
      );
      if (sequence !== requestSequence.current) return;
      if (response.status === 429) {
        dispatch({ type: "limited" });
        return;
      }
      if (!response.ok) {
        dispatch({ type: "failed" });
        return;
      }
      const body = await response.json();
      if (sequence !== requestSequence.current) return;
      const parsed = parseResponse(body, articleSlug);
      if (!parsed || (!parsed.insufficientEvidence && !parsed.answer)) {
        dispatch({ type: "failed" });
        return;
      }
      dispatch({ type: "completed", question, response: parsed });
      setDraft("");
    } catch (error) {
      if (
        sequence === requestSequence.current &&
        !(error instanceof DOMException && error.name === "AbortError")
      ) {
        dispatch({ type: "failed" });
      }
    } finally {
      if (sequence === requestSequence.current) {
        loadingRef.current = false;
        controllerRef.current = null;
      }
    }
  }, [articleSlug, state.turns]);

  const clearHistory = () => {
    if (loadingRef.current) return;
    followLatest();
    setDraft("");
    dispatch({ type: "clear" });
  };

  const selectCitation = (url: string) => {
    const fragment = url.split("#", 2)[1];
    let target: HTMLElement | null;
    if (!fragment) {
      target = document.getElementById("blog-article-top");
    } else {
      let id: string;
      try {
        id = decodeURIComponent(fragment);
      } catch {
        return;
      }
      target = document.getElementById(id);
    }
    if (!target) return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    returnFocusRef.current = target;
    close();
    // 等手机弹层释放背景滚动锁，再将读者带到引用的原文位置并点亮锚定脉冲。
    requestAnimationFrame(() => {
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
      flashHeadingTarget(target);
    });
  };

  const beginResize = (event: ReactPointerEvent<HTMLElement>, axis: PanelResizeStart["axis"]) => {
    if (!desktopLayout || event.button !== 0 || !panelRef.current) return;
    event.currentTarget.focus();
    const bounds = panelRef.current.getBoundingClientRect();
    resizeStartRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      width: bounds.width,
      height: bounds.height,
      axis,
    };
    setResizing(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };

  const resizeFromPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const start = resizeStartRef.current;
    if (!start || event.pointerId !== start.pointerId) return;
    setPanelSize(clampPanelSize({
      width: start.width - (event.clientX - start.clientX),
      height: start.axis === "both" ? start.height - (event.clientY - start.clientY) : start.height,
    }));
  };

  const finishResize = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerId !== resizeStartRef.current?.pointerId) return;
    resizeStartRef.current = null;
    setResizing(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!desktopLayout || !panelRef.current || resizeStartRef.current) return;
    const step = event.shiftKey ? 32 : 12;
    const bounds = panelRef.current.getBoundingClientRect();
    const next = { width: bounds.width, height: bounds.height };
    if (event.key === "ArrowLeft") next.width += step;
    else if (event.key === "ArrowRight") next.width -= step;
    else if (event.key === "ArrowUp") next.height += step;
    else if (event.key === "ArrowDown") next.height -= step;
    else return;
    event.preventDefault();
    setPanelSize(clampPanelSize(next));
  };

  const loading = state.phase === "loading";
  const panelStyle: PanelStyle | undefined = panelSize
    ? {
        "--blog-agent-panel-width": `${panelSize.width}px`,
        "--blog-agent-panel-height": `${panelSize.height}px`,
      }
    : undefined;

  return (
    <div className="blog-agent-root" ref={rootRef} data-resizing={resizing || undefined}>
      <Dialog.Root
        open={state.isOpen}
        modal={!desktopLayout}
        disablePointerDismissal
        onOpenChange={(open) => { if (!open) close(); }}
      >
          <Dialog.Portal container={rootRef}>
            {!desktopLayout && <Dialog.Backdrop className="blog-agent-backdrop" />}
            <Dialog.Popup
              ref={panelRef}
              className="blog-agent-panel"
              aria-label="文章问答"
              aria-modal={!desktopLayout}
              initialFocus={() => desktopLayout ? inputRef.current : panelRef.current}
              finalFocus={() => returnFocusRef.current ?? triggerRef.current}
              style={panelStyle}
            >
              {desktopLayout && (
                <div
                  className="blog-agent-resize-rail"
                  aria-hidden="true"
                  onPointerDown={(event) => beginResize(event, "width")}
                  onPointerMove={resizeFromPointer}
                  onPointerUp={finishResize}
                  onPointerCancel={finishResize}
                  onLostPointerCapture={finishResize}
                />
              )}
              <header className="blog-agent-panel-header">
                <div>
                  <p className="blog-agent-kicker">
                    <Sparkles aria-hidden="true" size={14} /> ARTICLE COPILOT
                  </p>
                  <h2>正在阅读《{articleTitle}》</h2>
                </div>
                <div className="blog-agent-header-actions">
                  {desktopLayout && (
                    <button
                      type="button"
                      className="blog-agent-icon-button blog-agent-resize-handle"
                      aria-label="调整文章 Agent 对话框大小"
                      title="拖动或使用方向键调整大小"
                      onPointerDown={(event) => beginResize(event, "both")}
                      onPointerMove={resizeFromPointer}
                      onPointerUp={finishResize}
                      onPointerCancel={finishResize}
                      onLostPointerCapture={finishResize}
                      onKeyDown={resizeWithKeyboard}
                    >
                      <MoveDiagonal2 aria-hidden="true" size={15} />
                    </button>
                  )}
                  {state.turns.length > 0 && (
                    <button
                      type="button"
                      className="blog-agent-clear-button"
                      disabled={loading}
                      onClick={clearHistory}
                    >
                      清空对话
                    </button>
                  )}
                  <Dialog.Close
                    className="blog-agent-icon-button"
                    aria-label="关闭文章 Agent"
                  >
                    <X aria-hidden="true" size={18} />
                  </Dialog.Close>
                </div>
              </header>

              <div className="blog-agent-conversation">
                <div
                  ref={attachConversation}
                  className="blog-agent-panel-body"
                  role="log"
                  aria-label="文章问答记录"
                  aria-live="polite"
                  onScroll={trackReadingPosition}
                >
                  <p className="blog-agent-scope-note">
                    我只依据当前文章回答，并附上可跳转的原文位置。
                  </p>

                  {state.turns.length === 0 && !loading && (
                    <div className="blog-agent-suggestions" aria-label="建议问题">
                      {SUGGESTED_QUESTIONS.map((question) => (
                        <button
                          type="button"
                          key={question}
                          onClick={() => void ask(question)}
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  )}

                  {state.turns.length > 0 && (
                    <div className="blog-agent-transcript" aria-label="对话记录">
                      {state.turns.map((turn, index) => (
                        <article
                          className="blog-agent-turn"
                          key={`${turn.response.queryId}:${index}`}
                        >
                          <div className="blog-agent-user-message">
                            <p>{turn.question}</p>
                          </div>
                          {turn.response.insufficientEvidence ? (
                            <div className="blog-agent-status blog-agent-status-muted">
                              这篇文章暂时没有足够信息回答这个问题。
                            </div>
                          ) : turn.response.answer ? (
                            <div className="blog-agent-result">
                              <DeferredAgentMarkdown content={turn.response.answer} />
                              {turn.response.citations.length > 0 && (
                                <div className="blog-agent-citations">
                                  <p>
                                    {turn.response.citations.some((citation) => citation.github)
                                      ? "依据与源码"
                                      : "原文依据"}
                                  </p>
                                  {turn.response.citations.map((citation) => (
                                    <div className="blog-agent-citation" key={citation.id}>
                                      {citation.github && (
                                        <a
                                          href={citation.github.url}
                                          aria-label={`查看 GitHub 源码 ${citation.github.path} 第 ${citation.github.lineStart} 到 ${citation.github.lineEnd} 行`}
                                        >
                                          <span className="blog-agent-source-path"><FileCode2 size={14} aria-hidden="true" />查看源码 · {citation.github.path}</span>
                                          <span>
                                            L{citation.github.lineStart}–L{citation.github.lineEnd} ↗
                                          </span>
                                        </a>
                                      )}
                                      <button
                                        type="button"
                                        className={citation.github
                                          ? "blog-agent-citation-article"
                                          : undefined}
                                        aria-label={`${citation.github
                                          ? "查看文章依据"
                                          : "查看引用"}：${citation.heading}`}
                                        onClick={() => selectCitation(citation.url)}
                                      >
                                        <span>
                                          {citation.github ? "文章依据 · " : ""}
                                          {citation.heading}
                                        </span>
                                        <span aria-hidden="true">{citation.github ? "↓" : "↗"}</span>
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )}

                  {loading && (
                    <div className="blog-agent-pending-turn">
                      <div className="blog-agent-user-message">
                        <p>{state.pendingQuestion}</p>
                      </div>
                      <ThinkingOrb />
                    </div>
                  )}

                  {state.phase === "limited" && (
                    <div className="blog-agent-status blog-agent-status-muted">
                      请求有点多，请稍后再试。
                    </div>
                  )}
                  {state.phase === "failed" && (
                    <div className="blog-agent-status blog-agent-status-error">
                      <span>暂时无法回答，请稍后重试。</span>
                      <button type="button" onClick={() => void ask(state.lastQuestion)}>
                        重试
                      </button>
                    </div>
                  )}
                </div>
                {showLatest && (
                  <button
                    type="button"
                    className="blog-agent-latest-button"
                    onClick={followLatest}
                  >
                    <ArrowDown aria-hidden="true" size={15} />
                    查看最新回答
                  </button>
                )}
              </div>

              <form
                className="blog-agent-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void ask(draft);
                }}
              >
                <label htmlFor="blog-agent-question">向文章提问</label>
                <div className="blog-agent-input-row">
                  <textarea
                    ref={attachComposer}
                    id="blog-agent-question"
                    value={draft}
                    maxLength={500}
                    aria-describedby="blog-agent-composer-help"
                    rows={2}
                    readOnly={loading}
                    aria-busy={loading}
                    placeholder="例如：为什么这样设计？"
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        (event.ctrlKey || event.metaKey) &&
                        !event.nativeEvent.isComposing &&
                        event.nativeEvent.keyCode !== 229
                      ) {
                        event.preventDefault();
                        void ask(draft);
                      }
                    }}
                  />
                  <button
                    type="submit"
                    aria-label="发送问题"
                    disabled={loading || !draft.trim()}
                  >
                    {loading ? (
                      <span className="blog-agent-send-thinking" aria-hidden="true">
                        <span />
                      </span>
                    ) : (
                      <Send aria-hidden="true" size={18} />
                    )}
                  </button>
                </div>
                <div className="blog-agent-composer-meta">
                  <p id="blog-agent-composer-help">
                    Enter 换行<span> · Ctrl / ⌘ + Enter 发送</span>
                  </p>
                  <span aria-label={`已输入 ${draft.length} 字，最多 500 字`}>
                    {draft.length} / 500
                  </span>
                </div>
              </form>
            </Dialog.Popup>
          </Dialog.Portal>
        <button
          ref={triggerRef}
          type="button"
          className="blog-agent-trigger"
          aria-label="问问这篇文章，打开文章 Agent"
          aria-expanded={state.isOpen}
          onPointerEnter={() => void preloadAgentMarkdown()}
          onFocus={() => void preloadAgentMarkdown()}
          onClick={state.isOpen ? undefined : () => {
            void preloadAgentMarkdown();
            followLatest();
            returnFocusRef.current = triggerRef.current;
            dispatch({ type: "open" });
          }}
        >
          <span className="blog-agent-trigger-icon">
            <ArticleAgentOrbIcon />
          </span>
          <span>问问这篇文章</span>
        </button>
      </Dialog.Root>
    </div>
  );
}
