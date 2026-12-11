import { describe, expect, it, vi } from "vitest";
import type { BasePayload } from "payload";
import type {
  MigrateDownArgs,
  MigrateUpArgs,
  PostgresAdapter,
} from "@payloadcms/db-postgres";
import { PgDialect } from "drizzle-orm/pg-core";
import payloadConfig from "../../payload.config";
import { siteDefaults } from "@/content/siteDefaults";
import Projects from "@/payload/collections/Projects";
import Home from "@/payload/globals/Home";
import SiteSettings from "@/payload/globals/SiteSettings";
import { migrations } from "@/payload/migrations";
import * as configurableContentSchemaMigration from "@/payload/migrations/20260810_000000_add_configurable_content_columns";
import * as pageViewsSchemaMigration from "@/payload/migrations/20260810_110000_add_page_views";
import * as blogAgentRuntimeMigration from "@/payload/migrations/20260821_000000_add_blog_agent_runtime";
import * as blogAgentArticlePackageMigration from "@/payload/migrations/20260823_000000_add_blog_agent_article_packages";
import * as blogAgentGithubSourceMigration from "@/payload/migrations/20260824_000000_add_blog_agent_github_sources";
import * as unansweredAgentQuestionsMigration from "@/payload/migrations/20260826_000000_add_unanswered_agent_questions";
import * as ownerAnalyticsFieldsMigration from "@/payload/migrations/20260826_010000_add_owner_analytics_fields";
import * as agentQuestionLogMigration from "@/payload/migrations/20260827_000000_add_agent_question_log";
import * as ownerAnalyticsIdentityMigration from "@/payload/migrations/20260828_000000_propagate_owner_analytics";
import * as blogSeriesSchemaMigration from "@/payload/migrations/20260919_000000_add_blog_series";
import * as blogInteractiveHtmlMigration from "@/payload/migrations/20261021_000000_add_blog_interactive_html";
import {
  CONFIGURABLE_CONTENT_VERSION,
  backfillConfigurableContent,
} from "@/payload/backfillConfigurableContent";

import * as readerFieldsMigration from "@/payload/migrations/20261122_000000_add_reader_fields_and_auth_timestamp";
import * as commentsIndexesMigration from "@/payload/migrations/20261210_000000_add_comments_query_indexes";
import * as hardenLegacyContractsMigration from "@/payload/migrations/20261211_000000_harden_legacy_schema_contracts";
import * as verifyLegacySchemaContracts from "@/payload/migrations/20261211_010000_verify_legacy_schema_contracts";

const castPayload = (mock: Record<string, unknown>): BasePayload =>
  mock as unknown as BasePayload;

