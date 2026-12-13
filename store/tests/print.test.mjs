import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createPrintShop, rowKey} from '../lib/printshop.mjs';
import {quote} from '../lib/store.mjs';
import {SETTINGS_DEFAULTS as SETTINGS} from '../lib/suppliers.mjs';

const uploads = {f1: {token: 't1', name: 'front.jpg', type: 'image/jpeg'}, f2: {token: 't2', name: 'back.jpg', type: 'image/jpeg'}, pdf: {token: 't3', name: 'design.pdf', type: 'application/pdf'}};
const front = {id: 'f1', token: 't1'}, back = {id: 'f2', token: 't2'}, pdf = {id: 'pdf', token: 't3'};
const card = (extra = {}) => ({productId: 'business-cards', quantity: 500, options: {sides: '2', finish: 'none'}, files: [front, back],
  print: {method: 'template', template: 'classic', color: '#0072A8', fields: {name: 'רחל כהן', phone: '050-1234567'}}, ...extra});

test('print products are priced per pack from their options, in every way of designing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-'));
  const shop = createPrintShop(dir);
  // the catalog entry the site lists, with the lowest pack price as "from"
  const [cards, flyers] = shop.catalog();
  assert.deepEqual([cards.kind, cards.category, cards.price, flyers.price], ['print', 'print', 70, 130]);
  // matte and gloss lamination share one price row
  const product = shop.byId('business-cards');
  assert.equal(rowKey(product, {sides: '2', finish: 'gloss'}), '2|lam');
  const line = shop.line(card(), uploads);
  assert.deepEqual([line.total, line.price, line.options.sizeLabel, line.options.paperLabel, line.print.method], [180, 0.36, '9×5 ס״מ', 'כרומו 350', 'template']);
  assert.equal(shop.line(card({options: {sides: '2', finish: 'gloss'}}), uploads).total, 230);
  // the pack must be one the product is sold in, and the template needs its print files (two sides = two files)
  assert.throws(() => shop.line(card({quantity: 300}), uploads), /בחרו אחת מהכמויות/);
  assert.throws(() => shop.line(card({files: [front]}), uploads), /קובץ ההדפסה חסר/);
  assert.throws(() => shop.line(card({print: {method: 'template', template: 'classic', color: '#123456', fields: {name: 'א'}}}), uploads), /הצבע/);
  assert.throws(() => shop.line(card({print: {method: 'template', template: 'classic', color: '#0072A8', fields: {}}}), uploads), /שם/);
  // the customer's own file, a PDF too
  assert.equal(shop.line({productId: 'flyers', quantity: 1000, options: {size: 'a5', sides: '2'}, files: [pdf], print: {method: 'upload'}}, uploads).total, 520);
  // a folded A4 is printed on both sides only, and has no ready template
  assert.throws(() => shop.line({productId: 'flyers', quantity: 1000, options: {size: 'tri', sides: '1'}, files: [pdf], print: {method: 'upload'}}, uploads), /השילוב/);
  assert.throws(() => shop.line({productId: 'flyers', quantity: 1000, options: {size: 'tri'}, files: [front, back], print: {method: 'template', template: 'sale', color: '#CC0077', fields: {headline: 'מבצע'}}}, uploads), /אין עיצוב מוכן/);
  // a brief for Michal: graphic work by the hour, on top of the print price
  const custom = shop.line({productId: 'business-cards', quantity: 250, options: {sides: '1'}, files: [], print: {method: 'custom', style: 'אלגנטי', brief: 'שם העסק ומספר טלפון'}}, uploads);
  assert.deepEqual([custom.total, custom.print.hourly], [100, 100]);
  // the cart total adds a print line like any other
  assert.equal(quote([], {items: [card()], delivery: 'pickup'}, uploads, true, shop).total, 180);
  // the admin changes a price: saved, kept across restarts, written to the history; every row and pack is required
  const rows = Object.fromEntries(shop.admin()[0].rows.map(r => [r.key, {...r.prices}]));
  rows['2|none']['500'] = 175;
  assert.equal(shop.update('business-cards', rows, 'test').rows.find(r => r.key === '2|none').prices['500'], 175);
  assert.equal(createPrintShop(dir).line(card(), uploads).total, 175);
  assert.ok(fs.readFileSync(path.join(dir, 'price-history.jsonl'), 'utf8').includes('"kind":"print"'));
  delete rows['1|lam'];
  assert.throws(() => shop.update('business-cards', rows), /חסר מחיר/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('invitations and thank-you cards: a date with its Hebrew date, envelopes, always two-sided', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-'));
  const shop = createPrintShop(dir);
  const invite = (extra = {}, fields = {}) => ({productId: 'wedding-invitations', quantity: 200, options: {envelope: 'white'}, files: [front, back],
    print: {method: 'template', template: 'classic', color: '#A8844F', fields: {bsd: '1', names: 'נועה ויוסף', date: '2027-03-16', reception: '19:00', ...fields}}, ...extra});
  // the from-price is the cheapest pack, the envelope chooses the price row, and an invitation has two printed sides with no choice
  const byId = Object.fromEntries(shop.catalog().map(p => [p.id, p]));
  assert.deepEqual(['wedding-invitations', 'simcha-invitations', 'cream-invitations', 'thank-you-cards'].map(id => byId[id].price), [180, 140, 300, 40]);
  const line = shop.line(invite(), uploads);
  assert.deepEqual([line.total, line.options.envelopeLabel, line.print.fields.date, line.print.fields.bsd], [340, 'מעטפה לבנה', '2027-03-16', '1']);
  assert.equal(shop.line(invite({options: {envelope: 'none'}}), uploads).total, 240);
  assert.throws(() => shop.line(invite({options: {paper: 'pearl', envelope: 'none'}}), uploads), /השילוב/);
  assert.throws(() => shop.line(invite({files: [front]}), uploads), /קובץ ההדפסה חסר/);
  // dates and times are checked; a tick box is "1" or left out
  assert.throws(() => shop.line(invite({}, {date: '2027-02-30'}), uploads), /תאריך אינו תקין/);
  assert.throws(() => shop.line(invite({}, {date: ''}), uploads), /מלאו תאריך/);
  assert.throws(() => shop.line(invite({}, {reception: '25:00'}), uploads), /קבלת פנים אינו תקין/);
  assert.equal(shop.line(invite({}, {bsd: 'yes'}), uploads).print.fields.bsd, undefined);
  // the admin sees the price rows by name
  assert.deepEqual(shop.admin().find(p => p.id === 'wedding-invitations').rows.map(r => r.label), ['כרומו מט 300 · בלי מעטפה', 'כרומו מט 300 · עם מעטפה', 'נייר פנינה · עם מעטפה']);
  // the cream invitation is one-sided; a small thank-you card comes without an envelope
  assert.equal(shop.line({productId: 'cream-invitations', quantity: 1000, options: {size: '10x15', wording: 'classic'}, files: [front], print: {method: 'template', template: 'frame', color: '#1F3A5F', fields: {names: 'יוסף ונועה', date: '2027-03-16'}}}, uploads).total, 450);
  const thanks = {productId: 'thank-you-cards', quantity: 50, options: {size: '9x5', sides: '1', envelope: 'none'}, files: [front], print: {method: 'template', template: 'script', color: '#CC0077', fields: {signature: 'משפחת כהן'}}};
  assert.equal(shop.line(thanks, uploads).total, 50);
  assert.throws(() => shop.line({...thanks, options: {size: '9x5', sides: '1', envelope: 'white'}}, uploads), /השילוב/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('the Hebrew date is written the way invitations write it', async () => {
  await import('../assets/js/hebdate.js');
  const H = globalThis.DR_HEBDATE;
  assert.deepEqual([15, 16, 30, 787].map(H.gematria), ['ט״ו', 'ט״ז', 'ל׳', 'תשפ״ז']);
  assert.equal(H.hebrew('2027-03-23'), 'י״ד באדר ב׳ תשפ״ז');
  assert.deepEqual([H.weekday('2027-03-16'), H.gregorian('2027-03-16'), H.valid('2026-02-30')], ['יום שלישי', '16.3.2027', false]);
  const {fieldText} = await import('../lib/printshop.mjs');
  assert.equal(fieldText({type: 'date'}, '2027-03-16'), 'יום שלישי, ז׳ באדר ב׳ תשפ״ז · 16.3.2027');
});

test('bentchers, menus, seating cards and invoice pads', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-'));
  const shop = createPrintShop(dir);
  const byId = Object.fromEntries(shop.catalog().map(p => [p.id, p]));
  assert.deepEqual(['bentchers', 'event-menus', 'seating-cards', 'invoice-pads'].map(id => byId[id].price), [280, 90, 120, 90]);
  assert.deepEqual([byId.bentchers.print.sideLabels, byId['invoice-pads'].print.imageLabel, byId.bentchers.print.imageLabel], [['כריכה', 'הקדשה'], 'לוגו', null]);
  // a bentcher: the cover and the dedication are its two print files; the nusach is part of the order; a special cut has no ready template
  const bentcher = {productId: 'bentchers', quantity: 100, options: {size: 'fold2', nusach: 'teiman'}, files: [front, back], print: {method: 'template', template: 'solid', color: '#1F3A5F', fields: {names: 'נועה ויוסף'}}};
  const b = shop.line(bentcher, uploads);
  assert.deepEqual([b.total, b.options.nusachLabel, b.options.sizeLabel], [420, 'נוסח תימן', 'מתקפל לשניים']);
  assert.throws(() => shop.line({...bentcher, options: {size: 'cut'}}, uploads), /אין עיצוב מוכן/);
  assert.equal(shop.line({...bentcher, options: {size: 'booklet'}, quantity: 300}, uploads).total, 1500);
  // seating cards: no more guests than cards
  const guests = n => Array.from({length: n}, (_, i) => `אורח ${i + 1}, שולחן ${i % 9 + 1}`).join('\n');
  const seats = {productId: 'seating-cards', quantity: 50, options: {}, files: [front], print: {method: 'template', template: 'classic', color: '#A8844F', fields: {guests: guests(50)}}};
  assert.equal(shop.line(seats, uploads).total, 120);
  assert.throws(() => shop.line({...seats, print: {...seats.print, fields: {guests: guests(51)}}}, uploads), /51 שורות/);
  // a pad: original and copy are two files; its first number is digits only; 25 sets cost less than 50
  const pad = (fields, options = {}) => ({productId: 'invoice-pads', quantity: 10, options, files: [front, back], print: {method: 'template', template: 'classic', color: '#1F2A37', fields: {business: 'סטודיו', start: '0501', ...fields}}});
  assert.equal(shop.line(pad({}), uploads).total, 180);
  assert.equal(shop.line(pad({}, {sets: '50', size: 'a4', copies: '1'}), uploads).total, 420);
  assert.throws(() => shop.line(pad({start: '05a'}), uploads), /המספר הראשון אינו תקין/);
  assert.throws(() => shop.line(pad({start: ''}), uploads), /מלאו המספר הראשון/);
  assert.throws(() => shop.line({...pad({}), files: [front]}, uploads), /קובץ ההדפסה חסר/);
  // a menu keeps its lines
  const menu = shop.line({productId: 'event-menus', quantity: 200, options: {size: 'a5'}, files: [front], print: {method: 'template', template: 'modern', color: '#9C1C5B', fields: {dishes: 'ראשונות:\nסלט'}}}, uploads);
  assert.deepEqual([menu.total, menu.print.fields.dishes], [170, 'ראשונות:\nסלט']);
  fs.rmSync(dir, {recursive: true, force: true});
});

// A simcha set: two or more of its products in one order, each of those lines takes the set discount (whole shekels)
test('the simcha set discount', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-suite-'));
  try {
    const shop = createPrintShop(dir);
    const bentcher = {productId: 'bentchers', quantity: 100, options: {size: 'fold2'}, files: [front, back], print: {method: 'template', template: 'solid', color: '#1F3A5F', fields: {names: 'נועה ויוסף'}}};
    const menu = {productId: 'event-menus', quantity: 200, options: {size: 'a5'}, files: [front], print: {method: 'template', template: 'modern', color: '#9C1C5B', fields: {dishes: 'ראשונות:\nסלט'}}};
    // one set product alone: no discount; with a business card next to it: still none
    assert.equal(quote([], {items: [bentcher, card()], delivery: 'pickup'}, uploads, true, shop).suiteDiscount, undefined);
    const two = quote([], {items: [bentcher, menu, card()], delivery: 'pickup'}, uploads, true, shop);
    assert.deepEqual(two.items.map(l => [l.productId, l.total, l.suiteDiscount]), [['bentchers', 378, 10], ['event-menus', 153, 10], ['business-cards', 180, undefined]]);
    assert.equal(two.suiteDiscount, 42 + 17);
    assert.equal(two.subtotal, 378 + 153 + 180);
    // two lines of the same product are not a set
    assert.equal(quote([], {items: [bentcher, {...bentcher, quantity: 200}], delivery: 'pickup'}, uploads, true, shop).suiteDiscount, undefined);
    // the shop changes it; 0 turns it off; the catalog carries it to the site
    assert.throws(() => shop.updateSuite({pct: 55}), /בין 0 ל־40/);
    assert.equal(shop.updateSuite({pct: 15}).pct, 15);
    assert.equal(shop.catalog().find(p => p.id === 'bentchers').print.suite.pct, 15);
    assert.equal(createPrintShop(dir).suite().pct, 15, 'kept in print-prices.json');
    shop.updateSuite({pct: 0});
    assert.equal(quote([], {items: [bentcher, menu], delivery: 'pickup'}, uploads, true, shop).suiteDiscount, undefined);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

// Envelope addressing: a line per envelope, priced per envelope on top of the pack, only with an envelope
test('envelope addressing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-addr-'));
  try {
    const shop = createPrintShop(dir);
    const invite = (extra = {}) => ({productId: 'wedding-invitations', quantity: 100, options: {size: '12x18', paper: 'matte', envelope: 'white'}, files: [pdf], print: {method: 'upload', ...extra}});
    const plain = shop.line(invite(), uploads).total;
    const line = shop.line(invite({addresses: 'משפחת כהן, הרצל 5, בני ברק\n\n  משפחת לוי, רבי עקיבא 10, בני ברק  \n'}), uploads);
    assert.deepEqual([line.total, line.print.addressCount, line.print.addresses.split('\n')[1]], [plain + 3, 2, 'משפחת לוי, רבי עקיבא 10, בני ברק']);
    assert.throws(() => shop.line({...invite({addresses: 'משפחת כהן'}), options: {size: '12x18', paper: 'matte', envelope: 'none'}}, uploads), /צריך לבחור מעטפה/);
    assert.throws(() => shop.line(invite({addresses: Array.from({length: 101}, (_, i) => `אורח ${i}`).join('\n')}), uploads), /יותר מ־100/);
    assert.throws(() => shop.line({productId: 'event-menus', quantity: 100, options: {size: 'a5'}, files: [pdf], print: {method: 'upload', addresses: 'א'}}, uploads), /אין הדפסת כתובות/);
    assert.equal(shop.catalog().find(p => p.id === 'wedding-invitations').print.addressing.price, 1.5);
    assert.equal(shop.catalog().find(p => p.id === 'flyers').print.addressing, null);
    // the shop sets the price per envelope
    assert.throws(() => shop.updateAddressing({price: 30}), /בין 0 ל־20/);
    assert.equal(shop.updateAddressing({price: 2}).price, 2);
    assert.equal(shop.line(invite({addresses: 'א\nב\nג'}), uploads).total, plain + 6);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

// Suppliers price print products per pack: a row for each combination and pack; the job's cost is the pack price
test('print products in supplier price lists and jobs', async () => {
  const {recommend} = await import('../lib/jobs.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-sup-'));
  try {
    const shop = createPrintShop(dir);
    const cards = shop.supplierCatalog().find(p => p.id === 'business-cards');
    assert.equal(shop.supplierCatalog().some(p => p.id === 'logo-design'), false, 'graphic work stays with the shop');
    const row = cards.sizes.find(s => s.id === '2.none@500');
    assert.deepEqual([row.label, row.price], ['שני צדדים · בלי למינציה · 500 כרטיסים', 180]);
    const line = shop.line(card(), uploads);
    const order = {id: 'o1', total: 180, delivery: 'pickup', customer: {}, items: [line]};
    const supplier = {id: 's1', name: 'ספק', status: 'active', vat: 'before', courier: 'own', courierCost: 0, courierDays: 1, productionDays: 2};
    const prices = [{supplierId: 's1', productId: 'business-cards', sizeId: '2.none@500', price: 90, tiers: [], active: true, productionDays: null}];
    const rec = recommend(order, {suppliers: [supplier], prices, settings: {...SETTINGS, pickMode: 'profit'}, today: '2026-10-18'});
    assert.equal(rec.candidates.length, 1);
    assert.deepEqual([rec.candidates[0].supplierTotal, rec.candidates[0].lines[0].unitPrice, rec.candidates[0].profit], [90, .18, Math.round((180 / 1.18 - 90) * 100) / 100]);
    // the cream invitations now come with an envelope, and so with addressing
    const cream = shop.line({productId: 'cream-invitations', quantity: 500, options: {size: '12x18', envelope: 'white'}, files: [pdf], print: {method: 'upload', addresses: 'משפחת כהן, הרצל 5'}}, uploads);
    assert.equal(cream.total, 475 + 1.5);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

// The ready PDFs the shop attached to a print line (every card, every envelope) go with the supplier's job
test('a job carries the attached PDFs', async () => {
  const {buildJob} = await import('../lib/jobs.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-job-'));
  try {
    const line = createPrintShop(dir).line(card(), uploads);
    line.print.extras = [{kind: 'cards', id: 'pdf', token: 't3', name: 'cards.pdf', type: 'application/pdf'}];
    const order = {id: 'o1', total: 180, delivery: 'pickup', customer: {}, items: [line]};
    const job = buildJob(order, {lines: [{line: 0, unitPrice: .18, total: 90}], carrier: 'ours', destination: 'shop', supplierTotal: 90, shippingCost: 0, arrival: '2026-10-20'}, {supplier: {id: 's1'}, business: {name: 'ד', address: 'א', phone: '1'}});
    assert.deepEqual(job.items[0].files.map(f => f.name), ['front', 'back', 'all-cards']);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

// Round 2: a wording fills the texts; a haredi one writes the groom and bride apart with their titles; gold foil and a
// printed sample are priced by the shop
test('invitation wordings, titles, gold foil and a printed sample', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-inv2-'));
  try {
    const shop = createPrintShop(dir), foilFile = {id: 'pdf', token: 't3'};
    const base = (options = {}, fields = {}, extra = {}) => ({productId: 'wedding-invitations', quantity: 200, options: {envelope: 'white', ...options}, files: [front, back],
      print: {method: 'template', template: 'royal', color: '#A8844F', fields: {date: '2027-03-16', ...fields}, ...(extra.print || {})}, ...extra.line});
    // the general wording: the couple's names together; the groom's fields are not kept
    const pair = shop.line(base({}, {names: 'נועה ויוסף', groom: 'יוסף'}), uploads);
    assert.deepEqual([pair.options.wordingLabel, pair.print.fields.names, pair.print.fields.groom], ['נוסח כללי', 'נועה ויוסף', undefined]);
    // the haredi wording: the groom and the bride, each required, and a title from the list only
    assert.throws(() => shop.line(base({wording: 'haredi'}, {names: 'נועה ויוסף'}), uploads), /שם החתן/);
    const formal = shop.line(base({wording: 'haredi'}, {groom: 'יוסף', groomTitle: 'נ״י', bride: 'נועה', brideTitle: 'מלכה', elders: 'הרב כהן · הרב לוי', names: 'x'}), uploads);
    assert.deepEqual([formal.print.fields.groom, formal.print.fields.groomTitle, formal.print.fields.brideTitle, formal.print.fields.names, formal.print.fields.elders], ['יוסף', 'נ״י', undefined, undefined, 'הרב כהן · הרב לוי']);
    // every new design and every new simcha is offered
    const byId = Object.fromEntries(shop.catalog().map(p => [p.id, p]));
    assert.ok(['royal', 'jerusalem', 'damask'].every(t => byId['wedding-invitations'].print.templates.some(x => x.id === t)));
    assert.ok(['zeved', 'sheva', 'pidyon', 'torah'].every(e => byId['simcha-invitations'].print.groups.find(g => g.id === 'event').choices.some(c => c.id === e)));
    assert.equal(byId['simcha-invitations'].print.fields.find(f => f.id === 'occasion').values.sheva, 'לסעודת שבע ברכות לכבוד ילדינו');
    // gold foil: a price per invitation and a third file (the foil's mask)
    assert.equal(byId['wedding-invitations'].print.extras.foil.price, 1.5);
    assert.equal(byId['flyers'].print.extras.foil, undefined);
    assert.throws(() => shop.line(base({}, {names: 'נועה ויוסף'}, {print: {foil: true}}), uploads), /קובץ ההדפסה חסר/);
    const foiled = shop.line(base({}, {names: 'נועה ויוסף'}, {print: {foil: true}, line: {files: [front, back, foilFile]}}), uploads);
    assert.deepEqual([foiled.total, foiled.print.foil, foiled.print.foilPrice], [340 + 300, true, 1.5]);
    const framed = shop.line(base({}, {names: 'נועה ויוסף'}, {print: {foil: 'all'}, line: {files: [front, back, foilFile]}}), uploads);
    assert.deepEqual([framed.total, framed.print.foilFrame, framed.print.foilPrice], [340 + 500, true, 2.5]);
    // a printed sample: one piece at the shop's price, no addressing, no set discount
    const sample = shop.line(base({}, {names: 'נועה ויוסף'}, {line: {quantity: 1, sample: true}}), uploads);
    assert.deepEqual([sample.total, sample.quantity, sample.print.sample], [25, 1, true]);
    assert.throws(() => shop.line(base({}, {names: 'נועה ויוסף'}, {line: {quantity: 2, sample: true}}), uploads), /יחידה אחת/);
    assert.throws(() => shop.line({...base({}, {names: 'נועה ויוסף'}, {line: {quantity: 1, sample: true}}), productId: 'flyers'}, uploads), /אין דוגמה/);
    // the shop changes an extra's price; it is kept and logged
    assert.equal(shop.updateExtra('foil', {price: 2}).find(x => x.id === 'foil').price, 2);
    assert.equal(createPrintShop(dir).extras().find(x => x.id === 'foil').price, 2);
    assert.throws(() => shop.updateExtra('foil', {price: -1}), /מחיר/);
    // table numbers: a line per table fits in the pack
    const nums = {productId: 'table-numbers', quantity: 10, options: {}, files: [front], print: {method: 'template', template: 'classic', color: '#A8844F', fields: {numbers: Array.from({length: 11}, (_, i) => i + 1).join('\n')}}};
    assert.throws(() => shop.line(nums, uploads), /11 שורות/);
    assert.equal(shop.line({...nums, quantity: 20}, uploads).total, 110);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

// Round 3: stickers, holiday cards, the two notices, business stationery, event signs, and the business set
test('stickers, holiday cards, notices, business stationery and the business set', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'print-r3-'));
  try {
    const shop = createPrintShop(dir), byId = Object.fromEntries(shop.catalog().map(p => [p.id, p]));
    const t = (productId, quantity, options, template, color, fields, files = [front]) => ({productId, quantity, options, files, print: {method: 'template', template, color, fields}});
    // a round sticker says its size; a holiday card is two-sided with an envelope, and can be addressed
    const sticker = shop.line(t('stickers', 96, {use: 'purim', size: 'c6'}, 'ring', '#CC0077', {names: 'משפחת לוי', title: 'פורים שמח!'}), uploads);
    assert.deepEqual([sticker.total, sticker.options.sizeLabel, sticker.options.useLabel], [80, 'עגולה 6 ס״מ', 'משלוח מנות']);
    const cardLine = shop.line(t('greeting-cards', 50, {holiday: 'hanukkah'}, 'motif', '#1F4E8C', {signature: 'משפחת לוי'}, [front, back]), uploads);
    assert.deepEqual([cardLine.total, cardLine.options.holidayLabel], [165, 'חנוכה']);
    assert.throws(() => shop.line(t('greeting-cards', 50, {holiday: 'hanukkah'}, 'motif', '#1F4E8C', {signature: 'משפחת לוי'}), uploads), /קובץ ההדפסה חסר/);
    assert.ok(byId['greeting-cards'].print.addressing && byId['greeting-cards'].print.extras.sample);
    // the death notice: black only, the date, the hour, the age and the funeral's day are checked
    const notice = shop.line(t('death-notice', 20, {gender: 'f', size: 'a3'}, 'classic', '#000000', {name: 'מרת שרה ישראלי ע״ה', died: '2026-10-21', time: '14:00', age: '91', when: 'היום', comfort: '1'}), uploads);
    assert.deepEqual([notice.total, notice.print.fields.age, notice.print.fields.when, notice.options.genderLabel], [120, '91', 'היום', 'נפטרה']);
    assert.throws(() => shop.line(t('death-notice', 20, {}, 'classic', '#1F2A37', {name: 'א'}), uploads), /הצבע/);
    assert.throws(() => shop.line(t('death-notice', 20, {}, 'classic', '#000000', {name: 'א', time: '25:00'}), uploads), /בשעה/);
    assert.equal(shop.line(t('death-notice', 20, {}, 'classic', '#000000', {name: 'א', when: 'מחרתיים'}), uploads).print.fields.when, undefined);
    assert.equal(shop.line(t('mazal-tov-notice', 5, {event: 'daughter'}, 'band', '#9C1C5B', {name: 'הרב משה כהן'}), uploads).total, 35);
    assert.equal(shop.line(t('event-signs', 1, {kind: 'kiddush', size: 'a3'}, 'royal-dark', '#A8844F', {heading: 'שבת חתן'}), uploads).total, 60);
    // the business set: two of its products take its own discount, apart from the simcha set
    const letter = t('letterhead', 250, {size: 'a4'}, 'classic', '#0072A8', {name: 'רחל כהן'});
    const magnet = t('magnets', 100, {size: '9x5'}, 'classic', '#0072A8', {name: 'רחל כהן'});
    assert.equal(byId['letterhead'].print.suite.id, 'biz');
    assert.equal(byId['stickers'].print.suite.id, 'simcha');
    const set = quote([], {items: [letter, magnet, card(), sticker && t('stickers', 96, {size: 'c6'}, 'ring', '#CC0077', {names: 'משפחת לוי'})], delivery: 'pickup'}, uploads, true, shop);
    assert.deepEqual(set.items.map(l => [l.productId, l.suiteDiscount]), [['letterhead', 10], ['magnets', 10], ['business-cards', 10], ['stickers', undefined]]);
    assert.equal(set.suiteDiscount, 19 + 16 + 18);
    // each set's discount is changed on its own and kept
    assert.equal(shop.updateSuite({id: 'biz', pct: 12}).pct, 12);
    assert.equal(createPrintShop(dir).suite('biz').pct, 12);
    assert.equal(createPrintShop(dir).suite().pct, 10);
    assert.throws(() => shop.updateSuite({id: 'nope', pct: 5}), /אין סט/);
    // the envelope (no bleed) and every new product have photos and a ready design
    for (const id of ['stickers', 'greeting-cards', 'mazal-tov-notice', 'death-notice', 'magnets', 'letterhead', 'business-envelopes', 'event-signs']) {
      assert.ok(byId[id].print.templates.length && fs.existsSync(new URL(`../${byId[id].image}`, import.meta.url)), id);
    }
    // a sheva brachot meal of its own on the bentchers
    assert.ok(byId.bentchers.print.groups.find(g => g.id === 'event').choices.some(c => c.id === 'sheva'));
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

// Souvenirs for the guests (27/10/2026): a prayer magnet or a wallet card for each guest, priced by its kind and packaging
test('souvenir prayer magnets and cards', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-souv-'));
  try {
    const shop = createPrintShop(dir), byId = Object.fromEntries(shop.catalog().map(p => [p.id, p])), P = byId['souvenir-prayers'].print;
    // every simcha brings a prayer, and every prayer has its words
    const events = P.groups.find(g => g.id === 'event').choices, prayers = P.groups.find(g => g.id === 'prayer').choices;
    assert.ok(events.every(e => prayers.some(p => p.id === e.also.prayer)));
    const words = P.fields.find(f => f.id === 'blessing').values;
    assert.ok(prayers.filter(p => p.id !== 'none').every(p => words[p.id]));
    // the Divine name is never written out on a souvenir
    assert.ok(Object.values(words).every(t => !/י[\u0591-\u05C7]*ה[\u0591-\u05C7]*ו[\u0591-\u05C7]*ה/u.test(t) && !t.includes('אֱלֹה')));
    const line = (options, fields = {}) => ({productId: 'souvenir-prayers', quantity: 100, options, files: [front],
      print: {method: 'template', template: 'frame', color: '#1F3A5F', fields: {names: 'משה', blessing: words.derech, ...fields}}});
    assert.equal(shop.line(line({event: 'bar', prayer: 'derech', size: 'm7x10', bag: 'none'}), uploads).total, 380);
    const bagged = shop.line(line({event: 'brit', prayer: 'toda', size: 'card', bag: 'organza'}), uploads);
    assert.deepEqual([bagged.total, bagged.options.bagLabel, bagged.options.sizeLabel], [360, 'בשקית אורגנזה עם סרט', 'כרטיס לארנק 5.5×8.5 ס״מ']);
    // without a prayer its words are not kept; the names are required
    assert.equal(shop.line(line({event: 'chalaka', prayer: 'none', size: 'card', bag: 'none'}), uploads).print.fields.blessing, undefined);
    assert.throws(() => shop.line(line({event: 'bar', prayer: 'derech', size: 'card', bag: 'none'}, {names: ''}), uploads), /שם או שמות/);
    // in the simcha set; the bentchers have a chalaka and a zeved habat too
    assert.equal(P.suite.id, 'simcha');
    assert.ok(['chalaka', 'zeved'].every(e => byId.bentchers.print.groups.find(g => g.id === 'event').choices.some(c => c.id === e)));
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
