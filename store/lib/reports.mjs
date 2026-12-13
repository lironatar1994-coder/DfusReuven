import {recommend} from './jobs.mjs';
import {designDue} from './designs.mjs';

/* Phase 4: the reports in /admin/reports, for a date range (Israel days, both ends included).
   Cancelled orders count only as cancelled. Profit uses the supplier job when one was approved, and otherwise an
   estimate from the most profitable supplier that makes the whole order; orders no supplier makes are left out of it. */

const TZ = 'Asia/Jerusalem';
const dayOf = iso => new Date(iso).toLocaleDateString('en-CA', {timeZone: TZ});
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const round2 = v => Math.round(v * 100) / 100;
const DONE_JOB = ['accepted', 'shipped', 'ready', 'done'];
// a print line (500 business cards) counts as one pack, so packs of hundreds do not swamp the units of everything else
const unitsOf = item => item.kind === 'print' ? 1 : item.quantity;

// "הרצל 10, חולון" → "חולון"; the city field is used when the order has one (orders from 16/10/2026 on)
export function cityOf(order) {
  if (order.delivery === 'pickup') return 'איסוף מהדפוס';
  const city = (order.customer.city || String(order.customer.address || '').split(',').pop() || '').replace(/\s+/g, ' ').trim();
  return city || 'לא ידוע';
}
// buckets for the sales chart: days up to 45 days, then weeks (from Sunday), then months
function periods(from, to) {
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5) + 1;
  const unit = days <= 45 ? 'day' : days <= 400 ? 'week' : 'month';
  const keyOf = day => unit === 'day' ? day : unit === 'week' ? addDays(day, -new Date(`${day}T12:00:00Z`).getUTCDay()) : day.slice(0, 7);
  const keys = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const k = keyOf(d); if (keys.at(-1) !== k) keys.push(k); }
  return {unit, keys, keyOf};
}

