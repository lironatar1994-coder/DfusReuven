import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildReports, cityOf, rangeOf} from '../lib/reports.mjs';
import {customerData} from '../lib/store.mjs';
import {SETTINGS_DEFAULTS} from '../lib/suppliers.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
const mug = (quantity, extra = {}) => ({productId: 'mug-classic', name: 'ספל לבן קלאסי', quantity, total: 49 * quantity, options: {color: 'לבן', size: '', sizeLabel: ''}, ...extra});
const order = (id, day, items, extra = {}) => {
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  return {id, createdAt: `${day}T09:00:00.000Z`, status: 'in_review', delivery: 'standard', customer: {name: `לקוח ${id}`, phone: '050', address: 'הרצל 1, חולון'}, items, subtotal, discount: 0, shipping: 0, total: subtotal, ...extra};
};
const supplier = (id, extra = {}) => ({id, name: `ספק ${id}`, city: 'בני ברק', status: 'active', courier: 'own', courierCost: 20, courierDays: 1, productionDays: 2, vat: 'before', priority: 0, ...extra});
const suppliersList = {suppliers: [supplier('a'), supplier('b')], settings: {...SETTINGS_DEFAULTS},
  prices: [{supplierId: 'a', productId: 'mug-classic', sizeId: '', price: 16, tiers: [], options: null, active: true, productionDays: null},
    {supplierId: 'b', productId: 'mug-classic', sizeId: '', price: 18, tiers: [], options: null, active: true, productionDays: null},
    {supplierId: 'a', productId: 'wood-magnet', sizeId: '', price: 9, tiers: [], options: null, active: true, productionDays: null}]};

test('cities come from the city field, else the end of the address', () => {
  assert.equal(cityOf({delivery: 'standard', customer: {city: ' רמת  גן ', address: 'x'}}), 'רמת גן');
  assert.equal(cityOf({delivery: 'standard', customer: {address: 'הרצל 10, חולון'}}), 'חולון');
  assert.equal(cityOf({delivery: 'pickup', customer: {address: ''}}), 'איסוף מהדפוס');
  assert.equal(customerData({name: 'א', phone: '0501234567', email: '', address: 'הרצל 1, חולון', city: 'חולון'}, true).city, 'חולון');
  assert.equal('city' in customerData({name: 'א', phone: '0501234567', email: '', city: 'חולון'}, false), false, 'a pickup order keeps no city');
  const [from, to] = rangeOf('lastmonth', new Date('2026-03-10T10:00:00Z'));
  assert.deepEqual([from, to], ['2026-02-01', '2026-02-28']);
});

test('the reports: sales by day, products, profit from jobs and estimates, suppliers, cities and gaps', () => {
  const orders = [
    order('O1', '2026-10-01', [mug(2)]),
    order('O2', '2026-10-01', [mug(1)], {delivery: 'pickup', customer: {name: 'לקוח O2', phone: '050', address: ''}}),
    order('O3', '2026-10-03', [mug(4), {productId: 'night-lamp', name: 'מנורת לילה', quantity: 1, total: 59, options: {color: 'לבן', size: ''}}], {customer: {name: 'לקוח O3', phone: '050', address: 'א, רמת גן', city: 'רמת גן'}}),
    order('O4', '2026-10-04', [mug(3)], {status: 'cancelled'}),
    order('O5', '2026-09-20', [mug(9)]),
  ];
  const jobs = [{id: 'job-1001', number: 1001, orderId: 'O1', supplierId: 'b', status: 'done', carrier: 'supplier', supplierTotal: 36, shippingCost: 20, createdAt: '2026-10-01T10:00:00.000Z', sentAt: '2026-10-01T10:00:00.000Z', respondedAt: '2026-10-01T10:30:00.000Z',
    items: [{line: 0, unitPrice: 18, quantity: 2}], events: [{kind: 'sent'}, {kind: 'accepted'}], paid: null, timedOutAt: null}];
  const r = buildReports({orders, from: '2026-10-01', to: '2026-10-07', catalog, suppliersList, jobs});
  assert.equal(r.sales.unit, 'day'); assert.equal(r.sales.periods.length, 7);
  assert.equal(r.sales.orders, 3); assert.equal(r.sales.cancelled, 1); assert.equal(r.sales.revenue, 98 + 49 + 196 + 59);
  assert.deepEqual(r.sales.periods.slice(0, 3).map(p => p.orders), [2, 0, 1]);
  assert.equal(r.products.rows[0].productId, 'mug-classic'); assert.equal(r.products.rows[0].units, 7);
  assert.ok(r.products.notOrdered.some(p => p.productId === 'wood-magnet'));
  // O1 from its job (b, 36 + 20 shipping); O2 an estimate from a (16, 20 shipping); O3 has no supplier for the lamp
  const o1 = r.profit.orders.find(o => o.orderId === 'O1'), o2 = r.profit.orders.find(o => o.orderId === 'O2'), o3 = r.profit.orders.find(o => o.orderId === 'O3');
  assert.deepEqual([o1.source, o1.supplier, o1.cost, o1.shipping], ['job', 'ספק b', 36, 20]);
  assert.equal(o1.profit, Math.round((98 / 1.18 - 36 - 20) * 100) / 100);
  assert.deepEqual([o2.source, o2.supplier, o2.cost], ['estimate', 'ספק a', 16]);
  assert.deepEqual([o3.source, o3.profit], ['none', null]);
  assert.equal(r.profit.counted, 2); assert.equal(r.profit.uncounted, 1); assert.equal(r.profit.fromJobs, 1);
  assert.equal(r.profit.products.find(p => p.productId === 'night-lamp').cost, null);
  const b = r.suppliers.rows.find(x => x.supplierId === 'b');
  assert.deepEqual([b.jobs, b.accepted, b.acceptRate, b.responseMinutes, b.amount, b.unpaid], [1, 1, 100, 30, 56, 56]);
  assert.deepEqual(r.cities.map(c => [c.city, c.orders]), [['חולון', 1], ['איסוף מהדפוס', 1], ['רמת גן', 1]]);
  assert.deepEqual(r.gaps.ordered.map(g => [g.productId, g.suppliers]), [['night-lamp', 0]]);
  assert.deepEqual(r.gaps.orders.map(o => [o.orderId, o.uncovered]), [['O3', ['מנורת לילה']]]);
  // a long range groups by week
  assert.equal(buildReports({orders, from: '2026-01-01', to: '2026-10-07', catalog, suppliersList, jobs}).sales.unit, 'week');
});
