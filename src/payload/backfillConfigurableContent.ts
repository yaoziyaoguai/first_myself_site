import type { BasePayload } from "payload";
import { siteDefaults } from "@/content/siteDefaults";
import { resolveArray, resolveText } from "@/lib/contentFallback";

export const CONFIGURABLE_CONTENT_VERSION = 3;

// 只刷新这次核对过的线上文案。版本不同的同名项目保留后台编辑，仅调整顺序。
const reviewedProjectRevisions = new Map([
  ["personal-site", "2026-09-04T04:24:43.018Z"],
  ["gpt-oracle-web", "2026-09-04T04:24:43.052Z"],
  ["video-factory", "2026-09-04T04:24:43.072Z"],
  ["my-first-agent", "2026-09-04T04:24:43.095Z"],
  ["mindforge", "2026-09-04T04:24:43.123Z"],
  ["vehicle-memory-benchmark", "2026-09-04T04:24:43.143Z"],
  ["agent-tool-harness", "2026-09-04T04:24:43.160Z"],
]);

async function syncProjects(payload: BasePayload, currentVersion: number) {
  for (const [index, project] of siteDefaults.projects.entries()) {
    const { docs } = await payload.find({
      collection: "projects",
      where: { slug: { equals: project.slug } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });
    const existing = docs[0];
    const sortOrder = index + 1;
    const content = {
      title: project.title,
      role: project.role,
      period: project.period,
      description: project.description,
      tags: project.tags.map(({ tag }) => ({ tag })),
      highlights: project.highlights.map(({ text }) => ({ text })),
    };

    if (!existing) {
      await payload.create({
        collection: "projects",
        data: { ...content, slug: project.slug, href: project.href, sortOrder },
        overrideAccess: true,
      });
    } else if (currentVersion >= 1) {
      const refresh =
        currentVersion === 2 &&
        existing.href === project.href &&
        reviewedProjectRevisions.get(project.slug) === existing.updatedAt;
      await payload.update({
        collection: "projects",
        id: existing.id,
        data: refresh ? { ...content, sortOrder } : { sortOrder },
        overrideAccess: true,
      });
    }
  }
}

export async function backfillConfigurableContent(
  payload: BasePayload,
): Promise<boolean> {
  const settings = await payload.findGlobal({
    slug: "site-settings",
    overrideAccess: true,
    showHiddenFields: true,
  });

  const currentVersion = Number(settings?.contentVersion ?? 0);
  if (currentVersion >= CONFIGURABLE_CONTENT_VERSION) {
    return false;
  }

  // 第三版只更新项目。全部写完才记录版本，重启后尊重后台的排序和内容。
  if (currentVersion === 2) {
    await syncProjects(payload, currentVersion);
    await payload.updateGlobal({
      slug: "site-settings",
      data: { contentVersion: CONFIGURABLE_CONTENT_VERSION },
      overrideAccess: true,
    });
    return true;
  }

  const [home, about, contact] = await Promise.all([
    payload.findGlobal({ slug: "home", overrideAccess: true }),
    payload.findGlobal({ slug: "about", overrideAccess: true }),
    payload.findGlobal({ slug: "contact", overrideAccess: true }),
  ]);

  await payload.updateGlobal({
    slug: "home",
    data: {
      title: resolveText(home?.title, siteDefaults.identity.name),
      role: resolveText(home?.role, siteDefaults.identity.role),
      bio: resolveText(home?.bio, siteDefaults.identity.bio),
      directions: resolveArray(home?.directions, siteDefaults.home.directions),
      capabilities: resolveArray(
        home?.capabilities,
        siteDefaults.home.learningAreas,
      ),
    },
    overrideAccess: true,
  });

  await payload.updateGlobal({
    slug: "about",
    data: {
      introText: resolveText(about?.introText, siteDefaults.about.introText),
      workDirections: resolveArray(
        about?.workDirections,
        siteDefaults.about.workDirections,
      ),
      techStack: resolveArray(about?.techStack, siteDefaults.about.techStack),
      focusAreas: resolveArray(about?.focusAreas, siteDefaults.about.focusAreas),
    },
    overrideAccess: true,
  });

  await payload.updateGlobal({
    slug: "contact",
    data: {
      introText: resolveText(contact?.introText, siteDefaults.contact.introText),
      contactMethods: resolveArray(
        contact?.contactMethods,
        siteDefaults.contact.methods,
      ),
      discussionTopics: resolveArray(
        contact?.discussionTopics,
        siteDefaults.contact.topics,
      ),
    },
    overrideAccess: true,
  });

  await syncProjects(payload, currentVersion);

  await payload.updateGlobal({
    slug: "site-settings",
    data: {
      name: resolveText(settings?.name, siteDefaults.identity.name),
      nameShort: resolveText(settings?.nameShort, siteDefaults.identity.nameShort),
      bioShort: resolveText(settings?.bioShort, siteDefaults.identity.role),
      email: resolveText(settings?.email, siteDefaults.identity.email),
      socialLinks: resolveArray(
        settings?.socialLinks,
        siteDefaults.contact.methods.map((method) => ({
          href: method.href,
          label: method.title,
        })),
      ),
      contentVersion: CONFIGURABLE_CONTENT_VERSION,
    },
    overrideAccess: true,
  });

  return true;
}
