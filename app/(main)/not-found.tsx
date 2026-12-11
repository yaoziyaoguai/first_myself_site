import Link from "next/link";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { RefreshMissingArticle } from "@/components/IntentPrefetchController";
import { articlePath } from "@/lib/discovery";
import { findArticleIndexForViewer } from "@/lib/visitorContentCache";

export default async function NotFound() {
  const { docs } = await findArticleIndexForViewer(null);
  const recent = docs.slice(0, 3);

  return (
    <section className="site-shell page-space" aria-labelledby="missing-title">
      <RefreshMissingArticle recentPaths={recent.map((post) => articlePath(post.slug))} />
      <header className="page-header site-message tech-grid-backdrop">
        <div className="optical-fault-badge" aria-hidden="true">
          <span className="optical-fault-dot" />
          <span>SIGNAL LOST // HTTP 404 · BEAM UNLOCKED</span>
        </div>
        <p className="eyebrow mt-5">404 · NOT FOUND</p>
        <h1 id="missing-title">这篇笔记不存在或已撤回</h1>
        <p>链接可能已失效。你可以从文章列表继续阅读。</p>
      </header>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Link prefetch={false} className="primary-link" href="/blog">
          返回文章列表 →
        </Link>
        <Link prefetch={false} className="text-link" href="/">
          回到首页
        </Link>
      </div>
      {docs.length > 0 && (
        <nav
          aria-label="最近公开文章"
          className="mt-12 max-w-2xl border-t border-border pt-6"
        >
          <p className="eyebrow">RECENT DISPATCHES</p>
          <h2 className="section-title mt-3">最近公开文章</h2>
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {recent.map((post, index) => (
              <li key={post.id}>
                <Link
                  prefetch={false}
                  className="group flex min-h-12 items-center justify-between gap-4 py-3 text-sm font-medium transition-colors hover:text-brand-ink"
                  href={articlePath(String(post.slug))}
                >
                  <span className="flex items-baseline gap-3">
                    <span
                      aria-hidden="true"
                      className="font-mono text-xs text-muted-foreground"
                    >
                      0{index + 1}
                    </span>
                    <span>{post.title}</span>
                  </span>
                  <ArticleLinkFeedback compact iconSize={14} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </section>
  );
}
