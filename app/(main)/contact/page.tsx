import "../listing.css";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SpotlightSurfaces } from "@/components/SpotlightSurfaces";
import { siteDefaults, type ContactMethod, type Direction } from "@/content/siteDefaults";
import { buildContactMethods } from "@/lib/contact";
import { resolveArray, resolveText } from "@/lib/contentFallback";
import { getOrBuildAnonymousPage } from "@/lib/anonymousPageCache";
import { getCurrentUser } from "@/lib/auth";
import { findContactGlobalForViewer, findSiteSettingsForViewer } from "@/lib/visitorContentCache";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "联系",
  description: `通过公开邮箱或 GitHub 联系 ${siteDefaults.identity.name}。`,
  alternates: { canonical: "/contact" },
};

type Viewer = Awaited<ReturnType<typeof getCurrentUser>>;

export default async function ContactPage() {
  const viewer = await getCurrentUser();
  if (!viewer) {
    return getOrBuildAnonymousPage("page:contact", () =>
      renderContactPageForViewer(null),
    );
  }
  return renderContactPageForViewer(viewer);
}

async function renderContactPageForViewer(viewer: Viewer) {
  const [contact, settings] = await Promise.all([
    findContactGlobalForViewer(viewer),
    findSiteSettingsForViewer(viewer),
  ]);

  const introText = resolveText(contact?.introText, siteDefaults.contact.introText);
  const email = resolveText(settings?.email, siteDefaults.identity.email);
  const contactMethods = buildContactMethods(
    email,
    resolveArray<ContactMethod>(contact?.contactMethods, siteDefaults.contact.methods),
  );
  const discussionTopics = resolveArray<Direction>(
    contact?.discussionTopics,
    siteDefaults.contact.topics,
  );

  return (
    <SpotlightSurfaces className="site-shell page-space">
      <header className="page-header tech-grid-backdrop">
        <p className="eyebrow">CONTACT</p>
        <h1>交流与联系</h1>
        <p>{introText}</p>
      </header>

      <div className="grid grid-cols-1 gap-12 md:grid-cols-[minmax(0,1fr)_minmax(17rem,0.55fr)]">
        <div className="grid grid-cols-1 gap-3">
          {contactMethods.map((method) => (
            <Link
              className="spotlight-card group flex min-h-40 items-end justify-between gap-4 p-5 sm:gap-6 md:p-7"
              href={method.href}
              key={`${method.title}-${method.href}`}
              rel={method.href.startsWith("http") ? "noopener noreferrer" : undefined}
              target={method.href.startsWith("http") ? "_blank" : undefined}
            >
              <span className="min-w-0">
                <span className="block text-xs uppercase tracking-[0.18em] text-muted-foreground">
                  {method.title}
                </span>
                <span className="mt-5 block break-words font-sans text-xl font-medium sm:text-2xl">{method.value}</span>
                {method.description ? (
                  <span className="mt-2 block text-sm leading-6 text-muted-foreground">
                    {method.description}
                  </span>
                ) : null}
              </span>
              <ArrowUpRight aria-hidden="true" className="shrink-0 transition-[color,transform] duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-ink" />
            </Link>
          ))}
        </div>

        <aside className="border-t border-border pt-6">
          <p className="font-mono text-[0.68rem] uppercase tracking-[0.16em] text-muted-foreground">可以聊聊</p>
          <ul className="mt-6 space-y-4">
            {discussionTopics.map((topic) => (
              <li className="border-b border-border pb-4 text-sm leading-6 text-muted-foreground" key={topic.label}>
                {topic.label}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </SpotlightSurfaces>
  );
}
