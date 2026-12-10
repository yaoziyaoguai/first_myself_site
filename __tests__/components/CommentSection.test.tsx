import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { CommentSection } from "@/components/CommentSection";
import * as commentsLib from "@/lib/comments";
import * as authLib from "@/lib/auth";

// Mock child components
vi.mock("@/components/CommentItem", () => ({
  CommentItem: ({
    comment,
    onDelete,
    onReply,
  }: {
    comment: { id: string; content: string };
    onDelete?: (id: string) => void;
    onReply?: (id: string, content: string) => void;
  }) => (
    <div data-testid={`comment-${comment.id}`}>
      <span>{comment.content}</span>
      {onDelete && (
        <button data-testid={`delete-${comment.id}`} onClick={() => onDelete(comment.id)}>
          删除
        </button>
      )}
      {onReply && (
        <button data-testid={`reply-${comment.id}`} onClick={() => onReply(comment.id, "Test reply")}>
          回复
        </button>
      )}
    </div>
  ),
}));

vi.mock("@/components/CommentForm", () => ({
  CommentForm: ({ onSubmit, isSubmitting }: { onSubmit: (c: string, n: string, e: string) => Promise<void>; isSubmitting?: boolean }) => (
    <form data-testid="comment-form">
      <textarea data-testid="comment-textarea" />
      <button
        type="button"
        data-testid="submit-comment"
        onClick={() => onSubmit("Test comment", "Test User", "test@example.com")}
        disabled={isSubmitting}
      >
        {isSubmitting ? "提交中..." : "发表评论"}
      </button>
    </form>
  ),
}));

global.fetch = vi.fn();

