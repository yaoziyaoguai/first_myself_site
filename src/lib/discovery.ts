import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";
import { articleTags } from "@/lib/articleDiscovery";
import type { Metadata, MetadataRoute } from "next";
import { SITE_URL, siteDefaults } from "@/content/siteDefaults";

export { SITE_URL };
export const OG_DEFAULT_PATH = "/og-default.png";

export type DiscoveryPost = {
  title?: unknown;
  slug?: unknown;
  excerpt?: unknown;
  publishedDate?: unknown;
  updatedAt?: unknown;
  status?: unknown;
  visibility?: unknown;
  tags?: { tag?: string | null }[] | null;
  contentMarkdown?: string | null;
};

export type DiscoverySeries = {
  slug?: unknown;
  status?: unknown;
  updatedAt?: unknown;
};

type ArticleDiscoveryInput = {
  title: string;
  slug: string;
  description: string;
  publishedDate?: string | null;
  updatedAt?: string | null;
  imageUrl?: string | null;
  publicImage?: boolean;
  tags?: string[];
};

const MAIN_ROUTES = ["", "/about", "/projects", "/blog", "/contact"];

function isPublicPost(post: DiscoveryPost): boolean {
  return (
    post.status === "published" &&
    post.visibility === "public" &&
    typeof post.slug === "string" &&
    post.slug.trim().length > 0
  );
}

