import { getSerializedCommandArticleIndex } from "@/lib/articleViewModels";
import { findArticleIndexForViewer } from "@/lib/visitorContentCache";

export async function GET() {
  const { docs } = await findArticleIndexForViewer(null);
  const bytes = getSerializedCommandArticleIndex(docs);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
