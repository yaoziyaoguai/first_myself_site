"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import {
  rememberArchiveLocation,
  updateArchiveQuery,
} from "@/lib/archiveNavigation";
import {
  matchesNormalizedHaystack,
  normalizeSearchHaystack,
  searchTerms,
} from "@/lib/articleDiscovery";
import { articleTitleTransitionName } from "@/lib/viewTransitions";

export type ArticleIndexEntry = {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  publishedDate: string;
  readingTime?: string | null;
  tags: string[];
};

type IndexedArticleRecord = {
  article: ArticleIndexEntry;
  haystack: string;
  tagSet: ReadonlySet<string>;
  year: string;
  displayDate: string;
};

const PAGE_SIZE = 25;

export function ArticleIndex({ articles }: { articles: ArticleIndexEntry[] }) {
  const searchParams = useSearchParams();
  const rawQuery = searchParams.get("q") ?? "";
  const deferredQuery = useDeferredValue(rawQuery);
  const selectedTagsKey = searchParams.getAll("tag").join("\0");
  const selectedTags = useMemo(
    () => (selectedTagsKey ? selectedTagsKey.split("\0") : []),
    [selectedTagsKey],
  );
  const requestedPage = Number(searchParams.get("page"));
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const visibleCount = page * PAGE_SIZE;
  const [expanded, setExpanded] = useState(false);

  // 一次性预计算 NFKC 小写检索串、标签哈希集与展示日期，避免每次按键对 500 篇文章重复归一化
  const { indexedArticles, topics } = useMemo(() => {
    const counts = new Map<string, number>();
    const indexed: IndexedArticleRecord[] = new Array(articles.length);

    for (let i = 0; i < articles.length; i++) {
      const article = articles[i]!;
      const tagSet = new Set(article.tags);
      for (const tag of tagSet) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
      indexed[i] = {
        article,
        haystack: normalizeSearchHaystack(
          `${article.title} ${article.excerpt} ${article.tags.join(" ")}`,
        ),
        tagSet,
        year: article.date.slice(0, 4),
        displayDate: article.date.replaceAll("-", "."),
      };
    }

    const sortedTopics = [...counts].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"),
    );
    return { indexedArticles: indexed, topics: sortedTopics };
  }, [articles]);

  const visibleTopics = expanded
    ? topics
    : topics.filter(
        ([tag], index) => index < 6 || selectedTags.includes(tag),
      );

  const filtered = useMemo(() => {
    const terms = searchTerms(deferredQuery);
    if (selectedTags.length === 0 && terms.length === 0) {
      return indexedArticles;
    }
    return indexedArticles.filter((record) => {
      for (let i = 0; i < selectedTags.length; i++) {
        if (!record.tagSet.has(selectedTags[i]!)) return false;
      }
      return terms.length === 0 || matchesNormalizedHaystack(record.haystack, terms);
    });
  }, [deferredQuery, indexedArticles, selectedTags]);

  const groups = useMemo(() => {
    const byYear = new Map<string, IndexedArticleRecord[]>();
    const limit = Math.min(filtered.length, visibleCount);
    for (let i = 0; i < limit; i++) {
      const record = filtered[i]!;
      const group = byYear.get(record.year);
      if (group) group.push(record);
      else byYear.set(record.year, [record]);
    }
    return [...byYear];
  }, [filtered, visibleCount]);

  function selectTag(tag: string) {
    updateArchiveQuery((params) => {
      if (selectedTags.includes(tag)) params.delete("tag", tag);
      else params.append("tag", tag);
      params.delete("page");
    });
  }

  return (
    <div>
      {topics.length > 0 && (
        <div
          className="article-filters"
          role="group"
          aria-label="按主题筛选文章"
        >
          <button
            type="button"
            aria-pressed={selectedTags.length === 0}
            onClick={() =>
              updateArchiveQuery((params) => {
                params.delete("tag");
                params.delete("page");
              })
            }
          >
            全部 <span>[{articles.length}]</span>
          </button>
          {visibleTopics.map(([topic, count]) => (
            <button
              type="button"
              key={topic}
              aria-pressed={selectedTags.includes(topic)}
              onClick={() => selectTag(topic)}
            >
              {topic} <span>[{count}]</span>
            </button>
          ))}
          {topics.length > 6 && (
            <button
              type="button"
              className="filter-more"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "收起主题 −" : "更多主题 +"}
            </button>
          )}
        </div>
      )}
      <p className="article-index-status" role="status">
        {filtered.length} 篇文章
      </p>
      {groups.map(([year, records]) => (
        <section className="article-year-group" key={year} aria-label={year}>
          <h3 className="article-year">{year}</h3>
          <ol className="article-index-list">
            {records.map(({ article, displayDate }) => (
              <li key={article.id}>
                <Link
                  prefetch={false}
                  href={`/blog/${article.slug}`}
                  className="group article-row"
                  onNavigate={() =>
                    rememberArchiveLocation(`/blog/${article.slug}`)
                  }
                >
                  <span className="article-date">
                    <time dateTime={article.publishedDate}>{displayDate}</time>
                    <span>{article.readingTime}</span>
                  </span>
                  <span className="min-w-0">
                    <span
                      className="article-row-title"
                      style={{
                        viewTransitionName: articleTitleTransitionName(
                          article.slug,
                        ),
                      }}
                    >
                      {article.title}
                    </span>
                    <span className="article-row-excerpt">
                      {article.excerpt}
                    </span>
                    <span className="article-row-tags">
                      {article.tags.slice(0, 3).map((tag) => (
                        <span key={tag}>#{tag}</span>
                      ))}
                    </span>
                  </span>
                  <ArticleLinkFeedback
                    className="md:justify-self-end"
                    compact
                    iconSize={19}
                  />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {filtered.length > visibleCount && (
        <button
          className="text-link mt-5"
          type="button"
          onClick={() =>
            updateArchiveQuery((params) => params.set("page", String(page + 1)))
          }
        >
          加载更多文章 →
        </button>
      )}
      {filtered.length === 0 && (
        <div className="empty-state">
          没有符合当前条件的文章。
          <button
            className="text-link ml-3"
            type="button"
            onClick={() =>
              updateArchiveQuery((params) => {
                params.delete("q");
                params.delete("tag");
                params.delete("page");
              })
            }
          >
            清除筛选
          </button>
        </div>
      )}
    </div>
  );
}
