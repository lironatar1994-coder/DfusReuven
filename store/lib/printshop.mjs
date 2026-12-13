import fs from 'node:fs';
import path from 'node:path';
import {StoreError, field, verifiedFile, money} from './store.mjs';
import '../assets/js/hebdate.js';

/* Design-and-print products (business cards, flyers…), from 16/10/2026.
   print-products.json holds each product's options (size, paper, sides, finish), the packs it is sold in and the
   recommended price of every pack (market survey of 16/10/2026). The prices the site charges live in
   DATA_DIR/print-prices.json: seeded from the recommended ones and changed only from the admin, so a deploy never
   overwrites them; every change is appended to price-history.jsonl next to the gift prices.
   A print line in the cart carries how it was designed: a ready template filled in on the site (the rendered print
   files come with it), the customer's own files, or a brief for Michal (graphic work at 100 ₪ an hour).
   Phase 2 (invitations, thank-you cards) adds fields that are a date (written on the invitation as the Hebrew date),
   a time or a tick box, texts filled in ahead (`value`, or `values` per choice of a group), an envelope group, and
   products printed on both sides with no sides choice (`sides`).
   Phase 3 (bentchers, menus, seating cards, invoice pads) adds a number field (a pad's first number), a list with a
   line per card (`perUnit`, the guests), names for the two printed sides (`sideLabels`: cover and dedication, original
   and copy) and coloured copies drawn behind the page (`stack` on a choice).
   Sets (`suites`): the simcha set and the business set. Two or more products of one set in an order take that set's
   discount on each of their lines (10% by default; the shop changes it in the admin, saved as `_suite` for the simcha
   set and `_suites` for the others in print-prices.json). A product belongs to one set at most.
   Envelope addressing (`addressing`): the guests' names and addresses printed on the envelopes, a line per envelope, priced
   per envelope on top of the pack (saved as `_addressing` when the shop changes it). Needs an envelope.
   Round 2 of the invitations (22/10/2026): a group may sit with the design (`place: 'design'`: the wording, the simcha),
   a field may show only with some of a group's choices (`showIf`: the groom and bride apart in a haredi wording, the
   couple's names together in the others) and a field may be a pick from a short list (`type: 'pick'`: the titles).
   Extras (`extras`), priced by the shop in the admin (saved as `_extras`): gold foil on the names, per invitation, with a
   third file (the foil's mask); and one printed sample before the big order, a line of its own at a fixed price. */

export const PRINT_METHODS = ['template', 'upload', 'custom'];
export const PRINT_STYLES = ['נקי ומודרני', 'אלגנטי', 'צבעוני', 'קלאסי'];
export const DESIGN_HOUR = 100;
const HEX = /^#[0-9a-f]{6}$/i;
const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};
const amount = (value, label) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 50000 || value * 2 !== Math.round(value * 2)) throw new StoreError(`${label}: הזינו מחיר בשקלים שלמים או בחצאי שקל`);
  return value;
};
// "2|lam": the price row a set of choices falls in (choices that cost the same share a row through `price`)
export const rowKey = (product, options) => product.priceBy.map(groupId => {
  const choice = product.groups.find(g => g.id === groupId).choices.find(c => c.id === options[groupId]);
  return choice ? choice.price || choice.id : '';
}).join('|');
const rowLabel = (product, key) => key.split('|').map((part, i) => {
  const group = product.groups.find(g => g.id === product.priceBy[i]);
  return group.priceLabels?.[part] || group.choices.filter(c => (c.price || c.id) === part).map(c => c.text || c.label).join(' / ');
}).join(' · ');
// a print price row and pack as a supplier price row's size: "2.lam@500" (a key may not hold "|")
export const packId = (key, quantity) => `${key.replaceAll('|', '.')}@${quantity}`;
// how many sides are printed: the sides choice, else the product's own (invitations are always two-sided)
export const sidesOf = (product, options) => Number(options.sides || product.sides || 1);
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
// a filled-in field as it reads in the order, the job and the emails: a date with its Hebrew date, a tick as "כן"
export function fieldText(f, value) {
  if (!value) return '';
  if (f?.type === 'check') return value === '1' ? 'כן' : '';
  if (f?.type === 'date') { const H = globalThis.DR_HEBDATE; return H.valid(value) ? `${H.weekday(value)}, ${H.hebrew(value)} · ${H.gregorian(value)}` : value; }
  return String(value);
}

