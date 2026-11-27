import { createClient } from "@sanity/client";
import { RENAMED_EN_ARTICLES, type RenamedEnArticle } from "../src/sanity/renamedEnArticles";

// Moves the five English articles off the Italian slugs they used to share
// with their originals, onto their own English slugs. The mapping comes from
// src/sanity/renamedEnArticles.ts — the same list next.config.ts turns into
// the 301s from each old URL, so the write and the redirects can't drift.
//
// ORDER: the redirects (b600519) must be deployed BEFORE this runs.
// Otherwise the old English URLs 404 between the rename and the deploy.
//
// Why renaming is safe now and wasn't before: translations used to be
// paired by identical slug, so an English slug would have cut each article
// off from its Italian original. Since 4f60feb they are paired through
// translation.metadata (written by link-article-translations.ts, e7beb67).
// This script refuses to rename an article that has no such link, because
// for that one the old danger still applies.
//
// It also refuses when the article has an open draft: the rename patches
// the published document, so a draft still carrying the old slug would put
// it back the moment someone presses Publish in Studio.
//
// Run from the repo root (Git Bash):
//   dry run:  npx tsx --env-file=.env.local scripts/rename-en-article-slugs.ts
//   write:    APPLY=1 npx tsx --env-file=.env.local scripts/rename-en-article-slugs.ts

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

interface Row {
  _id: string;
  _rev: string;
  language: string | null;
  slug: string | null;
  title: string | null;
  hasDraft: boolean;
  // Languages present in this article's translation.metadata, or null when
  // it has none.
  linkedLangs: string[] | null;
  // How many OTHER articles already use the target slug.
  targetTaken: number;
}

async function readRow(entry: RenamedEnArticle): Promise<Row | null> {
  return client.fetch<Row | null>(
    `*[_id == $id][0]{
      _id, _rev, language, "slug": slug.current, title,
      "hasDraft": count(*[_id == "drafts." + $id]) > 0,
      "linkedLangs": *[_type == "translation.metadata" && references($id)][0].translations[].language,
      "targetTaken": count(*[_type == "article" && slug.current == $to && _id != $id && !(_id in path("drafts.**"))])
    }`,
    { id: entry.enId, to: entry.to },
  );
}

async function run(): Promise<void> {
  const problems: string[] = [];
  const toRename: { entry: RenamedEnArticle; rev: string }[] = [];

  for (const entry of RENAMED_EN_ARTICLES) {
    const row = await readRow(entry);
    if (!row) {
      problems.push(`${entry.enId}: document not found`);
      continue;
    }
    if (row.language !== "en") {
      problems.push(`${entry.enId}: language is ${String(row.language)}, expected en`);
      continue;
    }
    if (row.slug === entry.to) {
      console.log(`  already renamed  /en/blog/${entry.to}`);
      continue;
    }
    if (row.slug !== entry.from) {
      problems.push(`${entry.enId}: slug is "${String(row.slug)}", expected "${entry.from}" — changed since the plan was made`);
      continue;
    }
    if (row.hasDraft) {
      problems.push(`${entry.enId}: has an open draft in Studio — publish or discard it first, or it would restore the old slug`);
      continue;
    }
    const langs = row.linkedLangs ?? [];
    if (!langs.includes("it") || !langs.includes("en")) {
      problems.push(`${entry.enId}: no translation.metadata linking it to its Italian original — renaming would orphan it`);
      continue;
    }
    if (row.targetTaken > 0) {
      problems.push(`${entry.enId}: target slug "${entry.to}" is already used by another article`);
      continue;
    }

    console.log(`  will rename  "${String(row.title)}"`);
    console.log(`               /en/blog/${entry.from}`);
    console.log(`            -> /en/blog/${entry.to}`);
    toRename.push({ entry, rev: row._rev });
  }

  if (problems.length > 0) {
    console.error("\nNothing written. Fix or confirm these first:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  if (toRename.length === 0) {
    console.log("\nAll five are already renamed. Nothing to do.");
    return;
  }
  if (!APPLY) {
    console.log(`\nDry run: ${toRename.length} slug(s) would be renamed. Re-run with APPLY=1 to write.`);
    return;
  }

  // One transaction, each patch pinned to the revision read above: if anyone
  // touched one of these documents in between, the whole write fails instead
  // of overwriting their change.
  const tx = client.transaction();
  for (const { entry, rev } of toRename) {
    tx.patch(entry.enId, (p) => p.ifRevisionId(rev).set({ slug: { _type: "slug", current: entry.to } }));
  }
  await tx.commit();

  // Read back from the Italian side, through the same alternates projection
  // the article route uses: success means the ORIGINAL now points at the new
  // English URL, i.e. the pairing survived the rename.
  let ok = 0;
  for (const { entry } of toRename) {
    const en = await client.fetch<string | null>(
      `*[_type == "translation.metadata" && references($id)][0].translations[language == "en"][0].value->slug.current`,
      { id: entry.enId },
    );
    if (en === entry.to) ok += 1;
    else console.error(`  ! ${entry.enId}: pairing reads "${String(en)}", expected "${entry.to}"`);
  }
  console.log(`\nRenamed ${toRename.length}. Verified from the Italian side: ${ok}/${toRename.length} originals now point at the new English URL.`);
  if (ok !== toRename.length) process.exitCode = 1;
}

run().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
