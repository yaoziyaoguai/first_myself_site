import type { PayloadRequest } from "payload";
import { createEpochCache } from "./cacheEpoch";
import { invalidateAfterCommit } from "./cacheTransactions";
import type { Comment } from "./comments";
import type { InteractionTargetType } from "./interactionTarget";

export interface PublicCommentsFirstPage {
  docs: Comment[];
  totalDocs: number;
  totalPages: number;
}

type Target = { targetId: string; targetType: InteractionTargetType };

function createInteractionCaches() {
  return {
    likes: createEpochCache<string, number>(256, 30_000),
    comments: createEpochCache<string, PublicCommentsFirstPage>(128, 30_000),
  };
}

// 页面与互动 API 来自不同的服务端模块，按目标失效时必须访问同一份缓存。
const runtime = globalThis as typeof globalThis & {
  siteInteractionCaches?: ReturnType<typeof createInteractionCaches>;
};
const caches = runtime.siteInteractionCaches ??= createInteractionCaches();

function targetKey(targetId: string, targetType: InteractionTargetType) {
  return `${targetType}:${targetId}`;
}

export function getCachedPublicLikeCount(
  targetId: string,
  targetType: InteractionTargetType,
  loader: () => Promise<number>,
): Promise<number> {
  return caches.likes.load(targetKey(targetId, targetType), loader);
}

export async function getCachedFirstPageComments(
  targetId: string,
  targetType: InteractionTargetType,
  loader: () => Promise<PublicCommentsFirstPage>,
): Promise<PublicCommentsFirstPage> {
  const page = await caches.comments.load(targetKey(targetId, targetType), loader);
  return structuredClone(page);
}

export function invalidateLikeCountCache(targetId: string, targetType: InteractionTargetType) {
  caches.likes.delete(targetKey(targetId, targetType));
}

export function invalidateCommentsCache(targetId: string, targetType: InteractionTargetType) {
  caches.comments.delete(targetKey(targetId, targetType));
}

export async function invalidateInteraction(
  req: PayloadRequest,
  kind: keyof typeof caches,
  doc: Target,
  previousDoc?: Target,
) {
  const current = targetKey(doc.targetId, doc.targetType);
  const previous = previousDoc && targetKey(previousDoc.targetId, previousDoc.targetType);
  const invalidate = () => {
    caches[kind].delete(current);
    if (previous && previous !== current) caches[kind].delete(previous);
  };
  invalidate();
  await invalidateAfterCommit(req, invalidate);
}
