import crypto from 'node:crypto';
import {StoreError} from './store.mjs';

/* Custom design (phase 4, 16/10/2026). Every cart line that Michal designs (the "עיצוב אישי" way of a print product,
   and the logo and branding product) becomes a design task on its order:
     new -> estimate (Michal set the hours; the customer approves them on a private page) -> working
         -> proof (a sketch waits on the customer's page) -> approved, or changes -> proof again …
   Graphic work is charged by the approved hours, apart from the print price. The approved sketch becomes the line's
   print file, so a job to a supplier carries it like any print file. Lives on the order (order.designs). */

export const DESIGN_STATUS = {new: 'חדש', estimate: 'מחכה לאישור השעות', working: 'בעבודה', proof: 'סקיצה אצל הלקוח', changes: 'ביקשו תיקון', approved: 'אושר', cancelled: 'בוטל'};
export const OPEN_DESIGN = ['new', 'estimate', 'working', 'proof', 'changes'];
// the same steps in the customer's words, on their design page
const CUSTOMER_STATUS = {new: 'התקבל', estimate: 'מחכה לאישור שלכם', working: 'בעבודה', proof: 'מחכה לאישור שלכם', changes: 'בתיקון', approved: 'אושר', cancelled: 'בוטל'};
// what waits on the shop (the others wait on the customer)
export const SHOP_TURN = ['new', 'working', 'changes'];
const now = () => new Date().toISOString();

export const needsDesign = item => item?.kind === 'print' && item.print?.method === 'custom';
export function designTasks(items) {
  return items.flatMap((item, line) => needsDesign(item) ? [{id: `d${crypto.randomBytes(4).toString('hex')}`, line, status: 'new', token: crypto.randomBytes(24).toString('hex'),
    hours: null, hourly: item.print.hourly || 100, rounds: [], createdAt: now(), updatedAt: now(), history: [{at: now(), status: 'new', by: 'customer'}]}] : []);
}
function move(design, status, by, note = '') {
  design.status = status; design.updatedAt = now();
  design.history = [...(design.history || []), {at: design.updatedAt, status, by, ...(note ? {note} : {})}].slice(-80);
}
export function findDesign(orders, id) {
  for (const order of orders) { const design = (order.designs || []).find(d => d.id === id); if (design) return {order, design}; }
  throw new StoreError('העיצוב לא נמצא', 404);
}
export function designByToken(orders, token) {
  if (typeof token === 'string' && /^[0-9a-f]{48}$/.test(token)) for (const order of orders) { const design = (order.designs || []).find(d => d.token === token); if (design) return {order, design}; }
  throw new StoreError('הקישור לא נמצא. בקשו מאיתנו קישור חדש', 404);
}
export const designCost = design => design.hours ? Math.round(design.hours * design.hourly * 100) / 100 : 0;
// graphic work is owed once the hours are agreed (the customer approved them, or the work went on to sketches)
export const CHARGED = ['working', 'proof', 'changes', 'approved'];
export const designDue = order => Math.round((order.designs || []).filter(d => CHARGED.includes(d.status)).reduce((sum, d) => sum + designCost(d), 0) * 100) / 100;
// the sketch the customer approved: the line's print files from now on
export const approvedFiles = design => design?.status === 'approved' ? design.rounds.at(-1)?.files || [] : [];

