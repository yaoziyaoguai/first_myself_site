import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/payload", () => ({ getPayloadAPI: vi.fn() }));

import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import {
  getArchiveDerivedViewModel,
  getSerializedCommandArticleIndex,
} from "@/lib/articleViewModels";
import {
  bumpContentEpoch,
  createEpochCache,
  getContentEpoch,
} from "@/lib/cacheEpoch";
import {
  createComment,
  getComments,
  softDeleteComment,
} from "@/lib/comments.server";
import {
  getCachedFirstPageComments,
  getCachedPublicLikeCount,
} from "@/lib/interactionCache";
import { createLike, getLikeStatus } from "@/lib/likes.server";
import { getPayloadAPI } from "@/lib/payload";
import { revalidateVisitorGlobal, type ArticleIndexRecord } from "@/lib/visitorContentCache";

describe("anonymous page, view-model, and interaction caches with synchronous invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bumpContentEpoch();
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("evicts the least recently used entry, expires hot entries and retries rejected reads", async () => {
    vi.useFakeTimers();
    const cache = createEpochCache<string, number>(2, 1_000);
    let reads = 0;
    const load = (key: string) => cache.load(key, async () => ++reads);
    expect(await load("a")).toBe(1);
    expect(await load("b")).toBe(2);
    expect(await load("a")).toBe(1);
    expect(await load("c")).toBe(3);
    expect(await load("b")).toBe(4);
    vi.advanceTimersByTime(1_000);
    expect(await load("b")).toBe(5);
    await expect(cache.load("error", async () => {
      throw new Error("database unavailable");
    })).rejects.toThrow("database unavailable");
    expect(await load("error")).toBe(6);
  });

  it("shares concurrent anonymous page builds and invalidates them on bumpContentEpoch", async () => {
    let buildCount = 0;
    const buildHome = async () => {
      buildCount += 1;
      await Promise.resolve();
      return createElement("div", { "data-build": buildCount });
    };

    const [first, second] = await Promise.all([
      getOrBuildAnonymousPage("page:home", buildHome),
      getOrBuildAnonymousPage("page:home", buildHome),
    ]);
    expect(buildCount).toBe(1);
    expect(first).toBe(second);

    // 模拟文章编辑/撤回触发 revalidateVisitorContent -> bumpContentEpoch()
    bumpContentEpoch();

    const afterInvalidation = await getOrBuildAnonymousPage(
      "page:home",
      buildHome,
    );
    expect(buildCount).toBe(2);
    expect(afterInvalidation).not.toBe(first);
  });

  it("short-circuits per-visitor SQL when public like count is 0 and invalidates immediately after createLike", async () => {
    const count = vi.fn().mockResolvedValueOnce({ totalDocs: 0 });
    const create = vi.fn().mockResolvedValue({ id: 1 });
    vi.mocked(getPayloadAPI).mockResolvedValue({ count, create } as never);

    // 首次读取：总赞数为 0，不执行第 2 条按访客身份查库 SQL
    const status1 = await getLikeStatus("post-42", "blog", {
      ipHash: "ip-a",
      fingerprint: "fp-a",
    });
    expect(status1).toEqual({ count: 0, hasLiked: false });
    expect(count).toHaveBeenCalledTimes(1);

    const status2 = await getLikeStatus("post-42", "blog", {
      ipHash: "ip-b",
      fingerprint: "fp-b",
    });
    expect(status2).toEqual({ count: 0, hasLiked: false });
    expect(count).toHaveBeenCalledTimes(1);

    // 访客点赞后立即失效该文章总赞缓存，下一次读取重新查库拿到最新总赞数与个人点赞态
    await createLike({
      targetId: "post-42",
      targetType: "blog",
      ipHash: "ip-b",
      fingerprint: "fp-b",
    });
    count
      .mockResolvedValueOnce({ totalDocs: 1 })
      .mockResolvedValueOnce({ totalDocs: 1 });

    const statusAfterLike = await getLikeStatus("post-42", "blog", {
      ipHash: "ip-b",
      fingerprint: "fp-b",
    });
    expect(statusAfterLike).toEqual({ count: 1, hasLiked: true });
    expect(count).toHaveBeenCalledTimes(3);
  });

  it("caches page-1 public comments defensively against mutation and invalidates on createComment, softDeleteComment, and bumpContentEpoch", async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce({
        docs: [
          {
            id: "c1",
            targetId: "post-9",
            targetType: "blog",
            parentId: null,
            content: "首条评论",
            authorName: "读者甲",
            createdAt: "2026-08-20T00:00:00.000Z",
          },
        ],
        totalDocs: 1,
        totalPages: 1,
      })
      .mockResolvedValueOnce({ docs: [] });
    const create = vi.fn().mockResolvedValue({
      id: "c2",
      targetId: "post-9",
      targetType: "blog",
      parentId: null,
      content: "新增评论",
      authorName: "读者乙",
      createdAt: "2026-08-20T01:00:00.000Z",
    });
    const update = vi.fn().mockResolvedValue({ id: "c2", targetId: "post-9", targetType: "blog" });
    vi.mocked(getPayloadAPI).mockResolvedValue({
      find,
      create,
      update,
    } as never);

    const pageA = await getComments("post-9", "blog", 10, 1);
    expect(find).toHaveBeenCalledTimes(2);
    // 尝试外部篡改返回值，不应污染缓存快照
    pageA.docs[0]!.content = "被外部篡改";

    const pageB = await getComments("post-9", "blog", 10, 1);
    expect(find).toHaveBeenCalledTimes(2);
    expect(pageB.docs[0]!.content).toBe("首条评论");

    // 发表新评论后缓存同步失效
    await createComment({
      targetId: "post-9",
      targetType: "blog",
      content: "新增评论",
      authorName: "读者乙",
      isAuthorRole: false,
      ipHash: "ip",
      fingerprint: "fp",
    });

    find
      .mockResolvedValueOnce({
        docs: [
          {
            id: "c2",
            targetId: "post-9",
            targetType: "blog",
            parentId: null,
            content: "新增评论",
            authorName: "读者乙",
            createdAt: "2026-08-20T01:00:00.000Z",
          },
        ],
        totalDocs: 2,
        totalPages: 1,
      })
      .mockResolvedValueOnce({ docs: [] });

    const pageAfterCreate = await getComments("post-9", "blog", 10, 1);
    expect(find).toHaveBeenCalledTimes(4);
    expect(pageAfterCreate.docs[0]!.content).toBe("新增评论");

    // 软删除或文章撤回（bumpContentEpoch）同样立即失效
    await softDeleteComment("c2");
    find.mockResolvedValueOnce({ docs: [], totalDocs: 0, totalPages: 0 });
    const pageAfterDelete = await getComments("post-9", "blog", 10, 1);
    expect(pageAfterDelete.docs).toEqual([]);

    bumpContentEpoch();
    find.mockResolvedValueOnce({ docs: [], totalDocs: 0, totalPages: 0 });
    await getComments("post-9", "blog", 10, 1);
    expect(find).toHaveBeenCalledTimes(6);
  });

  it("memoizes archive view models and pre-encoded command index JSON per docs reference", () => {
    const docs: ArticleIndexRecord[] = [
      {
        id: 1,
        slug: "percent-100%",
        title: "百分号架构笔记",
        excerpt: "  多空白   摘要内容  ",
        publishedDate: "2026-08-24T00:00:00.000Z",
        readingTime: "约 5 分钟",
        tags: [{ tag: "Agent" }],
      },
    ];

    const vm1 = getArchiveDerivedViewModel(docs);
    const vm2 = getArchiveDerivedViewModel(docs);
    expect(vm1).toBe(vm2);
    expect(vm1.articles[0]).toMatchObject({
      slug: "percent-100%",
      excerpt: "多空白 摘要内容",
      date: "2026-08-24",
      tags: ["Agent"],
    });

    const bytes1 = getSerializedCommandArticleIndex(docs);
    const bytes2 = getSerializedCommandArticleIndex(docs);
    expect(bytes1).toBe(bytes2);
    const decoded = JSON.parse(new TextDecoder().decode(bytes1));
    expect(decoded).toEqual([
      {
        slug: "percent-100%",
        title: "百分号架构笔记",
        excerpt: "多空白 摘要内容",
        tags: ["Agent"],
      },
    ]);
  });

  it("isolates in-flight interaction singleflight promises across bumpContentEpoch so stale pre-epoch queries do not leak", async () => {
    let resolveStaleLikes!: (count: number) => void;
    const staleLikePromise = new Promise<number>((resolve) => {
      resolveStaleLikes = resolve;
    });

    let resolveStaleComments!: (page: {
      docs: [];
      totalDocs: number;
      totalPages: number;
    }) => void;
    const staleCommentsPromise = new Promise<{
      docs: [];
      totalDocs: number;
      totalPages: number;
    }>((resolve) => {
      resolveStaleComments = resolve;
    });

    const preEpochLikes = getCachedPublicLikeCount(
      "post-race",
      "blog",
      () => staleLikePromise,
    );
    const preEpochComments = getCachedFirstPageComments(
      "post-race",
      "blog",
      () => staleCommentsPromise,
    );

    // 在途慢查询尚未返回时发生内容世代推进（例如文章撤回/改稿）
    bumpContentEpoch();

    const postEpochLikes = await getCachedPublicLikeCount(
      "post-race",
      "blog",
      async () => 7,
    );
    const postEpochComments = await getCachedFirstPageComments(
      "post-race",
      "blog",
      async () => ({ docs: [], totalDocs: 0, totalPages: 0 }),
    );
    expect(postEpochLikes).toBe(7);
    expect(postEpochComments.totalDocs).toBe(0);

    // 旧世代慢查询滞后完成，既不应串扰新世代读者，也不应覆盖新世代缓存
    resolveStaleLikes(99);
    resolveStaleComments({ docs: [], totalDocs: 99, totalPages: 10 });
    await Promise.all([preEpochLikes, preEpochComments]);

    const cachedLikes = await getCachedPublicLikeCount(
      "post-race",
      "blog",
      async () => 0,
    );
    const cachedComments = await getCachedFirstPageComments(
      "post-race",
      "blog",
      async () => ({ docs: [], totalDocs: 123, totalPages: 1 }),
    );
    expect(cachedLikes).toBe(7);
    expect(cachedComments.totalDocs).toBe(0);
  });

  it("bumps contentEpoch synchronously when revalidateVisitorGlobal runs via Payload Local API", async () => {
    const before = getContentEpoch();
    const doc = { title: "Updated Home" };
    const result = await revalidateVisitorGlobal({
      doc,
      req: { payloadAPI: "local" },
    } as never);
    expect(result).toBe(doc);
    expect(getContentEpoch()).toBe(before + 1);
  });
});
