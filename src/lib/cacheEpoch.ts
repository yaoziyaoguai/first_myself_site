// App Router 的页面、REST 和订阅源会分别打包本模块。失效信号必须在同一 Node 进程里共享。
const runtime = globalThis as typeof globalThis & { siteContentEpoch?: number };

export function getContentEpoch(): number {
  // 重启后也不能把上个进程遗留的磁盘快照认成当前世代。
  return runtime.siteContentEpoch ??= Date.now();
}

export function bumpContentEpoch(): void {
  runtime.siteContentEpoch = getContentEpoch() + 1;
}

type Entry<T> = {
  epoch: number;
  expires: number;
  result: Promise<T>;
};

// 在途请求也占用名额。失效或淘汰后，旧 Promise 完成时只能更新原条目，不能写回当前缓存。
export function createEpochCache<Key, Value>(capacity: number, ttlMs: number) {
  const entries = new Map<Key, Entry<Value>>();

  function load(key: Key, read: () => Promise<Value>): Promise<Value> {
    const epoch = getContentEpoch();
    const hit = entries.get(key);
    if (hit) {
      entries.delete(key);
      if (hit.epoch === epoch && hit.expires > Date.now()) {
        entries.set(key, hit);
        return hit.result;
      }
    }

    if (entries.size >= capacity) {
      const oldest = entries.keys().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    const entry: Entry<Value> = {
      epoch,
      expires: Infinity,
      result: read().then(
        (value) => {
          entry.expires = Date.now() + ttlMs;
          return value;
        },
        (error: unknown) => {
          if (entries.get(key) === entry) entries.delete(key);
          throw error;
        },
      ),
    };
    entries.set(key, entry);
    return entry.result;
  }

  return { load, delete: (key: Key) => entries.delete(key) };
}