describe("CommentSection", () => {
  const mockComments = [
    {
      id: "1",
      content: "First comment",
      authorName: "User 1",
      createdAt: "2026-04-17T10:00:00.000Z",
      targetId: "blog-1",
      targetType: "blog" as const,
      replies: [],
    },
    {
      id: "2",
      content: "Second comment",
      authorName: "User 2",
      createdAt: "2026-04-17T11:00:00.000Z",
      targetId: "blog-1",
      targetType: "blog" as const,
      replies: [],
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();

    vi.spyOn(authLib, "isAdmin").mockResolvedValue(false);

    vi.spyOn(commentsLib, "getComments").mockResolvedValue({
      docs: mockComments,
      totalDocs: 2,
      totalPages: 1,
      page: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });

    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ isAdmin: false }),
    });
  });

  it("should render comment section with title", async () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByText("讨论与交流")).toBeInTheDocument();
    });
  });

  it("should show comment count in title", async () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      const heading = screen.getByRole("heading", { level: 2, name: /讨论与交流/ });
      expect(heading).toBeInTheDocument();
      expect(screen.getByText(/\(2\)/)).toBeInTheDocument();
    });
  });

  it("should render comment form", async () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("comment-form")).toBeInTheDocument();
    });
  });

  it("should load and display comments", async () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("comment-1")).toBeInTheDocument();
      expect(screen.getByTestId("comment-2")).toBeInTheDocument();
    });

    expect(screen.getByText("First comment")).toBeInTheDocument();
    expect(screen.getByText("Second comment")).toBeInTheDocument();
  });

  it("uses the initial server admin state without an auth request", async () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin />);
    expect(await screen.findByTestId("delete-1")).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith("/api/auth/check");
  });

  it("should show loading state initially", () => {
    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    expect(screen.getByText("讨论与交流")).toBeInTheDocument();
  });

  it("should show empty state when no comments", async () => {
    vi.spyOn(commentsLib, "getComments").mockResolvedValue({
      docs: [],
      totalDocs: 0,
      totalPages: 0,
      page: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByText(/欢迎留下你的笔记/)).toBeInTheDocument();
    });
  });

  it("should handle comment submission", async () => {
    const createCommentSpy = vi.spyOn(commentsLib, "createComment").mockResolvedValue({
      id: "3",
      content: "Test comment",
      authorName: "Test User",
      createdAt: "2026-04-17T12:00:00.000Z",
      targetId: "blog-1",
      targetType: "blog",
    });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("submit-comment")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("submit-comment"));

    await waitFor(() => {
      expect(createCommentSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          targetId: "blog-1",
          targetType: "blog",
          content: "Test comment",
          authorName: "Test User",
          authorEmail: "test@example.com",
        })
      );
    });
  });

  it("should handle reply submission", async () => {
    const createCommentSpy = vi.spyOn(commentsLib, "createComment").mockResolvedValue({
      id: "3",
      content: "Test reply",
      authorName: "匿名用户",
      createdAt: "2026-04-17T12:00:00.000Z",
      targetId: "blog-1",
      targetType: "blog",
      parentId: "1",
    });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("reply-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("reply-1"));

    await waitFor(() => {
      expect(createCommentSpy).toHaveBeenCalled();
    });
  });

  it("should handle comment deletion for admin", async () => {
    const softDeleteSpy = vi
      .spyOn(commentsLib, "softDeleteComment")
      .mockResolvedValue({ id: "1" });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin />);

    await waitFor(() => {
      expect(screen.getByTestId("delete-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("delete-1"));

    await waitFor(() => {
      expect(softDeleteSpy).toHaveBeenCalledWith("1");
      expect(screen.queryByTestId("comment-1")).not.toBeInTheDocument();
    });
  });

  it("should show load more button when has more comments", async () => {
    vi.spyOn(commentsLib, "getComments").mockResolvedValue({
      docs: [mockComments[0]],
      totalDocs: 5,
      totalPages: 2,
      page: 1,
      hasNextPage: true,
      hasPrevPage: false,
    });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByText("加载更多评论")).toBeInTheDocument();
    });
  });

  it("should load more comments when clicking load more", async () => {
    const getCommentsSpy = vi
      .spyOn(commentsLib, "getComments")
      .mockResolvedValueOnce({
        docs: [mockComments[0]],
        totalDocs: 3,
        totalPages: 2,
        page: 1,
        hasNextPage: true,
        hasPrevPage: false,
      })
      .mockResolvedValueOnce({
        docs: [mockComments[1]],
        totalDocs: 3,
        totalPages: 2,
        page: 2,
        hasNextPage: false,
        hasPrevPage: true,
      });

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByText("加载更多评论")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("加载更多评论"));

    await waitFor(() => {
      expect(getCommentsSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("should handle error when loading comments", async () => {
    vi.spyOn(commentsLib, "getComments").mockRejectedValue(new Error("Network error"));

    render(<CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} />);

    await waitFor(() => {
      expect(screen.getByText(/加载评论失败/)).toBeInTheDocument();
    });
  });

  it("should apply custom className", () => {
    const { container } = render(
      <CommentSection targetId="blog-1" targetType="blog" initialIsAdmin={false} className="custom-class" />
    );

    expect(container.firstChild).toHaveClass("custom-class");
  });

  it("renders page-1 comments immediately from SSR initialData without a mount GET /api/comments waterfall", () => {
    const getCommentsSpy = vi.spyOn(commentsLib, "getComments");
    render(
      <CommentSection
        targetId="blog-1"
        targetType="blog"
        initialIsAdmin={false}
        initialData={{
          docs: mockComments,
          totalDocs: 2,
          totalPages: 1,
        }}
      />,
    );

    expect(screen.getByTestId("comment-1")).toBeInTheDocument();
    expect(screen.getByTestId("comment-2")).toBeInTheDocument();
    expect(screen.getByText(/\(2\)/)).toBeInTheDocument();
    expect(getCommentsSpy).not.toHaveBeenCalled();
  });

  it("provides a retry button in the error alert when client page-1 load fails (sequence [1, 1])", async () => {
    const getCommentsSpy = vi
      .spyOn(commentsLib, "getComments")
      .mockRejectedValueOnce(new Error("First page failed"))
      .mockResolvedValueOnce({
        docs: mockComments,
        totalDocs: 2,
        totalPages: 1,
        page: 1,
        hasNextPage: false,
        hasPrevPage: false,
      });

    render(
      <CommentSection
        targetId="blog-1"
        targetType="blog"
        initialIsAdmin={false}
      />,
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/加载评论失败/);
    const retryBtn = within(alert).getByRole("button", { name: "重试" });

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTestId("comment-1")).toBeInTheDocument();
      expect(screen.getByTestId("comment-2")).toBeInTheDocument();
    });
    expect(
      getCommentsSpy.mock.calls.map((call) => call[3]),
    ).toEqual([1, 1]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^comment-(1|2)$/)).toHaveLength(2);
  });

  it("retries failed page-2 load via the alert retry button (sequence [2, 2]) without duplicating existing comments", async () => {
    const page2Comment = {
      id: "p2-1",
      content: "Page 2 comment",
      authorName: "User P2",
      createdAt: "2026-04-17T12:00:00.000Z",
      targetId: "blog-1",
      targetType: "blog" as const,
      replies: [],
    };
    const getCommentsSpy = vi
      .spyOn(commentsLib, "getComments")
      .mockRejectedValueOnce(new Error("Transient network failure"))
      .mockResolvedValueOnce({
        docs: [mockComments[0]!, page2Comment],
        totalDocs: 25,
        totalPages: 3,
        page: 2,
        hasNextPage: true,
        hasPrevPage: true,
      });

    render(
      <CommentSection
        targetId="blog-1"
        targetType="blog"
        initialIsAdmin={false}
        initialData={{
          docs: [mockComments[0]!],
          totalDocs: 25,
          totalPages: 3,
        }}
      />,
    );

    fireEvent.click(screen.getByText("加载更多评论"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/加载评论失败/);

    fireEvent.click(within(alert).getByRole("button", { name: "重试" }));
    await waitFor(() => {
      expect(screen.getByTestId("comment-p2-1")).toBeInTheDocument();
    });
    expect(
      getCommentsSpy.mock.calls.map((call) => call[3]),
    ).toEqual([2, 2]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // 即使后端分页在并发插入下重返回了第 1 页已存在的 comment-1，前端也绝不重复渲染
    expect(screen.getAllByTestId("comment-1")).toHaveLength(1);
    expect(screen.getAllByTestId("comment-p2-1")).toHaveLength(1);
  });
});
