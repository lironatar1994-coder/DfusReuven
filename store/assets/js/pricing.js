/* Unit pricing shared by the browser (store.js) and the server (lib/store.mjs), so a line always costs the same on both.
   product.sizes  -> each size has its own price (glass, blocks, bags...)
   product.tiers  -> quantity discounts: [{min: 10, off: 10}] = 10% off the unit price from 10 units */
(() => {
  // Whole shekels from ₪20 up, half shekels below (pins, patches).
  const round = value => value >= 20 ? Math.round(value) : Math.round(value * 2) / 2;
  const basePrice = (product, options = {}) => {
    const sizes = product.sizes || [];
    if (!sizes.length) return product.price;
    const size = sizes.find(s => s.id === (options.size || sizes[0].id));
    return size ? size.price : null;
  };
  const tierFor = (product, quantity) => (product.tiers || []).filter(t => quantity >= t.min).sort((a, b) => b.min - a.min)[0] || null;
  const unitPrice = (product, options, quantity = 1) => {
    const base = basePrice(product, options);
    if (base === null) return null;
    const tier = tierFor(product, quantity);
    return tier ? round(base * (100 - tier.off) / 100) : base;
  };
  // Every price step the customer can reach: [{min, max, price, off}]
  const ladder = (product, options) => {
    const base = basePrice(product, options);
    const steps = [{ min: product.minQty || 1, off: 0 }, ...(product.tiers || []).filter(t => t.min > (product.minQty || 1))].sort((a, b) => a.min - b.min);
    return steps.map((t, i) => ({ min: t.min, max: steps[i + 1] ? steps[i + 1].min - 1 : null, off: t.off, price: t.off ? round(base * (100 - t.off) / 100) : base }));
  };
  globalThis.DR_PRICING = { round, basePrice, tierFor, unitPrice, ladder };
})();
