import type { Metadata } from "next";
import type { Image } from "sanity";
import { isDraftModeEnabled, sanityFetch } from "./client";
import { urlFor } from "./image";
import { getSiteUrl, resolveRobots } from "./metadata";
import {
  footerSettingsQuery,
  headerSettingsQuery,
  siteSettingsQuery,
} from "./queries";

export interface SeoFields {
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: Image;
  noIndex?: boolean;
}

export interface AuthorFields {
  name: string;
  credentials?: string;
  registrationNumber?: string;
  bio?: string;
}

// Footer social icons pass: whatsapp/youtube added alongside the
// existing instagram/linkedin/facebook. Fixed footer render order
// (Instagram, WhatsApp, Facebook, YouTube, LinkedIn) lives in Footer.tsx,
// not here — this interface's field order doesn't drive it.
export interface SocialLinks {
  instagram?: string;
  whatsapp?: string;
  linkedin?: string;
  facebook?: string;
  youtube?: string;
}

export interface PathwayStep {
  title: string;
  description: string;
}

// Additive alongside crisisSupportText (see siteSettings.ts's own comment)
// — structured so the footer can render real tel: links without parsing
// phone numbers out of free text.
export interface EmergencyContact {
  label: string;
  number: string;
}

// CMS-wiring pass: replaces the flat contactEmail/contactPhone/
// whatsappNumber scalars — see siteSettings.ts schema's own comment.
export interface ContactChannel {
  type: "whatsapp" | "phone" | "email";
  label: string;
  value: string;
  order: number;
}

// /prezzi proposals pass (design-lab scratch route) — the first reader of
// this field. Schema has existed since Stage-something with nothing
// consuming it (siteSettings.ts's own comment: "Nothing reads these
// fields yet"); this interface/query addition is purely additive to the
// shared siteSettings fetch, no existing consumer's shape changes.
export interface PricingFields {
  individualFee: number;
  individualDurationMin: number;
  coupleFee: number;
  coupleDurationMin: number;
  currency: string;
}

interface SiteSettingsData {
  title: string;
  seo?: SeoFields;
  author?: AuthorFields;
  socialLinks?: SocialLinks;
  contactChannels?: ContactChannel[];
  piva?: string;
  // Schema marks this required (deontology element, Stage 3 Step 4) — but
  // that only guides future Studio saves, not documents published before
  // the field existed. Treated as optional here so old data can't crash a
  // render; the footer simply omits the line if it's genuinely missing.
  crisisSupportText?: string;
  emergencyContacts?: EmergencyContact[];
  googleProfileUrl?: string;
  carePathway?: PathwayStep[];
  pricing?: PricingFields;
}

export function getSiteSettings(locale: string) {
  return sanityFetch<SiteSettingsData | null>(
    siteSettingsQuery,
    { locale },
    ["siteSettings"],
  );
}

// CMS-driven header/footer pass.
export interface NavLinkPageRef {
  _id: string;
  _type: string;
  title?: string;
  slug?: string;
  parentSlug?: string | null;
}

export interface NavLinkData {
  linkType?: "route" | "reference";
  routeKey?: string;
  customLabel?: string;
  page?: NavLinkPageRef | null;
  children?: NavLinkData[];
  isPillarTaxonomy?: boolean;
}

interface HeaderSettingsData {
  navItems?: NavLinkData[];
  ctaButtonText?: string;
}

export function getHeaderSettings(locale: string) {
  return sanityFetch<HeaderSettingsData | null>(
    headerSettingsQuery,
    { locale },
    ["headerSettings"],
  );
}

interface FooterColumnHeadings {
  explore?: string;
  locations?: string;
  contact?: string;
  legal?: string;
}

interface FooterSettingsData {
  columnHeadings?: FooterColumnHeadings;
  navItems?: NavLinkData[];
  legalNavItems?: NavLinkData[];
  instagramLabel?: string;
  googleProfileLabel?: string;
}

export function getFooterSettings(locale: string) {
  return sanityFetch<FooterSettingsData | null>(
    footerSettingsQuery,
    { locale },
    ["footerSettings"],
  );
}

type Locale = "it" | "en";

const OG_LOCALE: Record<Locale, string> = { it: "it_IT", en: "en_US" };

