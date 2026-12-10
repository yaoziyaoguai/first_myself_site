import { installArchiveHistory } from "../helpers/archiveRouter";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArticleIndex,
  type ArticleIndexEntry,
} from "@/components/ArticleIndex";
import {
  archiveReturnSearch,
  consumeArchiveReturn,
} from "@/lib/archiveNavigation";

vi.mock("next/navigation", () => import("../helpers/archiveRouter"));

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    prefetch,
    onNavigate,
    onClick,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    prefetch?: boolean;
    onNavigate?: (event: { preventDefault: () => void }) => void;
  }) => (
    <a
      data-prefetch={String(prefetch)}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        onNavigate?.({ preventDefault: () => event.preventDefault() });
      }}
    >
      {children}
    </a>
  ),
}));

beforeEach(() => {
  installArchiveHistory();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/blog");
});

const articles: ArticleIndexEntry[] = [
  {
    id: "1",
    slug: "runtime",
    title: "执行边界",
    excerpt: "真实摘录",
    date: "2026-08-23",
    publishedDate: "2026-08-23T00:00:00Z",
    readingTime: "约 7 分钟",
    tags: ["Agent", "Python"],
  },
  {
    id: "2",
    slug: "data",
    title: "数据管道",
    excerpt: "输入与输出",
    date: "2026-08-20",
    publishedDate: "2026-08-20T00:00:00Z",
    readingTime: "约 5 分钟",
    tags: ["Data", "Python"],
  },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("ArticleIndex", () => {
  it("filters locally and restores the full list without changing article URLs", async () => {
    const user = userEvent.setup();
    render(<ArticleIndex articles={articles} />);
    await user.click(screen.getByRole("button", { name: "Agent [1]" }));
    expect(location.search).toBe("?tag=Agent");
    expect(screen.getByRole("link", { name: /执行边界/ })).toHaveAttribute(
      "href",
      "/blog/runtime",
    );
    expect(
      screen.queryByRole("link", { name: /数据管道/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 篇文章");
    await user.click(screen.getByRole("button", { name: "全部 [2]" }));
    expect(screen.getByRole("link", { name: /数据管道/ })).toBeInTheDocument();
  });

  it("keeps a selected extra topic visible when the topic list is collapsed", async () => {
    const user = userEvent.setup();
    const extra = [{ ...articles[0], tags: ["A", "B", "C", "D", "E", "F", "G"] }];
    render(<ArticleIndex articles={extra} />);
    expect(
      screen.queryByRole("button", { name: "G [1]" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "更多主题 +" }));
    await user.click(screen.getByRole("button", { name: "G [1]" }));
    await user.click(screen.getByRole("button", { name: "收起主题 −" }));
    expect(screen.getByRole("button", { name: "G [1]" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("1 篇文章");
  });

  it("combines multiple URL tags with keyword search and renders year groups", () => {
    window.history.replaceState(null, "", "/blog?q=真实&tag=Agent&tag=Python");
    render(<ArticleIndex articles={articles} />);
    expect(screen.getByRole("heading", { name: "2026" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /执行边界/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /数据管道/ })).not.toBeInTheDocument();
  });

  it("reveals the next page on click and resets the page when a tag is selected", async () => {
    const user = userEvent.setup();
    const manyArticles = Array.from({ length: 26 }, (_, i) => ({
      ...articles[i % 2], id: String(i), slug: `post-${i}`, title: `文章 ${i}`,
    }));
    render(<ArticleIndex articles={manyArticles} />);
    expect(screen.getAllByRole("link")).toHaveLength(25);
    await user.click(screen.getByRole("button", { name: /加载更多文章/ }));
    expect(screen.getAllByRole("link")).toHaveLength(26);
    expect(screen.queryByRole("button", { name: /加载更多文章/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agent [13]" }));
    expect(screen.getAllByRole("link")).toHaveLength(13);
    expect(window.location.search).toBe("?tag=Agent");
  });

  it("encodes Chinese, percent, literal-%20, and hash slugs once and pairs rememberArchiveLocation cleanly", () => {
    window.history.replaceState(null, "", "/blog?tag=Special");
    const specialArticles: ArticleIndexEntry[] = [
      {
        id: "s1",
        slug: "中文条目",
        title: "中文条目实测标题",
        excerpt: "中文路由样本",
        date: "2026-08-24",
        publishedDate: "2026-08-24T00:00:00Z",
        readingTime: "约 3 分钟",
        tags: ["Special"],
      },
      {
        id: "s2",
        slug: "percent-100%",
        title: "百分号样本标题",
        excerpt: "单百分号路由样本",
        date: "2026-08-24",
        publishedDate: "2026-08-24T00:00:00Z",
        readingTime: "约 3 分钟",
        tags: ["Special"],
      },
      {
        id: "s3",
        slug: "literal-%20",
        title: "字面量百分号二十标题",
        excerpt: "防二次解码样本",
        date: "2026-08-24",
        publishedDate: "2026-08-24T00:00:00Z",
        readingTime: "约 3 分钟",
        tags: ["Special"],
      },
      {
        id: "s4",
        slug: "design#2",
        title: "井号样本标题",
        excerpt: "防 URL 片段截断样本",
        date: "2026-08-24",
        publishedDate: "2026-08-24T00:00:00Z",
        readingTime: "约 3 分钟",
        tags: ["Special"],
      },
    ];

    render(<ArticleIndex articles={specialArticles} />);

    const cases = [
      {
        label: /中文条目实测标题/,
        expectedHref: "/blog/%E4%B8%AD%E6%96%87%E6%9D%A1%E7%9B%AE",
      },
      {
        label: /百分号样本标题/,
        expectedHref: "/blog/percent-100%25",
      },
      {
        label: /字面量百分号二十标题/,
        expectedHref: "/blog/literal-%2520",
      },
      {
        label: /井号样本标题/,
        expectedHref: "/blog/design%232",
      },
    ];

    for (const item of cases) {
      window.history.replaceState(null, "", "/blog?tag=Special");
      const link = screen.getByRole("link", { name: item.label });
      expect(link).toHaveAttribute("href", item.expectedHref);
      link.addEventListener("click", (event) => event.preventDefault());
      link.click();
      consumeArchiveReturn(item.expectedHref);
      expect(archiveReturnSearch(item.expectedHref)).toBe("?tag=Special");
    }
  });
});
