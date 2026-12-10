import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import * as githubSourcesMigration from "@/payload/migrations/20260824_000000_add_blog_agent_github_sources";
import * as migration from "@/payload/migrations/20260919_000000_add_blog_series";
import * as hardenContractsMigration from "@/payload/migrations/20261211_000000_harden_legacy_schema_contracts";

const connectionString = process.env.MIGRATION_TEST_DATABASE_URL;
const describeWithPostgres = connectionString ? describe : describe.skip;
const itWithIsolatedDatabase = it.skipIf(!process.env.BLOG_AGENT_TEST_DATABASE_URL);
const keepSchema = process.env.MIGRATION_TEST_KEEP_SCHEMA === "1";
const bootstrapBaseSchema = process.env.MIGRATION_TEST_BOOTSTRAP === "1";

type PgDatabaseErrorLike = {
  code?: string;
  message?: string;
  column?: string;
  constraint?: string;
  table?: string;
  cause?: unknown;
};

/** 穿透 DrizzleQueryError 等外层包装，提取底层 PostgreSQL DatabaseError。 */
function unwrapPgError(error: unknown): PgDatabaseErrorLike {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    const record = current as PgDatabaseErrorLike;
    if (typeof record.code === "string") {
      return record;
    }
    current = record.cause;
  }
  throw new Error(
    `Expected an underlying PostgreSQL DatabaseError with SQLSTATE code, received: ${String(error)}`,
  );
}

async function expectPgError(
  operation: () => Promise<unknown>,
  expected: {
    code: string;
    message?: RegExp;
    column?: string;
    constraint?: string;
    table?: string;
  },
): Promise<PgDatabaseErrorLike> {
  let caught: unknown;
  try {
    await operation();
  } catch (error) {
    caught = error;
  }
  expect(caught, "Expected PostgreSQL operation to reject").toBeDefined();
  const pgError = unwrapPgError(caught);
  expect(pgError.code).toBe(expected.code);
  if (expected.message) {
    expect(pgError.message).toMatch(expected.message);
  }
  if (expected.column !== undefined) {
    expect(pgError.column).toBe(expected.column);
  }
  if (expected.constraint !== undefined) {
    expect(pgError.constraint).toBe(expected.constraint);
  }
  if (expected.table !== undefined) {
    expect(pgError.table).toBe(expected.table);
  }
  return pgError;
}

async function assertBlogAgentColumnContract(pool: Pool): Promise<void> {
  const columns = await pool.query<{
    column_name: string;
    udt_name: string;
    column_default: string | null;
    is_nullable: string;
  }>(`
    SELECT column_name, udt_name, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'blog'
      AND column_name IN ('agent_context_required', 'agent_index_status')
    ORDER BY column_name
  `);
  expect(columns.rows).toEqual([
    {
      column_name: "agent_context_required",
      udt_name: "bool",
      column_default: "false",
      is_nullable: "NO",
    },
    {
      column_name: "agent_index_status",
      udt_name: "varchar",
      column_default: "'none'::character varying",
      is_nullable: "NO",
    },
  ]);

  const inserted = await pool.query<{
    agent_context_required: boolean;
    agent_index_status: string;
  }>(`
    INSERT INTO "public"."blog" ("title", "slug", "published_date", "excerpt", "status", "visibility")
    VALUES ('默认契约验证', 'contract-default-insert', now(), '摘要', 'draft', 'private')
    RETURNING "agent_context_required", "agent_index_status"
  `);
  expect(inserted.rows).toEqual([
    { agent_context_required: false, agent_index_status: "none" },
  ]);

  await expectPgError(
    () =>
      pool.query(`
        INSERT INTO "public"."blog" ("title", "slug", "published_date", "excerpt", "agent_context_required")
        VALUES ('空 required 拒绝', 'contract-null-req', now(), '摘要', NULL)
      `),
    { code: "23502", column: "agent_context_required", table: "blog" },
  );

  await expectPgError(
    () =>
      pool.query(`
        INSERT INTO "public"."blog" ("title", "slug", "published_date", "excerpt", "agent_index_status")
        VALUES ('空 status 拒绝', 'contract-null-status', now(), '摘要', NULL)
      `),
    { code: "23502", column: "agent_index_status", table: "blog" },
  );
}

