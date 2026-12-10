import { ArticleBackLink } from "@/components/ArticleBackLink";
import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { cache, type ComponentProps } from "react";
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
import { RichText } from "@payloadcms/richtext-lexical/react";
import { defaultJSXConverters } from "@payloadcms/richtext-lexical/react";
import { CommentSection } from "@/components/CommentSection";
import { LikeButton } from "@/components/LikeButton";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import { ArticleReadingNav } from "@/components/ArticleReadingNav";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { BlogAgent } from "@/components/blog-agent/BlogAgent";
import { ShareActions } from "@/components/ShareActions";
import { HashAnchorScroller } from "@/components/HashAnchorScroller";
import { SITE_URL, siteDefaults } from "@/content/siteDefaults";
import { canShowBlogAgent } from "@/lib/blog-agent/config";
import { articleTags, relatedArticles } from "@/lib/articleDiscovery";
import type { ArticleCover } from "@/lib/articleStructure";
import { resolveText } from "@/lib/contentFallback";
import { formatSiteDate } from "@/lib/siteDate";
import {
  buildArticleJsonLd,
  buildArticleMetadata,
  serializeJsonLd,
} from "@/lib/discovery";
import {
  populatedSeries,
  sortSeriesArticles,
  type SeriesArticle,
} from "@/lib/blogSeries";
import { articleTitleTransitionName } from "@/lib/viewTransitions";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
}

function readCoverImage(value: unknown): ArticleCover | undefined {
  if (!value || typeof value !== "object" || !("url" in value) || typeof value.url !== "string") return;
  return {
    url: value.url,
    width: "width" in value && typeof value.width === "number" ? value.width : undefined,
    height: "height" in value && typeof value.height === "number" ? value.height : undefined,
  };
}

