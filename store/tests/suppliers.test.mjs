import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSupplierBook, validatePriceRow, validateContacts, validateDetails, priceKey} from '../lib/suppliers.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
const byId = id => catalog.find(p => p.id === id);
// every book is closed before its folder is removed (Windows keeps an open database file locked)
const withBook = run => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-suppliers-'));
  const books = [];
  const open = (options = {}) => { const book = createSupplierBook(dir, {catalog: () => catalog, ...options}); books.push(book); return book; };
  try { return run(open, dir); } finally { books.forEach(b => b.close()); assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(dir, {recursive: true}); }
};
const newSupplier = {name: 'ספק א׳ · סובלימציה', city: 'בני ברק', contactName: 'יוסי', phone: '050-7001001', email: 'yossi@example.co.il', courier: 'own'};

test('price rows follow the catalog: sizes, options, quantity prices', () => {
  const mug = byId('mug-classic'), espresso = byId('espresso-cup'), inner = byId('mug-inner-color');
  assert.deepEqual(validatePriceRow(mug, '', {price: 16, tiers: [{min: 50, price: 14}, {min: 100, price: 13}]}), {price: 16, tiers: [{min: 50, price: 14}, {min: 100, price: 13}], productionDays: null, options: null, active: true});
  assert.equal(validatePriceRow(espresso, 's2', {price: 12.4}).price, 12.4, 'agorot are allowed');
  assert.deepEqual(validatePriceRow(inner, '', {price: 19, options: ['אדום', 'כחול']}).options, ['כחול', 'אדום'], 'options keep the catalog order');
  assert.equal(validatePriceRow(inner, '', {price: 19, options: inner.colors}).options, null, 'all options is stored as "all"');
  for (const [product, size, row] of [[mug, 's1', {price: 16}], [espresso, '', {price: 16}], [espresso, 's9', {price: 16}], [mug, '', {price: 0}], [mug, '', {price: 12.345}], [mug, '', {price: '16'}],
    [mug, '', {price: 16, tiers: [{min: 1, price: 15}]}], [mug, '', {price: 16, tiers: [{min: 50, price: 14}, {min: 25, price: 13}]}], [inner, '', {price: 19, options: ['זהב']}], [inner, '', {price: 19, options: []}], [mug, '', {price: 16, productionDays: 1.5}]])
    assert.throws(() => validatePriceRow(product, size, row), JSON.stringify([product.id, size, row]));
});

test('contacts and details are validated', () => {
  assert.equal(validateContacts([{name: 'יוסי', phone: '050-7001001'}, {name: 'דנה', email: 'dana@example.com'}])[0].receivesJobs, true, 'the first contact receives jobs when none is marked');
  assert.throws(() => validateContacts([{name: 'יוסי', phone: '050-7001001', receivesJobs: true}, {name: 'דנה', phone: '050-7001002', receivesJobs: true}]), /רק איש קשר אחד/);
  assert.throws(() => validateContacts([{name: 'יוסי'}]), /טלפון או אימייל/);
  assert.throws(() => validateContacts([{name: 'יוסי', phone: '123'}]), /הטלפון/);
  const d = validateDetails({name: 'ספק', courier: 'ours', hours: {0: ['08:00', '17:00'], 5: null}, status: 'active', pausedUntil: '2026-10-20'});
  assert.equal(d.pausedUntil, '', 'a return date only applies to a paused supplier');
  assert.throws(() => validateDetails({name: 'ספק', courier: 'own', hours: {0: ['17:00', '08:00']}}), /שעת הסיום/);
  assert.throws(() => validateDetails({name: 'ספק', courier: 'own', hours: {6: ['08:00', '12:00']}}), /ראשון עד שישי/);
  assert.throws(() => validateDetails({name: '', courier: 'own'}), /שם עסק/);
  assert.throws(() => validateDetails({name: 'ספק', courier: 'drone'}));
});