// a field that shows only with some of a group's choices is left out (not required, not kept) with the others
export const fieldShown = (f, options) => !f.showIf || (f.showIf.in ? f.showIf.in.includes(options[f.showIf.group]) : !f.showIf.not.includes(options[f.showIf.group]));

export function createPrintShop(folder, {source = new URL('../print-products.json', import.meta.url)} = {}) {
  const file = JSON.parse(fs.readFileSync(source, 'utf8')), products = file.products, SUITES = file.suites || (file.suite ? [{id: 'simcha', ...file.suite}] : []), FONTS = file.fonts || [], ADDR = file.addressing || null, EXTRAS = file.extras || {};
  const addressing = () => ADDR && {label: ADDR.label, ids: ADDR.products, price: saved._addressing?.price ?? ADDR.price, recommended: ADDR.price};
  const addressable = p => !!ADDR?.products.includes(p.id);
  // the faces a product offers for its names and titles (none = the template's own)
  const fontsOf = p => p.fonts ? FONTS : [];
  const filename = path.join(folder, 'print-prices.json');
  const historyFile = path.join(folder, 'price-history.jsonl');
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(filename, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  // the shop's prices over the recommended ones, so a combination added later still has a price
  const pricesOf = p => ({...p.prices, ...(saved[p.id] || {})});
  const byId = id => products.find(p => p.id === id) || null;
  const fromPrice = p => Math.min(...Object.values(pricesOf(p)).map(row => row[String(p.quantities[0])]));
  const pctOf = s => (s.id === 'simcha' ? saved._suite?.pct : saved._suites?.[s.id]?.pct) ?? s.pct;
  const suites = () => SUITES.map(s => ({id: s.id, label: s.label, blurb: s.blurb || '', ids: s.products, min: s.min, pct: pctOf(s), recommended: s.pct}));
  // the simcha set (or another by id); suiteOf: the set a product belongs to
  const suite = (id = 'simcha') => suites().find(s => s.id === id) || null;
  const suiteOf = productId => suites().find(s => s.ids.includes(productId)) || null;
  // the extras and their prices (the shop's over the recommended ones)
  const extras = () => Object.entries(EXTRAS).map(([id, x]) => ({id, label: x.label, short: x.short, per: x.per, ids: x.products, price: saved._extras?.[id]?.price ?? x.price, recommended: x.price}));
  const extraOf = (id, p) => { const x = extras().find(e => e.id === id); return x && x.ids.includes(p.id) ? x : null; };
  function updateExtra(id, raw, user = 'admin') {
    const x = extras().find(e => e.id === id), price = raw?.price;
    if (!x) throw new StoreError('התוספת לא נמצאה', 404);
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > 500 || Math.round(price * 100) !== price * 100) throw new StoreError(`${x.label}: מחיר בין 0 ל־500 ₪`);
    if (x.price === price) return extras();
    saved = {...saved, _extras: {...(saved._extras || {}), [id]: {price}}};
    writeJson(filename, saved);
    fs.appendFileSync(historyFile, JSON.stringify({at: new Date().toISOString(), user, productId: id, kind: 'print-extra', before: x.price, after: price}) + '\n', {mode: 0o600});
    return extras();
  }
  // the set discount on a priced cart: each line of a set product, once the order holds enough different ones (whole shekels)
  function applySuite(items) {
    let off = 0;
    for (const s of suites()) {
      const lines = items.filter(l => l.kind === 'print' && s.ids.includes(l.productId) && l.total > 0 && !l.print?.sample);
      if (!s.pct || new Set(lines.map(l => l.productId)).size < s.min) continue;
      for (const l of lines) { const total = Math.round(l.total * (100 - s.pct) / 100); off += l.total - total; Object.assign(l, {suiteDiscount: s.pct, total, price: money(total / l.quantity)}); }
    }
    return money(off);
  }
  function updateAddressing(raw, user = 'admin') {
    const price = raw?.price;
    if (!ADDR) throw new StoreError('אין הדפסת כתובות', 404);
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > 20 || Math.round(price * 100) !== price * 100) throw new StoreError('מחיר למעטפה: בין 0 ל־20 ₪');
    const before = addressing().price;
    if (before === price) return addressing();
    saved = {...saved, _addressing: {price}};
    writeJson(filename, saved);
    fs.appendFileSync(historyFile, JSON.stringify({at: new Date().toISOString(), user, productId: 'addressing', kind: 'print-addressing', before, after: price}) + '\n', {mode: 0o600});
    return addressing();
  }
  function updateSuite(raw, user = 'admin') {
    const pct = raw?.pct, id = raw?.id || 'simcha', s = suite(id);
    if (!s) throw new StoreError('אין סט מוגדר', 404);
    if (!Number.isInteger(pct) || pct < 0 || pct > 40) throw new StoreError('הנחת הסט: מספר שלם בין 0 ל־40 אחוז');
    const before = s.pct;
    if (before === pct) return s;
    saved = id === 'simcha' ? {...saved, _suite: {pct}} : {...saved, _suites: {...(saved._suites || {}), [id]: {pct}}};
    writeJson(filename, saved);
    fs.appendFileSync(historyFile, JSON.stringify({at: new Date().toISOString(), user, productId: id === 'simcha' ? 'suite' : `suite-${id}`, kind: 'print-suite', before, after: pct, label: s.label}) + '\n', {mode: 0o600});
    return suite(id);
  }

  // what the store front needs: a catalog-like entry (listings, search, cart) plus the whole print setup
  function catalog() {
    return products.map(p => ({
      id: p.id, sku: p.sku, name: p.name, category: 'print', subtype: p.subtype, description: p.description, specs: p.specs, image: p.image,
      price: p.designOnly ? DESIGN_HOUR : fromPrice(p), priceUnit: p.designOnly ? 'לשעה' : '', colors: [], optionLabel: '', audience: p.audience, minQty: p.quantities[0], maxFiles: 4, tiers: [], kind: 'print',
      // a second photo shows when a card is hovered, and every photo on the print page's "בתמונה"
      scenes: (p.photos || []).map(src => ({src, small: src.replace(/[.]webp$/, '-480.webp')})), photos: [p.image, ...(p.photos || [])],
      print: {unit: p.unit, one: p.one || null, groups: p.groups, priceBy: p.priceBy, quantities: p.quantities, prices: pricesOf(p), defaults: p.defaults, bleed: p.bleed,
        fields: p.fields, sections: p.sections || null, templates: p.templates, palette: p.palette, templateSizes: p.templateSizes || null, designHour: DESIGN_HOUR,
        designOnly: !!p.designOnly, renderer: p.renderer || p.id, sides: p.sides || null, sideLabels: p.sideLabels || ['חזית', 'גב'], imageLabel: p.noImage ? null : p.imageLabel || 'לוגו', paperTone: p.paperTone || null,
        suite: suiteOf(p.id) ? (({recommended, ...s}) => s)(suiteOf(p.id)) : null, fonts: p.fonts ? FONTS : null,
        addressing: addressable(p) ? {label: ADDR.label, price: addressing().price} : null,
        extras: Object.fromEntries(['foil', 'foilFrame', 'sample'].map(id => [id, extraOf(id, p)]).filter(([, x]) => x).map(([id, x]) => [id, {label: x.label, short: x.short, price: x.price}]))},
    }));
  }

  // One cart line of a print product, checked like the server checks every gift line: options, pack, how it was designed, files.
  function line(raw, uploads, requireDesign = true) {
    const product = byId(raw?.productId);
    if (!product) return null;
    const quantity = raw.quantity, sample = raw.sample === true ? extraOf('sample', product) : null;
    if (raw.sample === true && !sample) throw new StoreError(`${product.name}: אין דוגמה מודפסת למוצר הזה`);
    // a printed sample is one piece, at its own price
    if (sample ? quantity !== 1 : !product.quantities.includes(quantity)) throw new StoreError(sample ? `${product.name}: דוגמה היא יחידה אחת` : `${product.name}: בחרו אחת מהכמויות (${product.quantities.join(', ')})`);
    const given = raw.options || {}, options = {};
    for (const group of product.groups) {
      const id = given[group.id] ?? product.defaults[group.id];
      const choice = group.choices.find(c => c.id === id);
      if (!choice) throw new StoreError(`${product.name}: ה${group.label} שנבחר אינו זמין`);
      options[group.id] = choice.id; options[`${group.id}Label`] = choice.text || choice.label;
    }
    const row = pricesOf(product)[rowKey(product, options)];
    // a design-only line (the logo) has no print price: the graphic work is charged by the approved hours
    if (!product.designOnly && (!row || !row[String(sample ? product.quantities[0] : quantity)])) throw new StoreError(`${product.name}: השילוב שנבחר אינו זמין`);
    let total = product.designOnly ? 0 : sample ? sample.price : row[String(quantity)];
    const spec = raw.print || {};
    if (product.designOnly && spec.method !== 'custom') throw new StoreError(`${product.name}: כתבו מה צריך בעיצוב`);
    if (!PRINT_METHODS.includes(spec.method)) throw new StoreError(`${product.name}: בחרו איך מעצבים`);
    const files = Array.isArray(raw.files) ? raw.files : [];
    if (files.length > 4) throw new StoreError(`${product.name}: עד 4 קבצים`);
    const verifiedFiles = files.map(f => verifiedFile(f, uploads));
    const print = {method: spec.method};
    if (spec.method === 'template') {
      if (!product.templates.some(t => t.id === spec.template)) throw new StoreError(`${product.name}: העיצוב שנבחר אינו קיים`);
      if (product.templateSizes && !product.templateSizes.includes(options.size)) throw new StoreError(`${product.name}: לגודל הזה אין עיצוב מוכן. אפשר להעלות קובץ או לבקש עיצוב אישי`);
      if (!HEX.test(spec.color || '') || !product.palette.includes(spec.color.toUpperCase())) throw new StoreError(`${product.name}: הצבע שנבחר אינו זמין`);
      const values = spec.fields && typeof spec.fields === 'object' ? spec.fields : {};
      const fields = {};
      for (const f of product.fields) {
        if (!fieldShown(f, options)) continue;
        const raw = typeof values[f.id] === 'string' ? values[f.id].trim() : '';
        if (f.type === 'check') { if (raw === '1') fields[f.id] = '1'; continue; }
        if (f.type === 'pick') { if (raw && f.options.includes(raw)) fields[f.id] = raw; continue; }
        if (f.type === 'date' || f.type === 'time' || f.type === 'number') {
          if (!raw) { if (f.required) throw new StoreError(`${product.name}: מלאו ${f.label}`); continue; }
          if (f.type === 'date' ? !globalThis.DR_HEBDATE.valid(raw) : f.type === 'time' ? !TIME.test(raw) : !/^\d{1,8}$/.test(raw)) throw new StoreError(`${product.name}: ${f.label} אינו תקין`);
          fields[f.id] = raw; continue;
        }
        const value = field(raw, f.label, f.max, !!f.required);
        // a list with a line for each card (the guests of seating cards) fits in the pack
        const count = f.perUnit ? value.split('\n').filter(l => l.trim()).length : 0;
        if (count > quantity) throw new StoreError(`${product.name}: ${count} שורות ב${f.label}, יותר מ־${quantity} ${product.unit}. בחרו חבילה גדולה יותר`);
        if (value) fields[f.id] = value;
      }
      const logo = spec.logo ? verifiedFile(spec.logo, uploads) : null;
      if (spec.font && !fontsOf(product).some(x => x.id === spec.font)) throw new StoreError(`${product.name}: הגופן שנבחר אינו זמין`);
      // gold foil on the names (true), or on the names, the frame and the flourishes ('all'): a third file, the foil's
      // mask, comes with the print files
      const foil = spec.foil === true || spec.foil === 'all' ? extraOf('foil', product) : null, frame = spec.foil === 'all' ? extraOf('foilFrame', product) : null;
      if ((spec.foil === true || spec.foil === 'all') && !foil) throw new StoreError(`${product.name}: אין הטבעת זהב למוצר הזה`);
      if (spec.foil === 'all' && !frame) throw new StoreError(`${product.name}: אין זהב במסגרת למוצר הזה`);
      if (requireDesign && verifiedFiles.length !== sidesOf(product, options) + (foil ? 1 : 0)) throw new StoreError(`${product.name}: קובץ ההדפסה חסר. פתחו את העיצוב ושמרו אותו מחדש`);
      const each = foil ? money(foil.price + (frame ? frame.price : 0)) : 0;
      Object.assign(print, {template: spec.template, color: spec.color.toUpperCase(), fields, ...(spec.font ? {font: spec.font} : {}), ...(logo ? {logo} : {}), ...(foil ? {foil: true, foilPrice: each, ...(frame ? {foilFrame: true} : {})} : {})});
      if (foil) total = money(total + each * quantity);
    } else if (spec.method === 'upload') {
      if (requireDesign && !verifiedFiles.length) throw new StoreError(`${product.name}: העלו קובץ להדפסה`);
    } else {
      if (!PRINT_STYLES.includes(spec.style)) throw new StoreError(`${product.name}: בחרו סגנון`);
      Object.assign(print, {style: spec.style, brief: field(spec.brief || '', 'מה צריך בעיצוב', 2000, requireDesign), hourly: DESIGN_HOUR});
    }
    // the guests' names and addresses on the envelopes: a line each, on top of the pack
    const list = typeof spec.addresses === 'string' ? spec.addresses.split('\n').map(l => l.trim()).filter(Boolean) : [];
    if (sample) Object.assign(print, {sample: true});
    if (list.length && sample) throw new StoreError(`${product.name}: בדוגמה אין הדפסת כתובות`);
    if (list.length) {
      if (!addressable(product)) throw new StoreError(`${product.name}: אין הדפסת כתובות למוצר הזה`);
      if (!options.envelope || options.envelope === 'none') throw new StoreError(`${product.name}: כדי להדפיס כתובות צריך לבחור מעטפה`);
      if (list.length > quantity) throw new StoreError(`${product.name}: ${list.length} כתובות, יותר מ־${quantity} ${product.unit}. בחרו חבילה גדולה יותר`);
      if (list.some(l => l.length > 160)) throw new StoreError(`${product.name}: כתובת ארוכה מדי (עד 160 תווים בשורה)`);
      const each = addressing().price, cost = money(list.length * each);
      Object.assign(print, {addresses: list.join('\n'), addressCount: list.length, addressPrice: each});
      total = money(total + cost);
    }
    return {productId: product.id, kind: 'print', sku: product.sku, name: product.name, image: product.image, quantity,
      ...(product.designOnly ? {designOnly: true} : {}), options: {...options, color: '', layout: 'contain'}, text: '', files: verifiedFiles, print, listPrice: money(total / quantity), quantityDiscount: 0, price: money(total / quantity), total};
  }

  // print products as the supplier price lists see them: a row for every combination and pack ("שני צדדים · עם למינציה ·
  // 500 כרטיסים"), priced per pack, with the site's pack price next to it
  function supplierCatalog() {
    return products.filter(p => !p.designOnly).map(p => ({id: p.id, sku: p.sku, name: p.name, category: 'print', subtype: p.subtype, image: p.image, sizeLabel: 'שילוב וחבילה',
      sizes: Object.keys(p.prices).flatMap(key => p.quantities.filter(q => pricesOf(p)[key]?.[String(q)]).map(q => ({id: packId(key, q), label: `${rowLabel(p, key)} · ${q === 1 && p.one ? p.one : `${q} ${p.unit}`}`, price: pricesOf(p)[key][String(q)]}))),
      price: fromPrice(p), tiers: [], minQty: 1, colors: [], optionLabel: '', pack: true, hidden: false}));
  }
  // the admin's price table: every row of every product, with the recommended price next to the one charged
  function admin() {
    return products.filter(p => !p.designOnly).map(p => ({id: p.id, name: p.name, unit: p.unit, quantities: p.quantities,
      rows: Object.keys(p.prices).map(key => ({key, label: rowLabel(p, key), prices: pricesOf(p)[key], recommended: p.prices[key]}))}));
  }
  function update(productId, raw, user = 'admin') {
    const product = byId(productId);
    if (!product) throw new StoreError('מוצר הדפוס לא נמצא', 404);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new StoreError(`${product.name}: נתוני המחיר אינם תקינים`);
    const next = {};
    for (const key of Object.keys(product.prices)) {
      const row = raw[key];
      if (!row || typeof row !== 'object') throw new StoreError(`${product.name}: חסר מחיר ל${rowLabel(product, key)}`);
      next[key] = Object.fromEntries(product.quantities.map(q => [String(q), amount(row[String(q)], `${product.name} ${rowLabel(product, key)}, ${q} ${product.unit}`)]));
    }
    const before = pricesOf(product);
    if (JSON.stringify(before) === JSON.stringify(next)) return admin().find(p => p.id === productId);
    saved = {...saved, [productId]: next};
    writeJson(filename, saved);
    fs.appendFileSync(historyFile, JSON.stringify({at: new Date().toISOString(), user, productId, kind: 'print', before, after: next}) + '\n', {mode: 0o600});
    return admin().find(p => p.id === productId);
  }
  return {products, byId, catalog, line, admin, update, pricesOf, suite, suites, applySuite, updateSuite, addressing, updateAddressing, extras, updateExtra, supplierCatalog};
}
