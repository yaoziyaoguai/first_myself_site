/**
 * 安全解码 Next.js App Router 动态路由段中的 URL 编码别名（如中文文章/合集 slug）。
 * 遇到畸形百分号编码（如扫描器畸形请求）时返回 null，由路由层统一转为 404 而非抛出 500 URIError。
 */
export function decodeRouteSlug(rawSlug: string): string | null {
  try {
    const decoded = decodeURIComponent(rawSlug).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}
