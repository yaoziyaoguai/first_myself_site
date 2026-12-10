import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cacheMaps: [] as Array<Map<string, unknown>>,
  currentUser: vi.fn(),
  findSeries: vi.fn(),
  findPosts: vi.fn(),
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

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    prefetch,
    onNavigate,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    prefetch?: boolean;
    onNavigate?: unknown;
  }) => (
    <a
      data-prefetch={String(prefetch)}
      data-navigate={String(Boolean(onNavigate))}
      {...props}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.currentUser }));
vi.mock("@/lib/visitorContentCache", () => ({
  findPublishedSeriesBySlug: mocks.findSeries,
  findBlogPostsForViewer: mocks.findPosts,
}));

import BlogSeriesPage, {
  generateMetadata,
} from "@/app/(main)/blog/series/[slug]/page";

describe("blog series page Chinese and special-character slug delivery", () => {
  const chineseSeries = {
    id: 5,
    title: "数据工程与智能体",
    slug: "数据工程与智能体",
    description: "按顺序拆解数据链路与 Agent 评测",
    progress: "ongoing",
    status: "published",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    for (const values of mocks.cacheMaps) values.clear();
    mocks.currentUser.mockResolvedValue(null);
    mocks.findSeries.mockImplementation(
      async (_viewer: unknown, queriedSlug: string) =>
        queriedSlug === chineseSeries.slug ? chineseSeries : null,
    );
    mocks.findPosts.mockResolvedValue({
      docs: [
        {
          id: 101,
          slug: "第一篇-架构",
          title: "第一篇：架构拆解",
          excerpt: "合集首篇摘要",
          publishedDate: "2026-08-23T00:00:00.000Z",
          readingTime: "约 6 分钟",
          seriesOrder: 1,
          tags: [{ tag: "Data" }],
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("decodes percent-encoded Chinese series slugs and deduplicates metadata/page reads", async () => {
    const props = {
      params: Promise.resolve({
        slug: encodeURIComponent(chineseSeries.slug),
      }),
    };

    const metadata = await generateMetadata(props);
    expect(metadata.title).toBe(chineseSeries.title);
    expect(metadata.alternates?.canonical).toBe(
      `/blog/series/${encodeURIComponent(chineseSeries.slug)}`,
    );

    const page = await BlogSeriesPage(props);
    render(page);

    expect(mocks.findSeries).toHaveBeenCalledTimes(1);
    expect(mocks.findSeries).toHaveBeenCalledWith(null, chineseSeries.slug);
    expect(
      screen.getByRole("heading", { level: 1, name: chineseSeries.title }),
    ).toBeInTheDocument();
    expect(screen.getByText("第一篇：架构拆解")).toBeInTheDocument();
  });

  it("encodes series canonical URL and inner article links once for %, literal-%20, and # slugs", async () => {
    const specialSeries = {
      id: 9,
      title: "特殊字符专题 100%",
      slug: "series-100%",
      description: "覆盖百分号与井号合集导航",
      progress: "ongoing",
      status: "published",
    };
    mocks.findSeries.mockImplementation(
      async (_viewer: unknown, queriedSlug: string) =>
        queriedSlug === specialSeries.slug ? specialSeries : null,
    );
    mocks.findPosts.mockResolvedValue({
      docs: [
        {
          id: 201,
          slug: "percent-100%",
          title: "百分号样本标题",
          excerpt: "样本一",
          publishedDate: "2026-08-23T00:00:00.000Z",
          readingTime: "约 3 分钟",
          seriesOrder: 1,
          tags: [],
        },
        {
          id: 202,
          slug: "literal-%20",
          title: "字面量百分号二十标题",
          excerpt: "样本二",
          publishedDate: "2026-08-24T00:00:00.000Z",
          readingTime: "约 3 分钟",
          seriesOrder: 2,
          tags: [],
        },
        {
          id: 203,
          slug: "design#2",
          title: "井号样本标题",
          excerpt: "样本三",
          publishedDate: "2026-08-25T00:00:00.000Z",
          readingTime: "约 3 分钟",
          seriesOrder: 3,
          tags: [],
        },
      ],
    });

    const props = {
      params: Promise.resolve({ slug: "series-100%25" }),
    };
    const metadata = await generateMetadata(props);
    expect(metadata.alternates?.canonical).toBe("/blog/series/series-100%25");

    const page = await BlogSeriesPage(props);
    render(page);

    expect(
      screen.getByRole("link", { name: /从第一篇开始读/ }),
    ).toHaveAttribute("href", "/blog/percent-100%25");
    expect(
      screen.getByRole("link", { name: /百分号样本标题/ }),
    ).toHaveAttribute("href", "/blog/percent-100%25");
    expect(
      screen.getByRole("link", { name: /字面量百分号二十标题/ }),
    ).toHaveAttribute("href", "/blog/literal-%2520");
    expect(
      screen.getByRole("link", { name: /井号样本标题/ }),
    ).toHaveAttribute("href", "/blog/design%232");
  });

  it("returns 404 cleanly on malformed percent-encoded series slugs", async () => {
    const malformed = {
      params: Promise.resolve({ slug: "%E0%A4%A" }),
    };

    await expect(generateMetadata(malformed)).resolves.toEqual({
      title: "合集未找到",
    });
    await expect(BlogSeriesPage(malformed)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
