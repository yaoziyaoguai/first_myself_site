"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  ArrowUpRight,
  Compass,
  FileText,
  Hash,
  Rss,
  Search,
  Sparkles,
  SunMoon,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { triggerIntentPrefetch } from "@/components/IntentPrefetchController";
import { searchTerms } from "@/lib/articleDiscovery";
import { articlePath } from "@/lib/discovery";
import { flashHeadingWhenVisible } from "@/lib/headingFlash";
import { toggleSiteTheme } from "@/lib/siteTheme";

export type CommandRoute = { href: string; label: string };
export type SearchArticle = {
  slug: string;
  title: string;
  excerpt: string;
  tags: string[];
};
type PageSectionEntry = {
  id: string;
  label: string;
  nested: boolean;
};

type CommandGroupKey = "context" | "articles" | "navigation";

type CommandEntry =
  | {
      key: string;
      group: CommandGroupKey;
      label: string;
      meta?: string;
      href: string;
      kind: "route" | "article";
    }
  | {
      key: string;
      group: CommandGroupKey;
      label: string;
      meta?: string;
      kind: "copilot" | "theme" | "rss";
    }
  | {
      key: string;
      group: CommandGroupKey;
      label: string;
      meta?: string;
      kind: "section";
      sectionId: string;
    };

const GROUP_TITLES: Record<CommandGroupKey, string> = {
  context: "当前页速达",
  articles: "文章与笔记",
  navigation: "导航与快捷操作",
};

function matchesText(value: string, terms: readonly string[]) {
  const text = value.normalize("NFKC").toLocaleLowerCase("zh-CN");
  return terms.every((term) => {
    if (text.includes(term)) return true;
    if (!/^[a-z\d]{2,}$/i.test(term)) return false;
    let position = 0;
    for (const character of term) {
      const found = text.indexOf(character, position);
      if (found === -1) return false;
      position = found + 1;
    }
    return true;
  });
}

/**
 * Unicode 码点级 NFKC 对齐高亮：
 * 逐码点建立「归一化小写串偏移 -> 原始字符串 UTF-16 偏移」精确映射表，
 * 即使原串含有全角拉丁字符、连字（ﬁ）或大小写折叠长度变化字符，也不会出现 1 字符错位或劈裂代理对。
 */
export function highlightMatch(text: string, rawQuery: string): ReactNode {
  const trimmed = rawQuery.trim().replace(/^#/, "").trim();
  if (!trimmed) return text;
  const firstTerm = trimmed.split(/\s+/)[0];
  if (!firstTerm) return text;
  const normTerm = firstTerm.normalize("NFKC").toLocaleLowerCase("zh-CN");
  if (!normTerm) return text;

  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];
  let normText = "";
  let origOffset = 0;

  for (const codePoint of text) {
    const start = origOffset;
    const end = origOffset + codePoint.length;
    origOffset = end;

    const normChunk = codePoint.normalize("NFKC").toLocaleLowerCase("zh-CN");
    for (let i = 0; i < normChunk.length; i++) {
      normToOrigStart.push(start);
      normToOrigEnd.push(end);
    }
    normText += normChunk;
  }

  const idx = normText.indexOf(normTerm);
  if (idx === -1) return text;
  const origStart = normToOrigStart[idx];
  const origEnd = normToOrigEnd[idx + normTerm.length - 1];
  if (origStart === undefined || origEnd === undefined || origEnd <= origStart) {
    return text;
  }

  return (
    <>
      {text.slice(0, origStart)}
      <mark className="command-highlight">{text.slice(origStart, origEnd)}</mark>
      {text.slice(origEnd)}
    </>
  );
}

const PREFETCH_COALESCE_WINDOW_MS = 1_500;
const FAILED_PREFETCH_COALESCE_WINDOW_MS = 250;

let inFlightArticlesPromise: Promise<SearchArticle[] | null> | null = null;
let unconsumedPrefetch: {
  promise: Promise<SearchArticle[] | null>;
  startedAt: number;
  windowMs: number;
} | null = null;

function requestCommandArticles(): Promise<SearchArticle[] | null> {
  if (!inFlightArticlesPromise) {
    const request = fetch("/api/article-index")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as SearchArticle[];
      })
      .catch((error) => {
        if (!(error instanceof TypeError || error instanceof SyntaxError)) {
          throw error;
        }
        return null;
      })
      .finally(() => {
        if (inFlightArticlesPromise === request) {
          inFlightArticlesPromise = null;
        }
      });
    inFlightArticlesPromise = request;
  }
  return inFlightArticlesPromise;
}

