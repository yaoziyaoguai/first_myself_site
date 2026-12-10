import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createIsolatedPostgresDatabase,
  type IsolatedPostgresDatabase,
} from "../helpers/blogAgentPostgres";

const verifyMigration = "20261211_010000_verify_legacy_schema_contracts";
const chunks = "blog_agent.article_chunks";
const lineCheck = "article_chunks_source_lines_check";
const seriesFk = "blog_series_id_blog_series_id_fk";
const addSeriesFk = `ALTER TABLE blog ADD CONSTRAINT ${seriesFk}
  FOREIGN KEY (series_id) REFERENCES blog_series(id) ON DELETE SET NULL`;
const bothSet = "source_line_start IS NOT NULL AND source_line_end IS NOT NULL";
const bothNull = "source_line_start IS NULL AND source_line_end IS NULL";
const standardRule = `(${bothNull}) OR (${bothSet} AND source_line_start >= 1 AND source_line_end >= source_line_start)`;

const cases = [
  {
    name: "倒序一行的已验证 CHECK 及其已有违规行",
    alter: `ALTER TABLE ${chunks} DROP CONSTRAINT ${lineCheck};
      ALTER TABLE ${chunks} ADD CONSTRAINT ${lineCheck} CHECK ((${bothNull}) OR
        (${bothSet} AND source_line_start >= 1 AND source_line_end >= 1 AND source_line_end >= source_line_start - 1));
      UPDATE ${chunks} SET source_line_start = 3, source_line_end = 2`,
    diagnostic: /Incompatible CHECK rule for blog_agent\.article_chunks\.article_chunks_source_lines_check/,
    repair: `UPDATE ${chunks} SET source_line_end = 3;
      ALTER TABLE ${chunks} DROP CONSTRAINT ${lineCheck};
      ALTER TABLE ${chunks} ADD CONSTRAINT ${lineCheck} CHECK (${standardRule})`,
  },
  {
    name: "历史迁移已登记但 series_id 为 varchar",
    alter: `ALTER TABLE blog DROP CONSTRAINT ${seriesFk};
      ALTER TABLE blog ALTER COLUMN series_id TYPE varchar USING series_id::varchar`,
    diagnostic: /public\.blog\.series_id: expected int4, got varchar/,
    repair: `ALTER TABLE blog ALTER COLUMN series_id TYPE integer USING series_id::integer; ${addSeriesFk}`,
  },
  {
    name: "series_id 类型正确但缺少已登记的外键",
    alter: `ALTER TABLE blog DROP CONSTRAINT ${seriesFk}`,
    diagnostic: /foreign key blog_series_id_blog_series_id_fk on public\.blog/,
    repair: addSeriesFk,
  },
  {
    name: "agent_index_status 为 varchar(4)",
    alter: "ALTER TABLE blog ALTER COLUMN agent_index_status TYPE varchar(4)",
    diagnostic: /agent_index_status: expected character varying, got character varying\(4\)/,
    repair: "ALTER TABLE blog ALTER COLUMN agent_index_status TYPE varchar",
  },
  {
    name: "slug 唯一索引使用不同的排序规则",
    alter: `CREATE COLLATION case_insensitive (provider=icu, locale='und-u-ks-level2', deterministic=false);
      DROP INDEX blog_series_slug_idx;
      CREATE UNIQUE INDEX blog_series_slug_idx ON blog_series(slug COLLATE case_insensitive)`,
    diagnostic: /Incompatible index collation for public\.blog_series_slug_idx: expected .+, got .+/,
    repair: `DROP INDEX blog_series_slug_idx;
      CREATE UNIQUE INDEX blog_series_slug_idx ON blog_series(slug);
      DROP COLLATION case_insensitive`,
  },
  {
    name: "slug 列和索引同时改用忽略大小写的排序规则",
    alter: `CREATE COLLATION case_insensitive (provider=icu, locale='und-u-ks-level2', deterministic=false);
      DROP INDEX blog_series_slug_idx;
      ALTER TABLE blog_series ALTER COLUMN slug TYPE varchar COLLATE case_insensitive;
      CREATE UNIQUE INDEX blog_series_slug_idx ON blog_series(slug)`,
    diagnostic: /Incompatible index collation for public\.blog_series_slug_idx: expected .+, got .+/,
    repair: `DROP INDEX blog_series_slug_idx;
      ALTER TABLE blog_series ALTER COLUMN slug TYPE varchar COLLATE "default";
      CREATE UNIQUE INDEX blog_series_slug_idx ON blog_series(slug);
      DROP COLLATION case_insensitive`,
  },
];

