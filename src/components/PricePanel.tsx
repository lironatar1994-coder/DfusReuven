"use client";

import { useMemo, useState } from "react";
import { priceFor, defaultSelection } from "@/lib/pricing/compute";
import { formatIls } from "@/lib/money";
import type { PricedProduct } from "@/data/pricing/types";

/**
 * The price of one standard package.
 *
 * Not a configurator, deliberately. The shop's price list is a set of point
 * prices — one exact specification at one exact quantity — so there is nothing
 * to configure yet, and a grid of dropdowns over a single option would be
 * theatre that implies choices the shop has not priced. When a real
 * quantity × paper grid arrives this grows a tier selector; until then it
 * shows exactly what is known.
 *
 * Prices are ex-VAT, matching the shop's own flyers and its mostly
 * institutional customers. The gross is shown next to it rather than hidden,
 * because a private customer is entitled to know the number they will actually
 * pay without doing arithmetic.
 */
export default function PricePanel({
  product,
  quoteHref,
}: {
  product: PricedProduct;
  quoteHref: string;
}) {
  const [selection, setSelection] = useState(() => defaultSelection(product));
  const tier = product.quantities[0];

  const outcome = useMemo(
    () => priceFor({ slug: product.slug, tierId: tier.id, selection }),
    [product.slug, tier.id, selection],
  );

  // A price that cannot be computed must not render as ₪0 or NaN. Showing
  // nothing sends the customer down the quote path, which is always correct.
  if (!outcome.ok) return null;
  const price = outcome.price;

  const spec = [tier.label, ...price.labels].join(" · ");

  return (
    <aside className="pricebox" aria-labelledby="pricebox-title">
      <h2 id="pricebox-title" className="pricebox__title">
        המחיר שלנו
      </h2>

      {product.axes.map((axis) => (
        <fieldset className="pricebox__axis" key={axis.id}>
          <legend>{axis.label}</legend>
          <div className="pricebox__options">
            {axis.values.map((value) => (
              <label key={value.id} className="pricebox__option">
                <input
                  type="radio"
                  name={axis.id}
                  value={value.id}
                  checked={selection[axis.id] === value.id}
                  onChange={() => setSelection((prev) => ({ ...prev, [axis.id]: value.id }))}
                />
                <span>{value.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {/* aria-live so a screen reader hears the price change when an option
          changes, rather than silently re-rendering underneath the reader. */}
      <div className="pricebox__amount" role="status" aria-live="polite" aria-atomic="true">
        <p className="pricebox__qty">{tier.label}</p>
        {/* The number itself is LTR inside an RTL paragraph, or the ₪ lands on
            the wrong side of the digits. */}
        <p className="pricebox__net">
          <span dir="ltr">{formatIls(price.netAgorot)}</span>
          <span className="pricebox__exvat"> + מע״מ</span>
        </p>
        <p className="pricebox__gross">
          <span dir="ltr">{formatIls(price.grossAgorot)}</span> כולל מע״מ
        </p>
      </div>

      <p className="pricebox__spec">{spec}</p>

      {product.excludes?.length ? (
        <p className="pricebox__excludes">המחיר אינו כולל {product.excludes.join(" ו")}.</p>
      ) : null}

      {/* Carries the configuration to the form as a query param rather than
          through shared state: it survives a reload, it is shareable, and the
          shop can paste a configured link into the WhatsApp thread it is
          already having with the customer. QuoteForm reads ?product & ?qty the
          same way, so this follows a path the codebase already walks. */}
      <a
        className="btn btn--primary pricebox__cta"
        href={`?cfg=${encodeURIComponent(
          JSON.stringify({
            slug: product.slug,
            version: product.version,
            tierId: tier.id,
            selection: price.selection,
            netAgorot: price.netAgorot,
          }),
        )}&qty=${encodeURIComponent(tier.label)}${quoteHref}`}
      >
        להזמנה במחיר הזה
      </a>

      {/* An invitation to treat, not a binding offer — and said plainly rather
          than buried in terms. The file check is where a print job actually
          goes wrong, so that is the condition worth naming. */}
      <p className="pricebox__terms">
        המחיר תקף למפרט שלמעלה ול-14 יום. אישור סופי לאחר בדיקת הקובץ.
      </p>
    </aside>
  );
}
