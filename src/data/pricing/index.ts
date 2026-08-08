import { shekels } from "../../lib/money.ts";
import type { PricedProduct } from "./types.ts";

/**
 * Every price here is transcribed from the shop's own מבצעי PRINT price list.
 * Nothing is derived, interpolated, or benchmarked against a competitor. If a
 * configuration is not on that flyer it does not have a price, and the product
 * stays on the quote path — which is the honest answer and also the shop's
 * existing one.
 *
 * The flyer states `המחיר אינו כולל מע״מ וגרפיקה`, so these are ex-VAT and
 * exclude design work. Both facts are surfaced next to every price.
 *
 * Two conflicts in the source material, resolved and recorded:
 *
 *  - Business cards appear at ₪240 on the ten-item price list and ₪250 on a
 *    separate "המתנה לחברים" gift flyer whose spec reads `דו צדדי 3+3`. The
 *    ₪240 is taken as standing: it is the comprehensive list, the other is a
 *    campaign with a different specification. If ₪250 is the real standard,
 *    this is a one-line change and a version bump.
 *  - `פנקסי חשבוניות` on the flyer maps to the catalogue's `receipt-books`
 *    (פנקסי קבלות). Same product, and the flyer's word is used on the page.
 *
 * NOT priced, deliberately: מדבקות. The Israeli market for 1,000 printed
 * stickers runs ₪140–₪500 depending on size and substrate — paper 5×5 from
 * ₪140, polyester 5×9 to ₪500. There is no single number that is not either
 * loss-making or uncompetitive, which is very likely why stickers are absent
 * from a flyer that found room for ten other things. Quote-only until the shop
 * supplies its own grid.
 */

const SOURCE = "מבצעי PRINT — מחירון בית הדפוס, אושר על ידי הלקוח 2026-08-07";

const businessCards: PricedProduct = {
  slug: "business-cards",
  version: 1,
  source: SOURCE,
  effectiveFrom: "2026-08-07",
  spec: ["דו־צדדי", "צבע מלא"],
  axes: [
    {
      id: "finish",
      label: "ציפוי",
      // The flyer prices these as one line — "ציפוי מט/מבריק" — so the choice
      // genuinely costs the same. No delta, because there is no delta.
      values: [
        { id: "matte", label: "למינציה מטית", isDefault: true },
        { id: "gloss", label: "למינציה מבריקה" },
      ],
    },
  ],
  quantities: [{ id: "q-1000", units: 1000, label: "1,000 יח׳", baseNetAgorot: shekels(240) }],
  baseLeadTimeDays: 3,
  excludes: ["מע״מ", "עיצוב גרפי"],
};

const flyers: PricedProduct = {
  slug: "flyers",
  version: 1,
  source: SOURCE,
  effectiveFrom: "2026-08-07",
  spec: ["דו־צדדי", "14×20 ס״מ", "צבע מלא"],
  axes: [],
  quantities: [{ id: "q-5000", units: 5000, label: "5,000 יח׳", baseNetAgorot: shekels(450) }],
  baseLeadTimeDays: 4,
  excludes: ["מע״מ", "עיצוב גרפי"],
};

const receiptBooks: PricedProduct = {
  slug: "receipt-books",
  version: 1,
  source: SOURCE,
  effectiveFrom: "2026-08-07",
  spec: ["A5", "ממוספר"],
  axes: [],
  // The flyer's unit is pads, not sheets. Keeping its own word avoids inventing
  // a per-sheet price nobody quoted.
  quantities: [{ id: "q-10", units: 10, label: "10 פנקסים", baseNetAgorot: shekels(190) }],
  baseLeadTimeDays: 5,
  excludes: ["מע״מ", "עיצוב גרפי"],
};

const ALL: PricedProduct[] = [businessCards, flyers, receiptBooks];

export const pricedProducts = new Map(ALL.map((product) => [product.slug, product]));

/** A derived predicate, not a flag on Product — nothing to keep in sync. */
export const isPriced = (slug: string): boolean => pricedProducts.has(slug);

export const getPricedProduct = (slug: string) => pricedProducts.get(slug);

export type { PricedProduct } from "./types.ts";
