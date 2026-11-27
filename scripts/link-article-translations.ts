import { randomBytes } from "node:crypto";
import { createClient } from "@sanity/client";

// Links the five existing EN articles to their IT originals through
// translation.metadata — the document @sanity/document-internationalization
// itself creates when an editor presses "Translations -> English" on an
// article in Studio.
//
// WHY THIS EXISTS. Article translations were paired by an identical slug:
// the article route treated "an article with the same slug in the other
// locale" as the translation, and derived the other locale's URL by
// swapping the prefix. That convention is what put these five English
// articles on Italian slugs (/en/blog/perche-sono-impulsivo), because an
// English slug would have cut them off from their originals. Zero
// translation.metadata documents existed for any article, so the plugin's
// own pairing — already wired in sanity.config.ts for type "article", and
// already read by sitemap.ts via articleLocalizedPaths() — had nothing to
// read. This creates exactly those five documents so the route can switch
// to the plugin's pairing without any pair losing its hreflang link, even
// for a minute.
//
// The pairs are listed explicitly rather than derived by slug match: doing
// the derivation here would bake the very convention being retired into
// the fix. Each was checked by hand — the EN title is a translation of the
// IT title (see the comments).
//
// Shape mirrors what the plugin writes (createReference in its dist
// bundle) and the six translation.metadata documents already in the
// dataset: 32-hex _key, internationalizedArrayReferenceValue, a plain
// strong reference (both sides are published, so no _weak /
// _strengthenOnPublish dance is needed). The _id is deterministic and
// dot-free — a dot would make the document non-root and invisible to
// public reads — so a second run finds the first run's documents instead
// of creating duplicates.
//
// Run from the repo root:
//   dry run:  npx tsx --env-file=.env.local scripts/link-article-translations.ts
//   write:    $env:APPLY="1"; npx tsx --env-file=.env.local scripts/link-article-translations.ts; Remove-Item Env:APPLY

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const APPLY = process.env.APPLY === "1";

// Dry run reads only, so it runs on the read token; the write token is
// needed at the moment of writing and not a minute before.
const token = APPLY
  ? process.env.SANITY_API_WRITE_TOKEN
  : (process.env.SANITY_API_READ_TOKEN ?? process.env.SANITY_API_WRITE_TOKEN);

if (!projectId || !dataset) {
  throw new Error("Missing NEXT_PUBLIC_SANITY_PROJECT_ID or NEXT_PUBLIC_SANITY_DATASET");
}
if (APPLY && !token) {
  throw new Error("APPLY=1 needs SANITY_API_WRITE_TOKEN");
}

const client = createClient({ projectId, dataset, token, apiVersion: "2026-07-05", useCdn: false });

interface Pair {
  itId: string;
  enId: string;
  // Both documents must still carry this slug: the pairs were identified by
  // it, so a mismatch means something changed since and a human should look.
  slug: string;
}

const PAIRS: readonly Pair[] = [
  // "Coppie lontane da casa e rischio solitudine" / "Couples far from home, and the risk of isolation"
  { itId: "article-5234", enId: "article-coppie-lontane-da-casa-e-rischio-solitudine-en", slug: "coppie-lontane-da-casa-e-rischio-solitudine" },
  // "Isteria o borderline?" / "Histrionic or borderline? Two different needs"
  { itId: "article-5232", enId: "article-isteria-o-borderline-en", slug: "isteria-o-borderline" },
  // "Perché ho sempre bisogno di conferme?" / "Why do I always need reassurance?"
  { itId: "article-5226", enId: "article-perche-ho-sempre-bisogno-di-conferme-en", slug: "perche-ho-sempre-bisogno-di-conferme" },
  // "Perché sono impulsivo?" / "Why am I so impulsive?"
  { itId: "article-5222", enId: "article-perche-sono-impulsivo-en", slug: "perche-sono-impulsivo" },
  // "Quando una relazione diventa tossica?" / "When does a relationship become toxic?"
  { itId: "article-5224", enId: "article-quando-una-relazione-diventa-tossica-en", slug: "quando-una-relazione-diventa-tossica" },
];

interface ArticleRow {
  _id: string;
  language: string | null;
  slug: string | null;
  title: string | null;
  // _id of any translation.metadata document already referencing this
  // article, or null when there is none.
  metadataId: string | null;
}

