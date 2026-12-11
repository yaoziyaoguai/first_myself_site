import {
  getCachedPublicLikeCount,
  invalidateLikeCountCache,
} from "./interactionCache";
import type { InteractionTargetType } from "./interactionTarget";
import type { LikeStatus } from "./likes";
import { getPayloadAPI } from "./payload";

type LikeIdentity = { ipHash: string; fingerprint: string };

async function queryTotalLikeCount(
  targetId: string,
  targetType: InteractionTargetType,
): Promise<number> {
  const payload = await getPayloadAPI();
  const result = await payload.count({
    collection: "likes",
    where: {
      and: [
        { targetId: { equals: targetId } },
        { targetType: { equals: targetType } },
      ],
    },
    overrideAccess: true,
  });
  return result.totalDocs;
}

export async function getLikeStatus(
  targetId: string,
  targetType: InteractionTargetType,
  identity: LikeIdentity,
): Promise<LikeStatus> {
  const count = await getLikeCount(targetId, targetType);
  if (count === 0) return { count, hasLiked: false };

  // 个人点赞状态只针对本次请求查询，不能放进公开计数缓存。
  const payload = await getPayloadAPI();
  const userLikes = await payload.count({
    collection: "likes",
    where: {
      and: [
        { targetId: { equals: targetId } },
        { targetType: { equals: targetType } },
        { ipHash: { equals: identity.ipHash } },
        { fingerprint: { equals: identity.fingerprint } },
      ],
    },
    overrideAccess: true,
  });
  return { count, hasLiked: userLikes.totalDocs > 0 };
}

export async function createLike(
  data: {
    targetId: string;
    targetType: InteractionTargetType;
  } & LikeIdentity,
): Promise<void> {
  const payload = await getPayloadAPI();
  try {
    await payload.create({
      collection: "likes",
      data: {
        targetId: data.targetId,
        targetType: data.targetType,
        ipHash: data.ipHash,
        fingerprint: data.fingerprint,
      },
      overrideAccess: true,
    });
    invalidateLikeCountCache(data.targetId, data.targetType);
  } catch (error) {
    if (
      error instanceof Error &&
      /unique|duplicate/i.test(`${error.name} ${error.message}`)
    ) {
      throw new Error("LIKE_ALREADY_EXISTS");
    }
    throw error;
  }
}

export async function getLikeCount(
  targetId: string,
  targetType: InteractionTargetType,
): Promise<number> {
  return getCachedPublicLikeCount(targetId, targetType, () =>
    queryTotalLikeCount(targetId, targetType),
  );
}
