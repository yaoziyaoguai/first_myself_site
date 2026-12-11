"use client";

import { useDeferredValue, useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { rememberArchiveLocation } from "@/lib/archiveNavigation";
import {
  matchesNormalizedHaystack,
  normalizeSearchHaystack,
  searchTerms,
} from "@/lib/articleDiscovery";
import type { BlogSeriesCollection } from "@/lib/blogSeries";
import { articlePath, seriesPath } from "@/lib/discovery";

export function SeriesArchiveResults({
  collections,
}: {
  collections: BlogSeriesCollection[];
}) {
  const rawQuery = useSearchParams().get("q") ?? "";
  const deferredQuery = useDeferredValue(rawQuery);

  // 未输入搜索词时不拼接或归一化合集内的文章标题。
  const indexedCollections = useMemo(
    () =>
      collections.map((collection) => ({
        collection,
        haystack: null as string | null,
      })),
    [collections],
  );

  const matching = useMemo(() => {
    const terms = searchTerms(deferredQuery);
    if (terms.length === 0) return collections;
    return indexedCollections
      .filter((entry) => {
        if (entry.haystack === null) {
          entry.haystack = normalizeSearchHaystack(
            [
              entry.collection.series.title,
              entry.collection.series.description,
              ...entry.collection.articles.map((article) => article.title),
            ].join(" "),
          );
        }
        return matchesNormalizedHaystack(entry.haystack, terms);
      })
      .map(({ collection }) => collection);
  }, [collections, deferredQuery, indexedCollections]);

  if (matching.length === 0) {
    return (
      <p className="empty-state" role="status">
        没有符合当前关键词的合集。
      </p>
    );
  }
  return matching.map((collection) => (
    <SeriesFeature key={collection.series.id} collection={collection} />
  ));
}

export function SeriesFeature({
  collection,
}: {
  collection: BlogSeriesCollection;
}) {
  const { series, articles } = collection;
  const seriesHref = seriesPath(String(series.slug));
  return (
    <article className="group series-feature spotlight-card">
      <div className="min-w-0">
        <p className="series-meta">
          {articles.length} 篇文章
          <span>{series.progress === "completed" ? "已完结" : "持续更新"}</span>
        </p>
        <h3>
          <Link
            prefetch={false}
            href={seriesHref}
            onNavigate={() => rememberArchiveLocation(seriesHref)}
          >
            {series.title}
            <ArrowUpRight
              size={18}
              className="series-feature-arrow"
              aria-hidden="true"
            />
          </Link>
        </h3>
        <p className="series-description">{series.description}</p>
      </div>
      <ol className="series-preview">
        {articles.slice(0, 3).map((article, index) => {
          const postHref = articlePath(String(article.slug));
          return (
            <li key={article.id}>
              <Link
                prefetch={false}
                href={postHref}
                onNavigate={() => rememberArchiveLocation(postHref)}
              >
                <span aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="series-preview-title">
                  {String(article.title)}
                </span>
                <ArticleLinkFeedback compact iconSize={14} />
              </Link>
            </li>
          );
        })}
      </ol>
    </article>
  );
}
