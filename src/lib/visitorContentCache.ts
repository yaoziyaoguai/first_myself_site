import { cache } from "react";
import type { MetadataRoute } from "next";
import type { GlobalAfterChangeHook, PaginatedDocs, PayloadRequest, SelectType } from "payload";
import { buildBlogFrontendWhere } from "@/lib/blogVisibility";
import { bumpContentEpoch, createEpochCache, getContentEpoch } from "@/lib/cacheEpoch";
import { invalidateAfterCommit } from "@/lib/cacheTransactions";
import {
  buildSitemapEntries,
  renderRssFeed,
  type DiscoveryPost,
} from "@/lib/discovery";

/**
 * 访客视角的内容查询缓存（进程内 L1 内存 + Next.js L2 增量缓存双层架构）。
 *
 * 前台核心页面与公开订阅路由（首页/列表/文章详情/RSS/Sitemap）统一走共享访客数据缓存，
 * L1 以 `cacheEpoch` + 60 秒 TTL 驻留内存并提供并发 singleflight 合并，消除每次热请求的磁盘文件读取与 JSON 反序列化；
 * L2 用 `content` tag 失效，60 秒 revalidate 兜底（防钩子遗漏造成长期陈旧）。
 *
 * 安全边界：任何登录态（admin/editor/普通用户）都绕过缓存直接查库——
 * private 文章与草稿永远不会进入共享缓存；未登录查询固定使用访客 where + overrideAccess: false。
 *
 * 实现注（两条惰性加载边界，勿改回静态引入）：
 * 1. `next/cache`：集合/全局配置文件会 import 本模块，而 Payload CLI 在纯 node 环境加载配置。
 * 2. `@/lib/payload`：避免与集合配置形成求值期循环。
 */

async function getPayloadInstance() {
  const { getPayloadAPI } = await import("@/lib/payload");
  return getPayloadAPI();
}

const CACHE_TAG = "content";
const REVALIDATE_SECONDS = 60;
const L1_TTL_MS = REVALIDATE_SECONDS * 1_000;
const MAX_L1_ENTRIES_PER_QUERY = 128;

const BYPASS_CACHE = !!process.env.VITEST;

export async function revalidateVisitorContent(req?: PayloadRequest) {
  bumpContentEpoch();
  if (req) await invalidateAfterCommit(req, bumpContentEpoch);
  const { revalidateTag } = await import("next/cache");
  revalidateTag(CACHE_TAG, { expire: 0 });
}

// 首次启动时 Payload 通过 Local API 初始化全局配置和项目，此时没有 Next 请求上下文。
export async function revalidateSiteConfiguration(req: PayloadRequest) {
  if (req.payloadAPI === "local") {
    bumpContentEpoch();
    await invalidateAfterCommit(req, bumpContentEpoch);
  } else {
    await revalidateVisitorContent(req);
  }
}

export const revalidateVisitorGlobal: GlobalAfterChangeHook = async ({ doc, req }) => {
  await revalidateSiteConfiguration(req);
  return doc;
};

type MaybeViewer = Parameters<typeof buildBlogFrontendWhere>[0];

interface ListOpts {
  limit: number;
  depth: 0 | 1;
  sort?: string;
  seriesId?: number | string;
  summary?: true;
}

const articleIndexSelect = {
  slug: true,
  title: true,
  excerpt: true,
  publishedDate: true,
  readingTime: true,
  tags: true,
  series: true,
  seriesOrder: true,
} as const;

export type ArticleIndexRecord = {
  id: string | number;
  slug: string;
  title: string;
  excerpt: string;
  publishedDate: string;
  readingTime?: string | null;
  tags?: { tag?: string | null }[] | null;
  series?: unknown;
  seriesOrder?: number | null;
};

async function findBlogPostsDirect(opts: ListOpts, viewer: MaybeViewer = null) {
  const payload = await getPayloadInstance();
  return payload.find<"blog", SelectType>({
    collection: "blog",
    ...(!viewer && !BYPASS_CACHE ? { overrideAccess: false } : {}),
    where: {
      ...buildBlogFrontendWhere(viewer),
      ...(opts.seriesId !== undefined ? { series: { equals: opts.seriesId } } : {}),
    },
    sort: opts.sort,
    limit: opts.limit,
    depth: opts.depth,
    ...(opts.summary ? { select: articleIndexSelect } : {}),
  });
}

async function findBlogPostBySlugDirect(slug: string) {
  const payload = await getPayloadInstance();
  const result = await payload.find({
    collection: "blog",
    overrideAccess: false,
    where: { ...buildBlogFrontendWhere(null), slug: { equals: slug } },
    limit: 1,
  });
  return result.docs[0] ?? null;
}

function visitorQuery<Args extends unknown[], Result>(
  key: string,
  query: (...args: Args) => Promise<Result>,
) {
  const memory = createEpochCache<string, Result>(MAX_L1_ENTRIES_PER_QUERY, L1_TTL_MS);
  const readSnapshot = async (...args: Args) => ({
    epoch: getContentEpoch(),
    value: await query(...args),
  });
  let cached: typeof readSnapshot;

  return (...args: Args) => memory.load(JSON.stringify(args), async () => {
    if (!cached) {
      const { unstable_cache } = await import("next/cache");
      cached = unstable_cache(readSnapshot, [key], {
        tags: [CACHE_TAG],
        revalidate: REVALIDATE_SECONDS,
      });
    }
    // 标签失效由 Next 在请求结束时执行，旧查询还可能更晚写回磁盘。
    // 保持稳定的 L2 键，只采纳同一世代开始读取的数据。
    const snapshot = await cached(...args);
    if (snapshot.epoch !== getContentEpoch()) return query(...args);
    return snapshot.value;
  });
}

