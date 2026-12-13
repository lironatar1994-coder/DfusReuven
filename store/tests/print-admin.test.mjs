import test from 'node:test';
import assert from 'node:assert/strict';
import {orderEmail, orderAttachments, jobEmail, reportData, morningReport} from '../lib/automations.mjs';
import {recommend, buildJob, supplierView, printSpec, printFileName} from '../lib/jobs.mjs';
import {buildReports} from '../lib/reports.mjs';
import {SETTINGS_DEFAULTS} from '../lib/suppliers.mjs';

/* Design-and-print lines (business cards, flyers) in the shop's email, the supplier job and the reports. */
const file = (id, name, type = 'image/jpeg') => ({id, token: `t-${id}`, name, type});
const uploads = {front: {type: 'image/jpeg', bytes: 2000}, back: {type: 'image/jpeg', bytes: 2000}, pdf: {type: 'application/pdf', bytes: 9000}, logo: {type: 'image/png', bytes: 500}, photo: {type: 'image/jpeg', bytes: 700}};
const card = {productId: 'business-cards', kind: 'print', sku: '8001', name: 'כרטיסי ביקור', image: 'assets/print/business-cards.svg', quantity: 500,
  options: {size: '9x5', sizeLabel: '9×5 ס״מ', paper: '350', paperLabel: 'כרומו 350', sides: '2', sidesLabel: 'שני צדדים', finish: 'matte', finishLabel: 'למינציה מט', color: '', layout: 'contain'},
  text: '', files: [file('front', 'front.jpg'), file('back', 'back.jpg')], print: {method: 'template', template: 'classic', color: '#0072A8', fields: {phone: '050-1234567', name: 'רחל כהן'}},
  listPrice: 0.46, quantityDiscount: 0, price: 0.46, total: 230};
const flyer = {productId: 'flyers', kind: 'print', sku: '8002', name: 'פליירים ועלונים', image: 'assets/print/flyers.svg', quantity: 1000,
  options: {size: 'a5', sizeLabel: 'A5', paper: '135', paperLabel: 'כרומו 135', sides: '2', sidesLabel: 'שני צדדים', finish: 'matte', finishLabel: 'מט', color: '', layout: 'contain'},
  text: '', files: [file('pdf', 'עלון סופי.pdf', 'application/pdf')], print: {method: 'upload'}, listPrice: 0.52, quantityDiscount: 0, price: 0.52, total: 520};
const brief = {...card, quantity: 250, files: [file('logo', 'logo.png', 'image/png')], print: {method: 'custom', style: 'אלגנטי', brief: 'שם העסק וטלפון', hourly: 100}, price: 0.4, total: 100};
const mug = {productId: 'mug-classic', sku: '8501', name: 'ספל לבן קלאסי', quantity: 2, options: {color: 'לבן', size: '', sizeLabel: ''}, text: '', files: [file('photo', 'a.jpg')], listPrice: 49, quantityDiscount: 0, price: 49, total: 98};
const order = (over = {}) => ({id: 'DR-PRINT-1', number: 512, token: 't', createdAt: '2026-10-16T07:00:00.000Z', status: 'request_saved', delivery: 'pickup', subtotal: 850, discount: 0, shipping: 0, total: 850,
  customer: {name: 'רחל כהן', phone: '050-1234567', email: '', address: '', notes: ''}, items: [card, flyer, brief], ...over});

test('a print line reads as options, a pack and how it was designed', () => {
  const s = printSpec(card);
  assert.deepEqual([s.optionsText, s.pack, s.methodLabel, s.template, s.color], ['9×5 ס״מ · כרומו 350 · שני צדדים · למינציה מט', '500 כרטיסים', 'עיצוב מוכן', 'קלאסי', '#0072A8']);
  assert.deepEqual(s.fields.map(f => [f.label, f.value]), [['שם', 'רחל כהן'], ['טלפון', '050-1234567']], 'in the order of the product fields');
  assert.deepEqual([printFileName(card, 0), printFileName(card, 1), printFileName({...card, files: [card.files[0]]}, 0), printFileName(flyer, 0)], ['front', 'back', 'front', 'עלון סופי.pdf']);
  assert.deepEqual([printSpec(brief).style, printSpec(brief).hourly, printSpec(brief).fields.length], ['אלגנטי', 100, 0]);
  // an unknown product still reads (the pack falls back to the bare quantity)
  assert.equal(printSpec({...card, productId: 'gone'}).pack, '500');
});

test('the new-order email lists print lines and attaches their files under readable names', () => {
  const files = orderAttachments(order(), uploads);
  assert.deepEqual(files.map(f => [f.kind, f.filename, f.contentType]), [
    ['print', 'DR-PRINT-1-1-8001-x500-front.jpg', 'image/jpeg'],
    ['print', 'DR-PRINT-1-1-8001-x500-back.jpg', 'image/jpeg'],
    ['print', 'DR-PRINT-1-2-8002-x1000-עלון-סופי.pdf', 'application/pdf'],
    ['reference', 'DR-PRINT-1-3-8001-x250-logo.png', 'image/png'],
  ]);
  const mail = orderEmail(order(), {uploads, publicUrl: 'https://shop.test'});
  assert.equal(mail.attachments.length, 4);
  assert.match(mail.subject, /כרטיסי ביקור ×500 ועוד 2/);
  for (const text of ['500 כרטיסים', '1000 פליירים', 'כרומו 350', 'למינציה מט', 'עיצוב מוכן: קלאסי', '#0072A8', 'רחל כהן', 'קובץ של הלקוח', 'עיצוב אישי: אלגנטי', 'עבודה גרפית לפי 100 ₪ לשעה', 'שם העסק וטלפון', 'קבצים להדפסה', 'קבצים שהלקוח צירף'])
    assert.ok(mail.html.includes(text), text);
  assert.ok(mail.html.includes('<bdi dir="ltr">9×5</bdi> ס״מ'), 'the size keeps its numbers left to right');
  assert.equal(/undefined|NaN/.test(mail.html + mail.text), false);
  assert.match(mail.text, /כרטיסי ביקור, 500 כרטיסים \(9×5 ס״מ · כרומו 350 · שני צדדים · למינציה מט\), עיצוב מוכן: קלאסי/);
  // too big to attach: a private link instead
  const big = orderEmail(order({items: [flyer]}), {uploads: {pdf: {type: 'application/pdf', bytes: 30 * 1024 * 1024}}, publicUrl: 'https://shop.test'});
  assert.equal(big.attachments.length, 0);
  assert.ok(big.html.includes('https://shop.test/files/pdf?token=t-pdf'));
});