// generateMetadata 与页面组件在同一次渲染中都会读取文章。只用稳定的 slug
// 作为 cache key，认证信息在函数内部读取，避免 viewer 对象引用导致去重失效。
const getArticlePageData = cache(async (decodedSlug: string) => {
  const viewer = await getCurrentUser();
  const post = await findBlogPostBySlugForViewer(viewer, decodedSlug);
  return { viewer, post };
});

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  // metadata 同样要按登录态决定 where：作者本人访问 private 文章时，
  // 应该拿到真实标题/摘要，而不是「文章未找到」。
  const { post } = await getArticlePageData(slug);

  // 站点默认描述
  const defaultDescription = siteDefaults.blog.description;
  // 使用文章摘要，缺失时回退到默认描述
  const description = post?.excerpt || defaultDescription;

  if (!post) {
    return {
      title: "文章未找到",
      description: defaultDescription,
    };
  }

  return buildArticleMetadata({
    title: post.title,
    slug: post.slug,
    description,
    publishedDate: post.publishedDate,
    updatedAt: post.updatedAt,
    imageUrl: readCoverImage(post.coverImage)?.url,
    publicImage: post.status === "published" && post.visibility === "public",
    tags: articleTags(post.tags),
  });
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  // 详情页同样基于登录态构造可见性过滤：
  // - 未登录 / 普通用户：只能直接访问 published + public 的文章，private 一律 404
  // - admin / editor：可以直接访问 published 的 private 文章
  // 草稿（status != published）即使是作者也不在前台展示，符合 publish 工作流；
  // 后台编辑入口在 admin UI（下方 editUrl 提供快捷跳转）。
  const { viewer, post } = await getArticlePageData(slug);

  if (!post) {
    notFound();
  }

  // 检查是否为 Admin
  const admin = viewer?.role === "admin";
  const editUrl =
    admin && post.id ? `/admin/collections/blog/${post.id}` : null;

  const tags = articleTags(post.tags);
  const dateStr = formatSiteDate(post.publishedDate).replaceAll("-", ".");
  const showPublicInteractions = canUsePublicInteractions(post.visibility);
  const markdownContent =
    typeof post.contentMarkdown === "string" ? post.contentMarkdown.trim() : "";
  const showBlogAgent = Boolean(
    showPublicInteractions && markdownContent && canShowBlogAgent(),
  );
  const series = populatedSeries(post.series);
  const [seriesResult, settings, projects, nonSeriesIndex] = await Promise.all([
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
  const publicIndex = series
    ? nextArticle
      ? null
      : await findArticleIndexForViewer(null)
    : nonSeriesIndex;
  const recommendations = publicIndex
    ? relatedArticles(publicIndex.docs, post, new Set(seriesArticles.map(({ id }) => String(id))))
    : [];
  const authorBio = resolveText(settings?.bioShort, siteDefaults.identity.role);
  const linkedProjects = (projects?.docs ?? []).filter((project) =>
    (project.relatedArticles as (string | number)[] | undefined)?.some((id) => String(id) === String(post.id)),
  );
  const articleJsonLd = buildArticleJsonLd({
    title: post.title,
    slug: post.slug,
    description: post.excerpt || siteDefaults.blog.description,
    publishedDate: post.publishedDate,
    updatedAt: post.updatedAt,
    imageUrl: readCoverImage(post.coverImage)?.url,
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
        <ArticleBackLink key={post.slug} pathname={`/blog/${post.slug}`} className="text-link article-back" />

        <header className="reading-header">
          {series ? (
            <Link
              prefetch={false}
              className="article-series-link"
              href={`/blog/series/${series.slug}`}
            >
              {series.title}
              {seriesIndex >= 0 ? ` · 第 ${seriesIndex + 1} 篇` : ""}
            </Link>
          ) : null}
          <div className="flex items-start justify-between gap-4">
            <h1
              style={{
                viewTransitionName: articleTitleTransitionName(
                  String(post.slug),
                ),
              }}
            >
              {post.title}
            </h1>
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
                          href={`/blog/${String(article.slug)}`}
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
                          {index !== seriesIndex && <ArticleLinkFeedback compact iconSize={14} />}
                        </Link>
                      </li>
                    ))}
                  </ol>
                  <Link
                    prefetch={false}
                    className="text-link mt-2"
                    href={`/blog/series/${series.slug}`}
                  >
                    查看合集介绍 →
                  </Link>
                </nav>
              </details>
            ) : null}

            {/* 文章内容渲染 - 优先使用 Markdown，回退到 RichText */}
            <div id="article-content" className="prose prose-neutral">
              {markdownContent ? (
                <MarkdownArticle
                  markdown={markdownContent}
                  title={String(post.title)}
                  cover={readCoverImage(post.coverImage)}
                  blogId={String(post.id)}
                  interactiveMode={
                    // 只有作者级身份能看到非公开文章的预览；公开文章走 view。
                    post.status === "published" &&
                    post.visibility === "public"
                      ? "view"
                      : canViewPrivateBlog(viewer)
                        ? "preview"
                        : "view"
                  }
                />
              ) : (
                <RichText
                  data={post.content as ComponentProps<typeof RichText>["data"]}
                  converters={defaultJSXConverters}
                />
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
              <nav
                aria-label={`${series.title}合集导航`}
                className="mb-12"
              >
                <div className="mb-4 flex items-center justify-between gap-4">
                  <Link
                    prefetch={false}
                    className="text-sm font-medium text-brand-ink"
                    href={`/blog/series/${series.slug}`}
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
                        href={`/blog/${String(previousArticle.slug)}`}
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
                        href={`/blog/${String(nextArticle.slug)}`}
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

            <div>
              <ShareActions url={`${SITE_URL}/blog/${post.slug}`} title={post.title} summary={post.excerpt}>
                {showPublicInteractions && (
                  <LikeButton targetId={String(post.id)} targetType="blog" size="sm" />
                )}
              </ShareActions>

              {showPublicInteractions ? (
                <div className="mt-10">
                  <CommentSection
                    targetId={String(post.id)}
                    targetType="blog"
                    initialIsAdmin={admin}
                  />
                </div>
              ) : null}

              <aside className="mt-14 grid gap-4 border-y border-border py-7 sm:grid-cols-[8rem_1fr]">
                <h2 className="font-sans text-lg font-medium">关于作者</h2>
                <div>
                  <p className="text-sm leading-7 text-muted-foreground">{authorBio}</p>
                  <div className="flex flex-wrap gap-x-4">
                    <Link className="text-link" href="/about">了解更多关于我 →</Link>
                    <Link className="text-link" href="/projects">查看开源实验 →</Link>
                    <Link className="text-link" href="/rss.xml">RSS 订阅</Link>
                  </div>
                </div>
              </aside>
              {linkedProjects.length > 0 && (
                <nav className="mt-8" aria-label="相关项目">
                  <h2 className="font-sans text-lg font-medium">相关项目</h2>
                  <ul className="flex flex-wrap gap-x-4">
                    {linkedProjects.map((project) => (
                      <li key={project.id}><Link className="text-link" href={`/projects#${project.slug}`}>{project.title} →</Link></li>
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
                      href={`/blog/${article.slug}`}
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
