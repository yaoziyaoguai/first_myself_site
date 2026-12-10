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
    dialogLoadPromise = import("./CommandMenuDialog").then((mod) => {
      cachedDialogComponent = mod.CommandMenuDialog;
      void mod.prefetchCommandArticles();
      return mod.CommandMenuDialog;
    });
  }
  return dialogLoadPromise;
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

  const openMenu = useCallback(() => {
    setOpen(true);
    if (!cachedDialogComponent) {
      void loadCommandDialog().then((Comp) => {
        setDialogImpl(() => Comp);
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
        onPointerEnter={() => void loadCommandDialog()}
        onFocus={() => void loadCommandDialog()}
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