export function prefetchCommandArticles(): Promise<SearchArticle[] | null> {
  const now = Date.now();
  if (
    !unconsumedPrefetch ||
    now - unconsumedPrefetch.startedAt >= unconsumedPrefetch.windowMs
  ) {
    const entry = {
      promise: Promise.resolve<SearchArticle[] | null>(null),
      startedAt: now,
      windowMs: PREFETCH_COALESCE_WINDOW_MS,
    };
    entry.promise = requestCommandArticles().then((result) => {
      if (result === null && unconsumedPrefetch === entry) {
        entry.windowMs = FAILED_PREFETCH_COALESCE_WINDOW_MS;
      }
      return result;
    });
    unconsumedPrefetch = entry;
  }
  return unconsumedPrefetch.promise;
}

function revalidateCommandArticles(): Promise<SearchArticle[] | null> {
  if (inFlightArticlesPromise) {
    unconsumedPrefetch = null;
    return inFlightArticlesPromise;
  }
  if (
    unconsumedPrefetch &&
    Date.now() - unconsumedPrefetch.startedAt < unconsumedPrefetch.windowMs
  ) {
    const pending = unconsumedPrefetch.promise;
    unconsumedPrefetch = null;
    return pending;
  }
  unconsumedPrefetch = null;
  return requestCommandArticles();
}

export function resetCommandArticlesCacheForTesting(): void {
  inFlightArticlesPromise = null;
  unconsumedPrefetch = null;
}

