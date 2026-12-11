import "./article.css";
import { ArticleBackLink } from "@/components/ArticleBackLink";
import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { ArrowUpRight } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import {
  canUsePublicInteractions,
  canViewPrivateBlog,
} from "@/lib/blogVisibility";
import {
  findArticleIndexForViewer,
  findBlogPostBySlugForViewer,
  findProjectsForViewer,
  findSiteSettingsForViewer,
  findBlogPostsForViewer,
} from "@/lib/visitorContentCache";
import { ArticleInteractions } from "@/components/ArticleInteractions";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import { ArticleReadingNav } from "@/components/ArticleReadingNav";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { BlogAgent } from "@/components/blog-agent/BlogAgent";
import { ShareActions } from "@/components/ShareActions";
import { HashAnchorScroller } from "@/components/HashAnchorScroller";
import { SITE_URL, siteDefaults } from "@/content/siteDefaults";
import { canShowBlogAgent } from "@/lib/blog-agent/config";
import { articleTags, relatedArticles } from "@/lib/articleDiscovery";
import type { ArticleImageMetadata } from "@/lib/articleStructure";
import { resolveText } from "@/lib/contentFallback";
import { decodeRouteSlug } from "@/lib/routeSlug";
import { formatSiteDate } from "@/lib/siteDate";
import {
  articlePath,
  buildArticleJsonLd,
  buildArticleMetadata,
  serializeJsonLd,
  seriesPath,
} from "@/lib/discovery";
import {
  populatedSeries,
  sortSeriesArticles,
  type SeriesArticle,
} from "@/lib/blogSeries";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
}

function readArticleImage(value: unknown): ArticleImageMetadata | undefined {
  if (
    !value ||
    typeof value !== "object" ||
    !("url" in value) ||
    typeof value.url !== "string"
  ) {
    return;
  }
  return {
    url: value.url,
    width:
      "width" in value && typeof value.width === "number"
        ? value.width
        : undefined,
    height:
      "height" in value && typeof value.height === "number"
        ? value.height
        : undefined,
  };
}

/**
 * 极罕见历史 Lexical 富文本回退组件：
 * 通过动态引入彻底切断 app/(main) 对 @payloadcms/richtext-lexical/react 的顶层静态依赖图，
 * 避免 99.9% 的 Markdown 文章在构建期与运行期牵连庞大的 Lexical 树。
 */
async function renderLexicalArticleFallback(data: unknown) {
  const { RichText, defaultJSXConverters } = await import(
    "@payloadcms/richtext-lexical/react"
  );
  type RichTextData = Parameters<typeof RichText>[0]["data"];
  return (
    <RichText
      data={data as RichTextData}
      converters={defaultJSXConverters}
    />
  );
}

const getArticlePageData = cache(async (rawSlug: string) => {
  const viewer = await getCurrentUser();
  const decodedSlug = decodeRouteSlug(rawSlug);
  const post = decodedSlug
    ? await findBlogPostBySlugForViewer(viewer, decodedSlug)
    : null;
  return { viewer, post };
});

const articleMetadataCache = new WeakMap<object, Metadata>();

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { post } = await getArticlePageData(slug);

  const defaultDescription = siteDefaults.blog.description;

  if (!post) {
    return {
      title: "文章未找到",
      description: defaultDescription,
    };
  }

  const cachedMeta = articleMetadataCache.get(post);
  if (cachedMeta) return cachedMeta;

  const description = post.excerpt || defaultDescription;
  const built = buildArticleMetadata({
    title: post.title,
    slug: post.slug,
    description,
    publishedDate: post.publishedDate,
    updatedAt: post.updatedAt,
    imageUrl: readArticleImage(post.coverImage)?.url,
    publicImage: post.status === "published" && post.visibility === "public",
    tags: articleTags(post.tags),
  });
  articleMetadataCache.set(post, built);
  return built;
}

type Viewer = Awaited<ReturnType<typeof getCurrentUser>>;
type BlogPostDoc = NonNullable<
  Awaited<ReturnType<typeof getArticlePageData>>["post"]
>;

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const { viewer, post } = await getArticlePageData(slug);

  if (!post) {
    notFound();
  }

  if (!viewer) {
    return getOrBuildAnonymousPage(post, () =>
      renderBlogPostForViewer(null, post),
    );
  }

  return renderBlogPostForViewer(viewer, post);
}