test('suppliers are created, priced and saved with a revision check and history', () => withBook((open, dir) => {
  const book = open();
  assert.deepEqual(book.list().suppliers, []);
  assert.ok(!fs.existsSync(path.join(dir, 'suppliers.db')), 'reading an empty list does not create the database');
  assert.throws(() => book.create({...newSupplier, phone: ''}), /טלפון/);
  const id = book.create(newSupplier);
  assert.match(id, /^sup-[0-9a-f]{8}$/);
  let s = book.get(id).supplier;
  assert.equal(s.revision, 1); assert.equal(s.contacts[0].receivesJobs, true); assert.deepEqual(s.missing, ['hours', 'prices']);
  const prices = {[priceKey('mug-classic')]: {price: 16, tiers: [{min: 50, price: 14}]}, [priceKey('espresso-cup', 's1')]: {price: 17}, [priceKey('espresso-cup', 's2')]: {price: 18}};
  assert.throws(() => book.update(id, {revision: 0, prices}), /בחלון אחר/);
  assert.throws(() => book.update(id, {revision: 1, prices: {...prices, [priceKey('no-such-product')]: {price: 5}}}), /אינו קיים/);
  assert.equal(book.get(id).prices.length, 0, 'nothing is saved when one change is invalid');
  assert.equal(book.update(id, {revision: 1, prices}).changed, 3);
  assert.equal(book.update(id, {revision: 2, prices}).changed, 0, 'an unchanged save changes nothing');
  assert.throws(() => book.update(id, {revision: 1, prices: {[priceKey('mug-classic')]: {price: 15}}}), /בחלון אחר/);
  const r = book.update(id, {revision: 2, details: {hours: {0: ['08:00', '17:00']}, vat: 'included'}, contacts: [{name: 'יוסי', phone: '050-7001001', email: 'yossi@example.co.il', receivesJobs: true}, {name: 'דנה', phone: '050-7001002'}],
    prices: {[priceKey('espresso-cup', 's2')]: null, [priceKey('mug-classic')]: {price: 16, tiers: [{min: 50, price: 14}], active: false}}});
  assert.equal(r.revision, 3);
  const full = book.get(id);
  s = full.supplier;
  assert.equal(s.vat, 'included'); assert.equal(s.contacts.length, 2); assert.deepEqual(s.missing, []);
  assert.deepEqual(full.prices.map(p => priceKey(p.productId, p.sizeId)), ['espresso-cup|s1', 'mug-classic|']);
  assert.equal(full.prices.find(p => p.productId === 'mug-classic').active, false);
  assert.deepEqual(new Set(full.history.map(h => h.kind)), new Set(['create', 'price', 'details', 'contacts']));
  const removed = full.history.find(h => h.ref === 'espresso-cup|s2' && h.after === null);
  assert.deepEqual(removed.before, {price: 18, tiers: [], productionDays: null, options: null, active: true});
  // the list carries counts and every price row; inactive rows are not counted
  const list = book.list();
  assert.equal(list.suppliers[0].priceCount, 1); assert.equal(list.prices.length, 2); assert.equal(list.suppliers[0].contact.name, 'יוסי');
  book.addNote(id, 'מעדיף הזמנות עד 14:00');
  const note = book.get(id).notes[0];
  assert.equal(note.text, 'מעדיף הזמנות עד 14:00');
  book.removeNote(id, note.id);
  assert.equal(book.get(id).notes.length, 0);
  assert.throws(() => book.get('sup-00000000'), /לא נמצא/);
  assert.throws(() => book.get('../store'), /לא נמצא/);
  book.close();
  // a second process (the deploy preview) opens the same file without redoing the schema
  const again = open();
  assert.equal(again.get(id).supplier.revision, 3);
  assert.equal(again.saveSettings({targetMargin: 35, staleMonths: 6, coverageDays: 60}).targetMargin, 35);
  assert.equal(open().settings().coverageDays, 60);
  assert.throws(() => again.saveSettings({targetMargin: 120}), /יעד רווח/);
}));

test('only the price itself moves the "updated" date, and the backup export is stable', () => withBook(open => {
  let clock = new Date('2026-01-01T10:00:00Z');
  const book = open({now: () => clock});
  const id = book.create(newSupplier);
  book.update(id, {revision: 1, prices: {[priceKey('mug-classic')]: {price: 16}}});
  clock = new Date('2026-08-01T10:00:00Z');
  book.update(id, {revision: 2, prices: {[priceKey('mug-classic')]: {price: 16, active: false}}});
  assert.equal(book.get(id).prices[0].updatedAt, '2026-01-01T10:00:00.000Z');
  book.update(id, {revision: 3, prices: {[priceKey('mug-classic')]: {price: 17, active: false}}});
  assert.equal(book.get(id).prices[0].updatedAt, '2026-08-01T10:00:00.000Z');
  const exported = JSON.parse(book.exportJson());
  assert.equal(exported.tables.suppliers.length, 1); assert.equal(exported.tables.supplier_prices[0].price, 17);
  assert.equal(book.exportJson(), book.exportJson());
}));
