import type { ArticleIndexEntry } from "@/components/ArticleIndex";
import { articleTags } from "@/lib/articleDiscovery";
import {
  buildSeriesCollections,
  type BlogSeriesCollection,
} from "@/lib/blogSeries";
import { summarizeExcerpt } from "@/lib/discovery";
import { formatSiteDate } from "@/lib/siteDate";
import type { ArticleIndexRecord } from "@/lib/visitorContentCache";

type ArchiveDerivedViewModel = {
  articles: ArticleIndexEntry[];
  collections: BlogSeriesCollection[];
};

const archiveViewModelCache = new WeakMap<
  readonly ArticleIndexRecord[],
  ArchiveDerivedViewModel
>();

const commandSearchJsonCache = new WeakMap<
  readonly ArticleIndexRecord[],
  Uint8Array<ArrayBuffer>
>();

const textEncoder = new TextEncoder();

// 同一批访客数据复用派生结果，替换 docs 后不再持有旧数组。
export function getArchiveDerivedViewModel(
  docs: readonly ArticleIndexRecord[],
): ArchiveDerivedViewModel {
  const cached = archiveViewModelCache.get(docs);
  if (cached) return cached;

  const collections = buildSeriesCollections(docs);
  const articles: ArticleIndexEntry[] = docs.map((post) => ({
    id: String(post.id),
    slug: String(post.slug),
    title: String(post.title),
    excerpt: summarizeExcerpt(post.excerpt, 170),
    date: formatSiteDate(post.publishedDate),
    publishedDate: post.publishedDate,
    readingTime: post.readingTime,
    tags: articleTags(post.tags),
  }));

  const derived: ArchiveDerivedViewModel = { articles, collections };
  archiveViewModelCache.set(docs, derived);
  return derived;
}

export function getSerializedCommandArticleIndex(
  docs: readonly ArticleIndexRecord[],
): Uint8Array<ArrayBuffer> {
  const cached = commandSearchJsonCache.get(docs);
  if (cached) return cached;

  const payload = docs.map((post) => ({
    slug: String(post.slug),
    title: String(post.title),
    excerpt: summarizeExcerpt(post.excerpt, 170),
    tags: articleTags(post.tags),
  }));
  const bytes = textEncoder.encode(JSON.stringify(payload));
  commandSearchJsonCache.set(docs, bytes);
  return bytes;
}
