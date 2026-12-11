import type { Payload, PayloadRequest } from "payload";

type CacheChange = () => void;
type TransactionId = number | string;
type Database = Pick<Payload["db"], "commitTransaction" | "rollbackTransaction">;

// Payload 的 afterChange / afterDelete 在 COMMIT 前运行，其他连接此时仍能读到旧行。
// 保留事务内的标签校验和回滚语义，提交后再淘汰在此期间回填的快照。
const pending = new WeakMap<Database, Map<TransactionId, Set<CacheChange>>>();

export function installCacheInvalidation(db: Database) {
  const changes = new Map<TransactionId, Set<CacheChange>>();
  pending.set(db, changes);
  const commit = db.commitTransaction.bind(db);
  const rollback = db.rollbackTransaction.bind(db);

  db.commitTransaction = async (transaction) => {
    const id = await transaction;
    try {
      await commit(id);
      changes.get(id)?.forEach((invalidate) => invalidate());
    } finally {
      changes.delete(id);
    }
  };
  db.rollbackTransaction = async (transaction) => {
    const id = await transaction;
    changes.delete(id);
    await rollback(id);
  };
}

export async function invalidateAfterCommit(req: PayloadRequest, invalidate: CacheChange) {
  if (req.transactionID === undefined) return;
  const id = await req.transactionID;
  const changes = pending.get(req.payload.db);
  if (!changes) throw new Error("Payload cache invalidation is not initialized");
  let callbacks = changes.get(id);
  if (!callbacks) {
    callbacks = new Set();
    changes.set(id, callbacks);
  }
  callbacks.add(invalidate);
}
