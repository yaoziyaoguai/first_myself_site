import { createOpenGraphImage } from "@/lib/openGraphImage";
import { formatSiteDate } from "@/lib/siteDate";
import { findBlogPostBySlugForViewer } from "@/lib/visitorContentCache";

export const alt = "精密工程志文章分享图";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function ArticleOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  // Next.js 16 元数据图片路由编译为 App Route Handler，框架在进入 handler 前已将动态段解码一次；
  // 此处不得再次执行 decodeURIComponent，避免 percent-100% 触发 URIError 或 literal-%20 被二次解码。
  const { slug } = await params;
  const normalizedSlug = slug.trim();
  const article = normalizedSlug
    ? await findBlogPostBySlugForViewer(null, normalizedSlug)
    : null;
  if (!article) {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const date = article.publishedDate ? formatSiteDate(article.publishedDate) : "";
  const detail = [date, article.readingTime].filter(Boolean).join(" · ");
  return createOpenGraphImage(
    article.title,
    detail,
    "public, max-age=0, must-revalidate",
  );
}