describe("configurable portfolio content", () => {
  it("bundles the additive schema migration into the production adapter", async () => {
    const config = await payloadConfig;
    const adapter = config.db.init({
      payload: {} as BasePayload,
    }) as PostgresAdapter;

    expect(adapter.prodMigrations).toBe(migrations);
    expect(migrations).toEqual([
      {
        name: "20260810_000000_add_configurable_content_columns",
        up: configurableContentSchemaMigration.up,
        down: configurableContentSchemaMigration.down,
      },
      {
        name: "20260810_110000_add_page_views",
        up: pageViewsSchemaMigration.up,
        down: pageViewsSchemaMigration.down,
      },
      {
        name: "20260821_000000_add_blog_agent_runtime",
        up: blogAgentRuntimeMigration.up,
        down: blogAgentRuntimeMigration.down,
      },
      {
        name: "20260823_000000_add_blog_agent_article_packages",
        up: blogAgentArticlePackageMigration.up,
        down: blogAgentArticlePackageMigration.down,
      },
      {
        name: "20260824_000000_add_blog_agent_github_sources",
        up: blogAgentGithubSourceMigration.up,
        down: blogAgentGithubSourceMigration.down,
      },
      {
        name: "20260826_000000_add_unanswered_agent_questions",
        up: unansweredAgentQuestionsMigration.up,
        down: unansweredAgentQuestionsMigration.down,
      },
      {
        name: "20260826_010000_add_owner_analytics_fields",
        up: ownerAnalyticsFieldsMigration.up,
        down: ownerAnalyticsFieldsMigration.down,
      },
      {
        name: "20260827_000000_add_agent_question_log",
        up: agentQuestionLogMigration.up,
        down: agentQuestionLogMigration.down,
      },
      {
        name: "20260828_000000_propagate_owner_analytics",
        up: ownerAnalyticsIdentityMigration.up,
        down: ownerAnalyticsIdentityMigration.down,
      },
      {
        name: "20260919_000000_add_blog_series",
        up: blogSeriesSchemaMigration.up,
        down: blogSeriesSchemaMigration.down,
      },
      {
        name: "20261021_000000_add_blog_interactive_html",
        up: blogInteractiveHtmlMigration.up,
        down: blogInteractiveHtmlMigration.down,
      },
      {
        name: "20261122_000000_add_reader_fields_and_auth_timestamp",
        up: readerFieldsMigration.up,
        down: readerFieldsMigration.down,
      },
      {
        name: "20261210_000000_add_comments_query_indexes",
        up: commentsIndexesMigration.up,
        down: commentsIndexesMigration.down,
      },
      {
        name: "20261211_000000_harden_legacy_schema_contracts",
        up: hardenLegacyContractsMigration.up,
        down: hardenLegacyContractsMigration.down,
      },
      {
        name: "20261211_010000_verify_legacy_schema_contracts",
        up: verifyLegacySchemaContracts.up,
        down: verifyLegacySchemaContracts.down,
      },
    ]);
  });

  it("adds and removes only the configurable-content columns idempotently", async () => {
    const statements: string[] = [];
    const dialect = new PgDialect();
    const db = {
      execute: vi.fn(async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
        statements.push(dialect.sqlToQuery(query).sql);
        return { rows: [] };
      }),
    };

    await configurableContentSchemaMigration.up({
      db,
    } as unknown as MigrateUpArgs);
    await configurableContentSchemaMigration.down({
      db,
    } as unknown as MigrateDownArgs);

    const upStatement = statements[0].replace(/\s+/g, " ");
    const downStatement = statements[1].replace(/\s+/g, " ");

    expect(upStatement).toContain(
      'ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "href" varchar',
    );
    expect(upStatement).toContain(
      'ALTER TABLE "site_settings" ADD COLUMN IF NOT EXISTS "email" varchar',
    );
    expect(upStatement).toContain(
      'ALTER TABLE "site_settings" ADD COLUMN IF NOT EXISTS "content_version" numeric DEFAULT 0',
    );
    expect(downStatement).toContain(
      'ALTER TABLE "projects" DROP COLUMN IF EXISTS "href"',
    );
    expect(downStatement).toContain(
      'ALTER TABLE "site_settings" DROP COLUMN IF EXISTS "email"',
    );
    expect(downStatement).toContain(
      'ALTER TABLE "site_settings" DROP COLUMN IF EXISTS "content_version"',
    );
    expect(statements.join("\n")).not.toContain("CASCADE");
  });

  it("exposes projects, project links, recent learning, and email clearly in admin", () => {
    expect(Projects.labels).toEqual({
      singular: "项目或实验",
      plural: "项目与实验",
    });
    expect(Projects.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "href", label: "项目链接" }),
      ]),
    );
    expect(Home.label).toBe("首页与最近学习");
    expect(Home.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "capabilities",
          label: "最近在学习",
        }),
      ]),
    );
    expect(SiteSettings.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "email", label: "公开邮箱" }),
        expect.objectContaining({ name: "contentVersion", hidden: true }),
      ]),
    );
  });

  it("moves empty fallback content into Payload without overwriting future edits", async () => {
    const mockPayload = {
      findGlobal: vi.fn(async ({ slug }: { slug: string }) => {
        const globals: Record<string, Record<string, unknown>> = {
          "site-settings": { contentVersion: 0, socialLinks: [] },
          home: { directions: [], capabilities: [] },
          about: { workDirections: [], techStack: [], focusAreas: [] },
          contact: { contactMethods: [], discussionTopics: [] },
        };
        return globals[slug];
      }),
      find: vi.fn().mockResolvedValue({ docs: [] }),
      updateGlobal: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
    };

    const changed = await backfillConfigurableContent(castPayload(mockPayload));

    expect(changed).toBe(true);
    expect(mockPayload.updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "home",
        data: expect.objectContaining({
          capabilities: siteDefaults.home.learningAreas,
        }),
      }),
    );
    expect(mockPayload.updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "site-settings",
        data: expect.objectContaining({
          email: siteDefaults.identity.email,
          contentVersion: CONFIGURABLE_CONTENT_VERSION,
        }),
      }),
    );
    expect(mockPayload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: "projects",
        data: expect.objectContaining({
          slug: "mindforge",
          href: "https://github.com/yaoziyaoguai/mindforge",
        }),
      }),
    );
  });

  it("does not rerun after the content version has been recorded", async () => {
    const mockPayload = {
      findGlobal: vi.fn().mockResolvedValue({
        contentVersion: CONFIGURABLE_CONTENT_VERSION,
      }),
      find: vi.fn(),
      updateGlobal: vi.fn(),
      create: vi.fn(),
    };

    const changed = await backfillConfigurableContent(castPayload(mockPayload));

    expect(changed).toBe(false);
    expect(mockPayload.findGlobal).toHaveBeenCalledOnce();
    expect(mockPayload.findGlobal).toHaveBeenCalledWith({
      slug: "site-settings",
      overrideAccess: true,
      showHiddenFields: true,
    });
    expect(mockPayload.find).not.toHaveBeenCalled();
    expect(mockPayload.updateGlobal).not.toHaveBeenCalled();
    expect(mockPayload.create).not.toHaveBeenCalled();
  });

  it("adds recent public projects and reorders known entries without overwriting their content", async () => {
    const existingProjects = new Map<string, Record<string, unknown>>([
      [
        "personal-site",
        {
          id: "project-site",
          slug: "personal-site",
          title: "后台自定义网站标题",
          description: "后台自定义描述",
          sortOrder: 99,
        },
      ],
      [
        "mindforge",
        {
          id: "project-mindforge",
          slug: "mindforge",
          title: "后台自定义 MindForge 标题",
          description: "保留这段后台内容",
          sortOrder: 98,
        },
      ],
    ]);
    const mockPayload = {
      findGlobal: vi.fn(async ({ slug }: { slug: string }) => {
        const globals: Record<string, Record<string, unknown>> = {
          "site-settings": { contentVersion: 1, socialLinks: [] },
          home: { directions: [], capabilities: [] },
          about: { workDirections: [], techStack: [], focusAreas: [] },
          contact: { contactMethods: [], discussionTopics: [] },
        };
        return globals[slug];
      }),
      find: vi.fn(
        async ({ where }: { where: { slug: { equals: string } } }) => ({
          docs: existingProjects.has(where.slug.equals)
            ? [existingProjects.get(where.slug.equals)]
            : [],
        }),
      ),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      updateGlobal: vi.fn().mockResolvedValue({}),
    };

    const changed = await backfillConfigurableContent(castPayload(mockPayload));

    expect(changed).toBe(true);
    const slugs = siteDefaults.projects.map((project) => project.slug);
    expect(slugs).toEqual([
      "data-agent",
      "video-factory",
      "zhibi",
      "smart-stock-helper",
      "personal-site",
      "agent-tool-harness",
      "mindforge",
      "token-talk",
      "vehicle-memory-benchmark",
      "dev-co",
      "my-first-agent",
      "gpt-oracle-web",
      "claude-hud",
      "ai-flow-prompts",
      "blog-studio",
      "ste100-explain",
    ]);
    expect(mockPayload.update).toHaveBeenCalledWith({
      collection: "projects",
      id: "project-site",
      data: { sortOrder: 5 },
      overrideAccess: true,
    });
    expect(mockPayload.update).toHaveBeenCalledWith({
      collection: "projects",
      id: "project-mindforge",
      data: { sortOrder: 7 },
      overrideAccess: true,
    });
    expect(mockPayload.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: expect.anything(),
          description: expect.anything(),
        }),
      }),
    );
    expect(
      mockPayload.create.mock.calls.map(([{ data }]) => data.slug),
    ).toEqual(slugs.filter((slug) => !existingProjects.has(slug)));
  });

  it("upgrades v2 projects once, preserving edited copy, relationships and unrelated globals", async () => {
    const existing = [
      {
        id: 4,
        slug: "video-factory",
        href: "https://github.com/yaoziyaoguai/video-factory",
        updatedAt: "2026-09-04T04:24:43.072Z",
        relatedArticles: [21],
      },
      {
        id: 5,
        slug: "my-first-agent",
        href: "https://github.com/yaoziyaoguai/my-first-agent",
        updatedAt: "2026-12-10T09:00:00.000Z",
        title: "后台改过的标题",
      },
    ];
    const mockPayload = {
      findGlobal: vi.fn().mockResolvedValue({ contentVersion: 2 }),
      find: vi.fn(async ({ where }: { where: { slug: { equals: string } } }) => ({
        docs: existing.filter((row) => row.slug === where.slug.equals),
      })),
      create: vi.fn(),
      update: vi.fn(),
      updateGlobal: vi.fn(),
    };

    await backfillConfigurableContent(castPayload(mockPayload));

    expect(mockPayload.update).toHaveBeenCalledTimes(2);
    const refreshed = mockPayload.update.mock.calls[0][0];
    expect(refreshed).toMatchObject({ id: 4, data: { title: "帧间 Frame", sortOrder: 2 } });
    expect(refreshed.data).not.toHaveProperty("relatedArticles");
    expect(mockPayload.update.mock.calls[1][0]).toMatchObject({ id: 5 });
    expect(mockPayload.update.mock.calls[1][0].data).toEqual({ sortOrder: 11 });
    expect(mockPayload.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ slug: "zhibi", sortOrder: 3, href: null }),
    }));
    expect(mockPayload.findGlobal).toHaveBeenCalledOnce();
    expect(mockPayload.updateGlobal).toHaveBeenCalledOnce();
    expect(mockPayload.updateGlobal).toHaveBeenCalledWith({
      slug: "site-settings",
      data: { contentVersion: 3 },
      overrideAccess: true,
    });
  });

  it("keeps existing CMS text and arrays during the first backfill", async () => {
    const customLearning = [
      { title: "自定义学习项", description: "保留后台已经填写的内容" },
    ];
    const mockPayload = {
      findGlobal: vi.fn(async ({ slug }: { slug: string }) => {
        const globals: Record<string, Record<string, unknown>> = {
          "site-settings": {
            contentVersion: 0,
            name: "自定义姓名",
            email: "custom@example.com",
            socialLinks: [{ href: "https://example.com", label: "自定义链接" }],
          },
          home: {
            title: "自定义首页",
            role: "自定义定位",
            bio: "自定义介绍",
            directions: [{ label: "自定义方向" }],
            capabilities: customLearning,
          },
          about: {
            introText: "自定义关于",
            workDirections: [{ title: "方向", description: "描述" }],
            techStack: [{ category: "工具", items: "SQL" }],
            focusAreas: [{ title: "关注", description: "描述" }],
          },
          contact: {
            introText: "自定义联系说明",
            contactMethods: [
              {
                title: "主页",
                value: "example.com",
                href: "https://example.com",
              },
            ],
            discussionTopics: [{ label: "自定义话题" }],
          },
        };
        return globals[slug];
      }),
      find: vi.fn().mockResolvedValue({ docs: [{ id: 1 }] }),
      updateGlobal: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
    };

    await backfillConfigurableContent(castPayload(mockPayload));

    expect(mockPayload.updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "home",
        data: expect.objectContaining({
          title: "自定义首页",
          capabilities: customLearning,
        }),
      }),
    );
    expect(mockPayload.updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "site-settings",
        data: expect.objectContaining({
          name: "自定义姓名",
          email: "custom@example.com",
          socialLinks: [{ href: "https://example.com", label: "自定义链接" }],
        }),
      }),
    );
    expect(mockPayload.create).not.toHaveBeenCalled();
  });

  it("retries from retained partial state and records the version only after success", async () => {
    const globals: Record<string, Record<string, unknown>> = {
      "site-settings": { contentVersion: 0, socialLinks: [] },
      home: { directions: [], capabilities: [] },
      about: { workDirections: [], techStack: [], focusAreas: [] },
      contact: { contactMethods: [], discussionTopics: [] },
    };
    const projects = new Map<string, Record<string, unknown>>();
    const writes: string[] = [];
    let failSecondProjectOnce = true;
    const mockPayload = {
      findGlobal: vi.fn(async ({ slug }: { slug: string }) => globals[slug]),
      updateGlobal: vi.fn(
        async ({
          slug,
          data,
        }: {
          slug: string;
          data: Record<string, unknown>;
        }) => {
          globals[slug] = { ...globals[slug], ...data };
          writes.push(
            slug === "site-settings" && data.contentVersion
              ? `content-version:${String(data.contentVersion)}`
              : `global:${slug}`,
          );
          return globals[slug];
        },
      ),
      find: vi.fn(
        async ({ where }: { where: { slug: { equals: string } } }) => ({
          docs: projects.has(where.slug.equals)
            ? [projects.get(where.slug.equals)]
            : [],
        }),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const slug = String(data.slug);
        if (slug === siteDefaults.projects[1].slug && failSecondProjectOnce) {
          failSecondProjectOnce = false;
          throw new Error("injected project write failure");
        }
        projects.set(slug, data);
        writes.push(`project:${slug}`);
        return data;
      }),
    };

    await expect(
      backfillConfigurableContent(castPayload(mockPayload)),
    ).rejects.toThrow("injected project write failure");

    expect(globals["site-settings"].contentVersion).toBe(0);
    expect([...projects.keys()]).toEqual(["data-agent"]);

    writes.length = 0;
    const changed = await backfillConfigurableContent(castPayload(mockPayload));

    expect(changed).toBe(true);
    expect([...projects.keys()]).toEqual(
      siteDefaults.projects.map(({ slug }) => slug),
    );
    expect(
      mockPayload.create.mock.calls.slice(2).map(([{ data }]) => data.slug),
    ).toEqual(siteDefaults.projects.slice(1).map(({ slug }) => slug));
    expect(globals["site-settings"].contentVersion).toBe(
      CONFIGURABLE_CONTENT_VERSION,
    );
    expect(writes.at(-1)).toBe(
      `content-version:${CONFIGURABLE_CONTENT_VERSION}`,
    );
  });
});
