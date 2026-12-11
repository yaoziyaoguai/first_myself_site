import "../../../listing.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArticleBackLink } from "@/components/ArticleBackLink";
import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";
import { getCurrentUser } from "@/lib/auth";
import { sortSeriesArticles, type SeriesArticle } from "@/lib/blogSeries";
import {
  articlePath,
  OG_DEFAULT_PATH,
  seriesPath,
  summarizeExcerpt,
} from "@/lib/discovery";
import { decodeRouteSlug } from "@/lib/routeSlug";
import {
  findBlogPostsForViewer,
  findPublishedSeriesBySlug,
} from "@/lib/visitorContentCache";
import { formatSiteDate } from "@/lib/siteDate";
import { resolveDomainVisual } from "@/lib/viewTransitions";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
}

const getSeriesPageData = cache(async (rawSlug: string) => {
  const viewer = await getCurrentUser();
  const decodedSlug = decodeRouteSlug(rawSlug);
  const series = decodedSlug
    ? await findPublishedSeriesBySlug(viewer, decodedSlug)
    : null;
  return { viewer, series };
});

const seriesMetadataCache = new WeakMap<object, Metadata>();

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { series } = await getSeriesPageData(slug);

  if (!series) return { title: "合集未找到" };
  const cachedMeta = seriesMetadataCache.get(series);
  if (cachedMeta) return cachedMeta;

  const built: Metadata = {
    title: series.title,
    description: series.description,
    alternates: {
      canonical: seriesPath(String(series.slug)),
    },
    openGraph: {
      title: series.title,
      description: series.description,
      type: "website",
      images: [
        { url: OG_DEFAULT_PATH, width: 1200, height: 630, type: "image/png" },
      ],
    },
  };
  seriesMetadataCache.set(series, built);
  return built;
}

type Viewer = Awaited<ReturnType<typeof getCurrentUser>>;
type SeriesDoc = NonNullable<
  Awaited<ReturnType<typeof getSeriesPageData>>["series"]
>;

export default async function BlogSeriesPage({ params }: PageProps) {
  const { slug } = await params;
  const { viewer, series } = await getSeriesPageData(slug);

  if (!series) notFound();

  if (!viewer) {
    return getOrBuildAnonymousPage(series, () =>
      renderSeriesPageForViewer(null, series),
    );
  }

  return renderSeriesPageForViewer(viewer, series);
}

async function renderSeriesPageForViewer(viewer: Viewer, series: SeriesDoc) {
  const result = await findBlogPostsForViewer(viewer, {
    limit: 500,
    depth: 0,
    seriesId: series.id,
    summary: true,
  });
  const articles = sortSeriesArticles(
    result.docs as unknown as SeriesArticle[],
  );
  const domain = resolveDomainVisual(
    `${series.title} ${series.description ?? ""}`,
    0,
  );

  return (
    <SpotlightSurfaces className="site-shell page-space">
      <ArticleBackLink
        key={series.slug}
        pathname={seriesPath(String(series.slug))}
        className="text-link mb-10"
      />

      <header className="tech-grid-backdrop grid gap-8 border-b border-border pb-9 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)] lg:items-end lg:pb-12">
        <div className="max-w-4xl">
          <p className="eyebrow">文章合集</p>
          <h1 className="mt-5 break-words text-pretty font-sans text-[2.25rem] font-medium leading-[1.25] tracking-[-0.035em] md:text-5xl">
            {series.title}
          </h1>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-muted-foreground md:text-base md:leading-8">
            {series.description}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            {articles[0] ? (
              <Link
                prefetch={false}
                className="primary-link"
                href={articlePath(String(articles[0].slug))}
              >
                从第一篇开始读 →
              </Link>
            ) : null}
            <span className="font-mono text-xs text-muted-foreground">
              {series.progress === "completed" ? "已完结" : "持续更新"} ·{" "}
              {articles.length} 篇文章
            </span>
          </div>
        </div>
        <div className="spotlight-card p-2.5" aria-hidden="true">
          <div className="domain-visual-frame">
            <div className="domain-visual-plate" data-domain={domain} />
            <span className="domain-visual-tag">
              MONOGRAPH · {String(articles.length).padStart(2, "0")} VOL
            </span>
          </div>
        </div>
      </header>

      {articles.length === 0 ? (
        <div className="empty-state mt-12">
          这个合集已经建立，文章仍在整理中。
        </div>
      ) : (
        <ol className="article-index-list mt-9 md:mt-12">
          {articles.map((article, index) => {
            const tags = Array.isArray(article.tags)
              ? (article.tags as { tag?: string | null }[])
              : [];
            const publishedDate =
              typeof article.publishedDate === "string"
                ? formatSiteDate(article.publishedDate)
                : "";

            return (
              <li key={article.id}>
                <Link
                  prefetch={false}
                  className="group article-row md:grid-cols-[7rem_minmax(0,1fr)_2rem]"
                  href={articlePath(String(article.slug))}
                >
                  <span className="font-mono text-xs text-muted-foreground">
                    第 {String(index + 1).padStart(2, "0")} 篇
                  </span>
                  <span>
                    <span className="article-row-title">
                      {String(article.title ?? "未命名文章")}
                    </span>
                    <span className="article-row-excerpt">
                      {summarizeExcerpt(article.excerpt, 170)}
                    </span>
                    <span className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-[0.68rem] text-muted-foreground">
                      <time>{publishedDate}</time>
                      {typeof article.readingTime === "string" &&
                      article.readingTime ? (
                        <span>{article.readingTime}</span>
                      ) : null}
                      {tags.map((tag) => (
                        <span key={tag.tag ?? "tag"}>#{tag.tag}</span>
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
            );
          })}
        </ol>
      )}
    </SpotlightSurfaces>
  );
}
