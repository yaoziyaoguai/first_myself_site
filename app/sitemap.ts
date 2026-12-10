import type { MetadataRoute } from "next";
import { findSitemapEntriesForVisitor } from "@/lib/visitorContentCache";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return findSitemapEntriesForVisitor();
}