async function seedChunkFixture(client: PoolClient): Promise<{
  blogId: number;
  packageHash: string;
}> {
  const blogRow = await client.query<{ id: number }>(`
    INSERT INTO "public"."blog" ("title", "slug", "published_date", "excerpt", "status", "visibility")
    VALUES ('行号约束夹具文章', 'source-lines-fixture', now(), '摘要', 'draft', 'private')
    RETURNING "id"
  `);
  const blogId = blogRow.rows[0]!.id;
  const packageHash = "a".repeat(64);
  await client.query(
    `
    INSERT INTO "blog_agent"."article_packages" (
      "blog_id", "package_hash", "article_hash", "manifest_json",
      "embedding_model", "embedding_dimensions", "chunk_count", "indexed_at"
    )
    VALUES ($1, $2, $3, '{}'::jsonb, 'text-embedding-v4', 3, 1, now())
  `,
    [blogId, packageHash, "b".repeat(64)],
  );
  return { blogId, packageHash };
}

describeWithPostgres("blog series and legacy pushDevSchema migrations against PostgreSQL", () => {
  const pool = new Pool({ connectionString, max: 1 });
  const db = drizzle(pool);

  beforeAll(async () => {
    if (bootstrapBaseSchema) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS "blog" ("id" serial PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS "payload_locked_documents_rels" (
          "id" serial PRIMARY KEY
        );
      `);
    }
    await migration.up({ db } as never);
  }, 30_000);

  afterAll(async () => {
    if (!keepSchema) await migration.down({ db } as never);
    await pool.end();
  }, 30_000);

  it("creates the series table and ordered article relationship", async () => {
    const tables = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'blog_series'
    `);
    expect(tables.rows).toEqual([{ table_name: "blog_series" }]);

    const columns = await pool.query<{ column_name: string }>(
      `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'blog'
        AND column_name = ANY($1::text[])
      ORDER BY column_name
    `,
      [["series_id", "series_order"]],
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual([
      "series_id",
      "series_order",
    ]);
  });

  it("keeps articles when a series is deleted", async () => {
    const constraints = await pool.query<{ confdeltype: string }>(`
      SELECT confdeltype
      FROM pg_constraint
      WHERE conname = 'blog_series_id_blog_series_id_fk'
    `);
    expect(constraints.rows).toEqual([{ confdeltype: "n" }]);
  });

  itWithIsolatedDatabase("executes the full production migration chain across empty DB, legacy pushDevSchema DB, and already-migrated DB, and rejects incompatible column types with underlying PG SQLSTATE", async () => {
    const { createIsolatedPostgresDatabase } = await import(
      "../helpers/blogAgentPostgres"
    );
    const { migrations } = await import("@/payload/migrations");

    // 起点 1：全新空数据库 + 再次全量幂等执行
    const emptyIsolated = await createIsolatedPostgresDatabase();
    try {
      const emptyDb = drizzle(emptyIsolated.pool);
      for (const item of migrations) {
        await item.up({ db: emptyDb } as never);
      }
      for (const item of migrations) {
        await item.up({ db: emptyDb } as never);
      }

      const sidecarTables = await emptyIsolated.pool.query<{
        table_schema: string;
        table_name: string;
      }>(`
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE (table_schema = 'blog_agent' AND table_name IN ('usage_daily', 'article_packages', 'article_chunks', 'unanswered_questions', 'questions'))
           OR (table_schema = 'blog_interactive' AND table_name = 'html_documents')
        ORDER BY table_schema, table_name
      `);
      expect(sidecarTables.rows).toHaveLength(6);
      await assertBlogAgentColumnContract(emptyIsolated.pool);
    } finally {
      await emptyIsolated.destroy();
    }

    // 起点 2：旧库（含可空 agent 列、全部 NULL/非空样本、合集顺序、projects_rels 关联与 dev/-1 标记）
    const legacyIsolated = await createIsolatedPostgresDatabase();
    try {
      const legacyDb = drizzle(legacyIsolated.pool);
      await migrations[0]!.up({ db: legacyDb } as never);
      await migrations[1]!.up({ db: legacyDb } as never);
      await migrations[9]!.up({ db: legacyDb } as never);
      await migrations[11]!.up({ db: legacyDb } as never);

      // 模拟真实 pushDevSchema 产出的可空 agent 列
      await legacyIsolated.pool.query(`
        ALTER TABLE "public"."blog"
          ADD COLUMN "agent_context_required" boolean DEFAULT false,
          ADD COLUMN "agent_package_hash" varchar,
          ADD COLUMN "agent_index_status" varchar DEFAULT 'none',
          ADD COLUMN "agent_indexed_package_hash" varchar,
          ADD COLUMN "agent_indexed_at" timestamptz;

        INSERT INTO "payload_migrations" ("name", "batch") VALUES ('dev', -1);
        INSERT INTO "blog_series" ("title", "slug", "description", "status", "progress")
        VALUES ('存量合集', 'legacy-series', '存量说明', 'published', 'ongoing');
        INSERT INTO "blog" (
          "title", "slug", "published_date", "excerpt", "series_id", "series_order",
          "status", "visibility", "agent_context_required", "agent_index_status"
        )
        VALUES
          ('双空文章', 'legacy-both-null', now(), '摘要', 1, 1, 'published', 'public', NULL, NULL),
          ('仅req为空', 'legacy-req-null', now(), '摘要', 1, 2, 'published', 'public', NULL, 'ready'),
          ('仅status为空', 'legacy-status-null', now(), '摘要', NULL, NULL, 'published', 'public', true, NULL),
          ('有效非空', 'legacy-valid', now(), '摘要', NULL, NULL, 'published', 'public', true, 'pending');
        INSERT INTO "projects" ("title", "slug", "description", "role", "period", "sort_order")
        VALUES ('存量项目', 'legacy-project', '关联说明', 'Author', '2026', 1);
        INSERT INTO "projects_rels" ("order", "parent_id", "path", "blog_id")
        VALUES (
          1,
          (SELECT id FROM "projects" WHERE slug = 'legacy-project'),
          'relatedArticles',
          (SELECT id FROM "blog" WHERE slug = 'legacy-both-null')
        );
        DELETE FROM "payload_migrations" WHERE "batch" = -1 AND "name" = 'dev';
      `);

      for (const item of migrations) {
        await item.up({ db: legacyDb } as never);
      }

      const backfilled = await legacyIsolated.pool.query<{
        slug: string;
        agent_context_required: boolean;
        agent_index_status: string;
        series_slug: string | null;
        series_order: string | null;
      }>(`
        SELECT b.slug, b.agent_context_required, b.agent_index_status,
               s.slug AS series_slug, b.series_order::text AS series_order
        FROM "public"."blog" b
        LEFT JOIN "public"."blog_series" s ON s.id = b.series_id
        ORDER BY b.id
      `);
      expect(backfilled.rows).toEqual([
        {
          slug: "legacy-both-null",
          agent_context_required: false,
          agent_index_status: "none",
          series_slug: "legacy-series",
          series_order: "1",
        },
        {
          slug: "legacy-req-null",
          agent_context_required: false,
          agent_index_status: "ready",
          series_slug: "legacy-series",
          series_order: "2",
        },
        {
          slug: "legacy-status-null",
          agent_context_required: true,
          agent_index_status: "none",
          series_slug: null,
          series_order: null,
        },
        {
          slug: "legacy-valid",
          agent_context_required: true,
          agent_index_status: "pending",
          series_slug: null,
          series_order: null,
        },
      ]);

      const relRows = await legacyIsolated.pool.query<{
        project_slug: string;
        blog_slug: string;
      }>(`
        SELECT p.slug AS project_slug, b.slug AS blog_slug
        FROM "public"."projects_rels" r
        JOIN "public"."projects" p ON p.id = r.parent_id
        JOIN "public"."blog" b ON b.id = r.blog_id
      `);
      expect(relRows.rows).toEqual([
        { project_slug: "legacy-project", blog_slug: "legacy-both-null" },
      ]);

      await assertBlogAgentColumnContract(legacyIsolated.pool);
    } finally {
      await legacyIsolated.destroy();
    }

    // 反向校验（问题一）：当 series_id 为 varchar 而非 int4 时，穿透 DrizzleQueryError 断言底层 PG P0001 与精确诊断
    const incompatibleIsolated = await createIsolatedPostgresDatabase();
    try {
      await incompatibleIsolated.pool.query(`
        CREATE TABLE "blog" ("id" serial PRIMARY KEY, "series_id" varchar);
        CREATE TABLE "payload_locked_documents_rels" ("id" serial PRIMARY KEY);
      `);
      const badDb = drizzle(incompatibleIsolated.pool);
      await expectPgError(() => migration.up({ db: badDb } as never), {
        code: "P0001",
        message:
          /^Incompatible type on public\.blog\.series_id: expected int4, got varchar$/,
      });
    } finally {
      await incompatibleIsolated.destroy();
    }
  }, 60_000);

  itWithIsolatedDatabase("enforces bidirectional uniqueness on blog_series indexes in both 20260919 and forward hardening migration", async () => {
    const { createIsolatedPostgresDatabase } = await import(
      "../helpers/blogAgentPostgres"
    );
    const { migrations } = await import("@/payload/migrations");

    const isolated = await createIsolatedPostgresDatabase();
    try {
      const isolatedDb = drizzle(isolated.pool);
      for (const item of migrations) {
        await item.up({ db: isolatedDb } as never);
      }

      // 1. 正常库：同一合集允许关联两篇不同文章，重复合集 slug 仍被唯一索引拒绝
      await isolated.pool.query(`
        INSERT INTO "public"."blog_series" ("title", "slug", "description", "status", "progress")
        VALUES ('正常合集', 'same-series-slug', '说明', 'published', 'ongoing');
        INSERT INTO "public"."blog" ("title", "slug", "published_date", "excerpt", "series_id", "series_order")
        VALUES
          ('合集文章 1', 'series-post-1', now(), '摘要', 1, 1),
          ('合集文章 2', 'series-post-2', now(), '摘要', 1, 2);
      `);

      await expectPgError(
        () =>
          isolated.pool.query(`
            INSERT INTO "public"."blog_series" ("title", "slug", "description", "status", "progress")
            VALUES ('重复合集', 'same-series-slug', '说明', 'published', 'ongoing')
          `),
        { code: "23505", constraint: "blog_series_slug_idx" },
      );

      // 2. 不兼容反例 A：将普通索引 blog_series_idx 改为同名唯一索引（仅有 1 篇文章的旧合集）
      await isolated.pool.query(`
        DELETE FROM "public"."blog" WHERE slug = 'series-post-2';
        DROP INDEX "public"."blog_series_idx";
        CREATE UNIQUE INDEX "blog_series_idx" ON "public"."blog" USING btree ("series_id");
      `);

      await expectPgError(() => migration.up({ db: isolatedDb } as never), {
        code: "P0001",
        message:
          /Incompatible index uniqueness for public\.blog_series_idx: expected unique=false, got unique=true/,
      });
      await expectPgError(
        () => hardenContractsMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Incompatible index uniqueness for public\.blog_series_idx: expected unique=false, got unique=true/,
        },
      );

      // 原有文章及关系保留完好
      const preserved = await isolated.pool.query<{ slug: string; series_id: number }>(
        `SELECT slug, series_id FROM "public"."blog" WHERE slug = 'series-post-1'`,
      );
      expect(preserved.rows).toEqual([{ slug: "series-post-1", series_id: 1 }]);

      // 纠正索引后，20260919 与前向加固迁移均可重新通过
      await isolated.pool.query(`
        DROP INDEX "public"."blog_series_idx";
        CREATE INDEX "blog_series_idx" ON "public"."blog" USING btree ("series_id");
      `);
      await migration.up({ db: isolatedDb } as never);
      await hardenContractsMigration.up({ db: isolatedDb } as never);

      // 3. 不兼容反例 B：将必须唯一的 blog_series_slug_idx 改为普通索引
      await isolated.pool.query(`
        DROP INDEX "public"."blog_series_slug_idx";
        CREATE INDEX "blog_series_slug_idx" ON "public"."blog_series" USING btree ("slug");
      `);

      await expectPgError(() => migration.up({ db: isolatedDb } as never), {
        code: "P0001",
        message:
          /Incompatible index uniqueness for public\.blog_series_slug_idx: expected unique=true, got unique=false/,
      });
      await expectPgError(
        () => hardenContractsMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Incompatible index uniqueness for public\.blog_series_slug_idx: expected unique=true, got unique=false/,
        },
      );

      // 纠正回唯一索引后恢复通过
      await isolated.pool.query(`
        DROP INDEX "public"."blog_series_slug_idx";
        CREATE UNIQUE INDEX "blog_series_slug_idx" ON "public"."blog_series" USING btree ("slug");
      `);
      await hardenContractsMigration.up({ db: isolatedDb } as never);
    } finally {
      await isolated.destroy();
    }
  }, 60_000);

  itWithIsolatedDatabase("verifies article_chunks_source_lines_check enforcement on real INSERT/UPDATE and rejects weak or unvalidated constraints", async () => {
    const { createIsolatedPostgresDatabase } = await import(
      "../helpers/blogAgentPostgres"
    );
    const { migrations } = await import("@/payload/migrations");

    const isolated = await createIsolatedPostgresDatabase();
    try {
      const isolatedDb = drizzle(isolated.pool);
      for (const item of migrations) {
        await item.up({ db: isolatedDb } as never);
      }

      // 1. 真实 INSERT 与 UPDATE 契约验证（SAVEPOINT 隔离每条反例）
      const client = await isolated.pool.connect();
      try {
        await client.query("BEGIN");
        const { blogId, packageHash } = await seedChunkFixture(client);

        const validPairs: Array<[string, number | null, number | null]> = [
          ["valid-nulls", null, null],
          ["valid-single", 1, 1],
          ["valid-range", 2, 10],
        ];
        for (const [chunkId, start, end] of validPairs) {
          await client.query(
            `
            INSERT INTO "blog_agent"."article_chunks" (
              "blog_id", "package_hash", "chunk_id", "source_kind", "source_path",
              "heading", "anchor", "ordinal", "content", "embedding",
              "source_line_start", "source_line_end"
            )
            VALUES ($1, $2, $3, 'code', 'src/demo.ts', 'Demo', 'demo', 0, 'body', ARRAY[1,0,0]::real[], $4, $5)
          `,
            [blogId, packageHash, chunkId, start, end],
          );
        }

        const invalidPairs: Array<[number | null, number | null]> = [
          [null, 2],
          [2, null],
          [0, 1],
          [-1, 2],
          [10, 2],
        ];

        for (let i = 0; i < invalidPairs.length; i += 1) {
          const [start, end] = invalidPairs[i]!;
          const insertSp = `sp_ins_${i}`;
          await client.query(`SAVEPOINT ${insertSp}`);
          await expectPgError(
            () =>
              client.query(
                `
                INSERT INTO "blog_agent"."article_chunks" (
                  "blog_id", "package_hash", "chunk_id", "source_kind", "source_path",
                  "heading", "anchor", "ordinal", "content", "embedding",
                  "source_line_start", "source_line_end"
                )
                VALUES ($1, $2, $3, 'code', 'src/demo.ts', 'Demo', 'demo', 1, 'body', ARRAY[1,0,0]::real[], $4, $5)
              `,
                [blogId, packageHash, `bad-ins-${i}`, start, end],
              ),
            {
              code: "23514",
              constraint: "article_chunks_source_lines_check",
              table: "article_chunks",
            },
          );
          await client.query(`ROLLBACK TO SAVEPOINT ${insertSp}`);
          await client.query(`RELEASE SAVEPOINT ${insertSp}`);

          const updateSp = `sp_upd_${i}`;
          await client.query(`SAVEPOINT ${updateSp}`);
          await expectPgError(
            () =>
              client.query(
                `
                UPDATE "blog_agent"."article_chunks"
                   SET "source_line_start" = $1, "source_line_end" = $2
                 WHERE "blog_id" = $3 AND "package_hash" = $4 AND "chunk_id" = 'valid-single'
              `,
                [start, end, blogId, packageHash],
              ),
            {
              code: "23514",
              constraint: "article_chunks_source_lines_check",
              table: "article_chunks",
            },
          );
          await client.query(`ROLLBACK TO SAVEPOINT ${updateSp}`);
          await client.query(`RELEASE SAVEPOINT ${updateSp}`);
        }
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }

      // 2. 弱约束反例（仅校验空值成对出现，放行 (10, 2) / (0, 1) / (-1, 2)）必须被 20260824 与 20261211 拒绝
      await isolated.pool.query(`
        ALTER TABLE "blog_agent"."article_chunks"
          DROP CONSTRAINT "article_chunks_source_lines_check";
        ALTER TABLE "blog_agent"."article_chunks"
          ADD CONSTRAINT "article_chunks_source_lines_check"
          CHECK (("source_line_start" IS NULL) = ("source_line_end" IS NULL));
      `);

      await expectPgError(
        () => githubSourcesMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Incompatible CHECK rule for blog_agent\.article_chunks\.article_chunks_source_lines_check/,
        },
      );
      await expectPgError(
        () => hardenContractsMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Incompatible CHECK rule for blog_agent\.article_chunks\.article_chunks_source_lines_check/,
        },
      );

      // 3. 未验证约束（NOT VALID，convalidated = false）必须被拒绝
      await isolated.pool.query(`
        ALTER TABLE "blog_agent"."article_chunks"
          DROP CONSTRAINT "article_chunks_source_lines_check";
        ALTER TABLE "blog_agent"."article_chunks"
          ADD CONSTRAINT "article_chunks_source_lines_check"
          CHECK (
            ("source_line_start" IS NULL AND "source_line_end" IS NULL) OR
            (
              "source_line_start" IS NOT NULL AND
              "source_line_end" IS NOT NULL AND
              "source_line_start" >= 1 AND
              "source_line_end" >= "source_line_start"
            )
          ) NOT VALID;
      `);

      await expectPgError(
        () => githubSourcesMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Unvalidated constraint blog_agent\.article_chunks\.article_chunks_source_lines_check/,
        },
      );
      await expectPgError(
        () => hardenContractsMigration.up({ db: isolatedDb } as never),
        {
          code: "P0001",
          message:
            /Unvalidated constraint blog_agent\.article_chunks\.article_chunks_source_lines_check/,
        },
      );

      // 4. 移除不兼容约束后重跑，自动按标准定义重建并进入已验证状态
      await isolated.pool.query(`
        ALTER TABLE "blog_agent"."article_chunks"
          DROP CONSTRAINT "article_chunks_source_lines_check";
      `);
      await hardenContractsMigration.up({ db: isolatedDb } as never);

      const validated = await isolated.pool.query<{ convalidated: boolean }>(`
        SELECT convalidated
        FROM pg_constraint
        WHERE conrelid = 'blog_agent.article_chunks'::regclass
          AND conname = 'article_chunks_source_lines_check'
      `);
      expect(validated.rows).toEqual([{ convalidated: true }]);
    } finally {
      await isolated.destroy();
    }
  }, 60_000);

  itWithIsolatedDatabase("refuses to create article_chunks_source_lines_check over invalid historical rows without touching them", async () => {
    const { createIsolatedPostgresDatabase } = await import(
      "../helpers/blogAgentPostgres"
    );
    const { migrations } = await import("@/payload/migrations");

    const isolated = await createIsolatedPostgresDatabase();
    try {
      const isolatedDb = drizzle(isolated.pool);
      for (const item of migrations) {
        await item.up({ db: isolatedDb } as never);
      }

      // 模拟约束缺失的存量库，并写入违反行号契约的历史 chunk（起始行 10 > 结束行 2）
      await isolated.pool.query(`
        ALTER TABLE "blog_agent"."article_chunks"
          DROP CONSTRAINT "article_chunks_source_lines_check";
      `);
      const client = await isolated.pool.connect();
      let blogId: number;
      let packageHash: string;
      try {
        ({ blogId, packageHash } = await seedChunkFixture(client));
        await client.query(
          `
          INSERT INTO "blog_agent"."article_chunks" (
            "blog_id", "package_hash", "chunk_id", "source_kind", "source_path",
            "heading", "anchor", "ordinal", "content", "embedding",
            "source_line_start", "source_line_end"
          )
          VALUES ($1, $2, 'legacy-bad-range', 'code', 'src/demo.ts', 'Demo', 'demo', 0, 'body', ARRAY[1,0,0]::real[], 10, 2)
        `,
          [blogId, packageHash],
        );
      } finally {
        client.release();
      }

      const diagnostic =
        /Existing rows violate blog_agent\.article_chunks\.article_chunks_source_lines_check: 1 row\(s\)/;
      await expectPgError(
        () => githubSourcesMigration.up({ db: isolatedDb } as never),
        { code: "P0001", message: diagnostic },
      );
      await expectPgError(
        () => hardenContractsMigration.up({ db: isolatedDb } as never),
        { code: "P0001", message: diagnostic },
      );

      // 迁移失败不得创建约束，也不得改写或删除历史行
      const noConstraint = await isolated.pool.query(`
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'blog_agent.article_chunks'::regclass
          AND conname = 'article_chunks_source_lines_check'
      `);
      expect(noConstraint.rows).toEqual([]);
      const untouched = await isolated.pool.query<{
        source_line_start: number;
        source_line_end: number;
      }>(`
        SELECT source_line_start, source_line_end
        FROM "blog_agent"."article_chunks"
        WHERE chunk_id = 'legacy-bad-range'
      `);
      expect(untouched.rows).toEqual([
        { source_line_start: 10, source_line_end: 2 },
      ]);

      // 人工修正历史数据后，迁移按标准定义建约束并进入已验证状态
      await isolated.pool.query(`
        UPDATE "blog_agent"."article_chunks"
           SET "source_line_start" = 2, "source_line_end" = 10
         WHERE chunk_id = 'legacy-bad-range'
      `);
      await hardenContractsMigration.up({ db: isolatedDb } as never);
      const validated = await isolated.pool.query<{ convalidated: boolean }>(`
        SELECT convalidated FROM pg_constraint
        WHERE conrelid = 'blog_agent.article_chunks'::regclass
          AND conname = 'article_chunks_source_lines_check'
      `);
      expect(validated.rows).toEqual([{ convalidated: true }]);
    } finally {
      await isolated.destroy();
    }
  }, 60_000);

  itWithIsolatedDatabase("upgrades a real Payload pushDevSchema database via the production migrate CLI while preserving legacy data and tightening all contracts", async () => {
    const { createIsolatedPostgresDatabase } = await import(
      "../helpers/blogAgentPostgres"
    );
    const { migrations } = await import("@/payload/migrations");

    const isolated = await createIsolatedPostgresDatabase();
    // 开发适配器初始化会自动生成 payload-types.ts；重定向到临时目录，避免污染仓库工作区
    const typesDir = mkdtempSync(join(tmpdir(), "payload-types-"));
    try {
      const baseEnv = {
        ...process.env,
        DATABASE_URL: isolated.connectionString,
        PAYLOAD_SECRET: "postgres-migration-e2e-secret-32-chars",
        NEXT_PUBLIC_SERVER_URL: "http://127.0.0.1:3000",
        BLOG_AGENT_ENABLED: "false",
        BLOG_AGENT_GENERATION_ENABLED: "false",
      };

      // 1. 通过真实 Payload 开发适配器执行 pushDevSchema，生成真实旧库与 dev / -1 标记
      const pushResult = spawnSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `import { getPayload } from "payload";
           import config from "./payload.config.ts";
           const payload = await getPayload({ config });
           await payload.db.destroy();
           process.exit(0);`,
        ],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: {
            ...baseEnv,
            NODE_ENV: "development",
            PAYLOAD_TS_OUTPUT_PATH: join(typesDir, "payload-types.ts"),
          },
          timeout: 60_000,
        },
      );
      expect(pushResult.error).toBeUndefined();
      expect(pushResult.status, pushResult.stderr || pushResult.stdout).toBe(0);

      // 确认真实 schema push 写下了 dev/-1 标记，且两列在未迁移前确实允许 NULL
      const devMarkers = await isolated.pool.query<{ name: string; batch: string }>(
        `SELECT name, batch::text AS batch FROM "public"."payload_migrations" ORDER BY id`,
      );
      expect(devMarkers.rows).toEqual([{ name: "dev", batch: "-1" }]);
      const preNullable = await isolated.pool.query<{
        column_name: string;
        is_nullable: string;
      }>(`
        SELECT column_name, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'blog'
          AND column_name IN ('agent_context_required', 'agent_index_status')
        ORDER BY column_name
      `);
      expect(preNullable.rows).toEqual([
        { column_name: "agent_context_required", is_nullable: "YES" },
        { column_name: "agent_index_status", is_nullable: "YES" },
      ]);

      // 2. 写入存量合集、显式 series_order、4 种 NULL/非空组合文章以及项目关联，再按 ci-cd.yml 清理 dev/-1
      await isolated.pool.query(`
        INSERT INTO "public"."blog_series" ("title", "slug", "description", "status", "progress")
        VALUES ('真实旧库合集', 'real-legacy-series', 'schema push 旧库合集', 'published', 'ongoing');

        INSERT INTO "public"."blog" (
          "title", "slug", "published_date", "excerpt", "series_id", "series_order",
          "status", "visibility", "agent_context_required", "agent_index_status"
        )
        VALUES
          ('双空样本', 'push-both-null', '2026-01-01T00:00:00Z', '摘要', 1, 1, 'published', 'public', NULL, NULL),
          ('仅req为空', 'push-req-null', '2026-01-02T00:00:00Z', '摘要', 1, 2, 'published', 'public', NULL, 'ready'),
          ('仅status为空', 'push-status-null', '2026-01-03T00:00:00Z', '摘要', NULL, NULL, 'published', 'public', true, NULL),
          ('双列非空', 'push-valid-both', '2026-01-04T00:00:00Z', '摘要', NULL, NULL, 'published', 'public', true, 'pending');

        INSERT INTO "public"."projects" ("title", "slug", "description", "role", "period", "sort_order")
        VALUES ('真实旧库项目', 'real-legacy-project', '关联旧文章', 'Author', '2026', 1);

        INSERT INTO "public"."projects_rels" ("order", "parent_id", "path", "blog_id")
        VALUES (
          1,
          (SELECT id FROM "public"."projects" WHERE slug = 'real-legacy-project'),
          'relatedArticles',
          (SELECT id FROM "public"."blog" WHERE slug = 'push-both-null')
        );

        DELETE FROM "public"."payload_migrations" WHERE "batch" = -1 AND "name" = 'dev';
      `);

      const preIds = await isolated.pool.query<{ id: number; slug: string }>(
        `SELECT id, slug FROM "public"."blog" ORDER BY id`,
      );

      // 3. 通过项目生产入口执行 payload migrate，并验证第二次空跑幂等
      const payloadBin = resolve(process.cwd(), "node_modules/payload/bin.js");
      const firstMigrate = spawnSync(process.execPath, [payloadBin, "migrate"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...baseEnv, NODE_ENV: "production" },
        timeout: 60_000,
      });
      expect(firstMigrate.error).toBeUndefined();
      expect(
        firstMigrate.status,
        firstMigrate.stderr || firstMigrate.stdout,
      ).toBe(0);

      const secondMigrate = spawnSync(process.execPath, [payloadBin, "migrate"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...baseEnv, NODE_ENV: "production" },
        timeout: 60_000,
      });
      expect(secondMigrate.error).toBeUndefined();
      expect(
        secondMigrate.status,
        secondMigrate.stderr || secondMigrate.stdout,
      ).toBe(0);

      // 4. 按当前注册清单核对迁移记录、历史 ID/关联保留、回填结果、sidecar 对象及写入契约
      const recorded = await isolated.pool.query<{ name: string }>(
        `SELECT name FROM "public"."payload_migrations" ORDER BY id`,
      );
      expect(recorded.rows.map((row) => row.name)).toEqual(
        migrations.map((item) => item.name),
      );

      const postBlogs = await isolated.pool.query<{
        id: number;
        slug: string;
        series_id: number | null;
        series_order: string | null;
        agent_context_required: boolean;
        agent_index_status: string;
      }>(`
        SELECT id, slug, series_id, series_order::text AS series_order,
               agent_context_required, agent_index_status
        FROM "public"."blog"
        ORDER BY id
      `);
      expect(postBlogs.rows.map(({ id, slug }) => ({ id, slug }))).toEqual(
        preIds.rows,
      );
      expect(
        postBlogs.rows.map((row) => ({
          slug: row.slug,
          series_id: row.series_id,
          series_order: row.series_order,
          agent_context_required: row.agent_context_required,
          agent_index_status: row.agent_index_status,
        })),
      ).toEqual([
        {
          slug: "push-both-null",
          series_id: 1,
          series_order: "1",
          agent_context_required: false,
          agent_index_status: "none",
        },
        {
          slug: "push-req-null",
          series_id: 1,
          series_order: "2",
          agent_context_required: false,
          agent_index_status: "ready",
        },
        {
          slug: "push-status-null",
          series_id: null,
          series_order: null,
          agent_context_required: true,
          agent_index_status: "none",
        },
        {
          slug: "push-valid-both",
          series_id: null,
          series_order: null,
          agent_context_required: true,
          agent_index_status: "pending",
        },
      ]);

      const relRows = await isolated.pool.query<{
        project_slug: string;
        blog_slug: string;
      }>(`
        SELECT p.slug AS project_slug, b.slug AS blog_slug
        FROM "public"."projects_rels" r
        JOIN "public"."projects" p ON p.id = r.parent_id
        JOIN "public"."blog" b ON b.id = r.blog_id
      `);
      expect(relRows.rows).toEqual([
        { project_slug: "real-legacy-project", blog_slug: "push-both-null" },
      ]);

      const sidecarTables = await isolated.pool.query<{
        table_schema: string;
        table_name: string;
      }>(`
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE table_schema IN ('blog_agent', 'blog_interactive')
        ORDER BY table_schema, table_name
      `);
      expect(sidecarTables.rows).toEqual([
        { table_schema: "blog_agent", table_name: "answer_cache" },
        { table_schema: "blog_agent", table_name: "article_chunks" },
        { table_schema: "blog_agent", table_name: "article_packages" },
        { table_schema: "blog_agent", table_name: "generation_events" },
        { table_schema: "blog_agent", table_name: "questions" },
        { table_schema: "blog_agent", table_name: "unanswered_questions" },
        { table_schema: "blog_agent", table_name: "usage_daily" },
        { table_schema: "blog_interactive", table_name: "html_documents" },
      ]);

      await assertBlogAgentColumnContract(isolated.pool);
    } finally {
      rmSync(typesDir, { recursive: true, force: true });
      await isolated.destroy();
    }
  }, 120_000);
});
