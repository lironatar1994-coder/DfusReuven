import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import '../assets/js/pricing.js';

const {unitPrice, tierFor} = globalThis.DR_PRICING;

// shipping: regular, free from this order total, express (the landing pages quote the same numbers)
export const SHIPPING = {standard: 29, freeFrom: 199, express: 49};
export class StoreError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const token = () => crypto.randomBytes(24).toString('hex');
export const money = amount => Math.round(amount * 100) / 100;
export const validEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export function field(value, label, max = 100, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new StoreError(`מלאו ${label} תקין`);
  return value.trim();
}
export function customerData(raw, shipping = false) {
  if (!raw || typeof raw !== 'object') throw new StoreError('מלאו פרטי קשר');
  const name = field(raw.name, 'שם', 100);
  const phone = field(raw.phone, 'טלפון', 24);
  if (!/^(?:\+972|0)[\d -]{8,16}$/.test(phone) || phone.replace(/\D/g, '').length < 9) throw new StoreError('מספר הטלפון אינו תקין');
  const email = field(raw.email, 'אימייל', 254, false);
  if (email && !validEmail(email)) throw new StoreError('כתובת האימייל אינה תקינה');
  // optional "needed by" date: a real calendar day from today up to a year ahead
  const neededBy = typeof raw.neededBy === 'string' ? raw.neededBy.trim() : '';
  if (neededBy) {
    const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
    const date = new Date(`${neededBy}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(neededBy) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== neededBy || neededBy < today || date - new Date(`${today}T12:00:00Z`) > 366 * 864e5) throw new StoreError('התאריך שבחרתם אינו תקין');
  }
  // the city also on its own (from 16/10/2026), for the cities report
  const city = shipping ? field(raw.city || '', 'עיר', 80, false) : '';
  return {name, phone, email, address: field(raw.address || '', 'כתובת למשלוח', 250, shipping), ...(city ? {city} : {}), notes: field(raw.notes || '', 'הערות', 1000, false), ...(neededBy ? {neededBy} : {})};
}
export const verifiedFile = (file, uploads) => {
  const saved = typeof file?.id === 'string' && Object.hasOwn(uploads, file.id) ? uploads[file.id] : null;
  if (!saved || saved.token !== file.token) throw new StoreError('קובץ חסר או אינו שייך לבקשה. העלו אותו מחדש');
  return {id: file.id, token: saved.token, name: saved.name, type: saved.type};
};
const FONTS = ['rubik', 'secular', 'frank', 'amatic', 'suez'];
const HEX = /^#[0-9a-f]{6}$/i;
const inRange = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
// The designer's output: the print file it rendered, plus how each photo and text was placed, so the shop can redo it.
export function designData(raw, files, uploads) {
  if (raw === undefined || raw === null) return null;
  const bad = () => new StoreError('נתוני העיצוב אינם תקינים. פתחו את העיצוב ושמרו אותו מחדש');
  if (typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1 || JSON.stringify(raw).length > 12000) throw bad();
  const preview = verifiedFile(raw.preview, uploads);
  const print = raw.print;
  if (!print || !inRange(print.w, .5, 500) || !inRange(print.h, .5, 500) || !['rect', 'circle', 'heart'].includes(print.shape)) throw bad();
  if (!Number.isInteger(raw.layout) || raw.layout < 1 || raw.layout > 9 || !HEX.test(raw.bg || '')) throw bad();
  if (!Array.isArray(raw.cells) || raw.cells.length > 9 || !Array.isArray(raw.texts) || raw.texts.length > 8) throw bad();
  const cells = raw.cells.map(c => {
    if (!c || !Number.isInteger(c.file) || c.file < -1 || c.file >= files.length || !inRange(c.x, -3, 3) || !inRange(c.y, -3, 3) || !inRange(c.zoom, .1, 10) || !['fill', 'fit'].includes(c.fit) || ![0, 90, 180, 270].includes(c.rotate)) throw bad();
    return {file: c.file, x: c.x, y: c.y, zoom: c.zoom, fit: c.fit, rotate: c.rotate};
  });
  const texts = raw.texts.map(t => {
    if (!t || !FONTS.includes(t.font) || !HEX.test(t.color || '') || !inRange(t.size, .01, 1) || !inRange(t.x, 0, 1) || !inRange(t.y, 0, 1) || !['none', 'stroke', 'shadow'].includes(t.effect)) throw bad();
    if (t.rotate !== undefined && !inRange(t.rotate, -180, 180)) throw bad();
    return {text: field(t.text, 'טקסט בעיצוב', 80), font: t.font, color: t.color, size: t.size, x: t.x, y: t.y, effect: t.effect, ...(t.rotate ? {rotate: t.rotate} : {})};
  });
  return {v: 1, preview, print: {w: print.w, h: print.h, shape: print.shape, turned: print.turned === true}, layout: raw.layout, bg: raw.bg, cells, texts};
}
// coupons: resolves a code to its discount ({kind, value}) or throws; without it, WELCOME10 (10%) is the only code
export function quote(catalog, raw, uploads = {}, requireDesign = true, printShop = null, coupons = null) {
  if (!raw || !Array.isArray(raw.items) || !raw.items.length || raw.items.length > 50) throw new StoreError('הסל ריק או גדול מדי');
  const items = raw.items.map(line => {
    // design-and-print products (lib/printshop.mjs) are priced per pack and checked there
    const printed = printShop?.line(line, uploads, requireDesign);
    if (printed) return printed;
    const product = catalog.find(p => p.id === line?.productId);
    if (!product) throw new StoreError('אחד המוצרים אינו קיים בקטלוג');
    const quantity = line.quantity;
    if (!Number.isInteger(quantity) || quantity < product.minQty || quantity > 999) throw new StoreError(`כמות ${product.name}: בין ${product.minQty} ל-999`);
    const options = line.options || {};
    const color = options.color || product.colors[0];
    if (!product.colors.includes(color)) throw new StoreError(`ה${product.optionLabel || 'צבע'} שנבחר אינו זמין`);
    // Products with sizes (glass, blocks, bags...) are priced per size; the rest use product.price.
    const sizes = product.sizes || [];
    const size = sizes.length ? sizes.find(s => s.id === (options.size || sizes[0].id)) : null;
    if (sizes.length && !size) throw new StoreError(`ה${product.sizeLabel || 'גודל'} שנבחר אינו זמין`);
    const text = field(line.text || '', 'טקסט להדפסה', 200, false);
    const files = line.files || [];
    if (!Array.isArray(files) || files.length > product.maxFiles) throw new StoreError('מספר התמונות גדול מהמותר');
    const verifiedFiles = files.map(file => verifiedFile(file, uploads));
    const design = product.design === false ? null : designData(line.design, verifiedFiles, uploads);
    if (requireDesign && product.design !== false && !text && !verifiedFiles.length && !design) throw new StoreError(`הוסיפו תמונה או טקסט ל${product.name}`);
    const layout = options.layout || 'contain';
    if (!['cover','contain'].includes(layout)) throw new StoreError('פריסת התמונה אינה תקינה');
    const listPrice = money(size ? size.price : product.price);
    const price = money(unitPrice(product, {size: size?.id}, quantity));
    const discount = tierFor(product, quantity)?.off || 0;
    return {productId: product.id, sku: product.sku || '', name: product.name, image: product.image, quantity, options: {color, size: size?.id || '', sizeLabel: size?.label || '', layout}, text, files: verifiedFiles, ...(design ? {design} : {}), listPrice, quantityDiscount: discount, price, total: money(price * quantity)};
  });
  const delivery = raw.delivery || 'pickup';
  if (!['pickup','standard','express'].includes(delivery)) throw new StoreError('בחרו אופן קבלת הזמנה');
  const coupon = typeof raw.coupon === 'string' ? raw.coupon.trim().toUpperCase() : '';
  let couponOff = null;
  if (coupon) {
    if (coupons) { const r = coupons(coupon); couponOff = {kind: r.kind, value: r.value}; }
    else if (coupon === 'WELCOME10') couponOff = {kind: 'pct', value: 10};
    else throw new StoreError('קוד הקופון אינו תקין');
  }
  // a simcha set: invitations, bentchers, menus… together take the set discount on each of those lines
  const suiteDiscount = printShop?.applySuite ? printShop.applySuite(items) : 0;
  const subtotal = money(items.reduce((sum, line) => sum + line.total, 0));
  const discount = !couponOff ? 0 : couponOff.kind === 'fixed' ? money(Math.min(couponOff.value, subtotal)) : money(subtotal * couponOff.value / 100);
  const shipping = delivery === 'pickup' ? 0 : delivery === 'express' ? SHIPPING.express : subtotal - discount >= SHIPPING.freeFrom ? 0 : SHIPPING.standard;
  return {items, subtotal, discount, delivery, shipping, coupon, ...(couponOff ? {couponOff} : {}), ...(suiteDiscount ? {suiteDiscount} : {}), total: money(subtotal - discount + shipping), currency: 'ILS', estimated: true};
}
/* A short order number to say on the phone ("#124"), next to the DR- id that stays the real key (links, emails, the
   customer's orders page). It starts at 101 so it is never mistaken for a supplier job number (those start at 1001). */
export const ORDER_NUMBER_START = 101;
export function nextOrderNumber(orders) {
  let max = ORDER_NUMBER_START - 1;
  for (const o of Object.values(orders || {})) if (Number.isInteger(o?.number) && o.number > max) max = o.number;
  return max + 1;
}
// Orders saved before the numbers existed get them in the order they came in (time, then id), after any number already
// given, so every start gives the same numbers; they are written with the next save.
export function numberOrders(orders) {
  const missing = Object.values(orders || {}).filter(o => o && !Number.isInteger(o.number))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id)));
  let next = nextOrderNumber(orders);
  for (const o of missing) o.number = next++;
  return missing.length;
}
export function createStorage(folder) {
  fs.mkdirSync(path.join(folder, 'uploads'), {recursive: true});
  const filename = path.join(folder, 'store.json');
  const state = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {uploads: {}, orders: {}, contacts: {}, subscriptions: {}};
  numberOrders(state.orders);
  const save = () => {
    const temporary = `${filename}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2), {mode: 0o600});
    fs.renameSync(temporary, filename);
  };
  return {state, save, folder};
}
