import { randomBytes } from "node:crypto";
import { createClient } from "@sanity/client";

// Links the subtopic pages' IT and EN versions through translation.metadata,
// the document @sanity/document-internationalization creates from Studio's
// "Translations" menu and the subtopic route and sitemap read for hreflang.
//
// Found Nov 2026: 33 of 42 subtopic pages had no translation document. Since
// 9ae7c27 they keep their own canonical and sitemap entry regardless, but
// without a translation document they still have no hreflang between the
// two languages and the language switcher can't find the other version.
//
// The pairs come from the _id convention of the scripts that created these
// pages: subtopicPage-{key}-it / subtopicPage-{key}-en. Each pair was also
// checked by hand against both titles (below), because a shared key only
// proves the two documents were created together, not that their content
// still matches — and in one case it doesn't (see EXCLUDED).
//
// What it writes:
// - one new translation.metadata per pair in PAIRS;
// - for "desiderio", the EN reference APPENDED to the translation document
//   that already exists for the IT side (created from Studio, IT only), never
//   a second document for the same page.
//
// Run from the repo root (Git Bash):
//   dry run:  npx tsx --env-file=.env.local scripts/link-subtopic-translations.ts
//   write:    APPLY=1 npx tsx --env-file=.env.local scripts/link-subtopic-translations.ts

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const APPLY = process.env.APPLY === "1";
const token = APPLY
  ? process.env.SANITY_API_WRITE_TOKEN
  : (process.env.SANITY_API_READ_TOKEN ?? process.env.SANITY_API_WRITE_TOKEN);

if (!projectId || !dataset) {
  throw new Error("Missing NEXT_PUBLIC_SANITY_PROJECT_ID or NEXT_PUBLIC_SANITY_DATASET");
}
if (APPLY && !token) {
  throw new Error("APPLY=1 needs SANITY_API_WRITE_TOKEN");
}
// A token is needed even for the dry run: some existing translation.metadata
// documents have dotted _ids, which public reads don't return, and the
// already-linked check must see them.
if (!token) {
  throw new Error("Needs SANITY_API_READ_TOKEN (or the write token) to see every translation document");
}

const client = createClient({ projectId, dataset, token, apiVersion: "2026-07-05", useCdn: false });

// key -> titles as checked, IT / EN.
const PAIRS: readonly string[] = [
  "ansia-sessuale", //      "Ansia e sesso" / "Sexual performance anxiety" — same subject, worded differently; flagged for the owner, linked
  "burnout", //             "Burnout lavorativo" / "Work burnout"
  "comunicazione", //       "Comunicazione nella coppia" / "Communication in couples"
  "dipendenza", //          "Dipendenza affettiva" / "Emotional dependence"
  "dire-no", //             "Difficoltà a dire di no" / "Difficulty saying no"
  "eiaculazione", //        "Eiaculazione precoce" / "Premature ejaculation"
  "lutto", //               "Lutto e perdita" / "Grief and loss"
  "panico-notturno", //     "Attacchi di panico notturni" / "Nocturnal panic attacks"
  "perdere-controllo", //   "Paura di perdere il controllo" / "Fear of losing control"
  "prestazione", //         "Ansia da prestazione" / "Performance anxiety"
  "relazioni-ansia", //     "Ansia nelle relazioni" / "Anxiety in relationships"
  "sintomi-stress", //      "Stress e sintomi fisici" / "Stress and physical symptoms"
  "tradimento", //          "Dopo un tradimento" / "After infidelity"
  "trauma-infantile", //    "Trauma infantile" / "Childhood trauma"
  "trauma-relazionale", //  "Trauma relazionale" / "Relational trauma"
];

// Deliberately NOT linked. subtopicPage-dolore-rapporti-it sits at
// /disfunzioni-sessuali/dolore-durante-i-rapporti ("pain during intercourse")
// but is titled "Difficoltà di erezione" and its body opens on erectile
// dysfunction; the EN side, "Painful sex", is about pain. Declaring them
// translations would tell Google two different pages are the same one.
// A content question for the owner, not something to paper over here.
const EXCLUDED = ["dolore-rapporti"];

// The IT side is already in a translation document created from Studio; only
// the EN reference is missing from it.
const APPEND_EN_TO_EXISTING = "desiderio";

const itId = (k: string) => `subtopicPage-${k}-it`;
const enId = (k: string) => `subtopicPage-${k}-en`;
const key = () => randomBytes(16).toString("hex");

interface Row {
  _id: string;
  language: string | null;
  title: string | null;
  metadataIds: string[];
}

interface RefEntry {
  _key: string;
  _type: "internationalizedArrayReferenceValue";
  language: "it" | "en";
  value: { _type: "reference"; _ref: string };
}

const ref = (language: "it" | "en", id: string): RefEntry => ({
  _key: key(),
  _type: "internationalizedArrayReferenceValue",
  language,
  value: { _type: "reference", _ref: id },
});

