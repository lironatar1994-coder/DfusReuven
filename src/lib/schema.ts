/**
 * Structured data — one connected graph, not a pile of unrelated blobs.
 *
 * The site used to emit two islands: a `PrintShop` in the root layout and a
 * bare `Product` on each product page. Neither referenced the other, so a
 * crawler had no way to know the thing selling the product was the shop in
 * Bnei Brak. Everything here hangs off three stable `@id` anchors, and every
 * other node points back at one of them. That is the whole reason this file
 * exists: identity, stated once, referenced everywhere.
 *
 * Schema is not a ranking factor (Mueller has said so repeatedly). It earns
 * its keep two other ways — rich results, and being the machine-readable
 * version of the business for the AI answer engines that now sit in front of
 * a large share of local queries. Those parse JSON-LD far more reliably than
 * they parse Hebrew prose in a footer.
 */

import { openingHoursSchema } from "./hours";
import { absoluteUrl, site } from "./site";

/**
 * Stable node identities.
 *
 * Fragment URIs, not bare strings, so the ids stay globally unique and stay
 * valid if the graph is ever split across pages. Never renumber these: an @id
 * is a permanent name, and changing one orphans every reference to it.
 */
export const ORG_ID = absoluteUrl("/#organization");
export const BUSINESS_ID = absoluteUrl("/#printshop");
export const WEBSITE_ID = absoluteUrl("/#website");

/**
 * Geo coordinates for ז'בוטינסקי 84, בני ברק.
 *
 * VERIFY BEFORE LAUNCH. These are derived from the street address, not copied
 * off the shop's Google Business Profile pin, and they are the one field in
 * this file that cannot be checked from the source material the rest of the
 * site was built from. They are accurate to roughly the block. If they
 * disagree with the GBP pin, the GBP pin wins — Google trusts its own listing
 * over the site's markup, and a mismatch is a NAP inconsistency like any other.
 */
const GEO = { latitude: 32.08434, longitude: 34.83271 };

/**
 * Where the shop actually works.
 *
 * Print and design ship anywhere in the country, so `areaServed` is Israel.
 * The named cities are a separate, narrower claim: they are the places the
 * signage crew will drive to in order to measure and install, which is the
 * only part of the offering with a real geographic limit. Listing Eilat here
 * because it is in Israel would be the kind of claim that gets a local pack
 * listing suppressed.
 */
export const serviceCities = [
  "בני ברק",
  "רמת גן",
  "גבעת שמואל",
  "פתח תקווה",
  "תל אביב",
  "גבעתיים",
  "קרית אונו",
  "אלעד",
];

/**
 * The business itself. `PrintShop` rather than plain `LocalBusiness` — it is a
 * real schema.org subtype under Store, and the specific type is what lets a
 * parser answer "is this a print shop" without reading the copy.
 */
export const localBusinessSchema = {
  "@type": "PrintShop",
  "@id": BUSINESS_ID,
  name: site.name,
  alternateName: site.nameEn,
  description: site.description,
  url: site.domain,
  telephone: site.phoneHref,
  faxNumber: site.fax,
  email: site.email,
  image: absoluteUrl(site.socialImage),
  logo: absoluteUrl("/images/logo-r.png"),
  // priceRange is capped at 100 chars by Google and is the one price signal a
  // site with no published prices can honestly give.
  priceRange: "₪₪",
  currenciesAccepted: site.currency,
  address: {
    "@type": "PostalAddress",
    streetAddress: site.addressShort,
    addressLocality: site.city,
    addressRegion: "מחוז תל אביב",
    addressCountry: "IL",
  },
  geo: { "@type": "GeoCoordinates", ...GEO },
  hasMap: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${site.address}`,
  )}`,
  areaServed: [
    { "@type": "Country", name: "ישראל" },
    ...serviceCities.map((city) => ({ "@type": "City", name: city })),
  ],
  openingHoursSpecification: openingHoursSchema,
  parentOrganization: { "@id": ORG_ID },
  // No `aggregateRating`. Review markup a business writes about itself is
  // exactly what Google's self-serving-review policy exists to catch, and the
  // shop has no third-party rating feed to source one from. It goes in the day
  // the Google reviews are real and countable — not before.
};

/** The legal entity, kept separate from the storefront so `sameAs` has a home. */
export const organizationSchema = {
  "@type": "Organization",
  "@id": ORG_ID,
  name: site.name,
  alternateName: site.nameEn,
  url: site.domain,
  logo: {
    "@type": "ImageObject",
    url: absoluteUrl("/images/logo-r.png"),
    caption: site.name,
  },
  image: absoluteUrl(site.socialImage),
  description: site.description,
  telephone: site.phoneHref,
  email: site.email,
  address: {
    "@type": "PostalAddress",
    streetAddress: site.addressShort,
    addressLocality: site.city,
    addressCountry: "IL",
  },
  contactPoint: [
    {
      "@type": "ContactPoint",
      telephone: site.phoneHref,
      contactType: "customer service",
      areaServed: "IL",
      availableLanguage: ["he", "en"],
    },
  ],
  // `sameAs` is omitted rather than shipped empty. The shop has no confirmed
  // social profiles (see the nulls in site.ts), and an empty array is a
  // property that says nothing while looking like it says something.
};

