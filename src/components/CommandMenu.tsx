"use client";

import { Command, Search } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from "react";
import type { CommandRoute } from "./CommandMenuDialog";
import { canUseIntentPrefetch } from "./IntentPrefetchController";

type DialogComponentProps = {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  routes: readonly CommandRoute[];
  triggerRef: RefObject<HTMLButtonElement | null>;
};

let cachedDialogComponent: ComponentType<DialogComponentProps> | null = null;
let dialogLoadPromise: Promise<ComponentType<DialogComponentProps>> | null = null;

function loadCommandDialog(): Promise<ComponentType<DialogComponentProps>> {
  if (cachedDialogComponent) return Promise.resolve(cachedDialogComponent);
  if (!dialogLoadPromise) {
    dialogLoadPromise = import("./CommandMenuDialog")
      .then((mod) => {
        cachedDialogComponent = mod.CommandMenuDialog;
        void mod.prefetchCommandArticles();
        return mod.CommandMenuDialog;
      })
      .catch((error: unknown) => {
        // 分包加载失败（如发版后旧 chunk 失效或瞬时断网）时必须清空缓存 Promise，避免永久锁死
        dialogLoadPromise = null;
        throw error;
      });
  }
  return dialogLoadPromise;
}

export function resetCommandDialogLoaderForTesting(): void {
  cachedDialogComponent = null;
  dialogLoadPromise = null;
}

/**
 * 极轻量全局导航搜索触发器（< 2 KiB）：
 * 将 @base-ui/react/dialog 与命令面板完整逻辑从全站首屏 JS 包剥离，
 * 悬停/聚焦即预热分包与索引，点击或按 ⌘K / `/` 时零感知延迟开启。
 */
export function CommandMenu({ routes }: { routes: readonly CommandRoute[] }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [DialogImpl, setDialogImpl] =
    useState<ComponentType<DialogComponentProps> | null>(
      () => cachedDialogComponent,
    );

  const warmCommandDialog = useCallback(() => {
    if (!canUseIntentPrefetch()) return;
    void loadCommandDialog().catch(() => {
      // 悬停/聚焦预热失败保持静默，用户点击时会重新尝试拉取
    });
  }, []);

  const openMenu = useCallback(() => {
    setOpen(true);
    if (!cachedDialogComponent) {
      void loadCommandDialog()
        .then((Comp) => {
          setDialogImpl(() => Comp);
        })
        .catch((error: unknown) => {
          console.error("[CommandMenu] 加载命令面板分包失败:", error);
          setOpen(false);
        });
    } else if (!DialogImpl) {
      setDialogImpl(() => cachedDialogComponent);
    }
  }, [DialogImpl]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const command =
        event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
      const inEditable =
        event.target instanceof Element &&
        Boolean(
          event.target.closest("input,textarea,select,[contenteditable]"),
        );
      const slash =
        event.key === "/" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !inEditable;
      if (!command && !slash) return;
      event.preventDefault();
      const archiveSearch =
        slash && document.querySelector<HTMLInputElement>("#article-search");
      if (archiveSearch) {
        archiveSearch.focus();
        return;
      }
      openMenu();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [openMenu]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="nav-search-trigger"
        aria-label="搜索文章"
        aria-expanded={open}
        onPointerEnter={warmCommandDialog}
        onPointerDown={warmCommandDialog}
        onFocus={warmCommandDialog}
        onClick={openMenu}
      >
        <Search size={16} aria-hidden="true" />
        <kbd aria-hidden="true">
          <Command size={12} />K
        </kbd>
      </button>
      {DialogImpl ? (
        <DialogImpl
          open={open}
          onOpenChange={setOpen}
          routes={routes}
          triggerRef={triggerRef}
        />
      ) : null}
    </>
  );
}
