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
  // 仅记录「已成功加载到的最高页码」；翻页请求失败时绝不提前递增，避免重试时跳过失败页。
  const [loadedPage, setLoadedPage] = useState(() =>
    initialData !== undefined ? 1 : 0,
  );
  const [hasMore, setHasMore] = useState(
    () => (initialData ? initialData.totalPages > 1 : false),
  );
  const [totalCount, setTotalCount] = useState(
    () => initialData?.totalDocs ?? 0,
  );
  const currentKey = `${targetType}:${targetId}`;
  const seededFirstPageKey = useRef(
    initialData !== undefined ? currentKey : null,
  );
  const activeTargetKeyRef = useRef(currentKey);
  useEffect(() => {
    activeTargetKeyRef.current = currentKey;
  }, [currentKey]);

  // 若服务端已直出第 1 页评论，直接跳过首屏 GET /api/comments 瀑布请求；仅在未预注入或切换文章时拉取第 1 页。
  useEffect(() => {
    const key = `${targetType}:${targetId}`;
    if (seededFirstPageKey.current === key) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    async function loadFirstPage() {
      try {
        const result = await getComments(targetId, targetType, 10, 1);
        if (cancelled) return;

        seededFirstPageKey.current = key;
        setComments(result.docs);
        setLoadedPage(1);
        setTotalCount(result.totalDocs);
        setHasMore(result.totalPages > 1);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadedPage(0);
        setError("加载评论失败，请稍后重试");
        console.error("Failed to load comments:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadFirstPage();

    return () => {
      cancelled = true;
    };
  }, [targetId, targetType]);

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

  const handleLoadMore = async () => {
    if (loading) return;
    const nextPage = loadedPage + 1;
    const requestKey = currentKey;
    setLoading(true);
    setError(null);
    try {
      const result = await getComments(targetId, targetType, 10, nextPage);
      if (activeTargetKeyRef.current !== requestKey) return;
      if (nextPage === 1) {
        seededFirstPageKey.current = requestKey;
      }
      setComments((previous) => {
        if (nextPage === 1 && previous.length === 0) {
          return result.docs;
        }
        const incomingIds = new Set(result.docs.map((item) => item.id));
        const seenIds = new Set(previous.map((item) => item.id));
        return nextPage === 1
          ? [
              ...result.docs,
              ...previous.filter((item) => !incomingIds.has(item.id)),
            ]
          : [
              ...previous,
              ...result.docs.filter((item) => !seenIds.has(item.id)),
            ];
      });
      setLoadedPage(nextPage);
      setTotalCount(result.totalDocs);
      setHasMore(result.totalPages > nextPage);
    } catch (err) {
      if (activeTargetKeyRef.current !== requestKey) return;
      setError("加载评论失败，请稍后重试");
      console.error("Failed to load comments:", err);
    } finally {
      if (activeTargetKeyRef.current === requestKey) {
        setLoading(false);
      }
    }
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
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-destructive/10 px-4 py-3 text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="text-sm">{error}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLoadMore()}
            disabled={loading}
            className="h-7 border-destructive/30 bg-background/80 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            {loading ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                重试中...
              </>
            ) : (
              "重试"
            )}
          </Button>
        </div>
      )}

      {loading && loadedPage === 0 && (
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
          <Button
            variant="outline"
            onClick={() => void handleLoadMore()}
            disabled={loading}
          >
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
