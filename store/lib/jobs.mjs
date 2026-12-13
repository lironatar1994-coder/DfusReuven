import crypto from 'node:crypto';
import fs from 'node:fs';
import {StoreError} from './store.mjs';
import {fieldText, rowKey, packId} from './printshop.mjs';
import {approvedFiles} from './designs.mjs';

/* Phase 2: which supplier should make an order, and the job sent to it.
   recommend() ranks the active suppliers that make the whole cart (one supplier per order, no split): the most
   profitable one that delivers by the customer's date, or the fastest one when the shop prefers speed. Profit is
   what the customer paid without VAT, minus what the supplier charges for those quantities, minus the delivery. */

// 'offered': the supplier answered with a price of its own, and the shop decides
export const JOB_STATUSES = ['sent', 'offered', 'accepted', 'declined', 'shipped', 'ready', 'done', 'cancelled'];
export const OPEN_JOB = ['sent', 'offered', 'accepted', 'shipped', 'ready'];
const round2 = v => Math.round(v * 100) / 100;
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = day => new Date(`${day}T12:00:00Z`).getUTCDay();
// Saturday is not a working day; everything else counts (holidays are handled by hand)
export function addWorkingDays(day, n) {
  let d = day, left = n;
  while (left > 0) { d = addDays(d, 1); if (weekday(d) !== 6) left--; }
  return d;
}
/* ---------- the response timer (phase 3): it runs only in the supplier's working hours ---------- */
const TZ = 'Asia/Jerusalem';
export const DEFAULT_HOURS = {0: ['08:00', '17:00'], 1: ['08:00', '17:00'], 2: ['08:00', '17:00'], 3: ['08:00', '17:00'], 4: ['08:00', '17:00'], 5: ['08:00', '13:00']};
// how many minutes Israel is ahead of UTC at a moment (2 in winter, 3 in summer)
function offsetAt(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000;
}
// a wall-clock time in Israel ("2026-10-16", "13:00") as a moment
export function israelTime(day, hm) {
  const guess = Date.parse(`${day}T${hm}:00Z`);
  return guess - offsetAt(guess - offsetAt(guess) * 60000) * 60000;
}
const israelDay = ms => new Date(ms).toLocaleDateString('en-CA', {timeZone: TZ});
// The moment `minutes` of the supplier's working hours have passed since `fromMs`. Saturday never counts, so a job
// sent on Friday after closing is due on Sunday. Holidays are not known to the site.
export function dueAfter(fromMs, hours, minutes) {
  const spans = hours || DEFAULT_HOURS;
  let left = minutes * 60000, cursor = fromMs;
  for (let i = 0; i < 30; i++) {
    const day = israelDay(cursor), span = weekday(day) === 6 ? null : spans[weekday(day)];
    if (span) {
      const start = Math.max(cursor, israelTime(day, span[0])), end = israelTime(day, span[1]);
      if (start < end) { if (left <= end - start) return start + left; left -= end - start; }
    }
    cursor = israelTime(addDays(day, 1), '00:00');
  }
  return cursor;
}
// The jobs the shop may pay for: from the supplier's approval on (some suppliers are paid before delivery). The same
// list gets the "סימון ששולם" button, the "עוד לא שולם" total and the reports' amounts.
export const PAYABLE_JOB = ['accepted', 'shipped', 'ready', 'done'];
// What needs the shop's attention: no answer in time, approved and past the expected date, or approved and not paid yet.
// the questions and answers on a job, oldest first
export const jobMessages = job => (job.events || []).filter(e => e.kind === 'question' || e.kind === 'answer').map(e => ({from: e.actor === 'supplier' ? 'supplier' : 'shop', text: e.note, at: e.at}));
// what the supplier should be paid for a job: the items, plus its own courier when it brings the order
export const jobDue = job => Math.round(((job.supplierTotal || 0) + (job.carrier === 'supplier' ? job.shippingCost || 0 : 0)) * 100) / 100;
export function jobFlags(job, now = Date.now()) {
  const today = israelDay(now), msgs = jobMessages(job);
  return {overdue: job.status === 'sent' && !!job.respondBy && Date.parse(job.respondBy) <= now,
    late: job.status === 'accepted' && !!(job.neededBy || job.expectedBy) && today > (job.neededBy || job.expectedBy),
    unpaid: PAYABLE_JOB.includes(job.status) && !job.paid,
    question: msgs.length > 0 && msgs.at(-1).from === 'supplier',
    offer: job.status === 'offered',
    // the supplier's own ready day brings the order after the customer's date
    missesDate: job.status === 'accepted' && !!job.neededBy && !!job.expectedBy && job.expectedBy > job.neededBy,
    invoiceOff: !!job.invoice && Number.isFinite(job.invoice.amount) && Math.abs(job.invoice.amount - jobDue(job)) > 1};
}

