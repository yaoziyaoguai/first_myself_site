/* eslint-disable @next/next/no-html-link-for-pages -- 单元测试直接挂载原生 <a> 元素验证全局事件委托行为 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prefetchMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: prefetchMock }),
  usePathname: () => "/blog",
}));

import {
  canUseIntentPrefetch,
  IntentPrefetchController,
  resetIntentPrefetchCacheForTesting,
  resolveIntentPrefetchHref,
  triggerIntentPrefetch,
} from "@/components/IntentPrefetchController";

describe("IntentPrefetchController (PC hover debounce + Mobile touch immediate + zero passive requests)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    prefetchMock.mockClear();
    resetIntentPrefetchCacheForTesting();
    window.history.replaceState({}, "", "/blog");
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("initiates zero passive prefetch requests on initial page mount", () => {
    render(
      <div>
        <IntentPrefetchController />
        <a href="/blog/article-1">文章一</a>
        <a href="/blog/article-2">文章二</a>
      </div>,
    );

    vi.advanceTimersByTime(5_000);
    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it("debounces PC mouse hover sweeps (60ms) and only prefetches the link where the cursor settles", () => {
    const { getByText } = render(
      <div>
        <IntentPrefetchController />
        <a href="/blog/sweep-1">扫过一</a>
        <a href="/blog/percent-100%25">停留目标</a>
      </div>,
    );

    const first = getByText("扫过一");
    const target = getByText("停留目标");

    fireEvent.pointerOver(first, { pointerType: "mouse" });
    vi.advanceTimersByTime(30);
    fireEvent.pointerOut(first, { pointerType: "mouse" });
    fireEvent.pointerOver(target, { pointerType: "mouse" });
    vi.advanceTimersByTime(59);
    expect(prefetchMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith("/blog/percent-100%25");
  });

  it("prefetches immediately (0ms) on mobile touch pointerdown and deduplicates subsequent events within 30s", () => {
    const { getByText } = render(
      <div>
        <IntentPrefetchController />
        <a href="/blog/design%232">触屏文章</a>
      </div>,
    );

    const link = getByText("触屏文章");
    fireEvent.pointerDown(link, { pointerType: "touch" });
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith("/blog/design%232");

    // 紧随其后的 focus / 再次按压在 30s 去重窗口内不重复请求
    fireEvent.focusIn(link);
    fireEvent.pointerDown(link, { pointerType: "touch" });
    expect(prefetchMock).toHaveBeenCalledTimes(1);

    // 超过 30s TTL 后允许重新预取最新内容
    vi.advanceTimersByTime(30_001);
    fireEvent.pointerDown(link, { pointerType: "touch" });
    expect(prefetchMock).toHaveBeenCalledTimes(2);
  });

  it("blocks /admin, /api, /rss.xml, same-page hash links, external links, saveData, and 2g networks", () => {
    expect(canUseIntentPrefetch({ connection: { saveData: true } })).toBe(
      false,
    );
    expect(canUseIntentPrefetch({ connection: { effectiveType: "2g" } })).toBe(
      false,
    );
    expect(
      canUseIntentPrefetch({ connection: { effectiveType: "4g" } }),
    ).toBe(true);

    const loc = {
      origin: window.location.origin,
      pathname: "/blog",
      search: "",
    };

    const makeAnchor = (href: string, extraAttrs: Record<string, string> = {}) => {
      const a = document.createElement("a");
      a.setAttribute("href", href);
      for (const [k, v] of Object.entries(extraAttrs)) a.setAttribute(k, v);
      return a;
    };

    expect(resolveIntentPrefetchHref(makeAnchor("/admin"), loc)).toBeNull();
    expect(
      resolveIntentPrefetchHref(makeAnchor("/admin/collections/blog/1"), loc),
    ).toBeNull();
    expect(
      resolveIntentPrefetchHref(makeAnchor("/api/article-index"), loc),
    ).toBeNull();
    expect(resolveIntentPrefetchHref(makeAnchor("/media"), loc)).toBeNull();
    expect(
      resolveIntentPrefetchHref(makeAnchor("/media/diagram.png"), loc),
    ).toBeNull();
    expect(resolveIntentPrefetchHref(makeAnchor("/rss.xml"), loc)).toBeNull();
    expect(resolveIntentPrefetchHref(makeAnchor("#section-1"), loc)).toBeNull();
    expect(
      resolveIntentPrefetchHref(makeAnchor("/blog#all-articles-heading"), loc),
    ).toBeNull();
    expect(
      resolveIntentPrefetchHref(
        makeAnchor("/projects", { target: "_blank" }),
        loc,
      ),
    ).toBeNull();
    expect(
      resolveIntentPrefetchHref(makeAnchor("/projects#agent"), loc),
    ).toBe("/projects");
  });

  it("resolves relative URLs from this page and prefetches only public page routes", () => {
    window.history.replaceState({}, "", "/blog/current?tag=old");
    const resolve = (href: string) => {
      const link = document.createElement("a");
      link.setAttribute("href", href);
      return resolveIntentPrefetchHref(link, window.location);
    };
    expect(resolve("?tag=new")).toBe("/blog/current?tag=new");
    expect(resolve("./design%232#intro")).toBe("/blog/design%232");
    expect(resolve("/blog/series/literal-%2520")).toBe("/blog/series/literal-%2520");
    for (const url of [
      "/admin-preview", "/_next/image", "/visuals/logo.webp", "/blog/entry/opengraph-image",
      `${location.origin}//other.invalid/test`, `blob:${location.origin}/id`,
    ]) {
      expect(resolve(url)).toBeNull();
    }
  });

  it("shares 30s deduplication across route transitions and programmatic triggerIntentPrefetch while respecting saveData/2g", () => {
    const router = { prefetch: prefetchMock };
    const { getByText } = render(
      <div>
        <IntentPrefetchController />
        <a href="/projects">项目归档</a>
      </div>,
    );

    // 1. 链接点击/按压预取一次
    fireEvent.pointerDown(getByText("项目归档"), { pointerType: "touch" });
    expect(prefetchMock).toHaveBeenCalledTimes(1);

    // 2. 发生客户端路由切换后，命令面板通过 triggerIntentPrefetch 预取同一目标应命中全局 30s 去重
    window.history.replaceState({}, "", "/");
    expect(triggerIntentPrefetch(router, "/projects")).toBe(false);
    expect(prefetchMock).toHaveBeenCalledTimes(1);

    // 3. 当前页自身与 /media 静态资源被拦截
    expect(triggerIntentPrefetch(router, "/")).toBe(false);
    expect(triggerIntentPrefetch(router, "/media/spec.pdf")).toBe(false);
    expect(prefetchMock).toHaveBeenCalledTimes(1);

    // 4. 系统开启省流模式（saveData: true）时禁止编程式预取
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
    expect(triggerIntentPrefetch(router, "/about")).toBe(false);
    expect(prefetchMock).toHaveBeenCalledTimes(1);
  });
});