interface MetadataDoc {
  _id: string;
  _type: "translation.metadata";
  schemaTypes: string[];
  translations: {
    _key: string;
    _type: "internationalizedArrayReferenceValue";
    language: "it" | "en";
    value: { _type: "reference"; _ref: string };
  }[];
}

const key = (): string => randomBytes(16).toString("hex");
const metadataIdFor = (pair: Pair): string => `translation-metadata-${pair.itId}`;

function buildMetadata(pair: Pair): MetadataDoc {
  return {
    _id: metadataIdFor(pair),
    _type: "translation.metadata",
    schemaTypes: ["article"],
    translations: [
      { _key: key(), _type: "internationalizedArrayReferenceValue", language: "it", value: { _type: "reference", _ref: pair.itId } },
      { _key: key(), _type: "internationalizedArrayReferenceValue", language: "en", value: { _type: "reference", _ref: pair.enId } },
    ],
  };
}

async function run(): Promise<void> {
  const ids = PAIRS.flatMap((p) => [p.itId, p.enId]);
  const rows = await client.fetch<ArticleRow[]>(
    `*[_type == "article" && _id in $ids]{
      _id, language, "slug": slug.current, title,
      "metadataId": *[_type == "translation.metadata" && references(^._id)][0]._id
    }`,
    { ids },
  );
  const byId = new Map(rows.map((r) => [r._id, r]));

  const problems: string[] = [];
  const toCreate: MetadataDoc[] = [];

  for (const pair of PAIRS) {
    const it = byId.get(pair.itId);
    const en = byId.get(pair.enId);
    const label = pair.slug;

    if (!it || !en) {
      problems.push(`${label}: document missing (it: ${it ? "ok" : "MISSING"}, en: ${en ? "ok" : "MISSING"})`);
      continue;
    }
    if (it.language !== "it" || en.language !== "en") {
      problems.push(`${label}: unexpected language (it doc says ${String(it.language)}, en doc says ${String(en.language)})`);
      continue;
    }
    if (it.slug !== pair.slug || en.slug !== pair.slug) {
      problems.push(`${label}: slug changed since the pairs were checked (it: ${String(it.slug)}, en: ${String(en.slug)})`);
      continue;
    }

    const expected = metadataIdFor(pair);
    const linkedIt = it.metadataId;
    const linkedEn = en.metadataId;
    if (linkedIt === expected && linkedEn === expected) {
      console.log(`  already linked  ${label}`);
      continue;
    }
    if (linkedIt || linkedEn) {
      // Some other metadata document already claims one side — e.g. someone
      // pressed "Translate" in Studio meanwhile. Never overwrite a human's
      // pairing; stop and let a person decide.
      problems.push(`${label}: already referenced by another translation.metadata (it: ${String(linkedIt)}, en: ${String(linkedEn)})`);
      continue;
    }

    console.log(`  will link       ${label}`);
    console.log(`                  it ${it._id}  "${String(it.title)}"`);
    console.log(`                  en ${en._id}  "${String(en.title)}"`);
    toCreate.push(buildMetadata(pair));
  }

  if (problems.length > 0) {
    console.error("\nNothing written. Fix or confirm these first:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  if (toCreate.length === 0) {
    console.log("\nAll five pairs are already linked. Nothing to do.");
    return;
  }
  if (!APPLY) {
    console.log(`\nDry run: ${toCreate.length} translation.metadata document(s) would be created. Re-run with APPLY=1 to write.`);
    return;
  }

  const tx = client.transaction();
  for (const doc of toCreate) tx.createIfNotExists(doc);
  await tx.commit();

  // Read back through the same projection the article route and sitemap
  // use, so "written" means "the site will see it", not just "accepted".
  const check = await client.fetch<{ slug: string; langs: string[] }[]>(
    `*[_type == "article" && _id in $enIds]{
      "slug": slug.current,
      "langs": *[_type == "translation.metadata" && references(^._id)][0].translations[].language
    }`,
    { enIds: toCreate.map((d) => d.translations[1]?.value._ref ?? "") },
  );
  const ok = check.filter((c) => c.langs?.includes("it") && c.langs.includes("en")).length;
  console.log(`\nWritten ${toCreate.length}. Verified through the alternates projection: ${ok}/${toCreate.length} pairs resolve both languages.`);
  if (ok !== toCreate.length) process.exitCode = 1;
}

run().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