/* ---------- design-and-print lines (kind 'print', from 16/10/2026): business cards, flyers… ---------- */
// A print line keeps its own option labels; the pack unit, template and field names come from print-products.json.
let printBook = null;
const printFile = () => printBook ??= (() => { try { return JSON.parse(fs.readFileSync(new URL('../print-products.json', import.meta.url), 'utf8')); } catch { return {products: [], fonts: []}; } })();
const printProduct = id => printFile().products.find(p => p.id === id) || null;
const fontLabel = id => printFile().fonts?.find(f => f.id === id)?.label || '';
export const isPrintItem = item => item?.kind === 'print';
export const PRINT_METHOD = {template: 'עיצוב מוכן', upload: 'קובץ של הלקוח', custom: 'עיצוב אישי'};
// A print line in words: the options ("9×5 ס״מ · כרומו 350 · שני צדדים · למינציה מט"), the pack ("500 כרטיסים") and how it was designed.
export function printSpec(item) {
  const product = printProduct(item.productId), o = item.options || {}, p = item.print || {};
  const options = (product ? product.groups.map(g => g.id) : ['size', 'paper', 'sides', 'finish']).map(id => o[`${id}Label`] || '').filter(Boolean);
  const order = product ? product.fields.map(f => f.id) : [];
  const fields = p.method === 'template' ? Object.entries(p.fields || {}).filter(([, v]) => v).sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([id, value]) => { const f = product?.fields.find(x => x.id === id); return {id, label: f?.label || id, value: fieldText(f, value)}; }).filter(f => f.value) : [];
  if (p.addresses) fields.push({id: 'addresses', label: `כתובות על המעטפות (${p.addressCount || p.addresses.split('\n').length})`, value: p.addresses});
  // gold foil and a printed sample read among the options
  if (p.foil) options.push(p.foilFrame ? 'הטבעת זהב בשמות, במסגרת ובקישוטים' : 'הטבעת זהב בשמות');
  if (p.sample) options.push('דוגמה מודפסת אחת');
  const unit = product?.unit || '';
  return {options, optionsText: options.join(' · '), unit, pack: p.sample ? 'דוגמה אחת' : unit ? `${item.quantity} ${unit}` : String(item.quantity), method: p.method || '', methodLabel: PRINT_METHOD[p.method] || '',
    template: p.method === 'template' ? [product?.templates.find(t => t.id === p.template)?.label || p.template || '', p.font ? `גופן ${fontLabel(p.font) || p.font}` : ''].filter(Boolean).join(' · ') : '', color: p.method === 'template' ? p.color || '' : '', fields,
    style: p.style || '', brief: p.brief || '', hourly: p.hourly || 0};
}
// A print line's files: what a template rendered (front, back) and the customer's print files are print files; a brief's
// files (a logo, an example) are only references for the design.
export const printFileKind = item => item.print?.method === 'custom' ? 'reference' : 'print';
// the approved sketch of a line Michal designed (phase 4)
const sketchOf = (order, line) => approvedFiles((order.designs || []).find(d => d.line === line));
export function printFileName(item, k) {
  const files = item.files || [];
  // a template's files: front, back, and the gold foil's mask last when there is foil
  if (item.print?.method === 'template') { const foil = !!item.print.foil, sides = files.length - (foil ? 1 : 0); return foil && k === files.length - 1 ? 'foil' : k === 0 ? 'front' : k === 1 && sides === 2 ? 'back' : `side-${k + 1}`; }
  return files[k]?.name || `file-${k + 1}`;
}

export const priceAt = (row, qty) => { const tier = (row.tiers || []).filter(t => qty >= t.min).sort((a, b) => b.min - a.min)[0]; return tier ? tier.price : row.price; };

