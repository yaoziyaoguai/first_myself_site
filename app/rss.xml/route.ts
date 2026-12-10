import { findRssFeedXmlForVisitor } from "@/lib/visitorContentCache";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const xml = await findRssFeedXmlForVisitor();

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
    },
  });
}
