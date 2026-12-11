import type { ReactElement } from "react";
import { createEpochCache } from "./cacheEpoch";

// 详情页使用当前数据对象作键，避免较早读取的旧文档在写入后覆盖同 slug 的新快照。
const pages = createEpochCache<string | object, ReactElement>(48, 60_000);

export function getOrBuildAnonymousPage(
  key: string | object,
  builder: () => Promise<ReactElement>,
): Promise<ReactElement> {
  if (process.env.NODE_ENV !== "production") return builder();
  return pages.load(key, builder);
}
