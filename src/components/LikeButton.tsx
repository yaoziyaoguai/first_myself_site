"use client";

import { useState, useEffect, useRef } from "react";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import { Heart } from "lucide-react";
import {
  getLikeStatus,
  createLike,
  type LikeStatus,
} from "@/lib/likes";

interface LikeButtonProps {
  targetId: string;
  targetType: "blog" | "project";
  initialStatus?: LikeStatus;
  className?: string;
  showCount?: boolean;
  size?: "sm" | "md" | "lg";
}

export function LikeButton({
  targetId,
  targetType,
  initialStatus,
  className,
  showCount = true,
  size = "md",
}: LikeButtonProps) {
  const [status, setStatus] = useState<LikeStatus>(
    () => initialStatus ?? { count: 0, hasLiked: false },
  );
  const [loading, setLoading] = useState(() => initialStatus === undefined);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seededTargetKey = useRef(
    initialStatus !== undefined ? `${targetType}:${targetId}` : null,
  );

  // 若服务端已直出当前目标的 initialStatus，跳过首屏冗余 GET /api/likes 瀑布请求。
  useEffect(() => {
    const currentKey = `${targetType}:${targetId}`;
    if (seededTargetKey.current === currentKey) {
      return;
    }

    let cancelled = false;
    setLoading(true);

    async function loadLikeStatus() {
      try {
        const likeStatus = await getLikeStatus(targetId, targetType);
        if (cancelled) return;
        setStatus(likeStatus);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error("Failed to load like status:", err);
        setError("加载点赞状态失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadLikeStatus();

    return () => {
      cancelled = true;
    };
  }, [targetId, targetType]);

  const handleLike = async () => {
    if (status.hasLiked || submitting) {
      return;
    }

    setSubmitting(true);
    setError(null);
    const optimisticPrev = status;
    setStatus({ count: status.count + 1, hasLiked: true });

    try {
      const nextStatus = await createLike({
        targetId,
        targetType,
      });

      setStatus(nextStatus);
    } catch (err) {
      console.error("Failed to create like:", err);
      if (err instanceof Error && err.message.includes("已经点赞")) {
        setStatus({ ...optimisticPrev, hasLiked: true });
      } else {
        setStatus(optimisticPrev);
        setError("点赞失败，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const sizeClasses = {
    sm: "min-h-11 px-3 text-xs",
    md: "min-h-11 px-3 text-sm",
    lg: "h-11 px-4 text-base",
  };

  const iconSizes = {
    sm: "w-3.5 h-3.5",
    md: "w-4 h-4",
    lg: "w-5 h-5",
  };

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button
        variant="outline"
        size="sm"
        className={cn(
          sizeClasses[size],
          "reader-action",
          status.hasLiked && "reader-action-liked",
        )}
        onClick={handleLike}
        aria-pressed={status.hasLiked}
        aria-busy={loading || submitting}
        disabled={status.hasLiked || submitting || loading}
      >
        <Heart
          aria-hidden="true"
          className={cn(
            iconSizes[size],
            "mr-1",
            status.hasLiked &&
              "fill-current motion-safe:animate-[like-pop_240ms_ease-out]",
          )}
        />
        {!loading && showCount && (
          <span
            key={status.count}
            className="like-count"
            data-incremented={status.hasLiked}
            aria-hidden="true"
          >
            {status.count}
          </span>
        )}
        <span
          aria-live="polite"
          className={!loading && showCount ? "sr-only" : undefined}
        >
          {loading
            ? "点赞"
            : showCount
              ? `${status.count} 人觉得有启发`
              : status.hasLiked
                ? "已点赞"
                : "点赞"}
        </span>
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
