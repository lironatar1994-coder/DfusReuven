/**
 * Money.
 *
 * Every amount in this codebase is an integer number of agorot. Not shekels,
 * not a float, not a string. 0.1 + 0.2 !== 0.3 in binary floating point, and a
 * price that is a tenth of an agora out is a price that reconciles against an
 * invoice wrong, forever, in a way nobody can reproduce.
 *
 * VAT is basis points for the same reason: 18% is 1800, never 0.18.
 */

/** Integer agorot. Branded so a bare number cannot be passed by accident. */
export type Agorot = number & { readonly __agorot: unique symbol };

export function agorot(value: number): Agorot {
  if (!Number.isInteger(value)) throw new Error(`agorot must be an integer, got ${value}`);
  if (!Number.isSafeInteger(value)) throw new Error(`agorot out of safe range: ${value}`);
  return value as Agorot;
}

/** Convenience for writing price data: shekels(240) === 24000 agorot. */
export function shekels(value: number): Agorot {
  return agorot(Math.round(value * 100));
}

/**
 * VAT by date, not by constant.
 *
 * An order priced under one rate and invoiced after a change has to reproduce
 * exactly, years later, from the stored selection. A hardcoded 18% silently
 * rewrites history the day the rate moves — and it has moved twice in a decade.
 * The resolved rate is stamped onto every quote and every order and is never
 * re-derived downstream.
 */
const VAT_SCHEDULE = [
  { from: "2015-10-01", bp: 1700 },
  { from: "2025-01-01", bp: 1800 },
] as const;

export function vatBpAt(iso: string): number {
  const date = iso.slice(0, 10);
  // Annotated, not inferred. `as const` makes VAT_SCHEDULE[0].bp the literal
  // type 1700, so an inferred `rate` cannot hold 1800 and every future rate
  // change would be a type error in a file nobody expects to touch.
  let rate: number = VAT_SCHEDULE[0].bp;
  for (const entry of VAT_SCHEDULE) if (date >= entry.from) rate = entry.bp;
  return rate;
}

export type PriceBreakdown = {
  /** Ex-VAT. This is the number the shop quotes and the flyers advertise. */
  netAgorot: Agorot;
  vatBp: number;
  vatAgorot: Agorot;
  grossAgorot: Agorot;
};

export function withVat(net: Agorot, iso: string): PriceBreakdown {
  const vatBp = vatBpAt(iso);
  const vatAgorot = agorot(Math.round((net * vatBp) / 10000));
  return { netAgorot: net, vatBp, vatAgorot, grossAgorot: agorot(net + vatAgorot) };
}

/** Prices are quoted in whole shekels, so round the net before VAT touches it. */
export function roundToShekel(value: Agorot): Agorot {
  return agorot(Math.round(value / 100) * 100);
}

const ILS = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Trailing ".00" is noise on a price list of whole shekels, but the agorot are
 * load-bearing on a VAT line and must never be hidden.
 */
export function formatIls(value: Agorot): string {
  const shekelValue = value / 100;
  return Number.isInteger(shekelValue)
    ? ILS.format(shekelValue).replace(/\.00$/, "")
    : ILS.format(shekelValue);
}
