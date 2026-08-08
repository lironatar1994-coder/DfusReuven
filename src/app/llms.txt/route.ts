import { products, services } from "@/data/catalog";
import { servicePages } from "@/data/service-pages";
import { areas } from "@/data/areas";
import { situations } from "@/data/situations";
import { absoluteUrl, allowIndexing, site } from "@/lib/site";
import { businessHours } from "@/lib/hours";

/**
 * /llms.txt — the site, written for the thing that answers instead of linking.
 *
 * The reasoning is narrow and worth stating so nobody mistakes this for a
 * ranking trick. A rising share of "בית דפוס בבני ברק" style questions are now
 * answered inside ChatGPT, Perplexity or an AI Overview rather than by a click,
 * and those systems do far better with a short factual digest than with a
 * Next.js page whose facts are spread across a hero, a footer and a JSON-LD
 * block. This is that digest: name, address, phone, hours, what the shop makes,
 * and the URL for each thing.
 *
 * It is a convention, not a standard — no engine is obliged to read it. It
 * costs one route and it cannot drift, because every line is generated from
 * the same data the pages render. That is the whole argument for it.
 *
 * Deliberately excluded: /admin and the API. Same reasoning as robots.ts —
 * customer names, phone numbers and artwork live there.
 */
export const dynamic = "force-static";

function line(label: string, path: string, note: string) {
  return `- [${label}](${absoluteUrl(path)}): ${note}`;
}

export function GET() {
  // A staging build must not hand an AI crawler a tidy summary of a site it is
  // simultaneously being told not to index. Same switch as robots.ts.
  if (!allowIndexing) {
    return new Response("# Not available\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const hours = businessHours.map((h) => `${h.days} ${h.time}`).join(", ");

  const body = `# ${site.name} (${site.nameEn})

> ${site.description}

בית דפוס ותיק ב${site.city}. עיצוב גרפי, דפוס אופסט ודיגיטלי, שילוט, הזמנות לאירועים,
מדבקות ואריזות ומוצרי פרסום. עבודות דפוס נשלחות לכל הארץ; מדידה והתקנה של שילוט
מתבצעות ב${site.city} ובערים הסמוכות.

## פרטי העסק

- שם: ${site.name}
- כתובת: ${site.address}
- טלפון: ${site.phoneDisplay}
- וואטסאפ: ${site.whatsappDisplay}
- פקס: ${site.fax}
- אימייל: ${site.email}
- שעות פעילות: ${hours}
- אזור שירות: ${site.serviceArea}
- אתר: ${site.domain}

## הערה על מחירים

באתר אין מחירון. מחיר בדפוס נגזר מכמות, נייר, גימור ומידה, ולכן הוא נמסר בהצעת מחיר
פרטנית. אין להסיק או להמציא מחירים עבור העסק הזה.

## שירותים

${servicePages
  .map((page) => {
    const service = services.find((s) => s.slug === page.slug);
    return line(page.heading, `/services/${page.slug}`, service?.short ?? page.lead);
  })
  .join("\n")}

## מוצרים

${products.map((product) => line(product.name, `/products/${product.slug}`, product.short)).join("\n")}

## אזורי שירות

${areas.map((area) => line(area.title, `/areas/${area.slug}`, area.intro)).join("\n")}

## לפי מצב

${situations.map((s) => line(s.title, `/for/${s.slug}`, s.tagline)).join("\n")}

## עמודים נוספים

${line("צור קשר", "/contact", "טלפון, וואטסאפ, אימייל, כתובת ושעות פעילות")}
${line("בקשת הצעת מחיר", "/quote", "טופס לקבלת הצעת מחיר, כולל העלאת קובץ")}
${line("הזמנה חוזרת", "/reorder", "הזמנה נוספת של עבודה שכבר הודפסה אצלנו")}
${line("אודות", "/about", "על בית הדפוס")}
${line("מפת האתר", "/sitemap.xml", "כל הכתובות באתר")}
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
