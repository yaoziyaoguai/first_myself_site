"use client";

import { useState, useEffect, useRef } from "react";
import { CommentItem } from "./CommentItem";
import { CommentForm } from "./CommentForm";
import { Button } from "./ui/button";
import { Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getComments,
  createComment,
  softDeleteComment,
  type Comment,
} from "@/lib/comments";

export interface InitialCommentsData {
  docs: Comment[];
  totalDocs: number;
  totalPages: number;
}

interface CommentSectionProps {
  targetId: string;
  targetType: "blog" | "project";
  className?: string;
  initialIsAdmin: boolean;
  initialData?: InitialCommentsData;
}

export function CommentSection({
  targetId,
  targetType,
  className,
  initialIsAdmin,
  initialData,
}: CommentSectionProps) {
  const [comments, setComments] = useState<Comment[]>(
    () => initialData?.docs ?? [],
  );
  const [loading, setLoading] = useState(() => initialData === undefined);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(
    () => (initialData ? initialData.totalPages > 1 : false),
  );
  const [totalCount, setTotalCount] = useState(
    () => initialData?.totalDocs ?? 0,
  );
  const seededFirstPageKey = useRef(
    initialData !== undefined ? `${targetType}:${targetId}` : null,
  );

  // 若服务端已直出第 1 页评论，直接跳过首屏 GET /api/comments 瀑布请求，仅在翻页或未预注入时客户端拉取。
  useEffect(() => {
    const currentKey = `${targetType}:${targetId}`;
    if (page === 1 && seededFirstPageKey.current === currentKey) {
      return;
    }

    let cancelled = false;

    async function loadComments() {
      try {
        const result = await getComments(targetId, targetType, 10, page);
        if (cancelled) return;

        setComments((previous) =>
          page === 1 ? result.docs : [...previous, ...result.docs],
        );
        setTotalCount(result.totalDocs);
        setHasMore(result.totalPages > page);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError("加载评论失败，请稍后重试");
        console.error("Failed to load comments:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadComments();

    return () => {
      cancelled = true;
    };
  }, [targetId, targetType, page]);

  const handleSubmitComment = async (
    content: string,
    authorName: string,
    authorEmail: string,
  ) => {
    setSubmitting(true);
    try {
      const newComment = await createComment({
        targetId,
        targetType,
        content,
        authorName,
        authorEmail,
      });

      setComments((prev) => [{ ...newComment, replies: [] }, ...prev]);
      setTotalCount((prev) => prev + 1);
    } catch (err) {
      console.error("Failed to create comment:", err);
      throw new Error("发表评论失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (
    parentId: string,
    content: string,
    authorName: string,
  ) => {
    setSubmitting(true);
    try {
      const newReply = await createComment({
        targetId,
        targetType,
        parentId,
        content,
        authorName,
      });

      setComments((prev) => updateCommentReplies(prev, parentId, newReply));
    } catch (err) {
      console.error("Failed to create reply:", err);
      throw new Error("发表回复失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    await softDeleteComment(commentId);
    setComments((prev) => removeComment(prev, commentId));
    if (comments.some((comment) => comment.id === commentId)) {
      setTotalCount((prev) => prev - 1);
    }
  };

  const handleLoadMore = () => {
    setLoading(true);
    setError(null);
    setPage((prev) => prev + 1);
  };

  const updateCommentReplies = (
    items: Comment[],
    parentId: string,
    newReply: Comment,
  ): Comment[] =>
    items.map((comment) => {
      if (comment.id === parentId) {
        return {
          ...comment,
          replies: [...(comment.replies || []), newReply],
        };
      }
      if (comment.replies) {
        return {
          ...comment,
          replies: updateCommentReplies(comment.replies, parentId, newReply),
        };
      }
      return comment;
    });

  const removeComment = (items: Comment[], commentId: string): Comment[] =>
    items
      .filter((comment) => comment.id !== commentId)
      .map((comment) => ({
        ...comment,
        replies: comment.replies
          ? removeComment(comment.replies, commentId)
          : undefined,
      }));

  return (
    <div className={cn("space-y-6", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-2xl font-semibold tracking-[-0.035em]">
          讨论与交流
          {totalCount > 0 && (
            <span className="ml-2 font-mono text-sm text-muted-foreground">
              ({totalCount})
            </span>
          )}
        </h2>
        <span className="hidden font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted-foreground sm:inline">
          NOTES &amp; ANNOTATIONS
        </span>
      </div>

      <div className="annotation-shell">
        <CommentForm onSubmit={handleSubmitComment} isSubmitting={submitting} />
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-4 py-3 text-destructive">
          <AlertCircle className="h-4 w-4" />
          <span className="text-sm">{error}</span>
        </div>
      )}

      {loading && page === 1 && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {!loading && !error && comments.length === 0 ? (
        <p className="py-5 text-sm leading-7 text-muted-foreground">
          读完有任何不同看法、实践补充或疑问，欢迎留下你的笔记。
        </p>
      ) : (
        <div className="space-y-0">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              currentUserIsAdmin={initialIsAdmin}
              onDelete={initialIsAdmin ? handleDelete : undefined}
              onReply={handleReply}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center pt-4">
          <Button variant="outline" onClick={handleLoadMore} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                加载中...
              </>
            ) : (
              "加载更多评论"
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