// tried: suppliers that already declined this order or did not answer in time (they go last); stats: approval rates
// repeat: the suppliers that made this customer's earlier order of the same products ({supplierId: {number, at}}); they come
// first among those that make it in time, so a reorder looks the same
export function recommend(order, {suppliers, prices, settings, vatRate = 18, today, tried = new Set(), stats = {}, repeat = {}}) {
  const vat = 1 + vatRate / 100;
  // a print line is priced by the supplier per pack: its row is the combination and pack ("2.lam@500")
  const sizeOfItem = item => { if (!isPrintItem(item)) return item.options?.size || ''; const product = printProduct(item.productId); return product ? packId(rowKey(product, item.options || {}), item.quantity) : ''; };
  const items = order.items.map((item, line) => ({line, productId: item.productId, sizeId: sizeOfItem(item), pack: isPrintItem(item), color: isPrintItem(item) ? '' : item.options?.color || '', quantity: item.quantity, name: item.name, sizeLabel: item.options?.sizeLabel || '', designOnly: !!item.designOnly}))
    .filter(it => !it.designOnly);
  const rows = new Map(prices.filter(r => r.active).map(r => [`${r.supplierId}|${r.productId}|${r.sizeId}`, r]));
  const revenue = (order.total || 0) / vat;
  const destination = order.delivery === 'pickup' ? 'shop' : 'customer';
  const neededBy = order.customer?.neededBy || null;
  const covered = items.map(() => 0), candidates = [], partial = [];
  for (const s of suppliers) {
    if (s.status !== 'active') continue;
    const lines = [], missing = [];
    for (const it of items) {
      const r = rows.get(`${s.id}|${it.productId}|${it.sizeId}`);
      // the supplier must make this size, and the colour or fabric the customer picked
      if (!r || (r.options && it.color && !r.options.includes(it.color))) { missing.push(it.line); continue; }
      covered[it.line]++;
      const unit = it.pack ? r.price / it.quantity : priceAt(r, it.quantity), total = it.pack ? r.price : unit * it.quantity;
      lines.push({line: it.line, unitPrice: round2(unit), total: round2(total), cost: s.vat === 'included' ? total / vat : total, productionDays: r.productionDays ?? s.productionDays});
    }
    if (missing.length) { if (lines.length) partial.push({supplierId: s.id, name: s.name, missing}); continue; }
    const carrier = s.courier === 'own' ? 'supplier' : 'ours';
    const shippingCost = carrier === 'supplier' ? (s.courierCost ?? 0) : settings.ourCourierCost;
    const courierDays = carrier === 'supplier' ? (s.courierDays ?? 1) : settings.ourCourierDays;
    const productionDays = Math.max(...lines.map(l => l.productionDays));
    const arrival = addWorkingDays(today, productionDays + courierDays);
    const cost = lines.reduce((sum, l) => sum + l.cost, 0), profit = revenue - cost - shippingCost;
    candidates.push({supplierId: s.id, name: s.name, city: s.city, carrier, destination, supplierTotal: round2(lines.reduce((sum, l) => sum + l.total, 0)), cost: round2(cost), shippingCost,
      profit: round2(profit), pct: revenue ? Math.round(profit / revenue * 100) : 0, productionDays, courierDays, readyBy: addWorkingDays(today, productionDays), arrival, meetsDate: !neededBy || arrival <= neededBy, priority: s.priority || 0,
      tried: tried.has(s.id), acceptRate: stats[s.id]?.acceptRate ?? null, repeat: repeat[s.id] || null,
      lines: lines.map(({cost: _, ...l}) => l)});
  }
  // ties: the faster arrival, then whoever approves more of its jobs, then the shop's own priority
  const reliable = (a, b) => (b.acceptRate ?? -1) - (a.acceptRate ?? -1) || b.priority - a.priority;
  const byProfit = (a, b) => b.profit - a.profit || a.arrival.localeCompare(b.arrival) || reliable(a, b);
  const bySpeed = (a, b) => a.arrival.localeCompare(b.arrival) || b.profit - a.profit || reliable(a, b);
  candidates.sort((a, b) => Number(a.tried) - Number(b.tried) || Number(b.meetsDate) - Number(a.meetsDate) || Number(!!b.repeat) - Number(!!a.repeat) || (settings.pickMode === 'speed' ? bySpeed : byProfit)(a, b));
  return {mode: settings.pickMode === 'speed' ? 'speed' : 'profit', revenue: round2(revenue), destination, neededBy, candidates, partial,
    uncovered: items.filter(it => !covered[it.line]).map(it => ({line: it.line, name: it.name, sizeLabel: it.sizeLabel, color: it.color}))};
}

