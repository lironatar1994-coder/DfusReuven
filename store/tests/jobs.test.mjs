import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {recommend, buildJob, supplierView, addWorkingDays, SUPPLIER_ACTIONS} from '../lib/jobs.mjs';
import {createSupplierBook, SETTINGS_DEFAULTS} from '../lib/suppliers.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
const settings = {...SETTINGS_DEFAULTS};
const supplier = (id, extra = {}) => ({id, name: `ספק ${id}`, city: 'בני ברק', status: 'active', courier: 'own', courierCost: 25, courierDays: 1, productionDays: 2, vat: 'before', priority: 0, ...extra});
const row = (supplierId, productId, price, extra = {}) => ({supplierId, productId, sizeId: '', price, tiers: [], options: null, active: true, productionDays: null, ...extra});
// 2 classic mugs (98 ₪) and a pillow, delivered; Thursday 2026-10-15
const order = (extra = {}) => ({id: 'DR-TEST', total: 98 + 59 * 2, delivery: 'standard', customer: {name: 'לקוח', phone: '050-1234567', address: 'הרצל 1, חולון'},
  items: [{productId: 'mug-classic', name: 'ספל לבן קלאסי', quantity: 2, options: {color: 'לבן', size: '', sizeLabel: ''}}, {productId: 'pillow-square', name: 'ציפה מרובעת לכרית', quantity: 2, options: {color: 'פשתן', size: 's1', sizeLabel: '40×40 ס״מ'}}], ...extra});
const today = '2026-10-15';

test('working days skip Saturday', () => {
  assert.equal(addWorkingDays('2026-10-15', 1), '2026-10-16');
  assert.equal(addWorkingDays('2026-10-16', 1), '2026-10-18', 'Friday + 1 is Sunday');
  assert.equal(addWorkingDays('2026-10-15', 3), '2026-10-19');
});

test('the most profitable supplier that covers the whole cart and meets the date is first', () => {
  const suppliers = [supplier('a'), supplier('b', {courierCost: 10, productionDays: 4}), supplier('c'), supplier('d', {status: 'paused'})];
  const prices = [row('a', 'mug-classic', 16), row('a', 'pillow-square', 22, {sizeId: 's1'}),
    row('b', 'mug-classic', 15), row('b', 'pillow-square', 20, {sizeId: 's1'}),
    row('c', 'mug-classic', 10), // c makes only the mug
    row('d', 'mug-classic', 1), row('d', 'pillow-square', 1, {sizeId: 's1'})];
  let r = recommend(order(), {suppliers, prices, settings, today});
  assert.deepEqual(r.candidates.map(c => c.supplierId), ['b', 'a'], 'b is cheaper; c misses an item; d is paused');
  assert.deepEqual(r.partial.map(p => p.supplierId), ['c']);
  const b = r.candidates[0];
  assert.equal(b.supplierTotal, 70); assert.equal(b.arrival, addWorkingDays(today, 5)); assert.equal(b.carrier, 'supplier');
  assert.equal(b.profit, Math.round(((98 + 118) / 1.18 - 70 - 10) * 100) / 100);
  // the customer needs it in 3 working days: only a makes it
  r = recommend(order({customer: {...order().customer, neededBy: addWorkingDays(today, 3)}}), {suppliers, prices, settings, today});
  assert.deepEqual(r.candidates.map(c => [c.supplierId, c.meetsDate]), [['a', true], ['b', false]]);
  // speed first picks the fastest even when it earns less
  r = recommend(order(), {suppliers, prices, settings: {...settings, pickMode: 'speed'}, today});
  assert.equal(r.candidates[0].supplierId, 'a'); assert.equal(r.mode, 'speed');
});

test('options, quantity prices, VAT and the shop courier count', () => {
  const suppliers = [supplier('a', {courier: 'ours', vat: 'included'}), supplier('b')];
  const prices = [row('a', 'mug-classic', 16, {tiers: [{min: 2, price: 11.8}]}), row('a', 'pillow-square', 23.6, {sizeId: 's1'}),
    row('b', 'mug-classic', 16), row('b', 'pillow-square', 22, {sizeId: 's1', options: ['סאטן לבן']})];
  const r = recommend(order(), {suppliers, prices, settings, today});
  assert.deepEqual(r.candidates.map(c => c.supplierId), ['a'], 'b does not make the linen fabric');
  const a = r.candidates[0];
  assert.equal(a.lines[0].unitPrice, 11.8, 'the quantity price applies from 2');
  assert.equal(a.shippingCost, settings.ourCourierCost); assert.equal(a.carrier, 'ours');
  assert.equal(a.profit, Math.round(((216 / 1.18) - (11.8 * 2 + 23.6 * 2) / 1.18 - settings.ourCourierCost) * 100) / 100, 'prices with VAT are compared without it');
  const none = recommend(order({items: [...order().items, {productId: 'night-lamp', name: 'מנורת לילה', quantity: 1, options: {}}]}), {suppliers, prices, settings, today});
  assert.equal(none.candidates.length, 0); assert.deepEqual(none.uncovered.map(u => u.name), ['מנורת לילה']);
});

