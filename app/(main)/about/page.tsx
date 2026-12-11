import "../listing.css";
import type { Metadata } from "next";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";
import {
  siteDefaults,
  type ContentCard,
  type TechGroup,
} from "@/content/siteDefaults";
import { resolveArray, resolveText } from "@/lib/contentFallback";
import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import { getCurrentUser } from "@/lib/auth";
import {
  findAboutGlobalForViewer,
  findSiteSettingsForViewer,
} from "@/lib/visitorContentCache";
import { resolveDomainVisual } from "@/lib/viewTransitions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "关于",
  description: "从数据工程出发，学习 AI 评测与 Agent 系统的个人介绍。",
  alternates: { canonical: "/about" },
};

type Viewer = Awaited<ReturnType<typeof getCurrentUser>>;

export default async function AboutPage() {
  const viewer = await getCurrentUser();
  if (!viewer) {
    return getOrBuildAnonymousPage("page:about", () =>
      renderAboutPageForViewer(null),
    );
  }
  return renderAboutPageForViewer(viewer);
}

async function renderAboutPageForViewer(viewer: Viewer) {
  const [settings, about] = await Promise.all([
    findSiteSettingsForViewer(viewer),
    findAboutGlobalForViewer(viewer),
  ]);

  const name = resolveText(settings?.name, siteDefaults.identity.name);
  const introText = resolveText(about?.introText, siteDefaults.about.introText);
  const workDirections = resolveArray<ContentCard>(
    about?.workDirections,
    siteDefaults.about.workDirections,
  );
  const techStack = resolveArray<TechGroup>(
    about?.techStack,
    siteDefaults.about.techStack,
  );
  const focusAreas = resolveArray<ContentCard>(
    about?.focusAreas,
    siteDefaults.about.focusAreas,
  );

  return (
    <SpotlightSurfaces className="site-shell page-space">
      <header className="page-header tech-grid-backdrop">
        <p className="eyebrow">ABOUT</p>
        <h1>关于我</h1>
        <p>
          我是 {name}。{introText}
        </p>
      </header>

      <section className="section-grid">
        <div>
          <p className="eyebrow">VECTORS</p>
          <h2 className="section-title mt-3">当前方向</h2>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-3">
          {workDirections.map((direction, index) => {
            const domain = resolveDomainVisual(
              `${direction.title} ${direction.description}`,
              index,
            );
            return (
              <article
                className="spotlight-card flex flex-col gap-3.5 p-4"
                key={direction.title}
              >
                <div className="domain-visual-frame" aria-hidden="true">
                  <div className="domain-visual-plate" data-domain={domain} />
                  <span className="domain-visual-tag">
                    VEC-{String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <div>
                  <h3 className="font-sans text-lg font-medium">
                    {direction.title}
                  </h3>
                  <p className="mt-2 text-sm leading-7 text-muted-foreground">
                    {direction.description}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="section-grid">
        <div>
          <p className="eyebrow">INSTRUMENTS</p>
          <h2 className="section-title mt-3">使用中的工具</h2>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-3">
          {techStack.map((group, groupIndex) => (
            <article
              className="spotlight-card p-5"
              key={group.category}
            >
              <p className="font-mono text-[0.66rem] uppercase tracking-[0.14em] text-brand-ink">
                STACK {String(groupIndex + 1).padStart(2, "0")}
              </p>
              <h3 className="mt-2 font-sans text-lg font-medium">
                {group.category}
              </h3>
              <ul className="mt-4 flex flex-wrap gap-2">
                {group.items
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
                  .map((item, index) => (
                    <li className="topic-pill" key={`${index}-${item}`}>
                      {item}
                    </li>
                  ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="section-grid border-b-0">
        <div>
          <p className="eyebrow">INQUIRIES</p>
          <h2 className="section-title mt-3">反复追问的问题</h2>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          {focusAreas.map((area, index) => (
            <article className="spotlight-card p-6" key={area.title}>
              <span className="font-mono text-xs text-brand-ink">
                Q.{String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-2 font-sans text-xl font-medium">
                {area.title}
              </h3>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                {area.description}
              </p>
            </article>
          ))}
        </div>
      </section>
    </SpotlightSurfaces>
  );
}
