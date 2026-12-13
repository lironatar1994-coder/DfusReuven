import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {buildReports} from '../lib/reports.mjs';
import {SETTINGS_DEFAULTS} from '../lib/suppliers.mjs';

// The admin's print-ready PDF: a valid file whose cross-reference table points at every object
test('print PDF: pages of JPEGs with a correct cross-reference table', async () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(new URL('../assets/js/print-pdf.js', import.meta.url), 'utf8'), {window, TextEncoder, Blob, document: {}, setTimeout});
  const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 0xFF, 0xD9]);
  const blob = window.DR_PDF.pdf([{jpeg, px: [100, 60], pt: [255.12, 158.74]}, {jpeg, px: [100, 60], pt: [255.12, 158.74]}]);
  const bytes = Buffer.from(await blob.arrayBuffer()), text = bytes.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4') && text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/Count 2/);
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(xref, xref + 4), 'xref');
  const entries = text.slice(xref).split('\n').slice(3).filter(l => / 00000 n $/.test(l)).map(l => Number(l.slice(0, 10)));
  assert.equal(entries.length, 2 + 2 * 3);
  entries.forEach((offset, i) => assert.equal(text.slice(offset, offset + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  assert.equal(bytes.indexOf(Buffer.from(jpeg)) > 0, true, 'the JPEG bytes are inside as they are');
});

// What the set discount gave away and what envelope addressing brought in, in the sales report
test('reports: the simcha set and envelope addressing', () => {
  const day = '2026-10-05T09:00:00.000Z';
  const o = (id, items, extra = {}) => ({id, createdAt: day, status: 'in_review', delivery: 'pickup', customer: {name: id, phone: '050'}, items, subtotal: items.reduce((s, i) => s + i.total, 0), discount: 0, shipping: 0, total: items.reduce((s, i) => s + i.total, 0), ...extra});
  const orders = [
    o('a', [{productId: 'bentchers', kind: 'print', quantity: 100, total: 378, suiteDiscount: 10, print: {method: 'upload'}}, {productId: 'event-menus', kind: 'print', quantity: 200, total: 153, suiteDiscount: 10, print: {method: 'upload'}}], {suiteDiscount: 59}),
    o('b', [{productId: 'wedding-invitations', kind: 'print', quantity: 100, total: 343, print: {method: 'upload', addresses: 'א\nב', addressCount: 2, addressPrice: 1.5}}]),
  ];
  const s = buildReports({orders, from: '2026-10-01', to: '2026-10-07', catalog: [], suppliersList: {suppliers: [], settings: {...SETTINGS_DEFAULTS}, prices: []}, jobs: []}).sales;
  assert.deepEqual(s.suite, {orders: 1, discount: 59, revenue: 531});
  assert.deepEqual(s.addressing, {orders: 1, envelopes: 2, revenue: 3});
});

// The product feed for Google Shopping: every listed product with its "from" price, print products included
test('the Google Shopping feed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-feed-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/merchant-feed.xml`);
    const xml = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /xml/);
    assert.match(xml, /xmlns:g="http:\/\/base.google.com\/ns\/1.0"/);
    assert.match(xml, /<g:id>8003<\/g:id><title>הזמנות לחתונה<\/title>/);
    assert.match(xml, /<g:price>\d+\.00 ILS<\/g:price>/);
    assert.ok((xml.match(/<item>/g) || []).length > 200);
    // a print product's page tells search engines its "from" price as a range
    const page = await (await fetch(`http://127.0.0.1:${server.address().port}/product.html?id=bentchers`)).text();
    assert.match(page, /"@type":"AggregateOffer"/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
