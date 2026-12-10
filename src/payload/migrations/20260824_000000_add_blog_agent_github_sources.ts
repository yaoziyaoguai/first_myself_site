import {
  type MigrateDownArgs,
  type MigrateUpArgs,
  sql,
} from "@payloadcms/db-postgres";
import { ARTICLE_CHUNKS_SOURCE_LINES_CHECK_SQL } from "../migrationContracts";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "blog_agent"."article_chunks"
      ADD COLUMN IF NOT EXISTS "source_repository" text,
      ADD COLUMN IF NOT EXISTS "source_commit" varchar(64),
      ADD COLUMN IF NOT EXISTS "source_line_start" integer,
      ADD COLUMN IF NOT EXISTS "source_line_end" integer;

    ${sql.raw(ARTICLE_CHUNKS_SOURCE_LINES_CHECK_SQL)}
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "blog_agent"."article_chunks"
      DROP CONSTRAINT IF EXISTS "article_chunks_source_lines_check",
      DROP COLUMN IF EXISTS "source_line_end",
      DROP COLUMN IF EXISTS "source_line_start",
      DROP COLUMN IF EXISTS "source_commit",
      DROP COLUMN IF EXISTS "source_repository";
  `);
}
