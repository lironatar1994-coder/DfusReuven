import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* Prices the shop manages in /admin/prices.
   catalog.json carries the researched (recommended) prices. The prices the site actually charges live in
   DATA_DIR/prices.json: seeded from the catalog on first start and changed only from the admin, so a deploy
   never overwrites them. Every change is appended to DATA_DIR/price-history.jsonl. */

// The priced part of a product: {price} or {sizes: {s1: 59, ...}}, plus quantity tiers and minimum quantity.
export function pricesOf(product) {
  const entry = product.sizes?.length ? {sizes: Object.fromEntries(product.sizes.map(s => [s.id, s.price]))} : {price: product.price};
  return {...entry, tiers: (product.tiers || []).map(t => ({min: t.min, off: t.off})), minQty: product.minQty || 1};
}
const amount = (value, label) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 20000 || value * 2 !== Math.round(value * 2)) throw new StoreError(`${label}: הזינו מחיר בשקלים שלמים או בחצאי שקל`);
  return value;
};
export function validatePrices(product, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new StoreError(`${product.name}: נתוני המחיר אינם תקינים`);
  const entry = {};
  if (product.sizes?.length) {
    const sizes = raw.sizes && typeof raw.sizes === 'object' ? raw.sizes : {};
    if (Object.keys(sizes).length !== product.sizes.length || product.sizes.some(s => !Object.hasOwn(sizes, s.id))) throw new StoreError(`${product.name}: יש לתמחר כל ${product.sizeLabel || 'גודל'}`);
    entry.sizes = Object.fromEntries(product.sizes.map(s => [s.id, amount(sizes[s.id], `${product.name} ${s.label}`)]));
  } else entry.price = amount(raw.price, product.name);
  const minQty = raw.minQty ?? 1;
  if (!Number.isInteger(minQty) || minQty < 1 || minQty > 500) throw new StoreError(`${product.name}: כמות מינימום בין 1 ל־500`);
  const tiers = raw.tiers ?? [];
  if (!Array.isArray(tiers) || tiers.length > 8) throw new StoreError(`${product.name}: עד 8 מדרגות הנחה`);
  entry.tiers = tiers.map((t, i) => {
    if (!t || !Number.isInteger(t.min) || t.min <= minQty || t.min > 999) throw new StoreError(`${product.name}: כל מדרגת הנחה מתחילה מעל כמות המינימום (${minQty}) ועד 999`);
    if (typeof t.off !== 'number' || !(t.off > 0 && t.off < 90) || t.off * 2 !== Math.round(t.off * 2)) throw new StoreError(`${product.name}: הנחה בין 0.5% ל־89.5%`);
    const prior = tiers[i - 1];
    if (prior && (t.min <= prior.min || t.off <= prior.off)) throw new StoreError(`${product.name}: כל מדרגה צריכה כמות גדולה יותר והנחה גדולה יותר מהקודמת`);
    return {min: t.min, off: t.off};
  });
  entry.minQty = minQty;
  return entry;
}
export function applyPrices(product, entry) {
  const next = {...product};
  if (entry.sizes) {
    next.sizes = product.sizes.map(s => ({...s, price: entry.sizes[s.id]}));
    next.price = Math.min(...next.sizes.map(s => s.price));
  } else next.price = entry.price;
  if (entry.tiers.length) next.tiers = entry.tiers; else delete next.tiers;
  next.minQty = entry.minQty;
  return next;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};

export function createPriceBook(folder, baseCatalog) {
  const filename = path.join(folder, 'prices.json');
  const historyFile = path.join(folder, 'price-history.jsonl');
  const log = entries => fs.appendFileSync(historyFile, entries.map(e => JSON.stringify(e) + '\n').join(''), {mode: 0o600});
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : null;
  if (!book) {
    const at = new Date().toISOString();
    book = {revision: 1, updatedAt: at, products: Object.fromEntries(baseCatalog.map(p => [p.id, pricesOf(p)]))};
    writeJson(filename, book);
    log([{at, user: 'system', seed: true, count: baseCatalog.length}]);
  }
  // A saved entry that no longer fits the catalog (a size was added or renamed) falls back to the recommended price.
  let stale = [];
  const build = () => {
    stale = [];
    return baseCatalog.map(product => {
      const saved = book.products[product.id];
      if (!saved) return product;
      try { return applyPrices(product, validatePrices(product, saved)); } catch { stale.push(product.id); return product; }
    });
  };
  let catalog = build();
  return {
    get catalog() { return catalog; },
    get revision() { return book.revision; },
    get updatedAt() { return book.updatedAt; },
    get stale() { return stale; },
    // after the shop adds a product to the catalog it was built from
    refresh() { catalog = build(); },
    // changes: {productId: entry}. Validates everything before saving anything.
    update(changes, revision, user = 'admin') {
      if (revision !== book.revision) throw new StoreError('המחירים עודכנו בינתיים בחלון אחר. טענו את הדף מחדש', 409);
      if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) throw new StoreError('אין שינויים לשמירה');
      const at = new Date().toISOString();
      const entries = Object.entries(changes).map(([id, raw]) => {
        const index = catalog.findIndex(p => p.id === id);
        if (index < 0) throw new StoreError('אחד המוצרים אינו קיים בקטלוג');
        return {at, user, productId: id, before: pricesOf(catalog[index]), after: validatePrices(baseCatalog[index], raw)};
      }).filter(e => !same(e.before, e.after));
      if (!entries.length) return 0;
      book = {revision: book.revision + 1, updatedAt: at, products: {...book.products, ...Object.fromEntries(entries.map(e => [e.productId, e.after]))}};
      writeJson(filename, book);
      log(entries);
      catalog = build();
      return entries.length;
    },
    history(limit = 200) {
      if (!fs.existsSync(historyFile)) return [];
      const rows = [];
      for (const line of fs.readFileSync(historyFile, 'utf8').split('\n').slice(-limit - 1)) {
        try { if (line) rows.push(JSON.parse(line)); } catch { /* a torn last line does not hide the rest */ }
      }
      return rows.reverse();
    },
  };
}