const findBlogPostsCached = visitorQuery("blog-posts-visitor", (opts: ListOpts) =>
  findBlogPostsDirect(opts),
);
const findBlogPostBySlugCached = visitorQuery(
  "blog-post-by-slug-visitor",
  findBlogPostBySlugDirect,
);

type PublicGlobal = "home" | "site-settings" | "about" | "contact";
function publicGlobal<Slug extends PublicGlobal>(slug: Slug) {
  const direct = async () => {
    const payload = await getPayloadInstance();
    return payload.findGlobal({ slug });
  };
  const cached = visitorQuery(`global-visitor-${slug}`, direct);
  return cache((viewer: MaybeViewer) => (viewer || BYPASS_CACHE ? direct() : cached()));
}

async function findProjectsDirect(limit: number) {
  const payload = await getPayloadInstance();
  return payload.find({ collection: "projects", sort: "sortOrder", limit, depth: 0 });
}
const findProjectsCached = visitorQuery("projects-visitor", findProjectsDirect);

async function findPublishedSeriesDirect(slug: string) {
  const payload = await getPayloadInstance();
  const { docs } = await payload.find({
    collection: "blog-series",
    where: { slug: { equals: slug }, status: { equals: "published" } },
    limit: 1,
    depth: 0,
  });
  return docs[0] ?? null;
}
const findPublishedSeriesCached = visitorQuery(
  "published-series-by-slug",
  findPublishedSeriesDirect,
);

async function buildRssFeedXmlDirect(): Promise<string> {
  const payload = await getPayloadInstance();
  const result = await payload.find({
    collection: "blog",
    ...(!BYPASS_CACHE ? { overrideAccess: false } : {}),
    where: buildBlogFrontendWhere(null),
    sort: "-publishedDate",
    limit: 100,
    depth: 0,
    select: {
      title: true,
      slug: true,
      excerpt: true,
      tags: true,
      contentMarkdown: true,
      publishedDate: true,
      status: true,
      visibility: true,
    },
  });
  return renderRssFeed(result.docs as unknown as DiscoveryPost[]);
}
const buildRssFeedXmlCached = visitorQuery(
  "rss-feed-xml-visitor",
  buildRssFeedXmlDirect,
);

async function buildSitemapEntriesDirect(): Promise<MetadataRoute.Sitemap> {
  const payload = await getPayloadInstance();
  const [result, series] = await Promise.all([
    payload.find({
      collection: "blog",
      ...(!BYPASS_CACHE ? { overrideAccess: false } : {}),
      where: buildBlogFrontendWhere(null),
      sort: "-publishedDate",
      limit: 1000,
      depth: 0,
      select: {
        slug: true,
        publishedDate: true,
        updatedAt: true,
        status: true,
        visibility: true,
      },
    }),
    payload.find({
      collection: "blog-series",
      where: { status: { equals: "published" } },
      sort: "sortOrder",
      limit: 100,
      depth: 0,
      select: {
        slug: true,
        status: true,
        updatedAt: true,
      },
    }),
  ]);
  return buildSitemapEntries(
    result.docs as unknown as DiscoveryPost[],
    series.docs,
  );
}
const buildSitemapEntriesCached = visitorQuery(
  "sitemap-entries-visitor",
  buildSitemapEntriesDirect,
);

export function findBlogPostsForViewer(viewer: MaybeViewer, opts: ListOpts) {
  return viewer || BYPASS_CACHE
    ? findBlogPostsDirect(opts, viewer)
    : findBlogPostsCached(opts);
}

export function findArticleIndexForViewer(viewer: MaybeViewer) {
  return findBlogPostsForViewer(viewer, {
    sort: "-publishedDate",
    limit: 500,
    depth: 1,
    summary: true,
  }) as Promise<PaginatedDocs<ArticleIndexRecord>>;
}

/** 单篇文章查询：登录态直查，访客走缓存 */
export async function findBlogPostBySlugForViewer(viewer: MaybeViewer, slug: string) {
  if (viewer || BYPASS_CACHE) {
    const payload = await getPayloadInstance();
    const result = await payload.find({
      collection: "blog",
      where: { ...buildBlogFrontendWhere(viewer), slug: { equals: slug } },
      limit: 1,
    });
    return result.docs[0] ?? null;
  }
  return findBlogPostBySlugCached(slug);
}

export const findHomeGlobalForViewer = publicGlobal("home");
export const findSiteSettingsForViewer = publicGlobal("site-settings");
export const findAboutGlobalForViewer = publicGlobal("about");
export const findContactGlobalForViewer = publicGlobal("contact");

export function findProjectsForViewer(viewer: MaybeViewer, limit = 4) {
  return viewer || BYPASS_CACHE ? findProjectsDirect(limit) : findProjectsCached(limit);
}

export const findPublishedSeriesBySlug = cache((viewer: MaybeViewer, slug: string) =>
  viewer || BYPASS_CACHE
    ? findPublishedSeriesDirect(slug)
    : findPublishedSeriesCached(slug),
);

export function findRssFeedXmlForVisitor(): Promise<string> {
  return BYPASS_CACHE ? buildRssFeedXmlDirect() : buildRssFeedXmlCached();
}

export async function findSitemapEntriesForVisitor(): Promise<MetadataRoute.Sitemap> {
  const entries = await (BYPASS_CACHE
    ? buildSitemapEntriesDirect()
    : buildSitemapEntriesCached());
  // unstable_cache JSON 反序列化会把 Date 转为 ISO 字符串，统一恢复为 Date 实例
  return entries.map((entry) => ({
    ...entry,
    ...(entry.lastModified ? { lastModified: new Date(entry.lastModified) } : {}),
  }));
}
