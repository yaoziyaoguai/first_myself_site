import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cacheMaps: [] as Array<Map<string, unknown>>,
  currentUser: vi.fn(),
  findPost: vi.fn(),
  findPosts: vi.fn(),
  findIndex: vi.fn(),
  findSettings: vi.fn(),
  findProjects: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => {
      const values = new Map<string, unknown>();
      mocks.cacheMaps.push(values);
      return ((...args: Parameters<T>) => {
        const key = JSON.stringify(args);
        if (!values.has(key)) values.set(key, fn(...args));
        return values.get(key);
      }) as unknown as T;
    },
  };
});

vi.mock("next/navigation", () => ({ notFound: mocks.notFound, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ prefetch, onNavigate, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    prefetch?: boolean;
    onNavigate?: unknown;
  }) => (
    <a data-prefetch={String(prefetch)} data-navigate={String(Boolean(onNavigate))} {...props}>{children}</a>
  ),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.currentUser }));
vi.mock("@/lib/visitorContentCache", () => ({
  findBlogPostBySlugForViewer: mocks.findPost,
  findBlogPostsForViewer: mocks.findPosts,
  findArticleIndexForViewer: mocks.findIndex,
  findSiteSettingsForViewer: mocks.findSettings,
  findProjectsForViewer: mocks.findProjects,
}));
vi.mock("@/lib/blog-agent/config", () => ({ canShowBlogAgent: () => true }));
vi.mock("@payloadcms/richtext-lexical/react", () => ({
  defaultJSXConverters: {},
  RichText: () => <div data-testid="rich-text" />,
}));
vi.mock("@/components/MarkdownArticle", () => ({
  MarkdownArticle: ({ markdown }: { markdown: string }) => (
    <div data-testid="markdown-article">{markdown}</div>
  ),
}));
vi.mock("@/components/ArticleInteractions", () => ({
  ArticleInteractions: ({ postId }: { postId: string }) => (
    <div data-testid="article-interactions" data-post-id={postId}>
      <div data-testid="likes" />
      <div data-testid="comments" />
    </div>
  ),
}));
vi.mock("@/components/blog-agent/BlogAgent", () => ({
  BlogAgent: () => <div data-testid="blog-agent" />,
}));
vi.mock("@/components/ShareActions", () => ({
  ShareActions: ({ children }: { children: React.ReactNode }) => <div data-testid="share-actions">{children}</div>,
}));
vi.mock("@/components/HashAnchorScroller", () => ({
  HashAnchorScroller: () => null,
}));

import BlogPostPage, {
  generateMetadata,
} from "@/app/(main)/blog/[slug]/page";

const basePost = {
  id: 10,
  title: "让 Agent 安全执行本地命令",
  slug: "agent-local-command",
  excerpt: "一篇真实技术文章",
  publishedDate: "2026-08-23T00:00:00.000Z",
  updatedAt: "2026-08-24T00:00:00.000Z",
  readingTime: "约 7 分钟",
  visibility: "public",
  status: "published",
  tags: [{ tag: "Agent" }],
  coverImage: null,
  contentMarkdown: "# 正文",
  content: null,
  series: null,
};

const props = {
  params: Promise.resolve({ slug: encodeURIComponent(basePost.slug) }),
};

async function renderArticle() {
  const page = await BlogPostPage(props);
  render(<><header className="site-nav" />{page}</>);
}

