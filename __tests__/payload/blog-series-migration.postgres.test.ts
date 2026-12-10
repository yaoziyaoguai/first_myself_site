import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as migration from "@/payload/migrations/20260919_000000_add_blog_series";

const connectionString = process.env.MIGRATION_TEST_DATABASE_URL;
const describeWithPostgres = connectionString ? describe : describe.skip;
const keepSchema = process.env.MIGRATION_TEST_KEEP_SCHEMA === "1";
const bootstrapBaseSchema = process.env.MIGRATION_TEST_BOOTSTRAP === "1";

describeWithPostgres("blog series migration against PostgreSQL", () => {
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

    const columns = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'blog'
        AND column_name = ANY($1::text[])
      ORDER BY column_name
    `, [["series_id", "series_order"]]);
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

  it("executes the entire production migration chain cleanly on a brand-new empty PostgreSQL database", async () => {
    if (!process.env.BLOG_AGENT_TEST_DATABASE_URL) return;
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

      const coreTables = await isolated.pool.query<{ table_name: string }>(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'users', 'media', 'blog', 'blog_series', 'projects', 'projects_rels',
            'comments', 'likes', 'page_views', 'home', 'site_settings', 'about', 'contact'
          )
        ORDER BY table_name
      `);
      expect(coreTables.rows.map((r) => r.table_name)).toEqual([
        "about",
        "blog",
        "blog_series",
        "comments",
        "contact",
        "home",
        "likes",
        "media",
        "page_views",
        "projects",
        "projects_rels",
        "site_settings",
        "users",
      ]);

      const commentIndexes = await isolated.pool.query<{ indexname: string }>(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'comments'
          AND indexname IN (
            'targetId_targetType_isDeleted_createdAt_idx',
            'parentId_isDeleted_createdAt_idx'
          )
        ORDER BY indexname
      `);
      expect(commentIndexes.rows.map((r) => r.indexname)).toEqual([
        "parentId_isDeleted_createdAt_idx",
        "targetId_targetType_isDeleted_createdAt_idx",
      ]);
    } finally {
      await isolated.destroy();
    }
  }, 60_000);
});