test('the job tells the supplier only what it needs', () => {
  const business = {name: 'דפוס ראובן', address: 'ז׳בוטינסקי 84, בני ברק', phone: '+97235785651', phoneDisplay: '03-5785651'};
  const prices = [row('a', 'mug-classic', 16), row('a', 'pillow-square', 22, {sizeId: 's1'})];
  const pick = (s, o = order()) => recommend(o, {suppliers: [s], prices, settings, today}).candidates[0];
  const own = buildJob(order(), pick(supplier('a')), {supplier: supplier('a'), business, note: ' בעדינות '});
  assert.deepEqual(own.shipTo, {name: 'לקוח', address: 'הרצל 1, חולון', phone: '050-1234567'}); assert.equal(own.note, 'בעדינות');
  const ours = buildJob(order(), pick(supplier('a', {courier: 'ours'})), {supplier: supplier('a'), business});
  assert.equal(ours.shipTo, null, 'without its own courier the supplier gets nothing about the customer');
  const toShop = buildJob(order({delivery: 'pickup'}), pick(supplier('a'), order({delivery: 'pickup'})), {supplier: supplier('a'), business});
  assert.equal(toShop.shipTo.name, 'דפוס ראובן'); assert.equal(toShop.destination, 'shop');
  assert.match(own.token, /^[0-9a-f]{48}$/);
  const view = supplierView({...own, number: 1001, status: 'sent'}, {supplier: supplier('a'), business});
  assert.ok(!('orderId' in view) && !('token' in view)); assert.ok(!JSON.stringify(view).includes('DR-TEST'));
  assert.ok(view.items.every(i => !('productId' in i)));
  assert.throws(() => buildJob(order(), undefined, {supplier: supplier('a'), business}), /לא מייצר/);
  assert.deepEqual(SUPPLIER_ACTIONS.accept, {from: ['sent', 'offered'], to: 'accepted'});
});

test('jobs are stored one open per order, moved with events, and older databases are upgraded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-jobs-'));
  // a database from phase 1: schema version 1, without the jobs tables
  createSupplierBook(dir, {catalog: () => catalog}).list();
  const first = createSupplierBook(dir, {catalog: () => catalog}); first.settings(); first.saveSettings({}); first.close();
  const {DatabaseSync} = createRequire(import.meta.url)('node:sqlite');
  const old = new DatabaseSync(path.join(dir, 'suppliers.db'));
  old.exec('DROP TABLE jobs; DROP TABLE job_events; PRAGMA user_version = 1;');
  old.close();
  const book = createSupplierBook(dir, {catalog: () => catalog});
  try {
    const id = book.create({name: 'ספק', city: 'בני ברק', contactName: 'יוסי', phone: '050-7001001', courier: 'own'});
    const base = {orderId: 'DR-1', supplierId: id, carrier: 'supplier', destination: 'customer', shipTo: {name: 'x', address: 'y', phone: 'z'}, items: [{name: 'ספל', quantity: 2, files: []}], supplierTotal: 32, shippingCost: 25, neededBy: null, expectedBy: '2026-10-19'};
    const jobId = book.createJob({...base, token: 'a'.repeat(48)}, {channel: 'link'});
    assert.equal(book.job(jobId).number, 1001);
    assert.throws(() => book.createJob({...base, token: 'b'.repeat(48)}, {channel: 'link'}), /כבר נשלחה/);
    assert.throws(() => book.createJob({...base, orderId: 'DR-2', token: 'c'.repeat(48)}, {channel: 'fax'}), /אופן השליחה/);
    const accepted = book.moveJob(jobId, 'accepted', {actor: 'supplier'});
    assert.ok(accepted.respondedAt); assert.deepEqual(accepted.events.map(e => e.kind), ['sent', 'accepted']);
    assert.equal(book.jobByToken('a'.repeat(48)).status, 'accepted');
    assert.throws(() => book.jobByToken('../x'), /לא נמצא/);
    book.moveJob(jobId, 'cancelled', {actor: 'shop', note: 'הלקוח ביטל'});
    const second = book.createJob({...base, token: 'd'.repeat(48)}, {channel: 'email'});
    assert.equal(book.job(second).number, 1002);
    assert.deepEqual(book.latestJobs()['DR-1'], {number: 1002, status: 'sent', supplier: 'ספק', expectedBy: base.expectedBy, neededBy: base.neededBy ?? null});
    assert.deepEqual(book.jobsForOrder('DR-1').map(j => j.status), ['sent', 'cancelled']);
    assert.equal(JSON.parse(book.exportJson()).tables.jobs.length, 2);
    assert.equal(book.saveSettings({pickMode: 'speed'}).targetMargin, 40, 'saving one setting keeps the others');
  } finally { book.close(); fs.rmSync(dir, {recursive: true}); }
});