interface BuildMetadataArgs {
  locale: Locale;
  /** Page's own title — used as a fallback source, never shown verbatim
   * unless seo.metaTitle is absent. */
  title: string;
  seo?: SeoFields;
  siteName: string;
  siteSeo?: SeoFields;
  /** Absolute pathname (e.g. "/", "/en", "/disturbi-d-ansia",
   * "/en/anxiety-disorders") per locale, for canonical + hreflang. Must
   * include every locale this page exists in — omit a locale if there's
   * no translation for it yet, rather than guessing a URL. */
  localizedPaths: Partial<Record<Locale, string>>;
  /** Language-switching fallback pass — where LocaleSwitcher.tsx should
   * send a visitor when this page has NO real counterpart in the other
   * locale (i.e. localizedPaths omits it). Only used in that case; a real
   * alternate always wins over this. Omit to keep the plain home-page
   * fallback LocaleSwitcher already falls back to on its own — that stays
   * correct for page types (pillar) where "the section itself" already IS
   * the nearest meaningful place to land. Never a hreflang/alternates
   * entry (this would tell search engines two different pages are
   * translations of each other, which isn't true) — carried instead as a
   * plain `x-locale-fallback` meta tag, read by LocaleSwitcher via a DOM
   * query exactly like it already reads the real alternate tags. */
  fallbackPath?: string;
}

export async function buildMetadata({
  locale,
  title,
  seo,
  siteName,
  siteSeo,
  localizedPaths,
  fallbackPath,
}: BuildMetadataArgs): Promise<Metadata> {
  const siteUrl = getSiteUrl();
  // Draft-mode responses must never be indexable, on top of never being
  // cached (see sanityFetch) — this holds regardless of the document's
  // own seo.noIndex value.
  const isDraft = await isDraftModeEnabled();

  // Fallback title template ("{page} | {site}") only applies when the
  // document doesn't have its own seo.metaTitle — editors who write a
  // full custom title get exactly that, no forced suffix.
  const finalTitle = seo?.metaTitle || `${title} | ${siteName}`;

  // Never auto-truncate body content into a description — omit entirely
  // rather than show a low-quality auto-generated snippet.
  const description = seo?.metaDescription || undefined;

  const ogImageSource = seo?.ogImage ?? siteSeo?.ogImage;
  const ogImageUrl = ogImageSource
    ? urlFor(ogImageSource).width(1200).height(630).url()
    : undefined;

  const ownPath = localizedPaths[locale];
  // A real page (it has a title) arriving without its own locale's path
  // would get canonical "/" — telling Google it is a duplicate of the
  // homepage. That happened silently to 33 subtopics until Nov 2026; callers
  // now pass withOwnPath() (paths.ts). Logged rather than thrown so a missed
  // caller degrades to the old behaviour instead of taking the page down,
  // but it shows up in the Vercel logs instead of only in Search Console.
  // An empty title is a 404 being rendered: nothing to report.
  if (!ownPath && title) {
    console.error(
      `[seo] buildMetadata: "${title}" has no ${locale} path in localizedPaths; canonical falls back to "/". Pass withOwnPath() from paths.ts.`,
    );
  }
  const currentPath = ownPath ?? "/";
  const canonical = `${siteUrl}${currentPath}`;

  const languages: Record<string, string> = {};
  if (localizedPaths.it) languages.it = `${siteUrl}${localizedPaths.it}`;
  if (localizedPaths.en) languages.en = `${siteUrl}${localizedPaths.en}`;
  // x-default always points at the Italian version, per the site's
  // default-locale convention.
  languages["x-default"] = languages.it ?? canonical;

  const otherLocale: Locale = locale === "it" ? "en" : "it";
  const needsFallback = fallbackPath && !localizedPaths[otherLocale];
  const other = needsFallback
    ? { "x-locale-fallback": `${siteUrl}${fallbackPath}` }
    : undefined;

  return {
    title: finalTitle,
    description,
    alternates: {
      canonical,
      languages,
    },
    other,
    robots: resolveRobots(seo?.noIndex || isDraft),
    openGraph: {
      title: finalTitle,
      description,
      url: canonical,
      locale: OG_LOCALE[locale],
      type: "website",
      images: ogImageUrl
        ? [{ url: ogImageUrl, width: 1200, height: 630 }]
        : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: finalTitle,
      description,
      images: ogImageUrl ? [ogImageUrl] : undefined,
    },
  };
}