async function run(): Promise<void> {
  const keys = [...PAIRS, APPEND_EN_TO_EXISTING];
  const ids = keys.flatMap((k) => [itId(k), enId(k)]);
  const rows = await client.fetch<Row[]>(
    `*[_id in $ids]{ _id, language, title,
      "metadataIds": *[_type == "translation.metadata" && references(^._id)]._id }`,
    { ids },
  );
  const byId = new Map(rows.map((r) => [r._id, r]));
  const problems: string[] = [];
  const creates: { key: string; doc: Record<string, unknown> }[] = [];

  for (const k of PAIRS) {
    const it = byId.get(itId(k));
    const en = byId.get(enId(k));
    if (!it || !en) {
      problems.push(`${k}: missing (it ${it ? "ok" : "MISSING"}, en ${en ? "ok" : "MISSING"}) — or not published`);
      continue;
    }
    if (it.language !== "it" || en.language !== "en") {
      problems.push(`${k}: unexpected languages it=${String(it.language)} en=${String(en.language)}`);
      continue;
    }
    if (it.metadataIds.length > 0 || en.metadataIds.length > 0) {
      problems.push(`${k}: already in a translation document (it: ${it.metadataIds.join(",") || "-"}, en: ${en.metadataIds.join(",") || "-"})`);
      continue;
    }
    console.log(`  will link    ${k.padEnd(20)} "${String(it.title)}" <-> "${String(en.title)}"`);
    creates.push({
      key: k,
      doc: {
        _id: `translation-metadata-subtopic-${k}`,
        _type: "translation.metadata",
        schemaTypes: ["subtopicPage"],
        translations: [ref("it", it._id), ref("en", en._id)],
      },
    });
  }

  // desiderio: append EN to the IT side's existing document.
  let append: { metadataId: string; rev: string; entry: RefEntry } | null = null;
  {
    const k = APPEND_EN_TO_EXISTING;
    const it = byId.get(itId(k));
    const en = byId.get(enId(k));
    if (!it || !en) {
      problems.push(`${k}: missing (it ${it ? "ok" : "MISSING"}, en ${en ? "ok" : "MISSING"})`);
    } else if (en.metadataIds.length > 0) {
      console.log(`  already      ${k} (EN side is in ${en.metadataIds.join(",")})`);
    } else if (it.metadataIds.length !== 1) {
      problems.push(`${k}: expected the IT side in exactly one translation document, found ${it.metadataIds.length}`);
    } else {
      const metadataId = it.metadataIds[0] ?? "";
      const meta = await client.fetch<{ _rev: string; langs: string[] } | null>(
        `*[_id == $id][0]{ _rev, "langs": translations[].language }`,
        { id: metadataId },
      );
      if (!meta) {
        problems.push(`${k}: translation document ${metadataId} not readable`);
      } else if (meta.langs.includes("en")) {
        problems.push(`${k}: ${metadataId} already has an EN entry pointing elsewhere — a human should look`);
      } else {
        console.log(`  will append  ${k.padEnd(20)} EN "${String(en.title)}" to existing ${metadataId}`);
        append = { metadataId, rev: meta._rev, entry: ref("en", en._id) };
      }
    }
  }

  for (const k of EXCLUDED) console.log(`  skipped      ${k.padEnd(20)} (content of the two sides does not match — see EXCLUDED)`);

  if (problems.length > 0) {
    console.error("\nNothing written. Fix or confirm these first:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  const total = creates.length + (append ? 1 : 0);
  if (total === 0) {
    console.log("\nEverything is already linked. Nothing to do.");
    return;
  }
  if (!APPLY) {
    console.log(`\nDry run: ${creates.length} new translation document(s) + ${append ? 1 : 0} append. Re-run with APPLY=1 to write.`);
    return;
  }

  const tx = client.transaction();
  for (const { doc } of creates) tx.createIfNotExists(doc as { _id: string; _type: string });
  if (append) {
    const { metadataId, rev, entry } = append;
    tx.patch(metadataId, (p) => p.ifRevisionId(rev).setIfMissing({ translations: [] }).append("translations", [entry]));
  }
  await tx.commit();

  // Read back through the same shape the subtopic route reads: each EN page
  // must now resolve both languages, with a parent slug for the IT one.
  const enIds = [...creates.map((c) => enId(c.key)), ...(append ? [enId(APPEND_EN_TO_EXISTING)] : [])];
  const check = await client.fetch<{ id: string; alts: { language: string; slug: string | null; parentSlug: string | null }[] | null }[]>(
    `*[_id in $ids]{ "id": _id, "alts": *[_type == "translation.metadata" && references(^._id)][0].translations[]{
      language, "slug": value->slug.current, "parentSlug": value->parentPillar->slug.current } }`,
    { ids: enIds },
  );
  const ok = check.filter((c) => {
    const a = c.alts ?? [];
    return ["it", "en"].every((l) => a.some((x) => x.language === l && x.slug && x.parentSlug));
  }).length;
  console.log(`\nWritten ${total}. Verified through the subtopic alternates shape: ${ok}/${enIds.length} resolve both languages with a parent.`);
  if (ok !== enIds.length) process.exitCode = 1;
}

run().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
