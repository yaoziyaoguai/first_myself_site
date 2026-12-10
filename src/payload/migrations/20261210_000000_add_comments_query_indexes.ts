import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "comments_target_id_target_type_is_deleted_idx";
    DROP INDEX IF EXISTS "comments_parent_id_is_deleted_idx";
    DROP INDEX IF EXISTS "targetId_targetType_isDeleted_idx";
    DROP INDEX IF EXISTS "parentId_isDeleted_idx";

    CREATE INDEX IF NOT EXISTS "targetId_targetType_isDeleted_createdAt_idx"
      ON "comments" USING btree ("target_id", "target_type", "is_deleted", "created_at");
    CREATE INDEX IF NOT EXISTS "parentId_isDeleted_createdAt_idx"
      ON "comments" USING btree ("parent_id", "is_deleted", "created_at");
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "parentId_isDeleted_createdAt_idx";
    DROP INDEX IF EXISTS "targetId_targetType_isDeleted_createdAt_idx";
  `);
}
