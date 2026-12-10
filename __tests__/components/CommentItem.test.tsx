import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { CommentItem } from "@/components/CommentItem";
import type { Comment } from "@/lib/comments";

// Mock child components
vi.mock("@/components/CommentForm", () => ({
  CommentForm: ({ onSubmit, submitLabel }: { onSubmit: (c: string) => void; submitLabel: string }) => (
    <form data-testid="comment-form">
      <textarea data-testid="comment-textarea" />
      <button type="button" data-testid="submit-reply" onClick={() => onSubmit("Test reply")}>
        {submitLabel}
      </button>
    </form>
  ),
}));

describe("CommentItem", () => {
  const mockComment: Comment = {
    id: "1",
    content: "Test comment content",
    authorName: "Test User",
    createdAt: "2026-04-17T10:00:00.000Z",
    targetId: "blog-1",
    targetType: "blog",
  };

  it("should render comment content", () => {
    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={false}
      />
    );

    expect(screen.getByText("Test comment content")).toBeInTheDocument();
    expect(screen.getByText("Test User")).toBeInTheDocument();
  });

  it("should display author badge for author replies", () => {
    render(
      <CommentItem
        comment={{ ...mockComment, isAuthorRole: true }}
        currentUserIsAdmin={false}
      />
    );

    expect(screen.getByText("Author")).toHaveAttribute("aria-label", "作者");
  });

  it("should show delete button for admin", () => {
    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={true}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText("删除")).toBeInTheDocument();
  });

  it("should hide delete button for non-admin", () => {
    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={false}
        onDelete={vi.fn()}
      />
    );

    expect(screen.queryByText("删除")).not.toBeInTheDocument();
  });

  it("should not render private moderation metadata", () => {
    const storedComment = {
      ...mockComment,
      authorEmail: "private@example.com",
      ipHash: "private-ip",
      fingerprint: "private-fingerprint",
      deletedBy: "admin",
    } as Comment;

    render(
      <CommentItem
        comment={storedComment}
        currentUserIsAdmin={false}
      />
    );

    expect(screen.queryByText("private@example.com")).not.toBeInTheDocument();
    expect(screen.queryByText(/admin/)).not.toBeInTheDocument();
  });

  it("should toggle reply form on reply button click", () => {
    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={false}
      />
    );

    const replyButton = screen.getByText("回复");
    fireEvent.click(replyButton);

    expect(screen.getByTestId("comment-form")).toBeInTheDocument();
  });

  it("should render nested replies", () => {
    const commentWithReplies: Comment = {
      ...mockComment,
      replies: [
        {
          id: "2",
          content: "Reply content",
          authorName: "Reply User",
          createdAt: "2026-04-17T11:00:00.000Z",
          targetId: "blog-1",
          targetType: "blog",
          parentId: "1",
        },
      ],
    };

    render(
      <CommentItem
        comment={commentWithReplies}
        currentUserIsAdmin={false}
      />
    );

    expect(screen.getByText("Reply content")).toBeInTheDocument();
  });

  it("deletes only after inline confirmation", async () => {
    const mockDelete = vi.fn(async () => undefined);

    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={true}
        onDelete={mockDelete}
      />
    );

    const deleteButton = screen.getByText("删除");
    fireEvent.click(deleteButton);

    expect(mockDelete).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "确认删除" })));
    expect(mockDelete).toHaveBeenCalledWith("1");
  });

  it("should format time deterministically in Asia/Shanghai regardless of host timezone", () => {
    render(
      <CommentItem
        comment={mockComment}
        currentUserIsAdmin={false}
      />
    );

    // 2026-04-17T10:00:00.000Z === Asia/Shanghai 2026-04-17 18:00
    expect(screen.getByText("2026-04-17 18:00")).toBeInTheDocument();
  });

  describe("depth limitations", () => {
    it("should hide reply button at max depth", () => {
      render(
        <CommentItem
          comment={mockComment}
            currentUserIsAdmin={false}
          depth={4}
          maxDepth={5}
        />
      );

      // At depth 4 with maxDepth 5, reply should be hidden (depth < maxDepth - 1)
      expect(screen.queryByText("回复")).not.toBeInTheDocument();
    });

    it("should show reply button below max depth", () => {
      render(
        <CommentItem
          comment={mockComment}
            currentUserIsAdmin={false}
          depth={2}
          maxDepth={5}
        />
      );

      expect(screen.getByText("回复")).toBeInTheDocument();
    });
  });
});