export function CommandMenuDialog({
  open,
  onOpenChange,
  routes,
  triggerRef,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  routes: readonly CommandRoute[];
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const input = useRef<HTMLInputElement>(null);
  const groupsRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [articles, setArticles] = useState<SearchArticle[] | null>(null);
  const [pageContext, setPageContext] = useState<{
    path: string;
    sections: PageSectionEntry[];
    hasCopilot: boolean;
  }>({ path: "", sections: [], hasCopilot: false });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState(false);
  const [feedback, setFeedback] = useState("");

  const harvestPageContext = useCallback(() => {
    if (typeof document === "undefined") return;
    const articleContent = document.getElementById("article-content");
    const sections = articleContent
      ? Array.from(
          articleContent.querySelectorAll<HTMLElement>(":is(h2, h3)[id]"),
        )
          .filter((h) => h.textContent?.trim())
          .map((h) => ({
            id: h.id,
            label: h.textContent!.trim(),
            nested: h.tagName === "H3",
          }))
      : [];
    setPageContext({
      path: pathname,
      sections,
      hasCopilot: Boolean(document.querySelector(".blog-agent-trigger")),
    });
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      unconsumedPrefetch = null;
      return;
    }
    returnFocusRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗瞬间同步采集当前页真实 DOM 章节并重新验证文章索引
    harvestPageContext();
    setSelected(0);
    setFeedback("");
    setFailed(false);
    let cancelled = false;
    void revalidateCommandArticles().then((data) => {
      if (cancelled) return;
      if (data === null) {
        setFailed(true);
      } else {
        setArticles(data);
        setFailed(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [harvestPageContext, open]);

  const pageSections = useMemo(
    () => (pageContext.path === pathname ? pageContext.sections : []),
    [pageContext, pathname],
  );
  const hasCopilot = pageContext.path === pathname && pageContext.hasCopilot;

  const copyFeed = useCallback(async () => {
    if (!navigator.clipboard?.writeText) {
      setFeedback("当前环境不支持一键复制");
      return;
    }
    try {
      await navigator.clipboard.writeText(
        new URL("/rss.xml", location.origin).href,
      );
      setFeedback("已复制 RSS 地址");
    } catch (error) {
      if (
        !(error instanceof DOMException) ||
        (error.name !== "NotAllowedError" && error.name !== "SecurityError")
      ) {
        throw error;
      }
      setFeedback("浏览器拒绝了复制权限");
    }
  }, []);

  const sectionOnlyMode = query.trimStart().startsWith("#");
  const normalizedQuery = sectionOnlyMode
    ? query.trimStart().slice(1)
    : query;
  const terms = searchTerms(normalizedQuery);

  const entries = useMemo<CommandEntry[]>(() => {
    const contextItems: CommandEntry[] = [];

    if (
      hasCopilot &&
      !sectionOnlyMode &&
      matchesText("问问 AI 助手 文章问答 Copilot", terms)
    ) {
      contextItems.push({
        key: "ctx:copilot",
        group: "context",
        kind: "copilot",
        label: "向 Article Copilot 提问本文",
        meta: "AI",
      });
    }

    const matchingSections = pageSections
      .filter(({ label }) => matchesText(label, terms))
      .slice(0, sectionOnlyMode ? 12 : query.trim() ? 5 : 4);

    for (const section of matchingSections) {
      contextItems.push({
        key: `sec:${section.id}`,
        group: "context",
        kind: "section",
        sectionId: section.id,
        label: section.label,
        meta: section.nested ? "H3" : "H2",
      });
    }

    if (sectionOnlyMode) return contextItems;

    const articleItems: CommandEntry[] =
      articles
        ?.filter(({ title, tags, excerpt }) =>
          matchesText([title, ...tags, excerpt].join(" "), terms),
        )
        .slice(0, 6)
        .map((article) => ({
          key: `art:${article.slug}`,
          group: "articles" as const,
          kind: "article" as const,
          href: articlePath(article.slug),
          label: article.title,
          meta: article.tags[0] ? `#${article.tags[0]}` : undefined,
        })) ?? [];

    const navCandidates: CommandEntry[] = [
      ...routes.map((route) => ({
        key: `nav:${route.href}`,
        group: "navigation" as const,
        kind: "route" as const,
        href: route.href,
        label: route.label,
        meta: route.href,
      })),
      {
        key: "act:theme",
        group: "navigation",
        kind: "theme",
        label: "切换明暗主题",
        meta: "264° OKLCH",
      },
      {
        key: "act:rss",
        group: "navigation",
        kind: "rss",
        label: "复制 RSS 地址",
        meta: "/rss.xml",
      },
    ];
    const navItems = navCandidates.filter(({ label, meta }) =>
      matchesText(`${label} ${meta ?? ""}`, terms),
    );

    return query.trim()
      ? [...contextItems, ...articleItems, ...navItems]
      : [...contextItems, ...navItems, ...articleItems];
  }, [
    articles,
    hasCopilot,
    pageSections,
    query,
    routes,
    sectionOnlyMode,
    terms,
  ]);

  const executeActionEntry = useCallback(
    (entry: Exclude<CommandEntry, { href: string }>) => {
      if (entry.kind === "copilot") {
        const copilotTrigger =
          document.querySelector<HTMLButtonElement>(".blog-agent-trigger");
        returnFocusRef.current = copilotTrigger;
        onOpenChange(false);
        requestAnimationFrame(() => {
          copilotTrigger?.click();
        });
        return;
      }
      if (entry.kind === "section") {
        const target = document.getElementById(entry.sectionId);
        if (target) {
          if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
          returnFocusRef.current = target;
        }
        onOpenChange(false);
        requestAnimationFrame(() => {
          if (!target) return;
          const reduced = Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
          );
          target.scrollIntoView({
            behavior: reduced ? "auto" : "smooth",
            block: "start",
          });
          target.focus({ preventScroll: true });
          flashHeadingWhenVisible(target, reduced);
        });
        return;
      }
      if (entry.kind === "theme") {
        const activeRow = groupsRef.current?.querySelector<HTMLElement>(
          'li[data-active="true"]',
        );
        const rect = activeRow?.getBoundingClientRect();
        const origin =
          rect && (rect.width > 0 || rect.height > 0)
            ? {
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
              }
            : undefined;
        onOpenChange(false);
        requestAnimationFrame(() => {
          const themeBtn =
            document.querySelector<HTMLElement>(".theme-toggle") ??
            triggerRef.current;
          toggleSiteTheme(origin ?? { currentTarget: themeBtn });
        });
        return;
      }
      if (entry.kind === "rss") {
        void copyFeed();
      }
    },
    [copyFeed, onOpenChange, triggerRef],
  );

  const active = Math.max(0, Math.min(selected, entries.length - 1));
  const activeHref =
    entries[active] && "href" in entries[active]
      ? entries[active].href
      : undefined;

  // 键盘上下键移动时确保当前高亮项始终处于滚动容器可视区域内
  useEffect(() => {
    if (!open) return;
    groupsRef.current
      ?.querySelector<HTMLElement>('li[data-active="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  useEffect(() => {
    if (!open || !query.trim() || !activeHref) {
      return;
    }
    const timer = setTimeout(() => {
      triggerIntentPrefetch(router, activeHref);
    }, 80);
    return () => clearTimeout(timer);
  }, [activeHref, open, query, router]);

  const groupedEntries = useMemo(() => {
    const groups: Array<{
      group: CommandGroupKey;
      items: Array<{ entry: CommandEntry; flatIndex: number }>;
    }> = [];
    const byGroup = new Map<
      CommandGroupKey,
      Array<{ entry: CommandEntry; flatIndex: number }>
    >();

    entries.forEach((entry, flatIndex) => {
      let bucket = byGroup.get(entry.group);
      if (!bucket) {
        bucket = [];
        byGroup.set(entry.group, bucket);
        groups.push({ group: entry.group, items: bucket });
      }
      bucket.push({ entry, flatIndex });
    });
    return groups;
  }, [entries]);

  function renderEntryIcon(entry: CommandEntry) {
    switch (entry.kind) {
      case "copilot":
        return <Sparkles size={14} className="text-brand-ink" aria-hidden="true" />;
      case "section":
        return <Hash size={14} className="text-muted-foreground" aria-hidden="true" />;
      case "article":
        return <FileText size={14} className="text-muted-foreground" aria-hidden="true" />;
      case "theme":
        return <SunMoon size={14} className="text-muted-foreground" aria-hidden="true" />;
      case "rss":
        return <Rss size={14} className="text-muted-foreground" aria-hidden="true" />;
      case "route":
        return <Compass size={14} className="text-muted-foreground" aria-hidden="true" />;
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="command-backdrop" />
        <Dialog.Popup
          className="nav-search-dialog"
          initialFocus={input}
          finalFocus={() => returnFocusRef.current ?? triggerRef.current}
        >
          <Dialog.Title className="sr-only">文章速查</Dialog.Title>
          <div className="nav-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              ref={input}
              value={query}
              type="search"
              aria-label="按关键词搜索"
              placeholder={
                pageSections.length > 0
                  ? "搜索文章、操作，或输入 # 筛选本文章节…"
                  : "搜索文章、页面或操作…"
              }
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(0);
              }}
              onKeyDown={(event) => {
                if (
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229 ||
                  entries.length === 0
                ) {
                  return;
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const direction = event.key === "ArrowDown" ? 1 : -1;
                  setSelected(
                    (active + direction + entries.length) % entries.length,
                  );
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const entry = entries[active];
                  if ("href" in entry) {
                    onOpenChange(false);
                    router.push(entry.href);
                  } else {
                    executeActionEntry(entry);
                  }
                }
              }}
            />
            <Dialog.Close type="button" aria-label="关闭搜索">
              <X size={18} />
            </Dialog.Close>
          </div>

          {groupedEntries.length > 0 && (
            <div ref={groupsRef} className="nav-search-groups">
              {groupedEntries.map(({ group, items }) => (
                <div key={group} className="nav-search-group">
                  <p className="nav-search-group-label" aria-hidden="true">
                    {GROUP_TITLES[group]}
                  </p>
                  <ul
                    className="nav-search-results"
                    aria-label={GROUP_TITLES[group]}
                  >
                    {items.map(({ entry, flatIndex }) => (
                      <li
                        key={entry.key}
                        data-active={flatIndex === active}
                        onPointerEnter={() => setSelected(flatIndex)}
                      >
                        {"href" in entry ? (
                          <Link
                            prefetch={false}
                            href={entry.href}
                            onNavigate={() => onOpenChange(false)}
                          >
                            <span className="command-item-main">
                              {renderEntryIcon(entry)}
                              <span className="command-item-label">
                                {highlightMatch(entry.label, normalizedQuery)}
                              </span>
                            </span>
                            <span className="command-item-trailing">
                              {entry.meta && (
                                <span className="command-item-meta">
                                  {entry.meta}
                                </span>
                              )}
                              {entry.href.startsWith("/blog/") ? (
                                <ArticleLinkFeedback compact iconSize={14} />
                              ) : (
                                <ArrowUpRight size={14} aria-hidden="true" />
                              )}
                            </span>
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => executeActionEntry(entry)}
                          >
                            <span className="command-item-main">
                              {renderEntryIcon(entry)}
                              <span className="command-item-label">
                                {highlightMatch(entry.label, normalizedQuery)}
                              </span>
                            </span>
                            {entry.meta && (
                              <span className="command-item-meta">
                                {entry.meta}
                              </span>
                            )}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          <div className="nav-search-footer" aria-hidden="true">
            <span>↑↓ 选择 · ↵ 执行</span>
            <span>ESC 关闭</span>
          </div>

          <span className="sr-only" aria-live="polite">
            {entries[active]?.label}
          </span>
          {failed && (
            <p role="status" className="command-status text-destructive">
              暂时无法读取文章。
            </p>
          )}
          {articles === null && !failed && (
            <p role="status" className="command-status">
              正在读取文章…
            </p>
          )}
          {articles !== null && !failed && entries.length === 0 && (
            <p role="status" className="command-status">
              没有找到匹配结果。
            </p>
          )}
          {feedback && (
            <p role="status" className="command-status">
              {feedback}
            </p>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