describe("blog article page delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class {
      observe = vi.fn();
      disconnect = vi.fn();
    });
    for (const values of mocks.cacheMaps) values.clear();
    mocks.currentUser.mockResolvedValue(null);
    mocks.findPost.mockResolvedValue(basePost);
    mocks.findSettings.mockResolvedValue({ bioShort: "后台作者介绍" });
    mocks.findProjects.mockResolvedValue({ docs: [] });
    mocks.findIndex.mockResolvedValue({
      docs: [
        basePost,
        { ...basePost, id: 11, slug: "related-a", title: "相关文章 A" },
        { ...basePost, id: 12, slug: "related-b", title: "相关文章 B" },
        { ...basePost, id: 13, slug: "related-c", title: "相关文章 C" },
      ],
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shares one slug-keyed article read between metadata and page rendering", async () => {
    const metadata = await generateMetadata(props);
    await renderArticle();

    expect(metadata.title).toBe(basePost.title);
    expect(metadata.alternates?.canonical).toBe(`/blog/${basePost.slug}`);
    expect(mocks.currentUser).toHaveBeenCalledTimes(1);
    expect(mocks.findPost).toHaveBeenCalledTimes(1);
    expect(mocks.findPost).toHaveBeenCalledWith(null, basePost.slug);
    expect(mocks.findIndex).toHaveBeenCalledWith(null);
    expect(screen.getByText("后台作者介绍")).toBeInTheDocument();
    expect(screen.getByTestId("markdown-article")).toHaveTextContent("# 正文");
    expect(screen.queryByTestId("rich-text")).not.toBeInTheDocument();
    expect(screen.getByTestId("blog-agent")).toBeInTheDocument();
    expect(screen.getByTestId("likes")).toBeInTheDocument();
    expect(screen.getByTestId("comments")).toBeInTheDocument();
    expect(document.querySelector('script[type="application/ld+json"]')?.textContent)
      .toContain('"@type":"BlogPosting"');
  });

  it("launches findArticleIndexForViewer concurrently with settings and projects for non-series articles", async () => {
    let resolveSettings!: (value: { bioShort: string }) => void;
    let resolveProjects!: (value: { docs: never[] }) => void;

    mocks.findSettings.mockImplementationOnce(
      () => new Promise((resolve) => { resolveSettings = resolve; }),
    );
    mocks.findProjects.mockImplementationOnce(
      () => new Promise((resolve) => { resolveProjects = resolve; }),
    );

    const pagePromise = BlogPostPage(props);
    // 等待 getArticlePageData resolve 后进入首轮 Promise.all
    await new Promise((resolve) => setTimeout(resolve, 0));

    // 在 settings 与 projects 尚未 resolve 前，findArticleIndexForViewer 必须已并发启动
    expect(mocks.findSettings).toHaveBeenCalledTimes(1);
    expect(mocks.findProjects).toHaveBeenCalledTimes(1);
    expect(mocks.findIndex).toHaveBeenCalledTimes(1);

    resolveSettings({ bioShort: "并发作者介绍" });
    resolveProjects({ docs: [] });
    await pagePromise;
  });

  it("keeps not-found metadata and page behavior on one shared null read", async () => {
    mocks.findPost.mockResolvedValue(null);

    await expect(generateMetadata(props)).resolves.toMatchObject({
      title: "文章未找到",
    });
    await expect(BlogPostPage(props)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.findPost).toHaveBeenCalledTimes(1);
    expect(mocks.findPosts).not.toHaveBeenCalled();
  });

  it("preserves private author rendering and the RichText fallback", async () => {
    const privatePost = {
      ...basePost,
      visibility: "private",
      contentMarkdown: "",
      content: { root: { children: [] } },
    };
    mocks.currentUser.mockResolvedValue({ id: 1, role: "admin" });
    mocks.findPost.mockResolvedValue(privatePost);

    await renderArticle();

    expect(mocks.findPost).toHaveBeenCalledWith(
      { id: 1, role: "admin" },
      basePost.slug,
    );
    expect(screen.getByRole("link", { name: "编辑" })).toHaveAttribute(
      "href",
      "/admin/collections/blog/10",
    );
    expect(screen.getByTestId("rich-text")).toBeInTheDocument();
    expect(screen.queryByTestId("blog-agent")).not.toBeInTheDocument();
    expect(screen.queryByTestId("likes")).not.toBeInTheDocument();
    expect(screen.queryByTestId("comments")).not.toBeInTheDocument();
  });

  it("lets an editor read a private article without exposing the admin-only edit link", async () => {
    const editor = { id: 2, role: "editor" };
    mocks.currentUser.mockResolvedValue(editor);
    mocks.findPost.mockResolvedValue({ ...basePost, visibility: "private" });

    await renderArticle();

    expect(mocks.findPost).toHaveBeenCalledWith(editor, basePost.slug);
    expect(screen.queryByRole("link", { name: "编辑" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("blog-agent")).not.toBeInTheDocument();
    expect(screen.queryByTestId("likes")).not.toBeInTheDocument();
    expect(screen.queryByTestId("comments")).not.toBeInTheDocument();
  });

  it("keeps public interactions for an ordinary logged-in viewer", async () => {
    const viewer = { id: 3, role: "viewer" };
    mocks.currentUser.mockResolvedValue(viewer);

    await renderArticle();

    expect(mocks.findPost).toHaveBeenCalledWith(viewer, basePost.slug);
    expect(screen.queryByRole("link", { name: "编辑" })).not.toBeInTheDocument();
    expect(screen.getByTestId("blog-agent")).toBeInTheDocument();
    expect(screen.getByTestId("likes")).toBeInTheDocument();
    expect(screen.getByTestId("comments")).toBeInTheDocument();
  });

  it("uses the constrained series query and disables prefetch on every rendered series link", async () => {
    const series = {
      id: 7,
      title: "Agent Runtime",
      slug: "agent-runtime",
      description: "按顺序阅读",
      status: "published",
    };
    const articles = [
      { ...basePost, id: 9, slug: "previous", title: "上一篇", seriesOrder: 1 },
      { ...basePost, series, seriesOrder: 2 },
      { ...basePost, id: 11, slug: "next", title: "下一篇", seriesOrder: 3 },
    ];
    mocks.findPost.mockResolvedValue({ ...basePost, series, seriesOrder: 2 });
    mocks.findPosts.mockResolvedValue({ docs: articles });

    await renderArticle();

    expect(mocks.findPosts).toHaveBeenCalledWith(null, {
      seriesId: 7,
      limit: 500,
      summary: true,
      depth: 0,
    });
    expect(mocks.findPosts).toHaveBeenCalledTimes(1);
    expect(mocks.findIndex).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "继续阅读" }))
      .not.toBeInTheDocument();
    for (const link of screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/blog"))) {
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
    const next = screen.getAllByRole("link", { name: /下一篇/ }).at(-1);
    expect(next).toHaveAttribute("href", "/blog/next");
  });

  it("disables prefetch on related-reading links and caps them at three", async () => {
    await renderArticle();

    const links = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/blog"));
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
    expect(screen.getByRole("link", { name: /相关文章 A/ }))
      .toHaveAttribute("href", "/blog/related-a");
    expect(screen.queryByRole("link", { name: /Agent 安全执行/ }))
      .not.toBeInTheDocument();
  });

  it("decodes percent-encoded Chinese article slugs and returns 404 for malformed percent-encoding", async () => {
    const chinesePost = {
      ...basePost,
      slug: "深入理解-agent-运行时",
      title: "深入理解 Agent 运行时",
    };
    mocks.findPost.mockImplementation(async (_viewer: unknown, queriedSlug: string) =>
      queriedSlug === chinesePost.slug ? chinesePost : null,
    );

    const encodedProps = {
      params: Promise.resolve({ slug: encodeURIComponent(chinesePost.slug) }),
    };
    const metadata = await generateMetadata(encodedProps);
    expect(metadata.title).toBe(chinesePost.title);
    expect(metadata.alternates?.canonical).toBe(
      `/blog/${encodeURIComponent(chinesePost.slug)}`,
    );

    const page = await BlogPostPage(encodedProps);
    render(<><header className="site-nav" />{page}</>);
    expect(mocks.findPost).toHaveBeenCalledTimes(1);
    expect(mocks.findPost).toHaveBeenCalledWith(null, chinesePost.slug);
    expect(
      screen.getByRole("heading", { level: 1, name: chinesePost.title }),
    ).toBeInTheDocument();

    const malformedProps = {
      params: Promise.resolve({ slug: "%E0%A4%A" }),
    };
    await expect(generateMetadata(malformedProps)).resolves.toMatchObject({
      title: "文章未找到",
    });
    await expect(BlogPostPage(malformedProps)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
