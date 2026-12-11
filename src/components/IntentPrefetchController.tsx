"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

const HOVER_INTENT_DELAY_MS = 60;
const PREFETCH_DEDUPE_TTL_MS = 30_000;
const MAX_PREFETCHED_ENTRIES = 64;

// 文章正文也包含附件和资源链接，只有前台页面需要预取 RSC。
const PUBLIC_PAGE = /^\/(?:about|contact|projects|blog(?:\/(?:series\/)?[^/]+)?)?$/;

type NetworkInformationLike = {
  saveData?: boolean;
  effectiveType?: string;
};

type NavigatorWithConnection = {
  connection?: NetworkInformationLike;
};

const prefetchedAt = new Map<string, number>();

export function resetIntentPrefetchCacheForTesting(): void {
  prefetchedAt.clear();
}

export function canUseIntentPrefetch(
  nav: NavigatorWithConnection = navigator as NavigatorWithConnection,
): boolean {
  const conn = nav.connection;
  if (!conn) return true;
  if (conn.saveData === true) return false;
  if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g") {
    return false;
  }
  return true;
}

function normalizeIntentPrefetchHref(
  rawHref: string,
  currentLocation: { origin: string; pathname: string; search: string },
): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, currentLocation.origin + currentLocation.pathname + currentLocation.search);
  } catch {
    return null;
  }

  if (parsed.origin !== currentLocation.origin || !/^https?:$/.test(parsed.protocol)) return null;
  const { pathname, search } = parsed;
  if (!PUBLIC_PAGE.test(pathname)) return null;

  // 同页同参数的纯锚点或当前页自身无需请求服务端 RSC
  if (
    pathname === currentLocation.pathname &&
    search === currentLocation.search
  ) {
    return null;
  }

  return `${pathname}${search}`;
}

export function resolveIntentPrefetchHref(
  anchor: HTMLAnchorElement,
  currentLocation: { origin: string; pathname: string; search: string },
): string | null {
  if (anchor.hasAttribute("download")) return null;
  const target = anchor.getAttribute("target");
  if (target && target !== "_self") return null;
  if (anchor.dataset.noIntentPrefetch === "true") return null;

  const rawHref = anchor.getAttribute("href");
  if (!rawHref) return null;
  return normalizeIntentPrefetchHref(rawHref, currentLocation);
}

function dispatchResolvedPrefetch(
  router: { prefetch: (href: string) => void },
  targetHref: string,
): boolean {
  const now = Date.now();
  const last = prefetchedAt.get(targetHref);
  if (last !== undefined && now - last < PREFETCH_DEDUPE_TTL_MS) {
    return false;
  }

  if (prefetchedAt.has(targetHref)) prefetchedAt.delete(targetHref);
  while (prefetchedAt.size >= MAX_PREFETCHED_ENTRIES) {
    const oldest = prefetchedAt.keys().next().value;
    if (oldest === undefined) break;
    prefetchedAt.delete(oldest);
  }
  prefetchedAt.set(targetHref, now);
  router.prefetch(targetHref);
  return true;
}

export function triggerIntentPrefetch(
  router: { prefetch: (href: string) => void },
  rawHref: string,
): boolean {
  if (!canUseIntentPrefetch()) return false;
  const targetHref = normalizeIntentPrefetchHref(rawHref, window.location);
  if (!targetHref) return false;
  return dispatchResolvedPrefetch(router, targetHref);
}

// App Router 会保留布局里的 404 推荐列表和预取的标题。文章在两次请求间撤回时，
// 只刷新这次失效的导航，正常阅读和直接访问不存在的地址都不增加请求。
export function RefreshMissingArticle({ recentPaths }: { recentPaths: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const recommendsMissingPage = recentPaths.includes(pathname);
  useEffect(() => {
    if (prefetchedAt.delete(pathname + window.location.search) || recommendsMissingPage) {
      router.refresh();
    }
  }, [pathname, recommendsMissingPage, router]);
  return null;
}

export function IntentPrefetchController() {
  const router = useRouter();

  useEffect(() => {
    let hoverTimer: ReturnType<typeof setTimeout> | null = null;
    let hoveredAnchor: HTMLAnchorElement | null = null;

    const clearHoverTimer = () => {
      if (hoverTimer !== null) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      hoveredAnchor = null;
    };

    const triggerAnchorPrefetch = (anchor: HTMLAnchorElement) => {
      if (!canUseIntentPrefetch()) return;
      const targetHref = resolveIntentPrefetchHref(anchor, window.location);
      if (!targetHref) return;
      dispatchResolvedPrefetch(router, targetHref);
    };

    const findAnchor = (target: EventTarget | null): HTMLAnchorElement | null => {
      if (!(target instanceof Element)) return null;
      return target.closest("a[href]");
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const anchor = findAnchor(event.target);
      if (anchor === hoveredAnchor) return;
      clearHoverTimer();
      if (!anchor) return;
      hoveredAnchor = anchor;
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        if (hoveredAnchor === anchor) {
          triggerAnchorPrefetch(anchor);
        }
      }, HOVER_INTENT_DELAY_MS);
    };

    const onPointerOut = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !hoveredAnchor) return;
      const related = event.relatedTarget;
      if (related instanceof Node && hoveredAnchor.contains(related)) {
        return;
      }
      clearHoverTimer();
    };

    const onPointerDown = (event: PointerEvent) => {
      // 触屏按压或鼠标主键按下瞬间立即启动预取，抢在抬起合成 click 之前抵消网络 RTT
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const anchor = findAnchor(event.target);
      if (!anchor) return;
      clearHoverTimer();
      triggerAnchorPrefetch(anchor);
    };

    const onFocusIn = (event: FocusEvent) => {
      const anchor = findAnchor(event.target);
      if (!anchor) return;
      triggerAnchorPrefetch(anchor);
    };

    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerout", onPointerOut, { passive: true });
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("focusin", onFocusIn, { passive: true });

    return () => {
      clearHoverTimer();
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [router]);

  return null;
}