// What a job carries: a snapshot of the order lines with the supplier's prices and the files, and where it goes.
// A print line goes with its options in place of colour and size, its filled-in texts, and its print files (front and
// back of a template, or the customer's own files). A brief's reference files stay with the shop: they are not for printing.
// rules: the supplier's standing notes for the products in the job ([{productId, text}])
export function buildJob(order, candidate, {supplier, business, note = '', rules = []}) {
  if (!candidate) throw new StoreError('הספק הזה לא מייצר את כל הפריטים בהזמנה', 409);
  const byLine = new Map(candidate.lines.map(l => [l.line, l]));
  // a design-only line (the logo) stays with the shop
  const items = order.items.map((item, line) => [item, line]).filter(([item]) => !item.designOnly).map(([item, line]) => {
    const prices = {unitPrice: byLine.get(line).unitPrice, total: byLine.get(line).total};
    if (isPrintItem(item)) {
      const spec = printSpec(item);
      return {line, productId: item.productId, kind: 'print', name: item.name, sku: item.sku || '', image: item.image || '', sizeLabel: spec.optionsText, color: '', quantity: item.quantity,
        options: spec.options, pack: spec.pack, method: spec.method, methodLabel: spec.methodLabel, template: spec.template, fields: spec.fields.map(({id, label, value}) => ({id, label, value})),
        text: '', texts: spec.fields.map(f => f.value), print: null, ...prices,
        files: [...(printFileKind(item) === 'print' ? (item.files || []).map((f, k) => ({id: f.id, kind: 'print', name: printFileName(item, k)}))
          : sketchOf(order, line).map((f, k) => ({id: f.id, kind: 'print', name: `design-${k + 1}`}))),
          ...(item.print?.extras || []).map(f => ({id: f.id, kind: 'print', name: f.kind === 'cards' ? 'all-cards' : 'envelopes'}))]};
    }
    return {line, productId: item.productId, name: item.name, sku: item.sku || '', image: item.image || '', sizeLabel: item.options?.sizeLabel || '', color: item.options?.color || '', quantity: item.quantity,
      text: item.text || '', texts: (item.design?.texts || []).map(t => t.text), print: item.design?.print || null, ...prices,
      files: [...(item.design?.preview ? [{id: item.design.preview.id, kind: 'print', name: `print-${line + 1}`}] : []), ...(item.files || []).map((f, k) => ({id: f.id, kind: 'photo', name: f.name || `photo-${k + 1}`}))]};
  });
  const carrier = candidate.carrier, destination = candidate.destination;
  // a supplier with its own courier gets the customer's name, address and phone; without one, nothing about the customer
  const shipTo = carrier === 'ours' ? null : destination === 'shop'
    ? {name: business.name, address: business.address, phone: business.phoneDisplay || business.phone}
    : {name: order.customer.name, address: order.customer.address, phone: order.customer.phone};
  return {orderId: order.id, supplierId: supplier.id, carrier, destination, shipTo, items, supplierTotal: candidate.supplierTotal, shippingCost: candidate.shippingCost,
    neededBy: order.customer?.neededBy || null, expectedBy: candidate.arrival, readyBy: candidate.readyBy || null, courierDays: candidate.courierDays ?? null,
    rules: rules.map(r => ({productId: r.productId || '', product: r.productId ? order.items.find(i => i.productId === r.productId)?.name || '' : '', text: r.text})),
    repeatOf: candidate.repeat ? {number: candidate.repeat.number, at: candidate.repeat.at} : null,
    note: String(note || '').trim().slice(0, 1000), token: crypto.randomBytes(24).toString('hex')};
}

