import type { CollectionConfig, PayloadRequest } from "payload";
import { revalidateVisitorContent } from "@/lib/visitorContentCache";
import { getBlogAgentDatabasePool } from "@/lib/blog-agent/database";
import { checkInteractiveGate, interactiveQueryable } from "@/lib/interactive-html/gate";

type BlogAgentState = Record<string, unknown>;

function finalValue(
  data: BlogAgentState | undefined,
  originalDoc: BlogAgentState | undefined,
  key: string,
): unknown {
  return data?.[key] !== undefined ? data[key] : originalDoc?.[key];
}

function canManageAgentContext(user: unknown): boolean {
  if (!user || typeof user !== "object" || Array.isArray(user)) return false;
  const role = (user as { role?: unknown }).role;
  return role === "admin" || role === "editor";
}

function isPublicBlogDocument(doc: unknown): boolean {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return false;
  const value = doc as { status?: unknown; visibility?: unknown };
  return value.status === "published" && value.visibility === "public";
}

async function revalidateBlogChange({
  doc,
  previousDoc,
  req,
}: {
  doc?: unknown;
  previousDoc?: unknown;
  req: PayloadRequest;
}) {
  const visibilityWasReduced =
    isPublicBlogDocument(previousDoc) && !isPublicBlogDocument(doc);
  try {
    await revalidateVisitorContent(req);
  } catch (error) {
    if (visibilityWasReduced) throw error;
    console.warn("[cache] revalidate after blog change failed:", error);
  }
  return doc;
}

async function revalidateBlogDelete({ doc, req }: { doc?: unknown; req: PayloadRequest }) {
  try {
    await revalidateVisitorContent(req);
  } catch (error) {
    if (isPublicBlogDocument(doc)) throw error;
    console.warn("[cache] revalidate after blog delete failed:", error);
  }
  return doc;
}

export function prepareBlogAgentIndexState({
  data,
  originalDoc,
}: {
  data?: BlogAgentState;
  originalDoc?: BlogAgentState;
}): BlogAgentState {
  const next = { ...(data ?? {}) };
  const required = Boolean(finalValue(data, originalDoc, "agentContextRequired"));
  if (!required) {
    if (data?.agentContextRequired === false) {
      next.agentPackageHash = null;
      next.agentIndexStatus = "none";
      next.agentIndexedPackageHash = null;
      next.agentIndexedAt = null;
    }
    return next;
  }

  const packageHash = finalValue(data, originalDoc, "agentPackageHash");
  if (typeof packageHash !== "string" || !/^[a-f0-9]{64}$/.test(packageHash)) {
    throw new Error("文章包需要有效的 SHA-256 package hash");
  }
  const indexedArticleChanged = [
    "title",
    "slug",
    "excerpt",
    "contentMarkdown",
  ].some((key) => data?.[key] !== undefined && data[key] !== originalDoc?.[key]);
  const packageChanged = data?.agentPackageHash !== undefined &&
    data.agentPackageHash !== originalDoc?.agentPackageHash;
  if (!originalDoc || indexedArticleChanged || packageChanged) {
    next.agentIndexStatus = "pending";
    next.agentIndexedPackageHash = null;
    next.agentIndexedAt = null;
  }
  return next;
}

export function enforceBlogAgentPublicationGate({
  data,
  originalDoc,
}: {
  data?: BlogAgentState;
  originalDoc?: BlogAgentState;
}): BlogAgentState | undefined {
  const status = finalValue(data, originalDoc, "status");
  const visibility = finalValue(data, originalDoc, "visibility");
  const required = Boolean(finalValue(data, originalDoc, "agentContextRequired"));
  if (status !== "published" || visibility !== "public" || !required) return data;

  const expected = finalValue(data, originalDoc, "agentPackageHash");
  const indexed = finalValue(data, originalDoc, "agentIndexedPackageHash");
  const indexStatus = finalValue(data, originalDoc, "agentIndexStatus");
  if (
    typeof expected !== "string" ||
    !/^[a-f0-9]{64}$/.test(expected) ||
    indexStatus !== "ready" ||
    indexed !== expected
  ) {
    throw new Error("文章包索引尚未就绪，不能公开发布");
  }
  return data;
}

const privateAgentFieldAccess = {
  read: ({ req }: { req: { user?: unknown } }) => canManageAgentContext(req.user),
};