function isPublicSeries(series: DiscoverySeries): boolean {
  return (
    series.status === "published" &&
    typeof series.slug === "string" &&
    series.slug.trim().length > 0
  );
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function articlePath(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`;
}

export function seriesPath(slug: string): string {
  return `/blog/series/${encodeURIComponent(slug)}`;
}

function coverImageUrl(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const image = new URL(value, SITE_URL);
    if (image.protocol === "http:" || image.protocol === "https:") return image.toString();
  } catch {
    return;
  }
}

export function buildArticleMetadata(
  input: ArticleDiscoveryInput,
): Metadata {
  const path = articlePath(input.slug);
  const shareTitle = `${input.title} | Jinkun Wang`;
  const cover = coverImageUrl(input.imageUrl);
  const image = cover ?? (input.publicImage ? undefined : `${SITE_URL}${OG_DEFAULT_PATH}`);

  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: path },
    openGraph: {
      title: shareTitle,
      description: input.description,
      type: "article",
      locale: "zh_CN",
      siteName: "Jinkun Wang",
      url: `${SITE_URL}${path}`,
      authors: [`${SITE_URL}/about`],
      ...(input.publishedDate ? { publishedTime: input.publishedDate } : {}),
      ...(input.updatedAt ? { modifiedTime: input.updatedAt } : {}),
      ...(input.tags?.length ? { tags: input.tags } : {}),
      ...(image ? {
        images: [{
          url: image,
          alt: input.title,
          ...(!cover ? { width: 1200, height: 630, type: "image/png" } : {}),
        }],
      } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description: input.description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export function buildArticleJsonLd(input: ArticleDiscoveryInput) {
  const url = `${SITE_URL}${articlePath(input.slug)}`;
  const image = coverImageUrl(input.imageUrl) ?? `${SITE_URL}${OG_DEFAULT_PATH}`;

  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: input.title,
    description: input.description,
    inLanguage: "zh-CN",
    url,
    mainEntityOfPage: url,
    image,
    ...(input.tags?.length ? { keywords: input.tags } : {}),
    ...(input.publishedDate ? { datePublished: input.publishedDate } : {}),
    ...(input.updatedAt ? { dateModified: input.updatedAt } : {}),
    author: {
      "@type": "Person",
      name: "Jinkun Wang",
      url: `${SITE_URL}/about`,
    },
    publisher: {
      "@type": "Person",
      name: "Jinkun Wang",
      url: SITE_URL,
    },
    isPartOf: {
      "@type": "WebSite",
      name: "Jinkun Wang",
      url: SITE_URL,
    },
  };
}

export function buildSiteJsonLd() {
  const personId = `${SITE_URL}/#person`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Person",
        "@id": personId,
        name: siteDefaults.identity.name,
        url: `${SITE_URL}/about`,
        description: siteDefaults.identity.bio,
        sameAs: ["https://github.com/yaoziyaoguai"],
        knowsAbout: siteDefaults.home.directions.map((item) => item.label),
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "Jinkun Wang",
        url: SITE_URL,
        description: siteDefaults.identity.bio,
        inLanguage: "zh-CN",
        author: { "@id": personId },
      },
    ],
  };
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function summarizeExcerpt(value: unknown, limit = 180): string {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

export function buildSitemapEntries(
  posts: DiscoveryPost[],
  series: DiscoverySeries[] = [],
): MetadataRoute.Sitemap {
  const staticEntries: MetadataRoute.Sitemap = MAIN_ROUTES.map((path) => ({
    url: `${SITE_URL}${path || "/"}`,
    changeFrequency: path === "" ? "weekly" : "monthly",
    priority: path === "" ? 1 : path === "/blog" ? 0.9 : 0.7,
  }));

  const postEntries: MetadataRoute.Sitemap = posts
    .filter(isPublicPost)
    .map((post) => ({
      url: `${SITE_URL}${articlePath(String(post.slug))}`,
      lastModified:
        typeof post.updatedAt === "string"
          ? new Date(post.updatedAt)
          : typeof post.publishedDate === "string"
            ? new Date(post.publishedDate)
          : undefined,
      changeFrequency: "monthly",
      priority: 0.8,
    }));

  const seriesEntries: MetadataRoute.Sitemap = series
    .filter(isPublicSeries)
    .map((item) => ({
      url: `${SITE_URL}${seriesPath(String(item.slug))}`,
      lastModified:
        typeof item.updatedAt === "string" ? new Date(item.updatedAt) : undefined,
      changeFrequency: "monthly",
      priority: 0.75,
    }));

  return [...staticEntries, ...seriesEntries, ...postEntries];
}

function extractTopH2Headings(markdown: string, maxHeadings = 6): string[] {
  const headings: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length && headings.length < maxHeadings; i++) {
    const line = lines[i]!;
    const fenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const ch = marker[0]!;
      if (!fenceChar) {
        fenceChar = ch;
        fenceLen = marker.length;
        continue;
      }
      if (
        ch === fenceChar &&
        marker.length >= fenceLen &&
        /^[ \t]*$/.test(line.slice(fenceMatch[0].length))
      ) {
        fenceChar = "";
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar) continue;

    const atxMatch = line.match(/^[ \t]{0,3}##[ \t]+(.+?)[ \t]*#*[ \t]*$/);
    if (atxMatch) {
      const rawHeading = atxMatch[1]!.trim();
      if (!rawHeading) continue;
      // 仅在标题含行内 Markdown 标记时对单行调用 fromMarkdown，跳过全文代码块与大表 AST 解析
      const plain = /[`*_[\\<&]/.test(rawHeading)
        ? toString(fromMarkdown(`## ${rawHeading}`), { includeHtml: false }).trim()
        : rawHeading;
      if (plain) headings.push(plain);
    }
  }
  return headings;
}

export function renderRssFeed(posts: DiscoveryPost[]): string {
  const items = posts
    .filter(isPublicPost)
    .map((post) => {
      const title = typeof post.title === "string" ? post.title : "未命名文章";
      const excerpt = typeof post.excerpt === "string" ? post.excerpt.trim() : "";
      const headings = post.contentMarkdown
        ? extractTopH2Headings(post.contentMarkdown, 6)
        : [];
      const categories = articleTags(post.tags).map((tag) => `      <category>${escapeXml(tag)}</category>`);
      const description = `<p>${escapeXml(excerpt)}</p>` +
        (headings.length ? `<ul>${headings.map((heading) => `<li>${escapeXml(heading)}</li>`).join("")}</ul>` : "");
      const link = `${SITE_URL}${articlePath(String(post.slug))}`;
      const date =
        typeof post.publishedDate === "string"
          ? new Date(post.publishedDate).toUTCString()
          : new Date(0).toUTCString();

      return [
        "    <item>",
        `      <title>${escapeXml(title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid>${escapeXml(link)}</guid>`,
        `      <description>${escapeXml(description)}</description>`,
        `      <pubDate>${escapeXml(date)}</pubDate>`,
        ...categories,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Jinkun Wang · 学习笔记</title>",
    `    <link>${SITE_URL}</link>`,
    `    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />`,
    "    <description>数据工程、AI 评测与 Agent 系统的学习记录。</description>",
    "    <language>zh-CN</language>",
    items,
    "  </channel>",
    "</rss>",
  ].join("\n");
}
