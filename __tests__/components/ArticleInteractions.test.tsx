import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  getLikeStatus: vi.fn(),
  getComments: vi.fn(),
  likeProps: [] as Array<Record<string, unknown>>,
  commentProps: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/lib/likes.server", () => ({ getLikeStatus: mocks.getLikeStatus }));
vi.mock("@/lib/comments.server", () => ({ getComments: mocks.getComments }));
vi.mock("@/components/ShareActions", () => ({
  ShareActions: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="share-actions">{children}</div>
  ),
}));
vi.mock("@/components/LikeButton", () => ({
  LikeButton: (props: Record<string, unknown>) => {
    mocks.likeProps.push(props);
    return <div data-testid="like-button" data-target-id={String(props.targetId)} />;
  },
}));
vi.mock("@/components/CommentSection", () => ({
  CommentSection: (props: Record<string, unknown>) => {
    mocks.commentProps.push(props);
    return <div data-testid="comment-section" data-target-id={String(props.targetId)} />;
  },
}));

import { ArticleInteractions } from "@/components/ArticleInteractions";

describe("ArticleInteractions streaming boundary", () => {
  const originalSecret = process.env.PAYLOAD_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.likeProps.length = 0;
    mocks.commentProps.length = 0;
    process.env.PAYLOAD_SECRET = "test-secret-for-interactions";
    mocks.headers.mockResolvedValue(
      new Headers({
        "x-real-ip": "203.0.113.10",
        "user-agent": "Vitest",
      }),
    );
    mocks.getLikeStatus.mockResolvedValue({ count: 7, hasLiked: true });
    mocks.getComments.mockResolvedValue({
      docs: [{ id: "c1", content: "好文章", authorName: "读者", targetId: "10", targetType: "blog", parentId: null, isAuthorRole: false, createdAt: "2026-12-01T00:00:00.000Z" }],
      totalDocs: 1,
      totalPages: 1,
    });
  });

  afterEach(() => {
    process.env.PAYLOAD_SECRET = originalSecret;
  });

  it("prefetches likes and first-page comments in parallel and keys child islands by postId", async () => {
    const element = await ArticleInteractions({
      postId: "42",
      shareUrl: "https://wangjinkun333.me/blog/demo",
      shareTitle: "示例文章",
      shareSummary: "摘要",
      initialIsAdmin: true,
    });

    render(element);

    expect(screen.getByTestId("like-button")).toHaveAttribute("data-target-id", "42");
    expect(screen.getByTestId("comment-section")).toHaveAttribute("data-target-id", "42");
    expect(mocks.likeProps[0]).toMatchObject({
      targetId: "42",
      targetType: "blog",
      initialStatus: { count: 7, hasLiked: true },
    });
    expect(mocks.commentProps[0]).toMatchObject({
      targetId: "42",
      targetType: "blog",
      initialIsAdmin: true,
      initialData: expect.objectContaining({ totalDocs: 1 }),
    });
  });

  it("logs and degrades gracefully to client loading if server queries fail", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.getLikeStatus.mockRejectedValueOnce(new Error("db timeout"));
    mocks.getComments.mockRejectedValueOnce(new Error("db timeout"));

    const element = await ArticleInteractions({
      postId: "43",
      shareUrl: "https://wangjinkun333.me/blog/demo-2",
      shareTitle: "示例文章 2",
      initialIsAdmin: false,
    });

    render(element);

    expect(mocks.likeProps[0]?.initialStatus).toBeUndefined();
    expect(mocks.commentProps[0]?.initialData).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });
});