describe.skipIf(!process.env.BLOG_AGENT_TEST_DATABASE_URL)("生产 CLI 复核旧版已登记的迁移", () => {
  let isolated: IsolatedPostgresDatabase;

  function migrate() {
    const result = spawnSync(process.execPath, [resolve("node_modules/payload/bin.js"), "migrate"], {
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: isolated.connectionString,
        PAYLOAD_SECRET: "isolated-migration-contracts-test-secret",
        NEXT_PUBLIC_SERVER_URL: "http://127.0.0.1:3000",
        BLOG_AGENT_ENABLED: "false",
        BLOG_AGENT_GENERATION_ENABLED: "false",
      },
    });
    if (result.error) throw result.error;
    return { status: result.status, output: result.stdout + result.stderr };
  }

  async function ledger() {
    const result = await isolated.pool.query("SELECT id, name, batch, created_at FROM payload_migrations ORDER BY id");
    return result.rows;
  }

  async function rows() {
    const result = await isolated.pool.query(`
      SELECT b.id, b.slug, b.series_id::text, b.agent_index_status, c.source_line_start, c.source_line_end
        FROM blog b JOIN blog_agent.article_chunks c ON c.blog_id = b.id
    `);
    expect(result.rows).toHaveLength(1);
    return result.rows;
  }

  beforeAll(async () => {
    isolated = await createIsolatedPostgresDatabase();
    const initial = migrate();
    expect(initial.status, initial.output).toBe(0);
    // 旧版加固已真实执行并记账，仅移除当前待验迁移的记录以还原升级起点。
    await isolated.pool.query("DELETE FROM payload_migrations WHERE name = $1", [verifyMigration]);
    expect((await ledger()).at(-1)?.name).toBe("20261211_000000_harden_legacy_schema_contracts");
    await isolated.pool.query(`
      INSERT INTO blog_series(title,slug,description) VALUES ('旧合集','FieldNotes','历史说明');
      INSERT INTO blog(title,slug,published_date,excerpt,series_id)
        SELECT '旧文章','legacy-contract-post',now(),'历史正文',id FROM blog_series WHERE slug='FieldNotes';
      INSERT INTO blog_agent.article_packages(blog_id,package_hash,article_hash,manifest_json,embedding_model,embedding_dimensions,chunk_count,indexed_at)
        SELECT id,'package','article','{}','fixture',1,1,now() FROM blog WHERE slug='legacy-contract-post';
      INSERT INTO blog_agent.article_chunks(blog_id,package_hash,chunk_id,source_kind,source_path,heading,anchor,ordinal,content,embedding,source_line_start,source_line_end)
        SELECT blog_id,package_hash,'chunk','code','file.ts','heading','a',0,'text',ARRAY[1::real],1,1
        FROM blog_agent.article_packages
    `);
  }, 90_000);

  afterAll(async () => { await isolated.destroy(); });

  it.each(cases)("拒绝 $name，且保留记录和历史数据", async ({ alter, diagnostic, repair }) => {
    await isolated.pool.query(alter);
    try {
      const history = await ledger();
      const original = await rows();
      const result = migrate();
      expect(result.status, result.output).toBe(1);
      expect(result.output).toMatch(diagnostic);
      expect(await ledger()).toEqual(history);
      expect(await rows()).toEqual(original);
    } finally {
      await isolated.pool.query(repair);
    }
  }, 90_000);

  it("纠正结构后只登记本次迁移，重跑空操作，正常业务读写成功", async () => {
    const before = await ledger();
    const first = migrate();
    expect(first.status, first.output).toBe(0);
    const after = await ledger();
    expect(after.slice(0, -1)).toEqual(before);
    expect(after.at(-1)?.name).toBe(verifyMigration);
    const again = migrate();
    expect(again.status, again.output).toBe(0);
    expect(await ledger()).toEqual(after);

    await isolated.pool.query(`
      UPDATE blog SET agent_index_status='pending' WHERE slug='legacy-contract-post';
      UPDATE blog SET agent_index_status='ready' WHERE slug='legacy-contract-post';
      INSERT INTO blog_series(title,slug,description) VALUES ('另一合集','fieldnotes','历史说明')
    `);
    const link = await isolated.pool.query("SELECT s.slug,b.agent_index_status FROM blog b JOIN blog_series s ON b.series_id=s.id");
    expect(link.rows).toEqual([{ slug: "FieldNotes", agent_index_status: "ready" }]);
    await expect(isolated.pool.query(`UPDATE ${chunks} SET source_line_start=3,source_line_end=2`))
      .rejects.toMatchObject({ code: "23514", constraint: lineCheck });
  }, 120_000);
});
