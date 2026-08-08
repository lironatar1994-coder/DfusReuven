import { strict as assert } from "node:assert";
import { test } from "node:test";
import { priceFor, verifyClientPrice, defaultSelection } from "./compute.ts";
import { getPricedProduct, pricedProducts } from "../../data/pricing/index.ts";

const AT = "2026-08-07T12:00:00.000Z";

/**
 * Golden cases, straight off the shop's flyer. If one of these fails, either a
 * price changed without a version bump or the arithmetic drifted. Both are the
 * kind of bug that is invisible until an invoice disagrees with a quote.
 */
test("the flyer prices come out exactly", () => {
  const cases: [string, string, number, number][] = [
    // slug, tierId, net shekels, gross agorot at 18%
    ["business-cards", "q-1000", 240, 28320],
    ["flyers", "q-5000", 450, 53100],
    ["receipt-books", "q-10", 190, 22420],
  ];

  for (const [slug, tierId, net, gross] of cases) {
    const outcome = priceFor({ slug, tierId, selection: {}, at: AT });
    assert.ok(outcome.ok, `${slug} should price`);
    assert.equal(outcome.price.netAgorot, net * 100, `${slug} net`);
    assert.equal(outcome.price.grossAgorot, gross, `${slug} gross`);
    assert.equal(outcome.price.vatBp, 1800);
  }
});

test("matte and gloss cost the same, because the flyer prices them as one line", () => {
  const matte = priceFor({ slug: "business-cards", tierId: "q-1000", selection: { finish: "matte" }, at: AT });
  const gloss = priceFor({ slug: "business-cards", tierId: "q-1000", selection: { finish: "gloss" }, at: AT });
  assert.ok(matte.ok && gloss.ok);
  assert.equal(matte.price.netAgorot, gloss.price.netAgorot);
  // ...but the chosen label must still reach the record, or the shop prints the wrong one.
  assert.ok(matte.price.labels.includes("למינציה מטית"));
  assert.ok(gloss.price.labels.includes("למינציה מבריקה"));
});

test("an empty selection resolves to the defaults", () => {
  const product = getPricedProduct("business-cards");
  assert.ok(product);
  assert.deepEqual(defaultSelection(product), { finish: "matte" });

  const outcome = priceFor({ slug: "business-cards", tierId: "q-1000", selection: {}, at: AT });
  assert.ok(outcome.ok);
  assert.equal(outcome.price.selection.finish, "matte");
});

test("unknown product, tier and option are rejected rather than guessed", () => {
  const noProduct = priceFor({ slug: "stickers", tierId: "q-1000", selection: {}, at: AT });
  assert.equal(noProduct.ok, false);
  assert.equal(noProduct.ok === false && noProduct.error.kind, "unknown-product");

  const noTier = priceFor({ slug: "flyers", tierId: "q-999999", selection: {}, at: AT });
  assert.equal(noTier.ok, false);
  assert.equal(noTier.ok === false && noTier.error.kind, "unknown-tier");

  const noOption = priceFor({
    slug: "business-cards", tierId: "q-1000", selection: { finish: "gold-leaf" }, at: AT,
  });
  assert.equal(noOption.ok, false);
  assert.equal(noOption.ok === false && noOption.error.kind, "unknown-option");
});

test("מדבקות is deliberately unpriced", () => {
  // Guards the decision, not just the data: the market spread is 3.5x and no
  // number here would be honest. If someone adds one, this fails loudly.
  assert.equal(pricedProducts.has("stickers"), false);
});

test("a tampered client price is rejected and answered with the real one", () => {
  const honest = verifyClientPrice({
    slug: "business-cards", tierId: "q-1000", selection: {}, at: AT,
    version: 1, claimedNetAgorot: 24000,
  });
  assert.equal(honest.agreed, true);

  const tampered = verifyClientPrice({
    slug: "business-cards", tierId: "q-1000", selection: {}, at: AT,
    version: 1, claimedNetAgorot: 100,
  });
  assert.equal(tampered.agreed, false);
  assert.ok(tampered.outcome.ok);
  assert.equal(tampered.outcome.price.netAgorot, 24000);
});

test("a stale pricing version is rejected", () => {
  const stale = verifyClientPrice({
    slug: "business-cards", tierId: "q-1000", selection: {}, at: AT,
    version: 0, claimedNetAgorot: 24000,
  });
  assert.equal(stale.agreed, false);
  assert.equal(stale.outcome.ok === false && stale.outcome.error.kind, "version-mismatch");
});

test("a historical quote reproduces under the rate of its own date", () => {
  const then = priceFor({ slug: "business-cards", tierId: "q-1000", selection: {}, at: "2024-06-01T00:00:00.000Z" });
  assert.ok(then.ok);
  assert.equal(then.price.vatBp, 1700);
  assert.equal(then.price.netAgorot, 24000);
  assert.equal(then.price.grossAgorot, 28080); // 240 * 1.17
});

test("every priced slug is a real catalogue product", async () => {
  // The cross-module guard. A price file naming a slug that does not exist
  // would render nowhere and fail silently — the price would simply never
  // appear, and nobody would know why. Imported dynamically because catalog.ts
  // is a large module and only this assertion needs it.
  const { products } = await import("../../data/catalog.ts");
  const known = new Set(products.map((product) => product.slug));
  for (const slug of pricedProducts.keys()) {
    assert.ok(known.has(slug), `priced slug "${slug}" is not in catalog.products`);
  }
});

test("every priced product is internally coherent", () => {
  for (const [slug, product] of pricedProducts) {
    assert.equal(product.slug, slug, "keyed by its own slug");
    assert.ok(product.quantities.length > 0, `${slug} has at least one tier`);
    assert.ok(product.source.length > 0, `${slug} records where its price came from`);

    const tierIds = new Set(product.quantities.map((t) => t.id));
    assert.equal(tierIds.size, product.quantities.length, `${slug} tier ids unique`);

    for (const tier of product.quantities) {
      assert.ok(Number.isInteger(tier.units) && tier.units > 0, `${slug} ${tier.id} real unit count`);
      assert.ok(tier.baseNetAgorot > 0, `${slug} ${tier.id} costs something`);
    }

    for (const axis of product.axes) {
      const valueIds = new Set(axis.values.map((v) => v.id));
      assert.equal(valueIds.size, axis.values.length, `${slug}/${axis.id} value ids unique`);
      assert.ok(axis.values.length > 0, `${slug}/${axis.id} has values`);
      assert.ok(
        axis.values.filter((v) => v.isDefault).length <= 1,
        `${slug}/${axis.id} has at most one default`,
      );
    }
  }
});
