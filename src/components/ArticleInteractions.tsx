import { headers } from "next/headers";
import {
  CommentSection,
  type InitialCommentsData,
} from "@/components/CommentSection";
import { LikeButton } from "@/components/LikeButton";
import { ShareActions } from "@/components/ShareActions";
import type { LikeStatus } from "@/lib/likes";
import { deriveRequestIdentityFromHeaders } from "@/lib/requestIdentity";

async function loadInitialInteractions(postId: string): Promise<{
  initialLikeStatus?: LikeStatus;
  initialComments?: InitialCommentsData;
}> {
  const reqHeaders = await headers();
  const [{ getLikeStatus }, { getComments }] = await Promise.all([
    import("@/lib/likes.server"),
    import("@/lib/comments.server"),
  ]);

  const likePromise = process.env.PAYLOAD_SECRET
    ? getLikeStatus(
        postId,
        "blog",
        deriveRequestIdentityFromHeaders(reqHeaders),
      ).catch((error: unknown) => {
        console.error("[ArticleInteractions] 预取点赞状态失败，回退客户端加载:", error);
        return undefined;
      })
    : Promise.resolve(undefined);

  const commentsPromise = getComments(postId, "blog", 10, 1).catch(
    (error: unknown) => {
      console.error("[ArticleInteractions] 预取首屏评论失败，回退客户端加载:", error);
      return undefined;
    },
  );

  const [initialLikeStatus, initialComments] = await Promise.all([
    likePromise,
    commentsPromise,
  ]);

  return { initialLikeStatus, initialComments };
}

/**
 * 独立流式互动边界：在 <Suspense> 内异步直出点赞与第 1 页评论，
 * 避免匿名缓存文章页的首字节 TTFB/LCP 等待实时 PostgreSQL 查询，同时消除客户端首屏请求瀑布。
 */
export async function ArticleInteractions({
  postId,
  shareUrl,
  shareTitle,
  shareSummary,
  initialIsAdmin,
}: {
  postId: string;
  shareUrl: string;
  shareTitle: string;
  shareSummary?: string;
  initialIsAdmin: boolean;
}) {
  const { initialLikeStatus, initialComments } =
    await loadInitialInteractions(postId);

  return (
    <>
      <ShareActions url={shareUrl} title={shareTitle} summary={shareSummary}>
        <LikeButton
          key={postId}
          targetId={postId}
          targetType="blog"
          initialStatus={initialLikeStatus}
          size="sm"
        />
      </ShareActions>

      <div className="mt-10">
        <CommentSection
          key={postId}
          targetId={postId}
          targetType="blog"
          initialIsAdmin={initialIsAdmin}
          initialData={initialComments}
        />
      </div>
    </>
  );
}