async function renderBlogPostForViewer(viewer: Viewer, post: BlogPostDoc) {
  const admin = viewer?.role === "admin";
  const editUrl =
    admin && post.id ? `/admin/collections/blog/${post.id}` : null;

  const tags = articleTags(post.tags);
  const dateStr = formatSiteDate(post.publishedDate).replaceAll("-", ".");
  const showPublicInteractions = canUsePublicInteractions(post.visibility);
  const cover = readArticleImage(post.coverImage);
  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const images = [cover, ...attachments.map(readArticleImage)].filter((image) => image !== undefined);
  const markdownContent =
    typeof post.contentMarkdown === "string" ? post.contentMarkdown.trim() : "";
  const showBlogAgent = Boolean(
    showPublicInteractions && markdownContent && canShowBlogAgent(),
  );
  const series = populatedSeries(post.series);

  // 仅聚合可走访客缓存的数据；实时点赞/评论交由 <Suspense> 内的 ArticleInteractions 流式输出，
  // 保障匿名缓存命中时文章首字节 0 阻塞 SQL。非合集文章首轮并行拉取公共索引，合集文章仅在末篇按需拉取。
  const [
    seriesResult,
    settings,
    projects,
    initialPublicIndex,
    lexicalFallback,
  ] = await Promise.all([
    series
      ? findBlogPostsForViewer(viewer, {
          limit: 500,
          summary: true,
          depth: 0,
          seriesId: series.id,
        })
      : null,
    findSiteSettingsForViewer(viewer),
    showPublicInteractions ? findProjectsForViewer(null, 50) : null,
    series ? null : findArticleIndexForViewer(null),
    markdownContent ? null : renderLexicalArticleFallback(post.content),
  ]);

  const seriesArticles = seriesResult
    ? sortSeriesArticles(seriesResult.docs as unknown as SeriesArticle[])
    : [];
  const seriesIndex = seriesArticles.findIndex(
    (article) => String(article.id) === String(post.id),
  );
  const previousArticle =
    seriesIndex > 0 ? seriesArticles[seriesIndex - 1] : null;
  const nextArticle =
    seriesIndex >= 0 && seriesIndex < seriesArticles.length - 1
      ? seriesArticles[seriesIndex + 1]
      : null;

  const shouldRecommend = !series || !nextArticle;
  const publicIndex =
    initialPublicIndex ??
    (shouldRecommend ? await findArticleIndexForViewer(null) : null);
  const recommendations =
    shouldRecommend && publicIndex
      ? relatedArticles(
          publicIndex.docs,
          post,
          new Set(seriesArticles.map(({ id }) => String(id))),
        )
      : [];
  const authorBio = resolveText(settings?.bioShort, siteDefaults.identity.role);
  const linkedProjects = (projects?.docs ?? []).filter((project) =>
    (project.relatedArticles as (string | number)[] | undefined)?.some(
      (id) => String(id) === String(post.id),
    ),
  );
  const articleJsonLd = buildArticleJsonLd({
    title: post.title,
    slug: post.slug,
    description: post.excerpt || siteDefaults.blog.description,
    publishedDate: post.publishedDate,
    updatedAt: post.updatedAt,
    imageUrl: cover?.url,
    tags: articleTags(post.tags),
  });

  return (
    <div className="site-shell page-space">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(articleJsonLd) }}
      />
      <article id="blog-article-top" className="article-page">
        <HashAnchorScroller />
        <ArticleBackLink
          key={post.slug}
          pathname={articlePath(String(post.slug))}
          className="text-link article-back"
        />

        <header className="reading-header">
          {series ? (
            <Link
              prefetch={false}
              className="article-series-link"
              href={seriesPath(String(series.slug))}
            >
              {series.title}
              {seriesIndex >= 0 ? ` · 第 ${seriesIndex + 1} 篇` : ""}
            </Link>
          ) : null}
          <div className="flex items-start justify-between gap-4">
            <h1>{post.title}</h1>
            {editUrl && (
              <a
                href={editUrl}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-border bg-muted px-4 font-mono text-xs transition-colors hover:bg-accent"
              >
                <span>编辑</span>
              </a>
            )}
          </div>
          {post.excerpt ? <p className="reading-deck">{post.excerpt}</p> : null}
          <div className="article-meta">
            <time dateTime={post.publishedDate}>{dateStr}</time>
            {post.readingTime ? <span>{post.readingTime}</span> : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {tags.map((tag) => (
              <div key={tag} className="topic-pill">
                #{tag}
              </div>
            ))}
          </div>
        </header>

        <div className="reader-layout">
          <ArticleReadingNav
            key={String(post.slug)}
            articleSlug={String(post.slug)}
          />
          <div className="reader-main">
            {series ? (
              <details className="article-series-directory">
                <summary className="cursor-pointer py-5 text-sm leading-7">
                  <span className="font-medium">合集目录：{series.title}</span>
                  <span className="ml-3 text-muted-foreground">
                    第 {seriesIndex + 1} / {seriesArticles.length} 篇
                  </span>
                </summary>
                <nav
                  aria-label="合集文章目录"
                  className="border-t border-border py-3"
                >
                  <ol>
                    {seriesArticles.map((article, index) => (
                      <li key={article.id}>
                        <Link
                          prefetch={false}
                          href={articlePath(String(article.slug))}
                          aria-current={
                            index === seriesIndex ? "page" : undefined
                          }
                          className={`flex min-h-11 items-start gap-3 py-3 text-sm leading-6 hover:text-brand-ink ${index === seriesIndex ? "font-medium text-brand-ink" : "text-muted-foreground"}`}
                        >
                          <span className="shrink-0 font-mono">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span>
                            {String(article.title)}
                            {index === seriesIndex ? "（正在阅读）" : ""}
                          </span>
                          {index !== seriesIndex && (
                            <ArticleLinkFeedback compact iconSize={14} />
                          )}
                        </Link>
                      </li>
                    ))}
                  </ol>
                  <Link
                    prefetch={false}
                    className="text-link mt-2"
                    href={seriesPath(String(series.slug))}
                  >
                    查看合集介绍 →
                  </Link>
                </nav>
              </details>
            ) : null}

            <div id="article-content" className="prose prose-neutral">
              {markdownContent ? (
                <MarkdownArticle
                  markdown={markdownContent}
                  title={String(post.title)}
                  images={images}
                  blogId={String(post.id)}
                  interactiveMode={
                    post.status === "published" && post.visibility === "public"
                      ? "view"
                      : canViewPrivateBlog(viewer)
                        ? "preview"
                        : "view"
                  }
                />
              ) : (
                lexicalFallback
              )}
            </div>

            <div className="monograph-finis" aria-hidden="true">
              <span className="monograph-finis__rule" />
              <span className="monograph-finis__mark">
                ∎ END OF DISPATCH · {dateStr}
              </span>
              <span className="monograph-finis__rule" />
            </div>

            {series ? (
              <nav aria-label={`${series.title}合集导航`} className="mb-12">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <Link
                    prefetch={false}
                    className="text-sm font-medium text-brand-ink"
                    href={seriesPath(String(series.slug))}
                  >
                    查看合集
                  </Link>
                  <span className="font-mono text-xs text-muted-foreground">
                    {seriesIndex + 1} / {seriesArticles.length}
                  </span>
                </div>
                {previousArticle || nextArticle ? (
                  <div className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2">
                    {previousArticle ? (
                      <Link
                        prefetch={false}
                        className="bg-card p-5 transition-colors hover:bg-accent/45"
                        href={articlePath(String(previousArticle.slug))}
                      >
                        <span className="block text-xs text-muted-foreground">
                          上一篇
                        </span>
                        <span className="mt-2 block text-sm font-medium leading-6">
                          {String(previousArticle.title ?? "未命名文章")}
                        </span>
                      </Link>
                    ) : (
                      <span className="hidden bg-card sm:block" />
                    )}
                    {nextArticle ? (
                      <Link
                        prefetch={false}
                        className="bg-card p-5 text-right transition-colors hover:bg-accent/45"
                        href={articlePath(String(nextArticle.slug))}
                      >
                        <span className="block text-xs text-muted-foreground">
                          下一篇
                        </span>
                        <span className="mt-2 block text-sm font-medium leading-6">
                          {String(nextArticle.title ?? "未命名文章")}
                        </span>
                      </Link>
                    ) : null}
                  </div>
                ) : null}
                {!nextArticle ? (
                  <p className="mt-4 text-sm leading-7 text-muted-foreground">
                    已读到合集当前最后一篇。
                    <Link
                      prefetch={false}
                      className="text-brand-ink underline underline-offset-4"
                      href="/blog"
                    >
                      看看其他文章 →
                    </Link>
                  </p>
                ) : null}
              </nav>
            ) : null}

            <div className="article-afterword">
              <div>
                {showPublicInteractions ? (
                  <Suspense
                    fallback={
                      <ShareActions
                        url={`${SITE_URL}${articlePath(String(post.slug))}`}
                        title={post.title}
                        summary={post.excerpt}
                      />
                    }
                  >
                    <ArticleInteractions
                      key={String(post.id)}
                      postId={String(post.id)}
                      shareUrl={`${SITE_URL}${articlePath(String(post.slug))}`}
                      shareTitle={post.title}
                      shareSummary={post.excerpt}
                      initialIsAdmin={admin}
                    />
                  </Suspense>
                ) : (
                  <ShareActions
                    url={`${SITE_URL}${articlePath(String(post.slug))}`}
                    title={post.title}
                    summary={post.excerpt}
                  />
                )}

                <aside className="mt-14 grid gap-4 border-y border-border py-7 sm:grid-cols-[8rem_1fr]">
                  <h2 className="font-sans text-lg font-medium">关于作者</h2>
                  <div>
                    <p className="text-sm leading-7 text-muted-foreground">
                      {authorBio}
                    </p>
                    <div className="flex flex-wrap gap-x-4">
                      <Link className="text-link" href="/about">
                        了解更多关于我 →
                      </Link>
                      <Link className="text-link" href="/projects">
                        查看开源实验 →
                      </Link>
                      <a
                        className="text-link"
                        href="/rss.xml"
                        type="application/rss+xml"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        RSS 订阅
                      </a>
                    </div>
                  </div>
                </aside>
                {linkedProjects.length > 0 && (
                  <nav className="mt-8" aria-label="相关项目">
                    <h2 className="font-sans text-lg font-medium">相关项目</h2>
                    <ul className="flex flex-wrap gap-x-4">
                      {linkedProjects.map((project) => (
                        <li key={project.id}>
                          <Link
                            className="text-link"
                            href={`/projects#${project.slug}`}
                          >
                            {project.title} →
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}
              </div>

              {recommendations.length > 0 ? (
                <section
                  aria-labelledby="related-heading"
                  className="mt-16 max-w-[var(--reading-width)] border-t border-border pt-8 md:mt-20"
                >
                  <div className="mb-2 flex items-end justify-between gap-4">
                    <div>
                      <p className="eyebrow">KEEP READING</p>
                      <h2
                        className="mt-3 font-sans text-2xl font-medium"
                        id="related-heading"
                      >
                        继续阅读
                      </h2>
                    </div>
                    <Link prefetch={false} className="text-link" href="/blog">
                      全部文章
                    </Link>
                  </div>
                  <div>
                    {recommendations.map((article) => (
                      <Link
                        prefetch={false}
                        className="group grid gap-3 border-b border-border py-6 sm:grid-cols-[1fr_auto]"
                        href={articlePath(String(article.slug))}
                        key={article.id}
                      >
                        <span>
                          <span className="block font-sans text-xl font-medium leading-snug transition-colors duration-200 group-hover:text-brand-ink">
                            {article.title}
                          </span>
                          <span className="mt-2 block text-sm text-muted-foreground">
                            {article.readingTime}
                          </span>
                        </span>
                        <ArrowUpRight
                          aria-hidden="true"
                          className="hidden transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 sm:block"
                          size={18}
                        />
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        </div>
      </article>
      {showBlogAgent && (
        <>
          {/* eslint-disable-next-line @next/next/no-css-tags -- 只在文章渲染 Agent 时加载专用样式。 */}
          <link rel="stylesheet" href="/blog-agent.css" precedence="blog-agent" />
          <BlogAgent
            key={String(post.slug)}
            articleSlug={String(post.slug)}
            articleTitle={String(post.title)}
          />
        </>
      )}
    </div>
  );
}
