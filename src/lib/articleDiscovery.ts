export function articleTags(
  value: { tag?: string | null }[] | null | undefined,
): string[] {
  return (value ?? []).flatMap(({ tag }) =>
    tag?.trim() ? [tag.trim()] : [],
  );
}

export function normalizeSearchHaystack(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN");
}

export function searchTerms(query: string) {
  return normalizeSearchHaystack(query).trim().split(/\s+/).filter(Boolean);
}

export function matchesNormalizedHaystack(
  normalizedHaystack: string,
  terms: readonly string[],
): boolean {
  for (let i = 0; i < terms.length; i++) {
    if (!normalizedHaystack.includes(terms[i]!)) return false;
  }
  return true;
}

export function matchesArticle(
  article: { title: string; excerpt: string; tags: string[] },
  terms: readonly string[],
) {
  if (terms.length === 0) return true;
  const text = normalizeSearchHaystack(
    `${article.title} ${article.excerpt} ${article.tags.join(" ")}`,
  );
  return matchesNormalizedHaystack(text, terms);
}

type IndexedRecommendationCandidate = {
  id: string;
  lowerTags: ReadonlySet<string>;
  lowerText: string;
};

const relatedCandidateIndexCache = new WeakMap<
  readonly unknown[],
  IndexedRecommendationCandidate[]
>();

function getRelatedCandidateIndex<
  T extends {
    id: number | string;
    title?: string;
    excerpt?: string | null;
    tags?: { tag?: string | null }[] | null;
  },
>(articles: readonly T[]): IndexedRecommendationCandidate[] {
  const cached = relatedCandidateIndexCache.get(articles);
  if (cached) return cached;

  const indexed = articles.map((article) => ({
    id: String(article.id),
    lowerTags: new Set(
      articleTags(article.tags).map((tag) => tag.toLowerCase()),
    ),
    lowerText: `${article.title ?? ""} ${article.excerpt ?? ""}`.toLowerCase(),
  }));
  relatedCandidateIndexCache.set(articles, indexed);
  return indexed;
}

export function relatedArticles<
  T extends {
    id: number | string;
    title?: string;
    excerpt?: string | null;
    tags?: { tag?: string | null }[] | null;
    publishedDate: string;
  },
>(
  articles: readonly T[],
  current: { id: number | string; tags?: { tag?: string | null }[] | null },
  excludedIds: ReadonlySet<string> = new Set(),
): T[] {
  const currentId = String(current.id);
  const targetTags = [
    ...new Set(articleTags(current.tags).map((tag) => tag.toLowerCase())),
  ];
  const indexed = getRelatedCandidateIndex(articles);
  const scored: Array<{ article: T; overlap: number; keywords: number }> = [];

  for (let i = 0; i < articles.length; i++) {
    const meta = indexed[i]!;
    if (meta.id === currentId || excludedIds.has(meta.id)) continue;

    let overlap = 0;
    let keywords = 0;
    for (let t = 0; t < targetTags.length; t++) {
      const tag = targetTags[t]!;
      if (meta.lowerTags.has(tag)) overlap += 1;
      if (meta.lowerText.includes(tag)) keywords += 1;
    }
    scored.push({ article: articles[i]!, overlap, keywords });
  }

  scored.sort(
    (left, right) =>
      right.overlap - left.overlap ||
      right.keywords - left.keywords ||
      right.article.publishedDate.localeCompare(left.article.publishedDate),
  );
  return scored.slice(0, 3).map(({ article }) => article);
}