test('the answer clock runs only in the supplier working hours', async () => {
  const {dueAfter, israelTime, jobFlags} = await import('../lib/jobs.mjs');
  const at = (day, hm) => israelTime(day, hm);
  assert.equal(dueAfter(at('2026-10-15', '10:00'), null, 150), at('2026-10-15', '12:30'));
  assert.equal(dueAfter(at('2026-10-16', '12:00'), null, 150), at('2026-10-18', '09:30'), 'Friday noon: one hour on Friday, the rest on Sunday');
  assert.equal(dueAfter(at('2026-10-17', '21:00'), null, 150), at('2026-10-18', '10:30'), 'sent on Saturday night: counted from Sunday morning');
  assert.equal(dueAfter(at('2026-10-15', '07:00'), {0: ['09:00', '12:00'], 4: ['09:00', '10:00'], 5: null}, 90), at('2026-10-18', '09:30'), 'the supplier\'s own hours, closed on Friday');
  assert.equal(dueAfter(at('2026-07-01', '10:00'), null, 60), at('2026-07-01', '11:00'), 'summer time');
  const now = at('2026-10-20', '12:00');
  assert.equal(jobFlags({status: 'sent', respondBy: new Date(now - 1000).toISOString()}, now).overdue, true);
  assert.equal(jobFlags({status: 'accepted', expectedBy: '2026-10-19'}, now).late, true);
  assert.equal(jobFlags({status: 'done', paid: null}, now).unpaid, true);
});

test('suppliers that declined or did not answer go last; reliability breaks ties', () => {
  const suppliers = [supplier('a'), supplier('b'), supplier('c')];
  const prices = ['a', 'b', 'c'].flatMap(id => [row(id, 'mug-classic', 16), row(id, 'pillow-square', 22, {sizeId: 's1'})]);
  const r = recommend(order(), {suppliers, prices, settings, today, tried: new Set(['a']), stats: {b: {acceptRate: 50}, c: {acceptRate: 90}}});
  assert.deepEqual(r.candidates.map(c => [c.supplierId, c.tried]), [['c', false], ['b', false], ['a', true]]);
});

test('payments, reminders and approval rates are kept per job', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-jobs3-'));
  let clock = new Date('2026-10-20T07:00:00Z');
  const book = createSupplierBook(dir, {catalog: () => catalog, now: () => clock});
  try {
    const id = book.create({name: 'ספק', city: 'בני ברק', contactName: 'יוסי', phone: '050-7001001', courier: 'own'});
    const base = {orderId: 'DR-1', supplierId: id, carrier: 'supplier', destination: 'customer', shipTo: null, items: [{name: 'ספל', quantity: 2, files: []}], supplierTotal: 32, shippingCost: 25, neededBy: null, expectedBy: '2026-10-22'};
    const job = book.createJob({...base, token: 'e'.repeat(48), respondBy: '2026-10-20T09:30:00.000Z', remindAt: '2026-10-20T08:15:00.000Z'}, {channel: 'email'});
    assert.deepEqual(book.dueJobs('2026-10-20T08:00:00.000Z'), []);
    assert.deepEqual(book.dueJobs('2026-10-20T08:20:00.000Z').map(j => j.id), [job]);
    book.markJob(job, {remindedAt: '2026-10-20T08:20:00.000Z'}, {kind: 'reminded'});
    assert.deepEqual(book.dueJobs('2026-10-20T08:30:00.000Z'), [], 'one reminder only');
    assert.throws(() => book.setPaid(job, {at: '2026-10-21', method: 'bit'}), /שהספק אישר/);
    clock = new Date('2026-10-20T08:40:00Z');
    book.moveJob(job, 'accepted', {actor: 'supplier'});
    assert.throws(() => book.setPaid(job, {at: '21/10', method: 'bit'}), /תאריך/);
    assert.throws(() => book.setPaid(job, {at: '2026-10-21', method: 'paypal'}), /איך שולם/);
    assert.deepEqual(book.setPaid(job, {at: '2026-10-21', method: 'bit', ref: '123'}).paid, {at: '2026-10-21', method: 'bit', ref: '123', amount: 32});
    assert.equal(book.setPaid(job, null).paid, null);
    const second = book.createJob({...base, orderId: 'DR-2', token: 'f'.repeat(48)}, {channel: 'link'});
    book.markJob(second, {timedOutAt: clock.toISOString()}, {kind: 'timeout'});
    const st = book.jobStats()[id];
    assert.equal(st.jobs, 2); assert.equal(st.accepted, 1); assert.equal(st.timedOut, 1); assert.equal(st.acceptRate, 50); assert.equal(st.responseMinutes, 100);
    assert.equal(book.list().stats[id].acceptRate, 50);
    assert.equal(book.saveSettings({responseMinutes: 120, autoMode: true}).reminders, true);
    assert.throws(() => book.saveSettings({responseMinutes: 5}), /זמן תגובה/);
  } finally { book.close(); fs.rmSync(dir, {recursive: true}); }
});