export function buildReports({orders, from, to, catalog, suppliersList, jobs, vatRate = 18, hidden = new Set(), visits = null, names = {}}) {
  const vat = 1 + vatRate / 100;
  const inRange = orders.filter(o => { const d = dayOf(o.createdAt); return d >= from && d <= to; });
  const live = inRange.filter(o => o.status !== 'cancelled');
  const products = new Map(catalog.map(p => [p.id, p]));
  const suppliers = new Map(suppliersList.suppliers.map(s => [s.id, s]));
  const jobsByOrder = new Map();
  for (const j of [...jobs].sort((a, b) => a.number - b.number)) { if (!jobsByOrder.has(j.orderId)) jobsByOrder.set(j.orderId, []); jobsByOrder.get(j.orderId).push(j); }

  /* sales */
  const {unit, keys, keyOf} = periods(from, to);
  const buckets = new Map(keys.map(k => [k, {key: k, orders: 0, revenue: 0}]));
  for (const o of live) { const b = buckets.get(keyOf(dayOf(o.createdAt))); if (b) { b.orders++; b.revenue += o.total || 0; } }
  const revenue = live.reduce((sum, o) => sum + (o.total || 0), 0);
  const design = live.reduce((sum, o) => sum + designDue(o), 0);
  const sales = {unit, periods: [...buckets.values()].map(b => ({...b, revenue: round2(b.revenue)})), orders: live.length, cancelled: inRange.length - live.length, revenue: round2(revenue), design: round2(design),
    average: live.length ? round2(revenue / live.length) : 0, units: live.reduce((sum, o) => sum + o.items.reduce((s, i) => s + unitsOf(i), 0), 0),
    delivery: ['pickup', 'standard', 'express'].map(d => ({delivery: d, orders: live.filter(o => o.delivery === d).length})),
    // why orders were cancelled (the reason chosen when cancelling; older ones have none)
    cancelReasons: Object.entries(inRange.filter(o => o.status === 'cancelled').reduce((m, o) => { const r = o.cancelReason || 'לא צוין'; m[r] = (m[r] || 0) + 1; return m; }, {})).map(([reason, orders]) => ({reason, orders})).sort((a, b) => b.orders - a.orders),
    // where the orders came from: the site, or taken by the shop on the phone, on WhatsApp or at the counter
    sources: ['site', 'phone', 'whatsapp', 'shop'].map(s => { const list = live.filter(o => (o.source || 'site') === s); return {source: s, orders: list.length, revenue: round2(list.reduce((sum, o) => sum + (o.total || 0), 0))}; }),
    // the simcha set and envelope addressing: is the discount worth it, does the add-on sell
    suite: {orders: live.filter(o => o.suiteDiscount).length, discount: round2(live.reduce((sum, o) => sum + (o.suiteDiscount || 0), 0)),
      revenue: round2(live.reduce((sum, o) => sum + o.items.filter(i => i.suiteDiscount).reduce((s, i) => s + (i.total || 0), 0), 0))},
    addressing: {orders: live.filter(o => o.items.some(i => i.print?.addressCount)).length, envelopes: live.reduce((sum, o) => sum + o.items.reduce((s, i) => s + (i.print?.addressCount || 0), 0), 0),
      revenue: round2(live.reduce((sum, o) => sum + o.items.reduce((s, i) => s + (i.print?.addressCount || 0) * (i.print?.addressPrice || 0), 0), 0))}};

  /* products: units, orders and revenue per product, and what was not ordered at all. Print lines (business cards,
     flyers; not in the gift catalog) count under the category "print", with their name from the order, one pack as one unit. */
  const byProduct = new Map();
  // a free line the shop typed in (an order taken on the phone) counts under its own name
  for (const o of live) for (const item of o.items) {
    const key = item.kind === 'custom' ? `custom:${item.name}` : item.productId;
    const row = byProduct.get(key) || {productId: key, name: item.name, category: products.get(item.productId)?.category || (item.kind === 'print' ? 'print' : item.kind === 'custom' ? 'custom' : ''), units: 0, orders: 0, revenue: 0};
    row.units += unitsOf(item); row.orders++; row.revenue += item.total || 0;
    byProduct.set(key, row);
  }
  const productRows = [...byProduct.values()].map(r => ({...r, revenue: round2(r.revenue), share: revenue ? Math.round(r.revenue / revenue * 1000) / 10 : 0})).sort((a, b) => b.units - a.units || b.revenue - a.revenue);
  const byCategory = new Map();
  for (const r of productRows) { const c = byCategory.get(r.category) || {category: r.category, units: 0, revenue: 0}; c.units += r.units; c.revenue += r.revenue; byCategory.set(r.category, c); }
  const notOrdered = catalog.filter(p => !hidden.has(p.id) && !byProduct.has(p.id)).map(p => ({productId: p.id, name: p.name, category: p.category, sku: p.sku || ''}));

  /* profit: per order (the approved job, or an estimate), and per product */
  const today = dayOf(new Date().toISOString());
  const costOfLine = (s, unitPrice, qty) => (s?.vat === 'included' ? unitPrice / vat : unitPrice) * qty;
  const profitOrders = live.map(o => {
    const net = (o.total || 0) / vat, job = (jobsByOrder.get(o.id) || []).filter(j => DONE_JOB.includes(j.status)).at(-1);
    let source = 'none', cost = null, shipping = null, supplier = '', lines = null;
    if (job) {
      const s = suppliers.get(job.supplierId);
      source = 'job'; supplier = s?.name || ''; shipping = job.shippingCost || 0;
      lines = job.items.map(i => ({line: i.line, cost: costOfLine(s, i.unitPrice, i.quantity)}));
      cost = lines.reduce((sum, l) => sum + l.cost, 0);
    } else {
      const best = recommend(o, {suppliers: suppliersList.suppliers, prices: suppliersList.prices, settings: suppliersList.settings, vatRate, today}).candidates[0];
      if (best) {
        const s = suppliers.get(best.supplierId);
        source = 'estimate'; supplier = best.name; shipping = best.shippingCost || 0;
        lines = best.lines.map(l => ({line: l.line, cost: costOfLine(s, l.unitPrice, o.items[l.line].quantity)}));
        cost = lines.reduce((sum, l) => sum + l.cost, 0);
      }
    }
    const profit = cost === null ? null : net - cost - shipping;
    return {orderId: o.id, number: o.number ?? null, createdAt: o.createdAt, customer: o.customer.name, status: o.status, net: round2(net), cost: cost === null ? null : round2(cost), shipping, profit: profit === null ? null : round2(profit),
      margin: profit === null || !net ? null : Math.round(profit / net * 100), source, supplier, lines};
  });
  const known = profitOrders.filter(o => o.profit !== null);
  const sum = (list, key) => round2(list.reduce((s, x) => s + (x[key] || 0), 0));
  const profitProducts = new Map();
  for (const po of profitOrders) {
    const o = live.find(x => x.id === po.orderId), share = o.subtotal ? (o.subtotal - (o.discount || 0)) / o.subtotal : 1;
    o.items.forEach((item, i) => {
      const r = profitProducts.get(item.productId) || {productId: item.productId, name: item.name, units: 0, net: 0, cost: 0, costed: 0};
      r.units += unitsOf(item); r.net += (item.total || 0) * share / vat;
      const line = po.lines?.find(l => l.line === i);
      if (line) { r.cost += line.cost; r.costed += unitsOf(item); }
      profitProducts.set(item.productId, r);
    });
  }
  const profit = {orders: profitOrders.map(({lines, ...o}) => o).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    net: sum(known, 'net'), cost: sum(known, 'cost'), shipping: sum(known, 'shipping'), profit: sum(known, 'profit'), counted: known.length, uncounted: profitOrders.length - known.length,
    fromJobs: profitOrders.filter(o => o.source === 'job').length,
    products: [...profitProducts.values()].map(r => ({productId: r.productId, name: r.name, units: r.units, net: round2(r.net), cost: r.costed === r.units ? round2(r.cost) : null, profit: r.costed === r.units ? round2(r.net - r.cost) : null,
      margin: r.costed === r.units && r.net ? Math.round((r.net - r.cost) / r.net * 100) : null})).sort((a, b) => (b.profit ?? -1e9) - (a.profit ?? -1e9))};
  profit.margin = profit.net ? Math.round(profit.profit / profit.net * 100) : null;

  /* suppliers: the jobs sent in the range */
  const rangeJobs = jobs.filter(j => { const d = dayOf(j.createdAt); return d >= from && d <= to; });
  const supplierRows = [...suppliers.values()].map(s => {
    const list = rangeJobs.filter(j => j.supplierId === s.id), answered = list.filter(j => j.respondedAt);
    const accepted = list.filter(j => j.events.some(e => e.kind === 'accepted')).length, declined = list.filter(j => j.events.some(e => e.kind === 'declined')).length, timedOut = list.filter(j => j.timedOutAt).length;
    const owed = list.filter(j => DONE_JOB.includes(j.status)).map(j => ({...j, amount: j.supplierTotal + (j.carrier === 'supplier' ? j.shippingCost || 0 : 0)}));
    const late = list.filter(j => j.status === 'accepted' && (j.neededBy || j.expectedBy) && today > (j.neededBy || j.expectedBy)).length;
    return {supplierId: s.id, name: s.name, status: s.status, jobs: list.length, accepted, declined, timedOut, late,
      acceptRate: accepted + declined + timedOut ? Math.round(accepted / (accepted + declined + timedOut) * 100) : null,
      responseMinutes: answered.length ? Math.round(answered.reduce((m, j) => m + (Date.parse(j.respondedAt) - Date.parse(j.sentAt)) / 60000, 0) / answered.length) : null,
      amount: round2(owed.reduce((m, j) => m + j.amount, 0)), paid: round2(owed.filter(j => j.paid).reduce((m, j) => m + (j.paid.amount ?? j.amount), 0)), unpaid: round2(owed.filter(j => !j.paid).reduce((m, j) => m + j.amount, 0))};
  }).filter(r => r.jobs || r.status !== 'archived').sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
  const orderNumber = id => orders.find(o => o.id === id)?.number ?? null;
  const unpaidJobs = rangeJobs.filter(j => DONE_JOB.includes(j.status) && !j.paid).map(j => ({id: j.id, number: j.number, supplier: suppliers.get(j.supplierId)?.name || '', orderId: j.orderId, orderNumber: orderNumber(j.orderId), createdAt: j.createdAt, status: j.status, amount: round2(j.supplierTotal + (j.carrier === 'supplier' ? j.shippingCost || 0 : 0))}));

  /* cities */
  const byCity = new Map();
  for (const o of live) { const c = cityOf(o), r = byCity.get(c) || {city: c, orders: 0, revenue: 0}; r.orders++; r.revenue += o.total || 0; byCity.set(c, r); }
  const cities = [...byCity.values()].map(r => ({...r, revenue: round2(r.revenue), share: live.length ? Math.round(r.orders / live.length * 1000) / 10 : 0})).sort((a, b) => b.orders - a.orders);

  /* gaps: what is ordered without a backup supplier, and orders no single supplier makes */
  const active = new Set(suppliersList.suppliers.filter(s => s.status === 'active').map(s => s.id)), cover = new Map();
  for (const r of suppliersList.prices) if (r.active && active.has(r.supplierId)) { if (!cover.has(r.productId)) cover.set(r.productId, new Set()); cover.get(r.productId).add(r.supplierId); }
  const visible = catalog.filter(p => !hidden.has(p.id));
  const coverCount = id => cover.get(id)?.size || 0;
  const orderedGaps = productRows.filter(r => coverCount(r.productId) < 2).map(r => ({...r, suppliers: coverCount(r.productId)}));
  const noSupplier = live.filter(o => ['request_saved', 'in_review'].includes(o.status) && !(jobsByOrder.get(o.id) || []).some(j => ['sent', 'offered', ...DONE_JOB].includes(j.status)))
    .map(o => ({order: o, rec: recommend(o, {suppliers: suppliersList.suppliers, prices: suppliersList.prices, settings: suppliersList.settings, vatRate, today})}))
    .filter(x => !x.rec.candidates.length).map(({order: o, rec}) => ({orderId: o.id, number: o.number ?? null, createdAt: o.createdAt, customer: o.customer.name, uncovered: rec.uncovered.map(u => u.name), partial: rec.partial.map(p => p.name)}));
  const gaps = {counts: {none: visible.filter(p => !coverCount(p.id)).length, one: visible.filter(p => coverCount(p.id) === 1).length, ok: visible.filter(p => coverCount(p.id) >= 2).length},
    ordered: orderedGaps, orders: noSupplier};

  /* payments: what came in during the range (by the day it was marked paid) and how, and what is ready or delivered
     but not paid yet (whenever it was ordered). The amount is the order's total and its approved design hours. */
  const due = o => round2((o.total || 0) + designDue(o));
  const paidRows = orders.filter(o => o.paid && o.status !== 'cancelled' && dayOf(o.paid.at) >= from && dayOf(o.paid.at) <= to)
    .map(o => ({orderId: o.id, number: o.number ?? null, customer: o.customer.name, paidAt: o.paid.at, method: o.paid.method || 'other', amount: due(o)}))
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const methods = ['cash', 'bit', 'card', 'transfer', 'other'].map(m => { const rows = paidRows.filter(r => r.method === m); return {method: m, orders: rows.length, amount: round2(rows.reduce((s, r) => s + r.amount, 0))}; }).filter(m => m.orders || m.method !== 'other');
  const owed = orders.filter(o => !o.paid && ['ready', 'completed'].includes(o.status))
    .map(o => ({orderId: o.id, number: o.number ?? null, customer: o.customer.name, phone: o.customer.phone || '', status: o.status, since: o.updatedAt || o.createdAt, amount: due(o)}))
    .sort((a, b) => a.since.localeCompare(b.since));
  const payments = {received: round2(paidRows.reduce((s, r) => s + r.amount, 0)), count: paidRows.length, methods, rows: paidRows,
    unpaid: {amount: round2(owed.reduce((s, r) => s + r.amount, 0)), rows: owed}};

  /* visits: the storefront's steps (lib/stats.mjs: once per browser tab and day) next to the site's own orders on the
     same days, where the visits came from, and per product the views, carts and orders */
  // orders count from the first counted day, so days before the counting began do not swell the rate
  const counted = visits?.days?.[0]?.day || to, fromSite = live.filter(o => !o.source && dayOf(o.createdAt) >= counted);
  const ordersOf = id => fromSite.filter(o => o.items.some(i => i.productId === id)).length;
  const funnel = visits ? {visit: visits.steps.visit, product: visits.steps.product, cart: visits.steps.cart, checkout: visits.steps.checkout, orders: fromSite.length,
    sources: visits.sources, days: visits.days, misses: visits.misses || [],
    products: Object.entries(visits.products).map(([id, v]) => ({productId: id, name: names[id] || products.get(id)?.name || id, views: v.views, carts: v.carts, orders: ordersOf(id)})).sort((a, b) => b.views - a.views || b.carts - a.carts).slice(0, 60)} : null;

  return {from, to, sales, payments, funnel, products: {rows: productRows, categories: [...byCategory.values()].map(c => ({...c, revenue: round2(c.revenue)})).sort((a, b) => b.revenue - a.revenue), notOrdered},
    profit, suppliers: {rows: supplierRows, unpaid: unpaidJobs}, cities, gaps};
}

// "this month", "last 30 days"… as Israel days
export function rangeOf(preset, now = new Date()) {
  const today = dayOf(now.toISOString());
  if (preset === '7') return [addDays(today, -6), today];
  if (preset === '90') return [addDays(today, -89), today];
  if (preset === 'month') return [`${today.slice(0, 7)}-01`, today];
  if (preset === 'lastmonth') { const first = `${today.slice(0, 7)}-01`, end = addDays(first, -1); return [`${end.slice(0, 7)}-01`, end]; }
  if (preset === 'year') return [`${today.slice(0, 4)}-01-01`, today];
  return [addDays(today, -29), today];
}
