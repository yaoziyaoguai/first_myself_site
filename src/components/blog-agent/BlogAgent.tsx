"use client";

import {
  useCallback,
  useRef,
  useState,
  type ComponentType,
} from "react";
import type { BlogAgentPanelProps } from "./BlogAgentPanel";
import { canUseIntentPrefetch } from "../IntentPrefetchController";

let cachedAgentPanel: ComponentType<BlogAgentPanelProps> | null = null;
let agentPanelPromise: Promise<ComponentType<BlogAgentPanelProps>> | null = null;

function preloadAgentPanel(): Promise<ComponentType<BlogAgentPanelProps>> {
  if (cachedAgentPanel) return Promise.resolve(cachedAgentPanel);
  if (!agentPanelPromise) {
    agentPanelPromise = import("./BlogAgentPanel")
      .then((mod) => {
        cachedAgentPanel = mod.BlogAgentPanel;
        return mod.BlogAgentPanel;
      })
      .catch((error: unknown) => {
        // 清理失败的动态加载 Promise，允许用户在网络恢复后重试打开
        agentPanelPromise = null;
        throw error;
      });
  }
  return agentPanelPromise;
}

export function resetBlogAgentPanelLoaderForTesting(): void {
  cachedAgentPanel = null;
  agentPanelPromise = null;
}

function ArticleAgentOrbIcon() {
  return (
    <span
      className="blog-agent-trigger-orb"
      data-blog-agent-mascot="orb"
      aria-hidden="true"
    />
  );
}

/**
 * 极轻量文章 AI 助手入口触发器（< 2 KiB）：
 * 将 @base-ui/react/dialog 与完整问答面板逻辑从文章页首屏 JS 包彻底剥离，
 * 悬停/聚焦即预热分包，点击时再挂载弹窗。
 */
export function BlogAgent({
  articleSlug,
  articleTitle,
}: {
  articleSlug: string;
  articleTitle: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [PanelImpl, setPanelImpl] =
    useState<ComponentType<BlogAgentPanelProps> | null>(() => cachedAgentPanel);

  const warmAgentPanel = useCallback(() => {
    if (!canUseIntentPrefetch()) return;
    void preloadAgentPanel().catch(() => {
      // 悬停/聚焦预热失败保持静默，用户点击时会重新尝试拉取
    });
  }, []);

  const openPanel = useCallback(() => {
    setIsOpen(true);
    if (!cachedAgentPanel) {
      void preloadAgentPanel()
        .then((Comp) => {
          setPanelImpl(() => Comp);
        })
        .catch((error: unknown) => {
          console.error("[BlogAgent] 加载问答面板分包失败:", error);
          setIsOpen(false);
        });
    } else if (!PanelImpl) {
      setPanelImpl(() => cachedAgentPanel);
    }
  }, [PanelImpl]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setResizing(false);
  }, []);

  return (
    <div
      className="blog-agent-root"
      ref={rootRef}
      data-resizing={resizing || undefined}
    >
      {PanelImpl ? (
        <PanelImpl
          articleSlug={articleSlug}
          articleTitle={articleTitle}
          isOpen={isOpen}
          onClose={handleClose}
          onResizingChange={setResizing}
          rootRef={rootRef}
          triggerRef={triggerRef}
        />
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        className="blog-agent-trigger"
        aria-label="问问这篇文章，打开文章 Agent"
        aria-expanded={isOpen}
        onPointerEnter={warmAgentPanel}
        onPointerDown={warmAgentPanel}
        onFocus={warmAgentPanel}
        onClick={isOpen ? undefined : openPanel}
      >
        <span className="blog-agent-trigger-icon">
          <ArticleAgentOrbIcon />
        </span>
        <span>问问这篇文章</span>
      </button>
    </div>
  );
}
