// English articles moved off the Italian slugs they used to share with their
// originals. Single source of truth for two consumers that must never
// disagree: next.config.ts (a permanent redirect from each old URL to the
// new one) and scripts/rename-en-article-slugs.ts (the write that changes
// the slug in Sanity).
//
// Why they had Italian slugs at all: until 4f60feb the article route treated
// "same slug in the other locale" as the translation, so an English article
// with its own slug was cut off from its Italian original. Translations are
// now paired through translation.metadata (e7beb67 / 4f60feb), which frees
// the English slug to be English.
//
// Dependency-free on purpose: next.config.ts and tsx both load it, and
// neither should have to resolve the app's path aliases to do so.
//
// Append-only. An entry stays here after the rename has run, because the
// redirect it feeds must outlive it.

export interface RenamedEnArticle {
  // _id of the English article document.
  enId: string;
  // The Italian slug it used to share with its original.
  from: string;
  // Its own English slug, generated from its English title.
  to: string;
}

export const RENAMED_EN_ARTICLES: readonly RenamedEnArticle[] = [
  {
    enId: "article-coppie-lontane-da-casa-e-rischio-solitudine-en",
    from: "coppie-lontane-da-casa-e-rischio-solitudine",
    to: "couples-far-from-home-and-the-risk-of-isolation",
  },
  {
    enId: "article-isteria-o-borderline-en",
    from: "isteria-o-borderline",
    to: "histrionic-or-borderline-two-different-needs",
  },
  {
    enId: "article-perche-ho-sempre-bisogno-di-conferme-en",
    from: "perche-ho-sempre-bisogno-di-conferme",
    to: "why-do-i-always-need-reassurance",
  },
  {
    enId: "article-perche-sono-impulsivo-en",
    from: "perche-sono-impulsivo",
    to: "why-am-i-so-impulsive",
  },
  {
    enId: "article-quando-una-relazione-diventa-tossica-en",
    from: "quando-una-relazione-diventa-tossica",
    to: "when-does-a-relationship-become-toxic",
  },
];

// /en/blog/{old} -> /en/blog/{new}. Must come FIRST in next.config.ts's
// redirect list: once an old slug stops belonging to an English article,
// the generated cross-locale pass (/en/blog/{slug} -> /blog/{slug}) would
// otherwise claim it and send these visitors to the Italian original
// instead of the English article they were reading. Next.js applies the
// first matching redirect.
export function renamedEnArticleRedirects(): {
  source: string;
  destination: string;
  permanent: true;
}[] {
  return RENAMED_EN_ARTICLES.map(({ from, to }) => ({
    source: `/en/blog/${from}`,
    destination: `/en/blog/${to}`,
    permanent: true,
  }));
}
