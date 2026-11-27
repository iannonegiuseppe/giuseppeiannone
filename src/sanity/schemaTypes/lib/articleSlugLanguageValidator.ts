import type { SlugValue, ValidationContext } from "sanity";

// An article's slug must not be in use by an article in the OTHER language.
//
// Translations are paired through translation.metadata, not by slug (see the
// article route's generateMetadata), so a translation never needs to share
// its original's slug — and when it does, the English article sits on an
// Italian URL (/en/blog/perche-sono-impulsivo). That is how five English
// articles ended up, until they were moved onto English slugs.
//
// The slug field is already excluded from what Studio's "Translations" menu
// copies into a new translation (documentInternationalization.exclude), so a
// fresh translation starts with no slug at all. This validator is the
// backstop for the remaining ways a shared slug can still happen: an editor
// pressing "Generate" before translating the title (it slugifies whatever
// title is there, i.e. the Italian one), a slug typed or pasted by hand, or
// a script writing through the API.
//
// Same-language duplicates are deliberately NOT checked here: that is a
// different problem (two articles at one URL), with its own rules, and
// mixing the two would blur what this error is telling the editor.
//
// Follows articleAreaValidator.ts / rootSlugValidator.ts: async Rule.custom
// with context.getClient, the schema set's established pattern for a
// cross-document check.

const LANGUAGE_NAMES: Record<string, string> = { it: "Italian", en: "English" };

function publishedId(id: string | undefined): string | undefined {
  return id?.startsWith("drafts.") ? id.slice("drafts.".length) : id;
}

export async function articleSlugLanguageCheck(
  value: SlugValue | undefined,
  context: ValidationContext,
): Promise<true | string> {
  const slug = value?.current;
  const language = typeof context.document?.language === "string" ? context.document.language : undefined;
  // Empty slug is Rule.required()'s job; no language yet means the
  // languageField hasn't been written, so there is no "other" side to check.
  if (!slug || !language) return true;

  const id = publishedId(context.document?._id);
  const client = context.getClient({ apiVersion: "2026-07-05" });
  const clash = await client.fetch<{ title: string | null; language: string | null } | null>(
    `*[_type == "article" && slug.current == $slug && language != $language
       && !(_id in [$id, "drafts." + $id])][0]{ title, language }`,
    { slug, language, id: id ?? "" },
  );
  if (!clash) return true;

  const theirs = LANGUAGE_NAMES[clash.language ?? ""] ?? String(clash.language);
  const title = clash.title ? `"${clash.title}"` : "another article";
  return (
    `This slug is already used by the ${theirs} article ${title}. ` +
    "A translation needs its own slug: translate the title first, then press Generate."
  );
}
