import type { Agorot } from "../../lib/money.ts";

/**
 * Priced products, as an overlay on the catalogue.
 *
 * This lives beside `catalog.ts` and never inside it. The `Product` type stays
 * exactly as it is, the fourteen quote-only products never learn commerce
 * exists, and the README's standing prohibition on `priceFrom` / `priceUnit`
 * fields survives literally. A product is priced if, and only if, a file here
 * claims its slug.
 *
 * What is representable here is deliberately wider than what is populated. The
 * shop's published price list is a set of *point* prices — one exact
 * configuration at one exact quantity, ten of them — not a grid. So most
 * products carry a single tier today. The axis and multiplier machinery is
 * here so that when Reuven supplies a real quantity × paper grid it is data
 * entry rather than a rewrite. It is NOT here to be filled in with guesses:
 * every number in this directory has to come from the shop.
 */

export type OptionValue = {
  /** Stable, ASCII, never displayed. Survives label edits and lives in URLs. */
  id: string;
  /** Hebrew, displayed. */
  label: string;
  /** Flat adder, applied before any multiplier. */
  priceDeltaAgorot?: Agorot;
  /** Adder scaled by the quantity of units. */
  perUnitDeltaAgorot?: Agorot;
  /** 10000 === ×1.0. Basis points, never a float. */
  priceMultiplierBp?: number;
  leadTimeDaysDelta?: number;
  note?: string;
  isDefault?: true;
};

export type OptionAxis = {
  id: string;
  label: string;
  help?: string;
  /** Multipliers apply in the order axes are declared. Order is part of the price. */
  values: OptionValue[];
};

export type QuantityTier = {
  id: string;
  /** A real integer, so it sorts and compares. Not "2,500 יח׳ ומעלה". */
  units: number;
  label: string;
  /** Ex-VAT price of this tier in its default configuration. */
  baseNetAgorot: Agorot;
};

/** axisId → valueId */
export type Selection = Record<string, string>;

export type PricedProduct = {
  /** Must exist in catalog.products — asserted at build time. */
  slug: string;
  /**
   * Bumped whenever any number here changes. Stamped on every quote, and
   * checked on submit: a customer who left a tab open through a price change
   * gets told the price moved rather than silently charged either number.
   */
  version: number;
  /** Where these numbers came from. Prices are claims; claims need sources. */
  source: string;
  effectiveFrom: string;
  /** Restated in words on the page, so the price is never separated from what it buys. */
  spec: string[];
  axes: OptionAxis[];
  quantities: QuantityTier[];
  baseLeadTimeDays: number;
  /** What the price explicitly excludes. The flyers say "לא כולל מע״מ וגרפיקה". */
  excludes?: string[];
};