const Blog: CollectionConfig = {
  slug: "blog",
  // Payload 的批量写路径会逐条吞并 afterChange/afterDelete 错误后提交事务。
  // 禁用批量入口，确保可见性收紧与公开删除只能走可回滚的 by-ID 路径。
  disableBulkEdit: true,
  disableBulkDelete: true,
  labels: { singular: "文章", plural: "文章" },
  admin: {
    group: "内容管理",
    useAsTitle: "title",
    defaultColumns: ["title", "series", "status", "publishedDate"],
    listSearchableFields: ["title", "slug"],
  },
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (data?.slug && typeof data.slug === "string") {
          data.slug = data.slug.trim();
        }
        return data;
      },
      ({ data, operation, originalDoc }) => {
        if (operation === "create") {
          const hasContent =
            !!data?.content && JSON.stringify(data.content) !== "{}";
          const hasMarkdown =
            typeof data?.contentMarkdown === "string" &&
            data.contentMarkdown.trim().length > 0;

          if (!hasContent && !hasMarkdown) {
            throw new Error("请填写『文章内容 (富文本)』或『文章内容 (Markdown)』至少一项");
          }
        }

        if (operation === "update" && originalDoc) {
          const finalContent =
            data?.content !== undefined ? data.content : originalDoc.content;

          const finalMarkdown =
            data?.contentMarkdown !== undefined
              ? data.contentMarkdown
              : originalDoc.contentMarkdown;

          const hasContent =
            !!finalContent && JSON.stringify(finalContent) !== "{}";

          const hasMarkdown =
            typeof finalMarkdown === "string" && finalMarkdown.trim().length > 0;

          if (!hasContent && !hasMarkdown) {
            throw new Error("请填写『文章内容 (富文本)』或『文章内容 (Markdown)』至少一项");
          }
        }

        return data;
      },
      ({ data, originalDoc }) => prepareBlogAgentIndexState({
        data: data as BlogAgentState | undefined,
        originalDoc: originalDoc as BlogAgentState | undefined,
      }),
      ({ data, originalDoc }) => enforceBlogAgentPublicationGate({
        data: data as BlogAgentState | undefined,
        originalDoc: originalDoc as BlogAgentState | undefined,
      }),
      // 互动 HTML 门禁：语法始终校验；公开或 ready 状态要求资源已绑定当前文章。
      // 私有草稿允许“资源待上传”，完成度由当前正文实时推导。
      async ({ data, originalDoc }) => {
        const markdown =
          data?.contentMarkdown !== undefined
            ? data.contentMarkdown
            : originalDoc?.contentMarkdown;
        if (typeof markdown !== "string" || markdown.length === 0) return data;
        const status =
          data?.status !== undefined ? data.status : originalDoc?.status;
        const visibility =
          data?.visibility !== undefined ? data.visibility : originalDoc?.visibility;
        const result = await checkInteractiveGate(
          interactiveQueryable(getBlogAgentDatabasePool()),
          {
            markdown,
            status,
            visibility,
            blogId: originalDoc?.id,
            // 切到 ready 索引同样要求资源齐全，即使文章仍是私有草稿。
            willWriteReadyIndex: data?.agentIndexStatus === "ready",
          },
        );
        if (!result.ok) throw new Error(result.message);
        return data;
      },
    ],
    // 普通内容更新允许 TTL 兜底；公开内容被收紧或删除时，失效失败必须让写入报错。
    afterChange: [revalidateBlogChange],
    afterDelete: [revalidateBlogDelete],
  },
  fields: [
    {
      name: "title",
      type: "text",
      label: "标题",
      required: true,
    },
    {
      name: "slug",
      type: "text",
      label: "URL 别名",
      required: true,
      unique: true,
      index: true,
    },
    {
      name: "publishedDate",
      type: "date",
      label: "发布日期",
      required: true,
      admin: {
        date: {
          pickerAppearance: "dayOnly",
          displayFormat: "yyyy-MM-dd",
        },
      },
    },
    {
      name: "excerpt",
      type: "textarea",
      label: "摘要",
      required: true,
    },
    {
      name: "coverImage",
      type: "upload",
      relationTo: "media",
      label: "封面图",
      required: false,
    },
    {
      name: "tags",
      type: "array",
      label: "标签",
      fields: [
        {
          name: "tag",
          type: "text",
          label: "标签名",
        },
      ],
    },
    {
      name: "readingTime",
      type: "text",
      label: "阅读时长",
    },
    {
      name: "content",
      type: "richText",
      label: "文章内容 (富文本)",
      required: false,
    },
    {
      name: "contentMarkdown",
      type: "textarea",
      label: "文章内容 (Markdown)",
      required: false,
      admin: {
        description: "使用 Markdown 格式编写文章。如果填写了此字段，将优先使用 Markdown 渲染。支持标准 Markdown 语法和表格、任务列表等 GFM 扩展。",
        components: {
          Field: "@/payload/fields/MarkdownPreviewField#MarkdownPreviewField",
        },
      },
    },
    {
      name: "attachments",
      type: "relationship",
      relationTo: "media",
      label: "附件",
      hasMany: true,
      required: false,
    },
    {
      name: "series",
      type: "relationship",
      relationTo: "blog-series",
      label: "所属合集",
      access: {
        create: ({ req }) => req.user?.role === "admin",
        update: ({ req }) => req.user?.role === "admin",
      },
      admin: {
        condition: (_, __, { user }) => user?.role === "admin",
        description: "可选。也可以到「内容管理 → 文章合集」，一次选入多篇文章并调整阅读顺序。",
      },
    },
    {
      name: "seriesOrder",
      type: "number",
      label: "合集内顺序",
      min: 1,
      access: {
        create: ({ req }) => req.user?.role === "admin",
        update: ({ req }) => req.user?.role === "admin",
      },
      admin: {
        condition: (_, siblingData, { user }) => user?.role === "admin" && Boolean(siblingData.series),
        description: "从 1 开始。未填写时按发布日期从早到晚排列。",
      },
    },
    {
      name: "agentContextRequired",
      type: "checkbox",
      label: "要求文章级 Agent 数据索引",
      defaultValue: false,
      access: {
        ...privateAgentFieldAccess,
        create: ({ req }) => canManageAgentContext(req.user),
        update: ({ req }) => canManageAgentContext(req.user),
      },
      admin: {
        description: "由发布 Skill 在文章包模式下设置；索引未完成时文章不能公开。",
      },
    },
    {
      name: "agentPackageHash",
      type: "text",
      label: "文章包版本",
      access: {
        ...privateAgentFieldAccess,
        create: ({ req }) => canManageAgentContext(req.user),
        update: ({ req }) => canManageAgentContext(req.user),
      },
      admin: { readOnly: true },
    },
    {
      name: "agentIndexStatus",
      type: "text",
      label: "Agent 索引状态",
      defaultValue: "none",
      access: {
        ...privateAgentFieldAccess,
        create: () => false,
        update: () => false,
      },
      admin: { readOnly: true },
    },
    {
      name: "agentIndexedPackageHash",
      type: "text",
      label: "已索引文章包版本",
      access: {
        ...privateAgentFieldAccess,
        create: () => false,
        update: () => false,
      },
      admin: { readOnly: true },
    },
    {
      name: "agentIndexedAt",
      type: "date",
      label: "Agent 索引完成时间",
      access: {
        ...privateAgentFieldAccess,
        create: () => false,
        update: () => false,
      },
      admin: { readOnly: true },
    },
    {
      name: "status",
      type: "select",
      label: "状态",
      defaultValue: "draft",
      options: [
        { label: "草稿", value: "draft" },
        { label: "已发布", value: "published" },
      ],
    },
    {
      name: "visibility",
      type: "select",
      label: "可见性",
      defaultValue: "public",
      options: [
        { label: "公开", value: "public" },
        { label: "仅自己可见", value: "private" },
      ],
    },
  ],
  access: {
    // 未登录用户只能读取已发布且公开的文章；管理员/编辑可以读取全部
    read: ({ req }): boolean | { status: { equals: string }; visibility: { equals: string } } => {
      if (!req.user) {
        // 未认证用户只能看已发布且公开的文章
        return {
          status: { equals: "published" },
          visibility: { equals: "public" },
        };
      }
      // 认证用户（编辑/管理员）可以看所有文章
      if (req.user.role === "admin" || req.user.role === "editor") {
        return true;
      }
      // 其他认证用户不能看
      return false;
    },
    // 只有管理员和编辑可以创建
    create: ({ req }) => {
      if (!req.user) return false;
      return req.user.role === "admin" || req.user.role === "editor";
    },
    // 只有管理员和编辑可以更新
    update: ({ req }) => {
      if (!req.user) return false;
      return req.user.role === "admin" || req.user.role === "editor";
    },
    // 只有管理员可以删除
    delete: ({ req }) => req.user?.role === "admin",
  },
};

export default Blog;
