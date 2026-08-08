import type { MetadataRoute } from "next";
import { absoluteUrl, allowIndexing } from "@/lib/site";

/**
 * The AI crawlers are listed by name rather than left to the `*` rule, which
 * would already allow them. Two reasons it is worth the extra lines.
 *
 * First, it makes the decision explicit and reversible. A shop that decides it
 * does not want its catalogue feeding an answer engine has one obvious place
 * to say so, instead of having to work out that `*` was quietly doing it.
 *
 * Second, the split between the two groups is real and easy to get backwards.
 * OAI-SearchBot, ChatGPT-User and PerplexityBot fetch a page *because a user
 * just asked a question it might answer*, and the result is a citation with a
 * link. GPTBot and ClaudeBot are training-corpus crawlers and send nobody.
 * Both are allowed here — for a local business the citation traffic is the
 * point, and the training crawl is the price — but they are separated so the
 * shop can drop the second group without losing the first.
 *
 * /admin and /api stay closed to every one of them. That is where customers'
 * names, phone numbers and artwork are; the middleware is the real gate, and
 * this keeps the URLs out of any index or corpus regardless.
 */

const AI_SEARCH_AGENTS = ["OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Perplexity-User"];
const AI_TRAINING_AGENTS = ["GPTBot", "ClaudeBot", "Claude-Web", "Google-Extended", "Applebot-Extended"];

const BLOCKED = ["/api/", "/admin/"];

export default function robots(): MetadataRoute.Robots {
  // Staging and preview builds refuse everyone. A half-built site that gets
  // indexed outranks nothing and confuses the real one when it launches.
  if (!allowIndexing) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: BLOCKED },
      { userAgent: AI_SEARCH_AGENTS, allow: "/", disallow: BLOCKED },
      { userAgent: AI_TRAINING_AGENTS, allow: "/", disallow: BLOCKED },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: absoluteUrl(),
  };
}
