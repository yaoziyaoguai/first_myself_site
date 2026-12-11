import "../listing.css";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ArticleLinkFeedback } from "@/components/ArticleLinkFeedback";
import { projectLifecycle, ProjectStatus } from "@/components/ProjectStatus";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";
import { siteDefaults } from "@/content/siteDefaults";
import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import { getCurrentUser } from "@/lib/auth";
import { articlePath } from "@/lib/discovery";
import {
  findArticleIndexForViewer,
  findProjectsForViewer,
} from "@/lib/visitorContentCache";
import { resolveDomainVisual } from "@/lib/viewTransitions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "项目",
  description: "围绕数据工程、AI 评测与 Agent 系统的个人项目和实验。",
  alternates: { canonical: "/projects" },
};

type Viewer = Awaited<ReturnType<typeof getCurrentUser>>;

export default async function ProjectsPage() {
  const viewer = await getCurrentUser();
  if (!viewer) {
    return getOrBuildAnonymousPage("page:projects", () =>
      renderProjectsPageForViewer(null),
    );
  }
  return renderProjectsPageForViewer(viewer);
}

async function renderProjectsPageForViewer(viewer: Viewer) {
  const [result, archive] = await Promise.all([
    findProjectsForViewer(viewer, 50),
    findArticleIndexForViewer(null),
  ]);
  const projects = result.docs.length > 0 ? result.docs : siteDefaults.projects;
  const publicPosts = new Map(
    archive.docs.map((post) => [String(post.id), post]),
  );

  return (
    <SpotlightSurfaces className="site-shell page-space">
      <header className="page-header tech-grid-backdrop">
        <p className="eyebrow">PROJECTS</p>
        <h1>项目与实验</h1>
        <p>
          在代码中实践数据工程、AI 评测与 Agent
          系统，记录做法、取舍和仍在尝试的方向。
        </p>
        {viewer?.role === "admin" && (
          <Link className="text-link mt-6" href="/admin/collections/projects">
            管理项目 →
          </Link>
        )}
      </header>
      <div className="project-dossiers">
        {projects.map((project, index) => {
          const relatedIds =
            "relatedArticles" in project
              ? ((project.relatedArticles as (number | string)[] | undefined) ??
                [])
              : [];
          const status = projectLifecycle(project.period);
          const period = status
            ? project.period.replace(` · ${status}`, "")
            : project.period;
          const links = relatedIds.flatMap(
            (id) => publicPosts.get(String(id)) ?? [],
          );
          const tagText =
            project.tags?.map((t: { tag?: string | null }) => t.tag).join(" ") ??
            "";
          const domain = resolveDomainVisual(
            `${project.title} ${tagText} ${project.description}`,
            index,
          );

          return (
            <article
              id={project.slug}
              className="project-dossier spotlight-card"
              key={String(project.id)}
            >
              <div className="flex flex-col gap-3">
                <div className="domain-visual-frame" aria-hidden="true">
                  <div className="domain-visual-plate" data-domain={domain} />
                  <span className="domain-visual-tag">
                    EXP-{String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className="pt-1">
                  <ProjectStatus period={project.period} />
                  <h2 className="mt-3 font-sans text-2xl font-medium md:text-3xl">
                    {project.title}
                  </h2>
                  <p className="mt-2.5 text-xs text-muted-foreground">
                    {project.role} · {period}
                  </p>
                  {project.href && (
                    <Link
                      className="text-link mt-2.5"
                      href={project.href}
                      target={
                        project.href.startsWith("http") ? "_blank" : undefined
                      }
                      rel={
                        project.href.startsWith("http")
                          ? "noopener noreferrer"
                          : undefined
                      }
                    >
                      查看项目{" "}
                      <ArrowUpRight
                        className="ml-1"
                        size={15}
                        aria-hidden="true"
                      />
                    </Link>
                  )}
                </div>
              </div>
              <div className="min-w-0 flex flex-col justify-center">
                <p className="text-sm leading-7 text-muted-foreground">
                  {project.description}
                </p>
                <ul className="mt-5 flex flex-wrap gap-2">
                  {project.tags?.map(({ tag }: { tag?: string | null }) => (
                    <li className="topic-pill" key={tag}>
                      {tag}
                    </li>
                  ))}
                </ul>
                {project.highlights && project.highlights.length > 0 && (
                  <ul className="mt-5 border-l-2 border-primary/50 pl-4 text-sm leading-7">
                    {project.highlights.map(
                      ({ text }: { text?: string | null }) => (
                        <li key={text}>{text}</li>
                      ),
                    )}
                  </ul>
                )}
                {links.length > 0 && (
                  <ul
                    className="mt-5 border-t border-dashed border-border pt-2"
                    aria-label="相关技术文章"
                  >
                    {links.map((post) => (
                      <li key={post.id}>
                        <Link
                          className="text-link gap-3"
                          prefetch={false}
                          href={articlePath(String(post.slug))}
                        >
                          {post.title}
                          <ArticleLinkFeedback compact iconSize={14} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </SpotlightSurfaces>
  );
}
