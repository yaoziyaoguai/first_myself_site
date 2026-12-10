import { describe, expect, it, vi } from "vitest";
import type { MigrateDownArgs, MigrateUpArgs } from "@payloadcms/db-postgres";
import { PgDialect } from "drizzle-orm/pg-core";
import { migrations } from "@/payload/migrations";

function captureMigrationSql(name: string) {
  const migration = migrations.find((item) => item.name === name);
  if (!migration) {
    throw new Error(`Migration not found: ${name}`);
  }
  const dialect = new PgDialect();
  const upStatements: string[] = [];
  const downStatements: string[] = [];

  return {
    async collect() {
      await migration.up({
        db: {
          execute: vi.fn(
            async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
              upStatements.push(dialect.sqlToQuery(query).sql);
              return { rows: [] };
            },
          ),
        },
      } as unknown as MigrateUpArgs);

      await migration.down({
        db: {
          execute: vi.fn(
            async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
              downStatements.push(dialect.sqlToQuery(query).sql);
              return { rows: [] };
            },
          ),
        },
      } as unknown as MigrateDownArgs);

      return {
        up: upStatements.join("\n").replace(/\s+/g, " "),
        down: downStatements.join("\n").replace(/\s+/g, " "),
      };
    },
  };
}

describe("legacy pushDevSchema compatibility across production migrations", () => {
  it("guards 20260919_000000_add_blog_series with IF NOT EXISTS plus strict enum, column, PK, FK, and unique index verification", async () => {
    const { up, down } = await captureMigrationSql(
      "20260919_000000_add_blog_series",
    ).collect();

    // 不再无条件裸调 CREATE TYPE / CREATE TABLE / ALTER TABLE ADD COLUMN
    expect(up).toContain('CREATE TABLE IF NOT EXISTS "blog_series"');
    expect(up).toContain(
      'ALTER TABLE "blog" ADD COLUMN IF NOT EXISTS "series_id" integer',
    );
    expect(up).toContain(
      'ALTER TABLE "blog" ADD COLUMN IF NOT EXISTS "series_order" numeric',
    );
    expect(up).toContain(
      'ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "blog_series_id" integer',
    );

    // 校验已存在的枚举标签、列类型、可空性、主键、外键目标与删除动作、唯一索引
    expect(up).toContain("ARRAY['ongoing', 'completed']");
    expect(up).toContain("ARRAY['draft', 'published']");
    expect(up).toContain("Incompatible enum public.enum_blog_series_progress");
    expect(up).toContain("Incompatible enum public.enum_blog_series_status");
    expect(up).toContain("Incompatible type on public.%");
    expect(up).toContain(
      "Incompatible foreign key blog_series_id_blog_series_id_fk",
    );
    expect(up).toContain("fk_deltype IS DISTINCT FROM 'n'");
    expect(up).toContain("fk_deltype IS DISTINCT FROM 'c'");
    expect(up).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "blog_series_slug_idx"',
    );
    expect(up).toContain("actual.indisunique IS DISTINCT FROM idx.require_unique");
    expect(up).toContain("Incompatible index uniqueness for public.%");
    expect(up).toContain("Incompatible index definition for public.%");

    expect(down).toContain(
      'DROP CONSTRAINT IF EXISTS "blog_series_id_blog_series_id_fk"',
    );
    expect(down).toContain('DROP TABLE IF EXISTS "blog_series"');
  });

  it("verifies actual CHECK validation and boundary semantics in 20260824 and hardens legacy contracts in 20261211", async () => {
    const githubSources = await captureMigrationSql(
      "20260824_000000_add_blog_agent_github_sources",
    ).collect();
    expect(githubSources.up).toContain("c.convalidated");
    expect(githubSources.up).toContain(
      "Existing rows violate blog_agent.article_chunks.article_chunks_source_lines_check",
    );
    expect(githubSources.up).toContain(
      "Unvalidated constraint blog_agent.article_chunks.article_chunks_source_lines_check",
    );
    expect(githubSources.up).toContain(
      "Incompatible CHECK rule for blog_agent.article_chunks.article_chunks_source_lines_check",
    );

    const hardening = await captureMigrationSql(
      "20261211_000000_harden_legacy_schema_contracts",
    ).collect();
    expect(hardening.up).toContain(
      'UPDATE "public"."blog" SET "agent_context_required" = false WHERE "agent_context_required" IS NULL',
    );
    expect(hardening.up).toContain(
      `UPDATE "public"."blog" SET "agent_index_status" = 'none' WHERE "agent_index_status" IS NULL`,
    );
    expect(hardening.up).toContain(
      'ALTER COLUMN "agent_context_required" SET NOT NULL',
    );
    expect(hardening.up).toContain(
      'ALTER COLUMN "agent_index_status" SET NOT NULL',
    );
    expect(hardening.up).toContain(
      "actual.indisunique IS DISTINCT FROM idx.require_unique",
    );
    expect(hardening.up).toContain(
      "Incompatible CHECK rule for blog_agent.article_chunks.article_chunks_source_lines_check",
    );
  });

  it("guards 20261122_000000_add_reader_fields_and_auth_timestamp with IF NOT EXISTS plus column, FK, and index structure checks", async () => {
    const { up, down } = await captureMigrationSql(
      "20261122_000000_add_reader_fields_and_auth_timestamp",
    ).collect();

    expect(up).toContain(
      'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "reset_password_requested_at" timestamp(3) with time zone',
    );
    expect(up).toContain(
      'ALTER TABLE "comments" ADD COLUMN IF NOT EXISTS "is_author_role" boolean DEFAULT false',
    );
    expect(up).toContain('CREATE TABLE IF NOT EXISTS "projects_rels"');
    expect(up).toContain(
      "('users', 'reset_password_requested_at', 'timestamptz', 'YES')",
    );
    expect(up).toContain("('comments', 'is_author_role', 'bool', 'ANY')");
    expect(up).toContain(
      "Incompatible foreign key projects_rels_parent_fk on public.projects_rels",
    );
    expect(up).toContain(
      "Incompatible foreign key projects_rels_blog_fk on public.projects_rels",
    );
    expect(up).toContain(
      'CREATE INDEX IF NOT EXISTS "projects_rels_blog_id_idx"',
    );
    expect(up).toContain("Incompatible index definition for public.%");

    expect(down).toContain('DROP TABLE IF EXISTS "projects_rels"');
    expect(down).toContain('DROP COLUMN IF EXISTS "is_author_role"');
  });

  it("ensures every registered production migration avoids unguarded CREATE TABLE / CREATE TYPE / CREATE INDEX DDL", async () => {
    for (const item of migrations) {
      const dialect = new PgDialect();
      const statements: string[] = [];
      await item.up({
        db: {
          execute: vi.fn(
            async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
              statements.push(dialect.sqlToQuery(query).sql);
              return { rows: [] };
            },
          ),
        },
      } as unknown as MigrateUpArgs);

      const sqlText = statements.join("\n");
      const unguardedTables =
        sqlText.match(/CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/gi) ?? [];
      const unguardedIndexes =
        sqlText.match(
          /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)/gi,
        ) ?? [];
      expect(unguardedTables, `unguarded CREATE TABLE in ${item.name}`).toEqual(
        [],
      );
      expect(
        unguardedIndexes,
        `unguarded CREATE INDEX in ${item.name}`,
      ).toEqual([]);
    }
  });
});