test('a supplier job carries a print line\'s options and print files, and gift lines stay as they were', () => {
  const o = order({items: [card, flyer, brief, mug]});
  const candidate = {supplierId: 's', carrier: 'ours', destination: 'shop', supplierTotal: 400, shippingCost: 0, arrival: '2026-10-20', lines: o.items.map((item, line) => ({line, unitPrice: 0.2, total: item.quantity * 0.2}))};
  const business = {name: 'דפוס ראובן', address: 'ז׳בוטינסקי 84, בני ברק', phone: '+97235785651'};
  const job = {...buildJob(o, candidate, {supplier: {id: 's'}, business}), number: 1001, status: 'sent'};
  const [c, f, b, m] = job.items;
  assert.deepEqual([c.kind, c.sizeLabel, c.color, c.pack, c.texts], ['print', '9×5 ס״מ · כרומו 350 · שני צדדים · למינציה מט', '', '500 כרטיסים', ['רחל כהן', '050-1234567']]);
  assert.deepEqual(c.files, [{id: 'front', kind: 'print', name: 'front'}, {id: 'back', kind: 'print', name: 'back'}]);
  assert.deepEqual(f.files, [{id: 'pdf', kind: 'print', name: 'עלון סופי.pdf'}]);
  assert.deepEqual(b.files, [], 'the files of a brief are references for the shop, not for printing');
  assert.deepEqual(m.files, [{id: 'photo', kind: 'photo', name: 'a.jpg'}]);
  assert.equal(m.color, 'לבן'); assert.equal(m.kind, undefined);
  const view = supplierView(job, {supplier: {name: 'ספק', vat: 'before'}, business});
  assert.equal(view.items[0].productId, undefined);
  assert.deepEqual(view.items[0].options, ['9×5 ס״מ', 'כרומו 350', 'שני צדדים', 'למינציה מט']);
  assert.deepEqual(view.items[1].files, [{id: 'pdf', kind: 'print', name: 'עלון סופי.pdf'}]);
  const mail = jobEmail(job, {to: 'supplier@test', business, uploads, publicUrl: 'https://shop.test'});
  assert.deepEqual(mail.attachments.map(a => [a.filename, a.contentType]), [
    ['1001-1-8001-x500-front.jpg', 'image/jpeg'], ['1001-1-8001-x500-back.jpg', 'image/jpeg'], ['1001-2-8002-x1000-עלון-סופי.pdf', 'application/pdf'], ['1001-4-8501-x2-photo1.jpg', 'image/jpeg']]);
  for (const text of ['500 כרטיסים', 'כרומו 350', 'למינציה מט', 'רחל כהן', 'שם:']) assert.ok(mail.html.includes(text), text);
  assert.equal(/undefined|NaN/.test(mail.html + mail.text), false);
});

test('suppliers, the morning report and the reports take print lines without breaking', () => {
  const o = order({items: [card, mug]});
  const rec = recommend(o, {suppliers: [{id: 's', name: 'ספק', status: 'active', courier: 'own', productionDays: 2, vat: 'before'}], prices: [{supplierId: 's', productId: 'mug-classic', sizeId: '', price: 10, tiers: [], active: true}], settings: SETTINGS_DEFAULTS, today: '2026-10-16'});
  assert.equal(rec.candidates.length, 0);
  assert.deepEqual(rec.uncovered.map(u => [u.name, u.sizeLabel]), [['כרטיסי ביקור', '9×5 ס״מ']]);
  // business cards are printed, not taken from stock
  const state = {orders: {[o.id]: o}, contacts: {}, subscriptions: {}};
  assert.deepEqual(reportData(state, {now: new Date('2026-10-16T09:00:00Z')}).materials.map(m => m.name), ['ספל לבן קלאסי']);
  assert.match(morningReport(state, {now: new Date('2026-10-16T09:00:00Z'), publicUrl: 'https://shop.test'}).html, /כרטיסי ביקור ×500/);
  const r = buildReports({orders: [o], from: '2026-10-01', to: '2026-10-31', catalog: [{id: 'mug-classic', name: 'ספל לבן קלאסי', category: 'mugs'}], suppliersList: {suppliers: [], prices: [], settings: SETTINGS_DEFAULTS}, jobs: []});
  const row = r.products.rows.find(x => x.productId === 'business-cards');
  assert.deepEqual([row.name, row.category, row.units, row.orders, row.revenue], ['כרטיסי ביקור', 'print', 1, 1, 230], 'one pack is one unit');
  assert.deepEqual([r.sales.orders, r.sales.units], [1, 3], 'two mugs and one pack of cards');
  assert.ok(r.products.categories.some(c => c.category === 'print'));
});