/**
 * The site as a thing, so the search engines have a name to attach to the
 * domain. No `SearchAction`: this site has no internal search, and declaring a
 * sitelinks searchbox that resolves to a 404 is worse than declaring nothing.
 */
export const websiteSchema = {
  "@type": "WebSite",
  "@id": WEBSITE_ID,
  url: site.domain,
  name: site.name,
  description: site.description,
  inLanguage: site.language,
  publisher: { "@id": ORG_ID },
};

/** The three permanent nodes, emitted once in the root layout. */
export const siteGraph = {
  "@context": "https://schema.org",
  "@graph": [organizationSchema, localBusinessSchema, websiteSchema],
};

/**
 * Breadcrumbs.
 *
 * The visible trail in `<Crumbs>` and this markup are generated from the same
 * array at the same call site, so the two cannot drift — which is the failure
 * mode Google actually penalises here, markup describing a trail the page does
 * not show.
 */
export function breadcrumbSchema(trail: { label: string; href?: string }[]) {
  const items = [{ label: "ראשי", href: "/" }, ...trail];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.label,
      // The last crumb is the current page and takes no `item` — that is the
      // spec, not an oversight.
      ...(item.href && i < items.length - 1 ? { item: absoluteUrl(item.href) } : {}),
    })),
  };
}

/**
 * FAQ markup.
 *
 * Google retired FAQ rich results for everyone in May 2026, so this buys no
 * blue-link decoration any more. It stays because the answer engines still
 * read it, and a `<details>` element is otherwise just collapsed text to them.
 * Cheap, honest, and already written — the only reason to drop it would be if
 * it were false.
 */
export function faqSchema(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/** One offering, tied back to the shop that provides it. */
export function serviceSchema(service: {
  slug: string;
  title: string;
  short: string;
  body: string;
  image: string;
  chips: string[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": absoluteUrl(`/services/${service.slug}#service`),
    name: service.title,
    description: service.short,
    url: absoluteUrl(`/services/${service.slug}`),
    image: absoluteUrl(service.image),
    serviceType: service.title,
    provider: { "@id": BUSINESS_ID },
    areaServed: [
      { "@type": "Country", name: "ישראל" },
      ...serviceCities.map((city) => ({ "@type": "City", name: city })),
    ],
    // The spec chips are the actual sub-offerings, so they become the catalog
    // rather than being left as decorative pills the markup never mentions.
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: service.title,
      itemListElement: service.chips.map((chip) => ({
        "@type": "Offer",
        itemOffered: { "@type": "Service", name: chip },
      })),
    },
  };
}

/**
 * One product.
 *
 * Still no `offers`, for the reason the old inline comment gave: an
 * AggregateOffer without `lowPrice` is invalid, and a site that publishes no
 * prices has no honest number to put there. What is new is `brand` pointing at
 * the real organisation node instead of a free-floating `Brand` string, plus
 * the spec sheet as `additionalProperty` — which is how a parser learns this
 * product comes in A4 on 300gsm without parsing the chips visually.
 */
export function productSchema(product: {
  slug: string;
  name: string;
  description: string;
  image: string;
  categoryLabel: string;
  sizes: string[];
  materials: string[];
  printing: string[];
  finishes: string[];
}) {
  const spec = (name: string, values: string[]) =>
    values.length ? [{ "@type": "PropertyValue", name, value: values.join(", ") }] : [];

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": absoluteUrl(`/products/${product.slug}#product`),
    name: `הדפסת ${product.name}`,
    description: product.description,
    image: absoluteUrl(product.image),
    category: product.categoryLabel,
    url: absoluteUrl(`/products/${product.slug}`),
    brand: { "@id": ORG_ID },
    manufacturer: { "@id": ORG_ID },
    additionalProperty: [
      ...spec("מידות זמינות", product.sizes),
      ...spec("חומרים", product.materials),
      ...spec("אפשרויות הדפסה", product.printing),
      ...spec("גימורים", product.finishes),
    ],
  };
}

/**
 * A city page's local markup.
 *
 * Deliberately NOT a second `PrintShop` node. The shop has one location;
 * emitting a LocalBusiness per city is the classic multi-location fake, and it
 * is the thing that gets an area-page set treated as doorways. This says
 * "the shop, whose id is over there, serves this city" — which is true.
 */
export function areaServedSchema(area: { slug: string; city: string; title: string; intro: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": absoluteUrl(`/areas/${area.slug}#webpage`),
    url: absoluteUrl(`/areas/${area.slug}`),
    name: area.title,
    description: area.intro,
    inLanguage: site.language,
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": BUSINESS_ID },
    mainEntity: {
      "@type": "Service",
      name: `שירותי דפוס ב${area.city}`,
      provider: { "@id": BUSINESS_ID },
      areaServed: { "@type": "City", name: area.city },
    },
  };
}
