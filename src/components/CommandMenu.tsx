"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  ArrowUpRight,
  Command,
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
} from "react";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { searchTerms } from "@/lib/articleDiscovery";
import { flashHeadingTarget } from "@/lib/headingFlash";
import { toggleSiteTheme } from "@/lib/siteTheme";

type Route = { href: string; label: string };
type SearchArticle = {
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
      kind: "section" | "copilot" | "theme" | "rss";
      run: () => void;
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

function highlightMatch(text: string, rawQuery: string): ReactNode {
  const trimmed = rawQuery.trim().replace(/^#/, "").trim();
  if (!trimmed) return text;
  const firstTerm = trimmed.split(/\s+/)[0];
  if (!firstTerm || firstTerm.length < 1) return text;

  const lowerText = text.toLocaleLowerCase("zh-CN");
  const lowerTerm = firstTerm.toLocaleLowerCase("zh-CN");
  const idx = lowerText.indexOf(lowerTerm);
  if (idx === -1) return text;

  return (
    <>
      {text.slice(0, idx)}
      <mark className="command-highlight">
        {text.slice(idx, idx + firstTerm.length)}
      </mark>
      {text.slice(idx + firstTerm.length)}
    </>
  );
}

export function CommandMenu({ routes }: { routes: readonly Route[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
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

  const pageSections = useMemo(
    () => (pageContext.path === pathname ? pageContext.sections : []),
    [pageContext, pathname],
  );
  const hasCopilot = pageContext.path === pathname && pageContext.hasCopilot;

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

  const show = useCallback(async () => {
    if (open) return;
    harvestPageContext();
    setOpen(true);
    setSelected(0);
    setFeedback("");
    if (articles !== null) return;
    setFailed(false);
    try {
      const response = await fetch("/api/article-index");
      if (!response.ok) {
        setFailed(true);
        return;
      }
      setArticles(await response.json());
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof SyntaxError)) {
        throw error;
      }
      setFailed(true);
    }
  }, [articles, harvestPageContext, open]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const command =
        event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
      const slash =
        event.key === "/" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !(event.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable]",
        );
      if (!command && !slash) return;
      event.preventDefault();
      const archiveSearch =
        slash && document.querySelector<HTMLInputElement>("#article-search");
      if (archiveSearch) {
        archiveSearch.focus();
        return;
      }
      void show();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [show]);

  async function copyFeed() {
    try {
      await navigator.clipboard.writeText(
        new URL("/rss.xml", location.origin).href,
      );
      setFeedback("已复制 RSS 地址");
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "NotAllowedError") {
        throw error;
      }
      setFeedback("浏览器拒绝了复制权限");
    }
  }

  const sectionOnlyMode = query.trimStart().startsWith("#");
  const normalizedQuery = sectionOnlyMode
    ? query.trimStart().slice(1)
    : query;
  const terms = searchTerms(normalizedQuery);

  const entries = useMemo<CommandEntry[]>(() => {
    const contextItems: CommandEntry[] = [];

    if (hasCopilot && !sectionOnlyMode && matchesText("问问 AI 助手 文章问答 Copilot", terms)) {
      contextItems.push({
        key: "ctx:copilot",
        group: "context",
        kind: "copilot",
        label: "向 Article Copilot 提问本文",
        meta: "AI",
        run: () => {
          setOpen(false);
          requestAnimationFrame(() => {
            document
              .querySelector<HTMLButtonElement>(".blog-agent-trigger")
              ?.click();
          });
        },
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
        label: section.label,
        meta: section.nested ? "H3" : "H2",
        run: () => {
          setOpen(false);
          requestAnimationFrame(() => {
            const target = document.getElementById(section.id);
            if (!target) return;
            const reduced = window.matchMedia?.(
              "(prefers-reduced-motion: reduce)",
            ).matches;
            target.scrollIntoView({
              behavior: reduced ? "auto" : "smooth",
              block: "start",
            });
            target.focus({ preventScroll: true });
            flashHeadingTarget(target);
          });
        },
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
          href: `/blog/${article.slug}`,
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
        run: () => toggleSiteTheme(),
      },
      {
        key: "act:rss",
        group: "navigation",
        kind: "rss",
        label: "复制 RSS 地址",
        meta: "/rss.xml",
        run: () => void copyFeed(),
      },
    ];
    const navItems = navCandidates.filter(({ label, meta }) =>
      matchesText(`${label} ${meta ?? ""}`, terms),
    );

    // 输入搜索词时把匹配文章提权到导航之前；空输入时保持上下文 -> 导航 -> 近期文章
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

  const active = Math.max(0, Math.min(selected, entries.length - 1));

  // 按首次出现顺序聚合分组并记录在扁平 entries 中的全局索引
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
    <Dialog.Root
      open={open}
      onOpenChange={(next) => (next ? void show() : setOpen(false))}
    >
      <Dialog.Trigger
        type="button"
        className="nav-search-trigger"
        aria-label="搜索文章"
      >
        <Search size={16} aria-hidden="true" />
        <kbd aria-hidden="true">
          <Command size={12} />K
        </kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="command-backdrop" />
        <Dialog.Popup className="nav-search-dialog" initialFocus={input}>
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
                if (entries.length === 0) return;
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
                    setOpen(false);
                    router.push(entry.href);
                  } else {
                    entry.run();
                  }
                }
              }}
            />
            <Dialog.Close type="button" aria-label="关闭搜索">
              <X size={18} />
            </Dialog.Close>
          </div>

          {groupedEntries.length > 0 && (
            <div className="nav-search-groups">
              {groupedEntries.map(({ group, items }) => (
                <div key={group} className="nav-search-group">
                  <p className="nav-search-group-label" aria-hidden="true">
                    {GROUP_TITLES[group]}
                  </p>
                  <ul className="nav-search-results" aria-label={GROUP_TITLES[group]}>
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
                            onNavigate={() => setOpen(false)}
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
                          <button type="button" onClick={entry.run}>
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
          {articles !== null && entries.length === 0 && (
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
