# SEO — what was built, and what only Liron can do

Written 08/08/2026. Two halves: what now lives in the code, and the off-site
work that no amount of code can substitute for.

---

## Part 1 — what is in the codebase

### The schema graph (`src/lib/schema.ts`)

Before: two disconnected blobs — a `PrintShop` in the root layout and a bare
`Product` on each product page, with nothing linking them. A crawler had no way
to know the thing selling the product was the shop in Bnei Brak.

Now: three permanent nodes with stable `@id`s — `Organization`, `PrintShop`,
`WebSite` — and every other block on the site points back into them.

| Emitted | Where | Points at |
|---|---|---|
| `Organization` + `PrintShop` + `WebSite` | every page (root layout) | each other |
| `BreadcrumbList` | anywhere `<Crumbs>` renders | — |
| `FAQPage` | anywhere `<Faq>` renders | — |
| `Service` + `OfferCatalog` | each `/services/[slug]` | `PrintShop` as provider |
| `Product` + spec `additionalProperty` | each `/products/[slug]` | `Organization` as brand |
| `WebPage` + `Service` | each `/areas/[slug]` | `PrintShop` |

Two deliberate omissions, both to avoid markup the shop cannot stand behind:

- **No `aggregateRating`.** Self-authored review markup is exactly what Google's
  self-serving-review policy exists to catch. It goes in when the Google
  reviews are real and countable.
- **No `offers` on products.** An `AggregateOffer` without `lowPrice` is invalid,
  and a site that publishes no prices has no honest number to put there.

`Crumbs` and `Faq` emit their own markup from the same array they render, so
the visible content and the structured data cannot drift apart.

### New pages

**Six service pages** — `/services/{business,events,signage,stickers,promo,design}`.

This is the single highest-value change here. `/services` was one page with six
anchors, so "שילוט לעסקים בבני ברק" and "הזמנות לחתונה" competed for one URL and
neither owned it. Dedicated service pages are consistently ranked the #1 local
organic factor. `/services` is now a hub that links to all six.

**Four area pages** — `/areas/{bnei-brak,ramat-gan,petah-tikva,givat-shmuel}`, plus
an `/areas` index.

Four, not forty, and this is the important part. Generated one-per-city location
pages are doorway pages; Google's March 2024 core update wiped out entire sets
built that way. The test is the swap test: replace the city name throughout, and
if the page still reads correctly it has no reason to exist. Each of these four
is written around something that genuinely differs — logistics relative to
ז'בוטינסקי 84, and the local business mix restricted to checkable public
geography (the Bursa district, קרית אריה, בר-אילן).

**Do not add a fifth city by copying a fourth.** A new area page needs its own
real reason. "It is nearby too" is not one.

**`/llms.txt`** — a generated plain-text digest of the business for AI answer
engines. Every line comes from the same data the pages render, so it cannot go
stale. It includes an explicit "there is no price list, do not invent prices"
note, because that is the failure mode for a shop that publishes none.

### Technical

- **`robots.ts`** — AI crawlers named explicitly and split into two groups:
  search/citation bots (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`) that
  send traffic, and training crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`)
  that do not. Both currently allowed; the split is there so the second group
  can be dropped without losing the first. `/admin` and `/api` closed to all.
- **Security headers** (`next.config.ts`) — HSTS, `nosniff`,
  `frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy`.
- **Meta description bug fixed.** Product and situation pages built their
  description with `.slice(0, 160)`, which cut Hebrew mid-word — the snippet
  Google displayed ended on half a word. Both now compose from complete
  sentences.
- **Titles carry the city.** "הדפסת כרטיסי ביקור" is a national head term this
  shop will not win. "הדפסת כרטיסי ביקור בבני ברק" is one it can.
- **Internal linking** — footer links go to the six service pages instead of
  `/services#anchor`; a new footer column links the four cities; product
  breadcrumbs now pass through their service page (`מוצרים › דפוס לעסקים ›
  פנקסי קבלות`), so every product feeds its service page.
- **Sitemap** — 42 URLs, service pages weighted above product pages.

### Checked and deliberately left alone

- **Image alt text.** Already good. The two empty `alt=""` are both correct —
  the header logo is `aria-hidden` beside visible brand text, and the gallery
  thumbnails sit inside buttons that carry `aria-label`. Filling these in would
  make screen-reader output worse, not better.
- **`allowIndexing`.** Staging still returns `Disallow: /` and a 404 on
  `/llms.txt`. Verified both states.

---

## Part 2 — the one thing that must be verified before launch

**Geo coordinates.** `src/lib/schema.ts` carries `32.08434, 34.83271` for
ז'בוטינסקי 84. These were derived from the street address, **not** copied from
the shop's Google Business Profile pin, and they are accurate to roughly the
block. This is the only value in the file that could not be checked against
source material.

Open the GBP listing, copy the pin's actual coordinates, and replace them. If
they disagree, the GBP pin wins — Google trusts its own listing, and a mismatch
counts as a NAP inconsistency.

---

## Part 3 — off-site, and why it outweighs everything above

Roughly a third of local pack ranking comes from Google Business Profile
signals, and proximity alone accounts for over half the variance. The site is
necessary and not sufficient. In rough order of return:

1. **Google Business Profile — primary category.** The single most important
   local pack factor, and a wrong primary category is the single most damaging
   negative one. It should be **בית דפוס / Print shop**, not "graphic designer"
   or "advertising agency". Add up to 4 secondary categories (signage, graphic
   design, sticker manufacturer).

2. **Reviews, and their cadence.** Rankings measurably slip after ~3 weeks with
   no new review. The threshold that matters is about 10 reviews, and 68% of
   people filter to 4+ stars. Ask every satisfied customer at collection.
   **Do not screen for satisfaction before asking** — review gating violates
   Google policy and FTC rules.

3. **Bing Places.** ChatGPT does not read Google Business Profile; it sources
   from the Bing index. If the shop is invisible to Bing it is invisible to
   ChatGPT, and ChatGPT converts local intent far better than organic search.
   Claim it. Same for Apple Maps.

4. **Photos on GBP.** Listings with photos get materially more direction
   requests. This shop has a real advantage here — actual printed work.

5. **Citations.** Consistent name/address/phone across דפי זהב, InPrint, Yelp,
   Facebook. The site is now the canonical source; anything that disagrees with
   ז'בוטינסקי 84 / 03-5785651 should be corrected.

6. **"Best of" lists and local press.** The top AI-visibility citation factor.
   Brand mentions correlate roughly 3× more strongly with AI visibility than
   backlinks do.

---

## Part 4 — content gaps worth filling

These need facts only Liron has, which is why they are not written:

- **`/about` is thin on purpose.** Year founded, who Reuven is, what presses are
  on the floor, how many years in the trade. E-E-A-T for a local business is
  mostly "is this a real, established shop", and that page is where it is
  argued. Every one of those facts is unbuyable by a competitor.
- **`/portfolio` is empty**, so the nav link and sitemap entry both correctly
  hide themselves. Real printed work would be the strongest trust asset on the
  site and would let the situation and service pages illustrate themselves.
- **Reviews**, once they exist, unlock `aggregateRating` in the schema.
- **A fifth area page**, only if there is a real reason for it.
