import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";
import { INTERACTIVE_HTML_ROUTE_HEADERS } from "./src/lib/interactive-html/headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "@base-ui/react"],
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.wangjinkun333.me" }],
        destination: "https://wangjinkun333.me/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Content Security Policy - 防止 XSS 和注入攻击
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; " +
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
              "style-src 'self' 'unsafe-inline'; " +
              "img-src 'self' data: https:; " +
              "font-src 'self'; " +
              "connect-src 'self' https:; " +
              "frame-ancestors 'none'; " +
              "base-uri 'self'; " +
              "form-action 'self';",
          },
          // 防止点击劫持（clickjacking）
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          // 防止 MIME 类型嗅探
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          // 防止反射型 XSS
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          // Referrer Policy
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          // Permissions Policy（之前叫 Feature Policy）
          {
            key: "Permissions-Policy",
            value:
              "geolocation=(), " +
              "microphone=(), " +
              "camera=(), " +
              "payment=(), " +
              "usb=(), " +
              "magnetometer=(), " +
              "gyroscope=(), " +
              "accelerometer=()",
          },
          // Strict Transport Security（HTTPS only）
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
        ],
      },
      // 交互 HTML 的精确路径策略：只有这两条专用响应放宽为可执行沙箱文档，
      // 其它 /api 与 /blog 路径继续使用上面的全站保护。后匹配的同名头覆盖前者。
      {
        source: "/api/blog/:id/interactive-html/:sha/view",
        headers: headerEntries(INTERACTIVE_HTML_ROUTE_HEADERS),
      },
      {
        source: "/api/blog/:id/interactive-html/:sha/preview",
        headers: headerEntries(INTERACTIVE_HTML_ROUTE_HEADERS),
      },
      {
        source: "/visuals/:path*",
        headers: [
          {
            // 无内容 hash 的静态视觉图不设 1 年 immutable，避免更新图谱后旧访客长期无法重新校验
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
};

function headerEntries(headers: Record<string, string>) {
  return Object.entries(headers).map(([key, value]) => ({ key, value }));
}

const payloadConfig = withPayload(nextConfig);

export default {
  ...payloadConfig,
  async headers() {
    // Payload 只在后台根据客户端提示决定主题。全站 Critical-CH 会让 Chrome 重发首次文档请求。
    const rules = await payloadConfig.headers!();
    return rules.map((rule) =>
      rule.source === "/:path*" &&
      rule.headers.every(({ value }) => value === "Sec-CH-Prefers-Color-Scheme")
        ? { ...rule, source: "/admin/:path*" }
        : rule,
    );
  },
} satisfies NextConfig;
