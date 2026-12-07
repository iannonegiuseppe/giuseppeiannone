import type { MetadataRoute } from "next";
import { getSiteUrl, isProductionDeployment } from "@/sanity/metadata";

// Bot-allow policy — see SPEC.md's "robots.txt bot-allow policy" section.
// GPTBot/Google-Extended are allowed here but flagged there as a
// provisional default pending client confirmation, not a settled decision.
const NAMED_BOTS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "Claude-SearchBot",
  "Claude-User",
  "GPTBot",
  "Google-Extended",
];

// "/studio" alone is a PREFIX match, not an exact one: a robots.txt rule
// matches any path that STARTS WITH the given string, so a bare "/studio"
// also disallowed /studio-psicologia-psicoterapia-milano — the old
// WordPress contact page, which next.config.ts already 301s to /contatti.
// Google never got to see that redirect: it read the disallow, stopped,
// and kept the dead URL in the index as "Indexed, though blocked by
// robots.txt" (18 Oct 2026 Coverage export, last crawled 22 Sep — i.e.
// after the redirect shipped on 8 Sep, so this was not stale data). The
// same prefix also swallowed that page's /embed/ child.
//
// "/studio$" pins the exact path and "/studio/" covers the Studio's own
// subtree: together they block everything the single entry was meant to
// block, and nothing else. "$" is end-of-match in the robots.txt spec and
// is honoured by Google and Bing. Keep both — dropping "/studio$" would
// leave the bare /studio URL crawlable.
const DISALLOWED_PATHS = ["/studio$", "/studio/", "/api/"];

// Crawlers blocked outright — one robots.txt group each, since user-agent
// matching is per-token and each entry should read as its own decision.
//
// meta-externalagent (Meta's bulk sweeper for Meta AI and training) is
// blocked. It was first blocked in the Vercel-usage pass, then unblocked on
// 27 Nov 2026 at the owner's request so the site could be picked up for
// Meta AI. That lasted four days: from 27 Nov, traffic from Meta's network
// (AS32934) in the Vercel Firewall chart jumped from a flat 100-300 requests
// per bucket to spikes of 1-3k, and on 1 Dec 2026 the team exceeded the
// Hobby plan's Fluid Active CPU limit and every deployment was paused
// (resolved 7 Dec by moving to Pro). Nothing else in bot access changed on
// 27 Nov, and the pre-27-Nov baseline from the same network is the
// link-preview agents below, so the spike is this agent. Re-blocked 7 Dec.
// Do not unblock it again without a plan for the cost.
//
// WHAT IT COST WHEN IT WAS ALLOWED: it re-crawled the whole site repeatedly,
// every page three times over, including the RSC payload variants (?_rsc=)
// that Next serves as separate cache entries — a material share of that
// month's ISR invocations and image transformations, for traffic that sends
// back no visitors. If Vercel usage climbs again, this is the first thing to
// look at, and re-adding the string to the array below is the whole fix.
//
// WHAT BLOCKING IT NEVER AFFECTED, so do not block it again expecting this:
// visibility in ChatGPT, Perplexity, Claude or Google's AI Overviews. Those
// come from the NAMED_BOTS group above, which has always been allowed the
// whole site. meta-externalagent feeds Meta's own AI and training corpus and
// nothing else.
//
// DELIBERATELY NOT BLOCKED, do not "complete the set" here:
// meta-externalfetcher, FacebookBot, and facebookexternalhit are the agents
// that fetch Open Graph tags when someone shares a link on Facebook,
// Messenger, or WhatsApp. WhatsApp is this practice's primary contact
// channel — the floating button, the wa.me links, the contact form's default
// — so people paste these URLs into chats constantly. Blocking those agents
// would strip the title and description out of every one of those shares and
// leave a bare URL. That is worth more than the fetches it would save.
const BLOCKED_BOTS: readonly string[] = ["meta-externalagent"];

export default function robots(): MetadataRoute.Robots {
  // PRE-LAUNCH STATE — currently active, verified live: isProductionDeployment()
  // is false on any preview deployment (Vercel sets VERCEL_ENV to "preview"
  // automatically, before NEXT_PUBLIC_SITE_URL even enters into it) and on
  // local dev, so this branch blocks ALL crawling of the entire site,
  // unconditionally, on every environment except real production. This is
  // deliberate and load-bearing right now: the site carries 81 documents
  // with seo.noIndex set (every singleton marketing page, every pillar,
  // every subtopic, the 5 EN articles — see this pass's own sitemap audit
  // report), and a blanket robots disallow is what actually keeps Google
  // from crawling any of it during pre-launch, not the noIndex flags
  // themselves — a disallowed page is never fetched, so Google never even
  // sees a per-page noindex tag to honour. Relying on noIndex alone here
  // would be the known trap this rule avoids.
  //
  // WHAT CHANGES ON LAUNCH DAY: nothing in this file. isProductionDeployment()
  // flips to true automatically once the production deploy has both
  // VERCEL_ENV=production (Vercel sets this) and NEXT_PUBLIC_SITE_URL
  // configured in Vercel's production env vars — at that point this
  // function falls through to the `rules` object below (allow "/", disallow
  // only /studio, /api/), and per-document
  // seo.noIndex becomes the sole, correct mechanism for excluding
  // individual pages (privacy, cookie policy, anything still deliberately
  // noIndex) from the index — because crawling is now ALLOWED, Google can
  // actually reach those pages and read the noindex signal. Before flipping
  // the switch: confirm every document that SHOULD be indexable at launch
  // (chi-sono, metodo, prezzi, faq, contatti, libri, the 7 pillars, the 21
  // subtopics, the homepage, the 5 EN articles) has had its own seo.noIndex
  // cleared — this file doesn't and can't know which of those 81 documents
  // are "still not ready" vs "ready, just never had the flag flipped."
  if (!isProductionDeployment()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    rules: [
      ...BLOCKED_BOTS.map((userAgent) => ({ userAgent, disallow: "/" })),
      { userAgent: NAMED_BOTS, allow: "/", disallow: DISALLOWED_PATHS },
      { userAgent: "*", allow: "/", disallow: DISALLOWED_PATHS },
    ],
    sitemap: `${getSiteUrl()}/sitemap.xml`,
  };
}
