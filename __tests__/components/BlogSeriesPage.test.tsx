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

describe("blog series page Chinese slug delivery", () => {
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