// The supplier's own price for the whole job: each line's share of it, in agorot, adding up to the new total exactly.
export function scaleItems(items, total) {
  const was = items.reduce((sum, i) => sum + i.total, 0) || 1;
  let left = Math.round(total * 100);
  return items.map((item, k) => {
    const cents = k === items.length - 1 ? left : Math.round(item.total / was * total * 100);
    left -= cents;
    return {...item, total: cents / 100, unitPrice: round2(cents / 100 / (item.quantity || 1))};
  });
}
// What an update changed on each line, for the supplier to see: texts before and after, and a new file.
export function jobChanges(before, after) {
  const lines = {};
  after.forEach((item, k) => {
    const old = before[k] || {}, diff = {};
    if ((old.text || '') !== (item.text || '')) diff.text = {from: old.text || '', to: item.text || ''};
    const fields = (item.fields || []).map((f, i) => ({label: f.label, from: old.fields?.[i]?.value ?? '', to: f.value})).filter(f => f.from !== f.to);
    if (fields.length) diff.fields = fields;
    if (JSON.stringify((old.files || []).filter(f => f.kind === 'print').map(f => f.id)) !== JSON.stringify(item.files.filter(f => f.kind === 'print').map(f => f.id))) diff.file = true;
    if (Object.keys(diff).length) lines[item.line] = diff;
  });
  return lines;
}
// a day the supplier picks: from today, up to `max` days ahead, and not a Saturday
export function supplierDay(value, today, max, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`))) throw new StoreError(`בחרו ${label}`);
  if (value < today || value > addDays(today, max)) throw new StoreError(`${label}: מהיום ועד ${max} ימים קדימה`);
  if (weekday(value) === 6) throw new StoreError(`${label}: לא בשבת`);
  return value;
}
// the hours the shop's courier may come: "14:00" to "17:00" on a working day
export function pickupWindow(raw, today) {
  if (!raw || typeof raw !== 'object') throw new StoreError('בחרו מתי אפשר לאסוף');
  const day = supplierDay(raw.day, today, 14, 'יום האיסוף'), hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!hm.test(raw.from || '') || !hm.test(raw.to || '') || raw.from >= raw.to) throw new StoreError('שעות האיסוף: שעת הסיום אחרי שעת ההתחלה');
  return {day, from: raw.from, to: raw.to};
}

// What the supplier's job page shows: no order number, no customer price, no customer details unless it delivers.
// a mark ("נמסר לשליח", "מוכן לאיסוף") the supplier can still take back, for two minutes
export const UNDO_MS = 120000;
export function undoUntil(job, now = Date.now()) {
  if (!['shipped', 'ready'].includes(job.status)) return null;
  const e = (job.events || []).at(-1);
  if (!e || e.kind !== job.status || e.actor !== 'supplier') return null;
  const until = Date.parse(e.at) + UNDO_MS;
  return until > now ? new Date(until).toISOString() : null;
}
// portal: the supplier's link to all its jobs, when it has one; publicUrl: the site, for the thank-you note in the package
export function supplierView(job, {supplier, business, portal = null, publicUrl = ''}) {
  return {number: job.number, status: job.status, createdAt: job.createdAt, sentAt: job.sentAt, respondedAt: job.respondedAt, respondBy: job.respondBy, neededBy: job.neededBy, expectedBy: job.expectedBy,
    invoice: job.invoice ? {name: job.invoice.name, at: job.invoice.at, amount: job.invoice.amount ?? null} : null, due: jobDue(job), messages: jobMessages(job),
    carrier: job.carrier, destination: job.destination, shipTo: job.shipTo, note: job.note, declineReason: job.declineReason, tracking: job.tracking,
    offer: job.offer ? {price: job.offer.price, note: job.offer.note, status: job.offer.status, at: job.offer.at} : null, readyBy: job.readyBy, pickup: job.pickup,
    revision: job.revision || 1, changes: job.changes || null, rules: (job.rules || []).map(r => ({product: r.product, text: r.text})), repeatOf: job.repeatOf || null,
    // where the shop's courier collects it, and the payment once the shop made it
    supplier: {name: supplier.name, vat: supplier.vat, hours: supplier.hours || DEFAULT_HOURS, address: [supplier.address, supplier.city].filter(Boolean).join(', ')},
    paid: job.paid ? {at: job.paid.at, amount: job.paid.amount, method: job.paid.method, ref: job.paid.ref} : null,
    photos: (job.photos || []).map(p => ({id: p.id, at: p.at})), updatedAt: job.updatedAt, undoUntil: undoUntil(job), portal: portal ? `/supplier/${portal}` : null, shop: {name: business.name, phone: business.phoneDisplay || business.phone, whatsapp: business.whatsapp, address: business.address, site: publicUrl.replace(/^https?:\/\/(www\.)?/, '')},
    items: job.items.map(({productId, unitPrice, total, ...item}) => ({...item, unitPrice, total, files: item.files.map(f => ({id: f.id, kind: f.kind, name: f.name}))})),
    supplierTotal: job.supplierTotal};
}

// The supplier's moves on its page, and what each one allows next.
export const SUPPLIER_ACTIONS = {
  accept: {from: ['sent', 'offered'], to: 'accepted'},
  offer: {from: ['sent'], to: 'offered'},
  decline: {from: ['sent', 'offered'], to: 'declined'},
  date: {from: ['accepted'], to: 'accepted'},
  pickup: {from: ['ready'], to: 'ready', carrier: 'ours'},
  undo: {from: ['shipped', 'ready'], to: 'accepted'},
  shipped: {from: ['accepted'], to: 'shipped', carrier: 'supplier'},
  ready: {from: ['accepted'], to: 'ready', carrier: 'ours'},
};
