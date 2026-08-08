import { agorot, roundToShekel, withVat, type Agorot, type PriceBreakdown } from "../money.ts";
import { getPricedProduct } from "../../data/pricing/index.ts";
import type { PricedProduct, Selection } from "../../data/pricing/types.ts";

/**
 * The one place a price is computed.
 *
 * The client is allowed to render a price; it is never allowed to assert one.
 * Everything that ends in money re-runs this on the server from
 * (slug, version, tierId, selection) and compares. That rule starts here,
 * before any payment exists, so the checkout in Phase 2 inherits it already
 * true rather than having to retrofit trust.
 *
 * Order of operations is fixed and rounded at every step. Rounding once at the
 * end would make the result depend on evaluation order, and a quote has to
 * reproduce byte-identically from stored inputs years later.
 */

export type PriceRequest = {
  slug: string;
  tierId: string;
  selection: Selection;
  /** Defaults to now. Passed explicitly when reproducing a historical quote. */
  at?: string;
};

export type PriceResult = PriceBreakdown & {
  slug: string;
  version: number;
  tierId: string;
  units: number;
  selection: Selection;
  leadTimeDays: number;
  /** The resolved spec in Hebrew, for showing and for storing on the record. */
  labels: string[];
  at: string;
};

export type PriceError =
  | { kind: "unknown-product" }
  | { kind: "unknown-tier" }
  | { kind: "unknown-option"; axisId: string }
  | { kind: "version-mismatch"; current: number };

export type PriceOutcome =
  | { ok: true; price: PriceResult }
  | { ok: false; error: PriceError };

/** Fills in every axis default, so a partial selection is always resolvable. */
export function defaultSelection(product: PricedProduct): Selection {
  const selection: Selection = {};
  for (const axis of product.axes) {
    const fallback = axis.values.find((value) => value.isDefault) ?? axis.values[0];
    if (fallback) selection[axis.id] = fallback.id;
  }
  return selection;
}

export function priceFor(request: PriceRequest): PriceOutcome {
  const product = getPricedProduct(request.slug);
  if (!product) return { ok: false, error: { kind: "unknown-product" } };

  const tier = product.quantities.find((quantity) => quantity.id === request.tierId);
  if (!tier) return { ok: false, error: { kind: "unknown-tier" } };

  const selection = { ...defaultSelection(product), ...request.selection };
  const labels = [...product.spec];
  let leadTimeDays = product.baseLeadTimeDays;

  // 1. Tier base.
  let net: number = tier.baseNetAgorot;

  // 2. Flat and per-unit adders, before any multiplier.
  const chosen = [];
  for (const axis of product.axes) {
    const value = axis.values.find((candidate) => candidate.id === selection[axis.id]);
    if (!value) return { ok: false, error: { kind: "unknown-option", axisId: axis.id } };
    chosen.push(value);
    labels.push(value.label);
    leadTimeDays += value.leadTimeDaysDelta ?? 0;
    net += value.priceDeltaAgorot ?? 0;
    net += (value.perUnitDeltaAgorot ?? 0) * tier.units;
  }

  // 3. Multipliers, in axis declaration order, rounding after each one so the
  //    result cannot drift with evaluation order.
  for (const value of chosen) {
    if (value.priceMultiplierBp !== undefined) {
      net = Math.round((net * value.priceMultiplierBp) / 10000);
    }
  }

  // 4. Whole shekels, then VAT on the rounded net — so the ex-VAT number on a
  //    B2B invoice is clean and the gross is derived from it, not the reverse.
  const netAgorot: Agorot = roundToShekel(agorot(net));
  const at = request.at ?? new Date().toISOString();

  return {
    ok: true,
    price: {
      ...withVat(netAgorot, at),
      slug: product.slug,
      version: product.version,
      tierId: tier.id,
      units: tier.units,
      selection,
      leadTimeDays,
      labels,
      at,
    },
  };
}

/**
 * Server-side check of a price the client claims.
 *
 * Returns the authoritative price whatever happens — a mismatch is answered
 * with the real number, not just a rejection, so the page can show the
 * customer what changed instead of failing at them.
 */
export function verifyClientPrice(
  request: PriceRequest & { version: number; claimedNetAgorot: number },
): { agreed: boolean; outcome: PriceOutcome } {
  const outcome = priceFor(request);
  if (!outcome.ok) return { agreed: false, outcome };

  if (outcome.price.version !== request.version) {
    return {
      agreed: false,
      outcome: { ok: false, error: { kind: "version-mismatch", current: outcome.price.version } },
    };
  }

  return { agreed: outcome.price.netAgorot === request.claimedNetAgorot, outcome };
}
