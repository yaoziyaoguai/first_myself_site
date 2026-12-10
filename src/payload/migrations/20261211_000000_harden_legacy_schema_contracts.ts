import {
  type MigrateDownArgs,
  type MigrateUpArgs,
  sql,
} from "@payloadcms/db-postgres";
import { LEGACY_SCHEMA_CONTRACTS_SQL } from "../migrationContracts";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ${sql.raw(LEGACY_SCHEMA_CONTRACTS_SQL)}

    UPDATE "public"."blog"
       SET "agent_context_required" = false
     WHERE "agent_context_required" IS NULL;

    UPDATE "public"."blog"
       SET "agent_index_status" = 'none'
     WHERE "agent_index_status" IS NULL;

    ALTER TABLE "public"."blog"
      ALTER COLUMN "agent_context_required" SET DEFAULT false,
      ALTER COLUMN "agent_context_required" SET NOT NULL,
      ALTER COLUMN "agent_index_status" SET DEFAULT 'none',
      ALTER COLUMN "agent_index_status" SET NOT NULL;
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // 契约加固迁移不反向放松 NOT NULL 或删除有效约束，避免破坏全新库基线与已回填数据。
  await db.execute(sql`SELECT 1;`);
}