// the shop's moves: the hours ahead, a sketch, or a status agreed on the phone
export function shopAction(design, raw, files = []) {
  if (raw?.action === 'estimate') {
    const hours = Number(raw.hours);
    if (!Number.isFinite(hours) || hours < .5 || hours > 200 || hours * 2 !== Math.round(hours * 2)) throw new StoreError('שעות העבודה: מחצי שעה עד 200, בחצאי שעות');
    if (['proof', 'approved', 'cancelled'].includes(design.status)) throw new StoreError('אי אפשר לשנות את השעות בשלב הזה', 409);
    design.hours = hours; design.hoursApprovedAt = null;
    return move(design, 'estimate', 'shop', `${hours} שעות`);
  }
  if (raw?.action === 'proof') {
    if (['approved', 'cancelled'].includes(design.status)) throw new StoreError('העיצוב כבר סגור', 409);
    if (!files.length || files.length > 6) throw new StoreError('צרפו סקיצה אחת עד שש');
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 1000) : '';
    design.rounds = [...design.rounds, {at: now(), files, ...(note ? {note} : {})}];
    return move(design, 'proof', 'shop', `סקיצה ${design.rounds.length}`);
  }
  if (raw?.action === 'status') {
    if (!['working', 'approved', 'cancelled'].includes(raw.status)) throw new StoreError('הסטטוס אינו תקין');
    if (raw.status === 'approved' && !design.rounds.length) throw new StoreError('אין עדיין סקיצה לאשר', 409);
    if (raw.status === 'approved') { const last = design.rounds.at(-1); last.answer = 'approved'; last.answeredAt = now(); last.by = 'shop'; }
    if (raw.status === 'working' && design.status === 'estimate') design.hoursApprovedAt = now();
    return move(design, raw.status, 'shop', 'לפי שיחה עם הלקוח');
  }
  throw new StoreError('פעולה לא מוכרת');
}
// the customer's answers on the private page
export function customerAction(design, raw) {
  if (raw?.action === 'hours') {
    if (design.status !== 'estimate') throw new StoreError('ההצעה הזאת כבר לא פתוחה. רעננו את הדף', 409);
    design.hoursApprovedAt = now();
    return move(design, 'working', 'customer');
  }
  if (raw?.action === 'approve' || raw?.action === 'changes') {
    if (design.status !== 'proof') throw new StoreError('הסקיצה הזאת כבר לא פתוחה. רעננו את הדף', 409);
    const last = design.rounds.at(-1);
    if (raw.action === 'changes') {
      const comment = typeof raw.comment === 'string' ? raw.comment.trim() : '';
      if (comment.length < 2 || comment.length > 1500) throw new StoreError('כתבו מה לשנות (עד 1500 תווים)');
      Object.assign(last, {answer: 'changes', comment, answeredAt: now()});
      return move(design, 'changes', 'customer');
    }
    Object.assign(last, {answer: 'approved', answeredAt: now()});
    return move(design, 'approved', 'customer');
  }
  throw new StoreError('פעולה לא מוכרת');
}

// what the customer's page shows: the line, the hours, the sketches and the answers; nothing internal
export function proofView(order, design, business) {
  const item = order.items[design.line] || {};
  const o = item.options || {};
  const options = Object.keys(o).filter(k => k.endsWith('Label') && o[k]).map(k => o[k]);
  return {status: design.status, statusLabel: CUSTOMER_STATUS[design.status], product: item.name || '', image: item.image || '', options, style: item.print?.style || '', brief: item.print?.brief || '',
    hours: design.hours, hourly: design.hourly, cost: designCost(design), hoursApproved: !!design.hoursApprovedAt, orderNumber: order.number || null,
    customer: String(order.customer?.name || '').trim(),
    rounds: design.rounds.map((r, i) => ({n: i + 1, at: r.at, note: r.note || '', files: r.files.map(({id, token, name, type}) => ({id, token, name, type})), answer: r.answer || null, comment: r.comment || ''})),
    shop: {name: business.name, phone: business.phoneDisplay || business.phone || '', whatsapp: business.whatsapp || ''}};
}
// the admin's list: every design with its order's customer and line
export function designList(orders) {
  return orders.flatMap(order => (order.designs || []).map(design => {
    const item = order.items[design.line] || {};
    return {...design, cost: designCost(design), orderId: order.id, orderNumber: order.number || null, orderStatus: order.status, createdAt: design.createdAt || order.createdAt,
      customer: {name: order.customer?.name || '', phone: order.customer?.phone || '', email: order.customer?.email || ''},
      item: {name: item.name || '', productId: item.productId || '', image: item.image || '', quantity: item.quantity, options: item.options || {}, print: item.print || {}, files: item.files || [], designOnly: !!item.designOnly}};
  })).sort((a, b) => (OPEN_DESIGN.includes(b.status) - OPEN_DESIGN.includes(a.status)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
