import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {StoreError, validEmail} from './store.mjs';
import {OPEN_JOB, DEFAULT_HOURS} from './jobs.mjs';

/* Suppliers and the prices agreed with them (/admin/suppliers), in DATA_DIR/suppliers.db.
   SQLite comes with Node (node:sqlite), so there is nothing to install. The database opens on first use: pages
   and tests that never touch suppliers do not create it. During a deploy the preview and the live site share the
   data folder for a moment, so writes wait for a lock instead of failing and the schema setup is safe to repeat.
   Supplier prices are per product and size, with optional quantity prices ("from 50 units: 14 ₪"). */

export const VAT_RATE = 18;
// ourCourier*: what the courier the shop sends costs and takes (for suppliers without their own courier)
// responseMinutes: working-hours minutes a supplier has to answer; autoMode: jobs go out and move to the backup without approval
export const SETTINGS_DEFAULTS = {targetMargin: 40, staleMonths: 6, coverageDays: 90, pickMode: 'profit', ourCourierCost: 30, ourCourierDays: 1, responseMinutes: 150, reminders: true, autoMode: false};
export const PAY_METHODS_JOB = ['transfer', 'bit', 'check', 'cash', 'other'];
export const TECHNIQUES = ['סובלימציה', 'UV', 'לייזר', 'הדפסה דיגיטלית', 'רקמה', 'DTF', 'הדפסת משי'];
const STATUSES = ['active', 'paused', 'archived'];
const COURIERS = ['own', 'ours'];
const VAT_MODES = ['before', 'included', 'exempt'];
const PAY_METHODS = ['', 'transfer', 'bit', 'check', 'cash', 'other'];
const ID = /^sup-[0-9a-f]{8}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export {DEFAULT_HOURS};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, business_id TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '', courier TEXT NOT NULL DEFAULT 'own', courier_cost REAL, courier_days INTEGER, has_bags INTEGER NOT NULL DEFAULT 0,
  production_days INTEGER NOT NULL DEFAULT 2, hours TEXT, max_per_day INTEGER, vat TEXT NOT NULL DEFAULT 'before', pay_method TEXT NOT NULL DEFAULT '',
  pay_details TEXT NOT NULL DEFAULT '', min_order REAL, terms TEXT NOT NULL DEFAULT '', techniques TEXT NOT NULL DEFAULT '[]', notes_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', paused_until TEXT NOT NULL DEFAULT '', priority INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS supplier_contacts (
  id INTEGER PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', whatsapp TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', receives_jobs INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS supplier_prices (
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE, product_id TEXT NOT NULL, size_id TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL, tiers TEXT NOT NULL DEFAULT '[]', production_days INTEGER, options TEXT, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
  PRIMARY KEY (supplier_id, product_id, size_id));
CREATE TABLE IF NOT EXISTS supplier_notes (id INTEGER PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE, at TEXT NOT NULL, user TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS supplier_history (id INTEGER PRIMARY KEY, supplier_id TEXT NOT NULL, at TEXT NOT NULL, user TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', before TEXT, after TEXT);
CREATE INDEX IF NOT EXISTS supplier_history_by_supplier ON supplier_history (supplier_id, id);
CREATE TABLE IF NOT EXISTS supplier_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;
// phase 2: a job is one order sent to one supplier, with a private link for the supplier's answer
const SCHEMA_JOBS = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, order_id TEXT NOT NULL, supplier_id TEXT NOT NULL REFERENCES suppliers(id), status TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL, carrier TEXT NOT NULL, destination TEXT NOT NULL, ship_to TEXT, items TEXT NOT NULL, supplier_total REAL NOT NULL, shipping_cost REAL,
  needed_by TEXT, expected_by TEXT, note TEXT NOT NULL DEFAULT '', decline_reason TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, sent_at TEXT, responded_at TEXT, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS jobs_by_order ON jobs (order_id);
CREATE INDEX IF NOT EXISTS jobs_by_supplier ON jobs (supplier_id);
CREATE TABLE IF NOT EXISTS job_events (id INTEGER PRIMARY KEY, job_id TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL, user TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS job_events_by_job ON job_events (job_id, id);`;
// phase 3: the response timer, reminders, payment per job and the supplier's invoice
const SCHEMA_TIMER = `
ALTER TABLE jobs ADD COLUMN respond_by TEXT;
ALTER TABLE jobs ADD COLUMN remind_at TEXT;
ALTER TABLE jobs ADD COLUMN reminded_at TEXT;
ALTER TABLE jobs ADD COLUMN timed_out_at TEXT;
ALTER TABLE jobs ADD COLUMN paid_at TEXT;
ALTER TABLE jobs ADD COLUMN paid_method TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN paid_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN paid_amount REAL;
ALTER TABLE jobs ADD COLUMN invoice TEXT;
CREATE INDEX IF NOT EXISTS jobs_by_status ON jobs (status);`;
// 19/10/2026: the supplier's own price and ready day, updates to a sent job, standing notes per supplier, repeat orders,
// and the pickup window
const SCHEMA_FLOW = `
ALTER TABLE jobs ADD COLUMN offer TEXT;
ALTER TABLE jobs ADD COLUMN ready_by TEXT;
ALTER TABLE jobs ADD COLUMN courier_days INTEGER;
ALTER TABLE jobs ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN changes TEXT;
ALTER TABLE jobs ADD COLUMN rules TEXT;
ALTER TABLE jobs ADD COLUMN repeat_of TEXT;
ALTER TABLE jobs ADD COLUMN pickup TEXT;
CREATE TABLE IF NOT EXISTS supplier_rules (id INTEGER PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE, product_id TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS supplier_rules_by_supplier ON supplier_rules (supplier_id, id);`;
// a permanent link per supplier to all its jobs, and photos of the finished work
const SCHEMA_PORTAL = `
ALTER TABLE suppliers ADD COLUMN portal_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_by_portal ON suppliers (portal_token);
ALTER TABLE jobs ADD COLUMN photos TEXT;`;
const MIGRATIONS = [SCHEMA, SCHEMA_JOBS, SCHEMA_TIMER, SCHEMA_FLOW, SCHEMA_PORTAL];

/* ---------- validation: the same rules the admin screens show before saving ---------- */
const text = (value, label, max, required = false) => {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new StoreError(`מלאו ${label} תקין`);
  return value.trim();
};
const optionalNumber = (value, label, min, max, integer = false) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new StoreError(`${label}: מספר בין ${min} ל־${max}`);
  return value;
};
// supplier prices may have agorot (12.40), unlike the site's prices
export const amount = (value, label) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 20000 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) throw new StoreError(`${label}: הזינו מחיר חיובי (עד שתי ספרות אחרי הנקודה)`);
  return Math.round(value * 100) / 100;
};
const phoneOk = phone => /^(?:\+972|0)[\d -]{8,16}$/.test(phone) && phone.replace(/\D/g, '').length >= 9;

export function validateDetails(raw, current = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new StoreError('פרטי הספק אינם תקינים');
  const v = {...current, ...raw};
  const hours = v.hours === null || v.hours === undefined ? null : v.hours;
  if (hours !== null) {
    if (typeof hours !== 'object' || Array.isArray(hours)) throw new StoreError('שעות העבודה אינן תקינות');
    for (const [day, span] of Object.entries(hours)) {
      if (!/^[0-5]$/.test(day)) throw new StoreError('שעות העבודה: רק ימים ראשון עד שישי');
      if (span !== null && (!Array.isArray(span) || span.length !== 2 || !TIME.test(span[0]) || !TIME.test(span[1]) || span[0] >= span[1])) throw new StoreError('שעות העבודה: שעת הסיום צריכה להיות אחרי שעת ההתחלה');
    }
  }
  const techniques = v.techniques ?? [];
  if (!Array.isArray(techniques) || techniques.length > 12 || techniques.some(t => typeof t !== 'string' || !t.trim() || t.length > 30)) throw new StoreError('רשימת הטכניקות אינה תקינה');
  const out = {
    name: text(v.name, 'שם עסק', 100, true), businessId: text(v.businessId, 'ח״פ או עוסק מורשה', 20), address: text(v.address, 'כתובת', 150),
    city: text(v.city, 'עיר', 60), website: text(v.website, 'אתר', 200),
    courier: COURIERS.includes(v.courier) ? v.courier : (() => { throw new StoreError('בחרו איך העבודה מגיעה ללקוח'); })(),
    courierCost: optionalNumber(v.courierCost, 'עלות משלוח', 0, 2000), courierDays: optionalNumber(v.courierDays, 'ימי משלוח', 0, 30, true), hasBags: v.hasBags === true,
    productionDays: optionalNumber(v.productionDays ?? 2, 'ימי ייצור', 0, 60, true) ?? 2, hours: hours && Object.fromEntries(Object.entries(hours).map(([d, s]) => [d, s && [...s]])),
    maxPerDay: optionalNumber(v.maxPerDay, 'מקסימום ליום', 1, 100000, true),
    vat: VAT_MODES.includes(v.vat ?? 'before') ? (v.vat ?? 'before') : (() => { throw new StoreError('בחרו איך המחירים שלו מחושבים מבחינת מע״מ'); })(),
    payMethod: PAY_METHODS.includes(v.payMethod ?? '') ? (v.payMethod ?? '') : (() => { throw new StoreError('אמצעי התשלום אינו מוכר'); })(),
    payDetails: text(v.payDetails, 'פרטים לתשלום', 500), minOrder: optionalNumber(v.minOrder, 'הזמנת מינימום', 0, 100000), terms: text(v.terms, 'הערות להסכם', 1000),
    techniques: [...new Set(techniques.map(t => t.trim()))], notesText: text(v.notesText, 'הערות', 2000),
    status: STATUSES.includes(v.status ?? 'active') ? (v.status ?? 'active') : (() => { throw new StoreError('המצב אינו מוכר'); })(),
    pausedUntil: text(v.pausedUntil, 'תאריך חזרה', 10), priority: [-1, 0, 1].includes(v.priority ?? 0) ? (v.priority ?? 0) : (() => { throw new StoreError('העדיפות אינה מוכרת'); })(),
  };
  if (out.pausedUntil && (!DATE.test(out.pausedUntil) || Number.isNaN(Date.parse(out.pausedUntil + 'T12:00:00Z')))) throw new StoreError('תאריך החזרה אינו תקין');
  if (out.status !== 'paused') out.pausedUntil = '';
  return out;
}
export function validateContacts(raw) {
  if (!Array.isArray(raw) || raw.length > 10) throw new StoreError('עד 10 אנשי קשר');
  const contacts = raw.map((c, i) => {
    if (!c || typeof c !== 'object') throw new StoreError('איש הקשר אינו תקין');
    const name = text(c.name, `שם של איש קשר ${i + 1}`, 60, true), phone = text(c.phone, 'טלפון', 24), whatsapp = text(c.whatsapp, 'וואטסאפ', 24), email = text(c.email, 'אימייל', 254);
    if (phone && !phoneOk(phone)) throw new StoreError(`הטלפון של ${name} אינו תקין`);
    if (whatsapp && !phoneOk(whatsapp)) throw new StoreError(`מספר הוואטסאפ של ${name} אינו תקין`);
    if (email && !validEmail(email)) throw new StoreError(`האימייל של ${name} אינו תקין`);
    if (!phone && !email) throw new StoreError(`הזינו טלפון או אימייל ל${name}`);
    return {name, role: text(c.role, 'תפקיד', 40), phone, whatsapp, email, receivesJobs: c.receivesJobs === true};
  });
  const receivers = contacts.filter(c => c.receivesJobs).length;
  if (receivers > 1) throw new StoreError('רק איש קשר אחד מקבל את העבודות');
  if (contacts.length && !receivers) contacts[0].receivesJobs = true;
  return contacts;
}
// One price row: the unit price, optional quantity prices, production days, which options (colours, fabrics) it covers.
export function validatePriceRow(product, sizeId, raw) {
  const label = `${product.name}${sizeId ? ` ${product.sizes.find(s => s.id === sizeId)?.label || ''}` : ''}`;
  const sizes = product.sizes || [];
  if (sizes.length ? !sizes.some(s => s.id === sizeId) : sizeId !== '') throw new StoreError(`${product.name}: הגודל אינו קיים בקטלוג`);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new StoreError(`${label}: נתוני המחיר אינם תקינים`);
  const price = amount(raw.price, label);
  const tiers = raw.tiers ?? [];
  if (!Array.isArray(tiers) || tiers.length > 8) throw new StoreError(`${label}: עד 8 מחירי כמות`);
  const cleanTiers = tiers.map((t, i) => {
    if (!t || !Number.isInteger(t.min) || t.min < 2 || t.min > 99999) throw new StoreError(`${label}: מחיר כמות מתחיל מ־2 יחידות ומעלה`);
    if (i && t.min <= tiers[i - 1].min) throw new StoreError(`${label}: כל מחיר כמות מתחיל מכמות גדולה מהקודם`);
    return {min: t.min, price: amount(t.price, `${label} מ־${t.min}`)};
  });
  let options = raw.options ?? null;
  if (options !== null) {
    if (!Array.isArray(options) || !options.length || options.some(o => !product.colors.includes(o))) throw new StoreError(`${label}: ה${product.optionLabel || 'צבע'} שנבחר אינו קיים בקטלוג`);
    options = product.colors.filter(c => options.includes(c));
    if (options.length === product.colors.length) options = null;
  }
  return {price, tiers: cleanTiers, productionDays: optionalNumber(raw.productionDays, `${label}: ימי ייצור`, 0, 60, true), options, active: raw.active !== false};
}
export const priceKey = (productId, sizeId = '') => `${productId}|${sizeId}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createSupplierBook(folder, {catalog = () => [], now = () => new Date()} = {}) {
  const filename = path.join(folder, 'suppliers.db');
  let db = null;
  function open() {
    if (db) return db;
    const {DatabaseSync} = createRequire(import.meta.url)('node:sqlite');
    fs.mkdirSync(folder, {recursive: true});
    db = new DatabaseSync(filename);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    // each step runs once, inside a write lock, so two processes opening the file together never both apply it
    if (db.prepare('PRAGMA user_version').get().user_version < MIGRATIONS.length) {
      db.exec('BEGIN IMMEDIATE');
      try {
        // statement by statement: a column a step adds that is already there (a database copied back and forth) is skipped
        for (let v = db.prepare('PRAGMA user_version').get().user_version; v < MIGRATIONS.length; v++) {
          for (const sql of MIGRATIONS[v].split(';').map(x => x.trim()).filter(Boolean)) {
            try { db.exec(sql); } catch (error) { if (!/duplicate column name/i.test(error.message)) throw error; }
          }
          db.exec(`PRAGMA user_version = ${v + 1}`);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    try { fs.chmodSync(filename, 0o600); } catch { /* not supported everywhere */ }
    return db;
  }
  const all = (sql, ...params) => open().prepare(sql).all(...params).map(row => ({...row}));
  const get = (sql, ...params) => { const row = open().prepare(sql).get(...params); return row ? {...row} : null; };
  const run = (sql, ...params) => open().prepare(sql).run(...params);
  function transaction(work) {
    open().exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const json = value => value === null || value === undefined ? null : JSON.stringify(value);
  const parse = value => value === null || value === undefined ? null : JSON.parse(value);

  const detailsOf = r => ({name: r.name, businessId: r.business_id, address: r.address, city: r.city, website: r.website, courier: r.courier, courierCost: r.courier_cost,
    courierDays: r.courier_days, hasBags: !!r.has_bags, productionDays: r.production_days, hours: parse(r.hours), maxPerDay: r.max_per_day, vat: r.vat, payMethod: r.pay_method,
    payDetails: r.pay_details, minOrder: r.min_order, terms: r.terms, techniques: parse(r.techniques) || [], notesText: r.notes_text, status: r.status, pausedUntil: r.paused_until, priority: r.priority});
  const COLUMNS = [['name', 'name'], ['businessId', 'business_id'], ['address', 'address'], ['city', 'city'], ['website', 'website'], ['courier', 'courier'], ['courierCost', 'courier_cost'],
    ['courierDays', 'courier_days'], ['hasBags', 'has_bags', v => v ? 1 : 0], ['productionDays', 'production_days'], ['hours', 'hours', json], ['maxPerDay', 'max_per_day'], ['vat', 'vat'],
    ['payMethod', 'pay_method'], ['payDetails', 'pay_details'], ['minOrder', 'min_order'], ['terms', 'terms'], ['techniques', 'techniques', json], ['notesText', 'notes_text'],
    ['status', 'status'], ['pausedUntil', 'paused_until'], ['priority', 'priority']];
  const contactsOf = id => all('SELECT * FROM supplier_contacts WHERE supplier_id = ? ORDER BY position, id', id)
    .map(c => ({name: c.name, role: c.role, phone: c.phone, whatsapp: c.whatsapp, email: c.email, receivesJobs: !!c.receives_jobs}));
  const rowOf = r => ({productId: r.product_id, sizeId: r.size_id, price: r.price, tiers: parse(r.tiers) || [], productionDays: r.production_days, options: parse(r.options), active: !!r.active, updatedAt: r.updated_at});
  const entryOf = row => ({price: row.price, tiers: row.tiers, productionDays: row.productionDays, options: row.options, active: row.active});
  const supplierRow = id => {
    if (typeof id !== 'string' || !ID.test(id)) throw new StoreError('הספק לא נמצא', 404);
    const row = get('SELECT * FROM suppliers WHERE id = ?', id);
    if (!row) throw new StoreError('הספק לא נמצא', 404);
    return row;
  };
  const productsById = () => new Map(catalog().map(p => [p.id, p]));
  // what is still missing before jobs can be sent to this supplier (phase 2)
  const readiness = (details, contacts, priceCount) => [
    ...(contacts.some(c => c.receivesJobs && c.email) ? [] : ['email']),
    ...(details.hours ? [] : ['hours']),
    ...(priceCount ? [] : ['prices']),
  ];
  const insertContacts = (id, contacts) => {
    const insert = open().prepare('INSERT INTO supplier_contacts (supplier_id, name, role, phone, whatsapp, email, receives_jobs, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    contacts.forEach((c, i) => insert.run(id, c.name, c.role, c.phone, c.whatsapp, c.email, c.receivesJobs ? 1 : 0, i));
  };
  const jobOf = r => ({id: r.id, number: r.number, orderId: r.order_id, supplierId: r.supplier_id, status: r.status, token: r.token, channel: r.channel, carrier: r.carrier, destination: r.destination,
    shipTo: parse(r.ship_to), items: parse(r.items), supplierTotal: r.supplier_total, shippingCost: r.shipping_cost, neededBy: r.needed_by, expectedBy: r.expected_by, note: r.note,
    declineReason: r.decline_reason, tracking: r.tracking, createdAt: r.created_at, sentAt: r.sent_at, respondedAt: r.responded_at, updatedAt: r.updated_at,
    respondBy: r.respond_by, remindAt: r.remind_at, remindedAt: r.reminded_at, timedOutAt: r.timed_out_at, invoice: parse(r.invoice),
    paid: r.paid_at ? {at: r.paid_at, method: r.paid_method, ref: r.paid_ref, amount: r.paid_amount} : null,
    photos: parse(r.photos) || [], offer: parse(r.offer), readyBy: r.ready_by, courierDays: r.courier_days, revision: r.revision || 1, changes: parse(r.changes), rules: parse(r.rules) || [], repeatOf: parse(r.repeat_of), pickup: parse(r.pickup),
    events: all('SELECT at, actor, user, kind, note FROM job_events WHERE job_id = ? ORDER BY id', r.id)});
  // the job columns a move or a change may set, from their names in the code
  const JOB_COLUMNS = {status: ['status'], offer: ['offer', json], readyBy: ['ready_by'], expectedBy: ['expected_by'], pickup: ['pickup', json], supplierTotal: ['supplier_total'],
    items: ['items', json], revision: ['revision'], changes: ['changes', json], respondBy: ['respond_by'], remindAt: ['remind_at'], remindedAt: ['reminded_at'], timedOutAt: ['timed_out_at'],
    photos: ['photos', json], tracking: ['tracking']};
  const columnsOf = patch => Object.entries(patch).filter(([key]) => Object.hasOwn(JOB_COLUMNS, key)).map(([key, value]) => [JOB_COLUMNS[key][0], JOB_COLUMNS[key][1] ? JOB_COLUMNS[key][1](value) : value ?? null]);
  const log = (id, at, user, kind, ref, before, after) => run('INSERT INTO supplier_history (supplier_id, at, user, kind, ref, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)', id, at, user, kind, ref, json(before), json(after));

  function settings() {
    if (!db && !fs.existsSync(filename)) return {...SETTINGS_DEFAULTS};
    const saved = Object.fromEntries(all('SELECT key, value FROM supplier_settings').map(r => [r.key, JSON.parse(r.value)]));
    return {...SETTINGS_DEFAULTS, ...saved};
  }

  return {
    get filename() { return filename; },
    settings,
    saveSettings(raw, user = 'admin') {
      if (!raw || typeof raw !== 'object') throw new StoreError('ההגדרות אינן תקינות');
      const before = settings(), at = now().toISOString();
      if (raw.pickMode !== undefined && !['profit', 'speed'].includes(raw.pickMode)) throw new StoreError('כלל בחירת הספק אינו מוכר');
      const next = {
        targetMargin: optionalNumber(raw.targetMargin, 'יעד רווח', 1, 90) ?? before.targetMargin,
        staleMonths: optionalNumber(raw.staleMonths, 'מחיר ישן אחרי', 1, 36, true) ?? before.staleMonths,
        coverageDays: optionalNumber(raw.coverageDays, 'ימים לכיסוי', 7, 730, true) ?? before.coverageDays,
        pickMode: raw.pickMode ?? before.pickMode,
        ourCourierCost: optionalNumber(raw.ourCourierCost, 'עלות השליח שלנו', 0, 1000) ?? before.ourCourierCost,
        ourCourierDays: optionalNumber(raw.ourCourierDays, 'ימי השליח שלנו', 0, 10, true) ?? before.ourCourierDays,
        responseMinutes: optionalNumber(raw.responseMinutes, 'זמן תגובה', 15, 1440, true) ?? before.responseMinutes,
        reminders: typeof raw.reminders === 'boolean' ? raw.reminders : before.reminders,
        autoMode: typeof raw.autoMode === 'boolean' ? raw.autoMode : before.autoMode,
      };
      transaction(() => {
        for (const [key, value] of Object.entries(next)) run('INSERT INTO supplier_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
        if (!same(before, next)) log('', at, user, 'settings', '', before, next);
      });
      return next;
    },
    // Every supplier with its main contact and counts, plus every price row (small: a few thousand rows at most).
    list() {
      if (!db && !fs.existsSync(filename)) return {suppliers: [], prices: [], settings: settings(), vatRate: VAT_RATE};
      const counts = Object.fromEntries(all('SELECT supplier_id, COUNT(*) AS n, MAX(updated_at) AS last FROM supplier_prices WHERE active = 1 GROUP BY supplier_id').map(r => [r.supplier_id, r]));
      const suppliers = all('SELECT * FROM suppliers ORDER BY created_at').map(r => {
        const details = detailsOf(r), contacts = contactsOf(r.id), receiver = contacts.find(c => c.receivesJobs) || contacts[0] || null;
        return {id: r.id, revision: r.revision, createdAt: r.created_at, updatedAt: r.updated_at, ...details, contact: receiver, contactCount: contacts.length,
          priceCount: counts[r.id]?.n || 0, pricesUpdatedAt: counts[r.id]?.last || null, missing: readiness(details, contacts, counts[r.id]?.n || 0)};
      });
      const prices = all('SELECT * FROM supplier_prices ORDER BY supplier_id, product_id, size_id').map(r => ({supplierId: r.supplier_id, ...rowOf(r)}));
      return {suppliers, prices, settings: settings(), vatRate: VAT_RATE, stats: this.jobStats()};
    },
    get(id) {
      const r = supplierRow(id), contacts = contactsOf(id);
      const prices = all('SELECT * FROM supplier_prices WHERE supplier_id = ? ORDER BY product_id, size_id', id).map(rowOf);
      const notes = all('SELECT id, at, user, text FROM supplier_notes WHERE supplier_id = ? ORDER BY id DESC', id);
      const history = all('SELECT id, at, user, kind, ref, before, after FROM supplier_history WHERE supplier_id = ? ORDER BY id DESC LIMIT 400', id).map(h => ({...h, before: parse(h.before), after: parse(h.after)}));
      const details = detailsOf(r);
      return {supplier: {id, revision: r.revision, createdAt: r.created_at, updatedAt: r.updated_at, ...details, contacts, missing: readiness(details, contacts, prices.filter(p => p.active).length)},
        prices, notes, history, rules: this.rules(id), settings: settings(), vatRate: VAT_RATE};
    },
    // A new supplier needs a name, a city, one contact and how the work reaches the customer; the rest comes later.
    create(raw, user = 'admin') {
      if (!raw || typeof raw !== 'object') throw new StoreError('פרטי הספק אינם תקינים');
      const details = validateDetails({name: raw.name, city: raw.city, courier: raw.courier});
      if (!details.city) throw new StoreError('מלאו עיר');
      const contacts = validateContacts([{name: raw.contactName || details.name, phone: raw.phone || '', email: raw.email || '', receivesJobs: true}]);
      if (!contacts[0].phone) throw new StoreError('מלאו טלפון תקין');
      const id = `sup-${crypto.randomBytes(4).toString('hex')}`, at = now().toISOString();
      transaction(() => {
        const columns = COLUMNS.map(([, column]) => column), values = COLUMNS.map(([key, , to]) => to ? to(details[key]) : details[key]);
        run(`INSERT INTO suppliers (id, ${columns.join(', ')}, revision, created_at, updated_at) VALUES (?, ${columns.map(() => '?').join(', ')}, 1, ?, ?)`, id, ...values, at, at);
        insertContacts(id, contacts);
        log(id, at, user, 'create', '', null, {name: details.name, city: details.city});
      });
      return id;
    },
    /* changes: {details?: {...partial}, contacts?: [...], prices?: {'productId|sizeId': row | null}}.
       Everything is checked first; one transaction saves it and logs each change. */
    update(id, {revision, details, contacts, prices} = {}, user = 'admin') {
      const r = supplierRow(id);
      if (revision !== r.revision) throw new StoreError('הספק עודכן בינתיים בחלון אחר. טענו את הדף מחדש', 409);
      const currentDetails = detailsOf(r), at = now().toISOString();
      const nextDetails = details === undefined ? null : validateDetails(details, currentDetails);
      const currentContacts = contactsOf(id), nextContacts = contacts === undefined ? null : validateContacts(contacts);
      const products = productsById(), rows = [];
      if (prices !== undefined) {
        if (!prices || typeof prices !== 'object' || Array.isArray(prices) || Object.keys(prices).length > 3000) throw new StoreError('שינויי המחירים אינם תקינים');
        const existing = new Map(all('SELECT * FROM supplier_prices WHERE supplier_id = ?', id).map(row => [priceKey(row.product_id, row.size_id), rowOf(row)]));
        for (const [key, raw] of Object.entries(prices)) {
          const [productId, sizeId = '', extra] = key.split('|');
          const before = existing.get(key) || null;
          if (extra !== undefined) throw new StoreError('שינויי המחירים אינם תקינים');
          if (raw === null) { if (before) rows.push({key, productId, sizeId, before: entryOf(before), after: null}); continue; }
          const product = products.get(productId);
          if (!product) throw new StoreError('אחד המוצרים אינו קיים בקטלוג');
          const after = validatePriceRow(product, sizeId, raw);
          if (!before || !same(entryOf(before), after)) rows.push({key, productId, sizeId, before: before && entryOf(before), after, priceChanged: !before || before.price !== after.price || !same(before.tiers, after.tiers)});
        }
      }
      const detailChanges = nextDetails ? Object.keys(nextDetails).filter(k => !same(nextDetails[k], currentDetails[k])) : [];
      const contactsChanged = nextContacts && !same(nextContacts, currentContacts);
      if (!detailChanges.length && !contactsChanged && !rows.length) return {changed: 0, revision: r.revision};
      transaction(() => {
        if (detailChanges.length) {
          const set = COLUMNS.filter(([key]) => detailChanges.includes(key));
          run(`UPDATE suppliers SET ${set.map(([, column]) => `${column} = ?`).join(', ')} WHERE id = ?`, ...set.map(([key, , to]) => to ? to(nextDetails[key]) : nextDetails[key]), id);
          for (const key of detailChanges) log(id, at, user, 'details', key, currentDetails[key], nextDetails[key]);
        }
        if (contactsChanged) {
          run('DELETE FROM supplier_contacts WHERE supplier_id = ?', id);
          insertContacts(id, nextContacts);
          log(id, at, user, 'contacts', '', currentContacts, nextContacts);
        }
        for (const row of rows) {
          if (!row.after) run('DELETE FROM supplier_prices WHERE supplier_id = ? AND product_id = ? AND size_id = ?', id, row.productId, row.sizeId);
          else {
            // "updated" is when the price itself was last set, so an old price can be flagged for a check with the supplier
            const updatedAt = row.priceChanged ? at : get('SELECT updated_at FROM supplier_prices WHERE supplier_id = ? AND product_id = ? AND size_id = ?', id, row.productId, row.sizeId)?.updated_at || at;
            run(`INSERT INTO supplier_prices (supplier_id, product_id, size_id, price, tiers, production_days, options, active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(supplier_id, product_id, size_id) DO UPDATE SET price = excluded.price, tiers = excluded.tiers, production_days = excluded.production_days, options = excluded.options, active = excluded.active, updated_at = excluded.updated_at`,
            id, row.productId, row.sizeId, row.after.price, json(row.after.tiers), row.after.productionDays, json(row.after.options), row.after.active ? 1 : 0, updatedAt);
          }
          log(id, at, user, 'price', row.key, row.before, row.after);
        }
        run('UPDATE suppliers SET revision = revision + 1, updated_at = ? WHERE id = ?', at, id);
      });
      return {changed: detailChanges.length + (contactsChanged ? 1 : 0) + rows.length, revision: r.revision + 1};
    },
    addNote(id, raw, user = 'admin') {
      supplierRow(id);
      const note = text(raw, 'הערה', 1000, true);
      run('INSERT INTO supplier_notes (supplier_id, at, user, text) VALUES (?, ?, ?, ?)', id, now().toISOString(), user, note);
    },
    removeNote(id, noteId) {
      supplierRow(id);
      if (!Number.isInteger(noteId) || !run('DELETE FROM supplier_notes WHERE supplier_id = ? AND id = ?', id, noteId).changes) throw new StoreError('ההערה לא נמצאה', 404);
    },
    /* ---------- jobs (phase 2) ---------- */
    // One open job per order: a second supplier is chosen only after the first one is cancelled or declines.
    createJob(job, {channel, user = 'admin'}) {
      if (!['email', 'whatsapp', 'link'].includes(channel)) throw new StoreError('אופן השליחה אינו מוכר');
      supplierRow(job.supplierId);
      const at = now().toISOString();
      return transaction(() => {
        if (get(`SELECT id FROM jobs WHERE order_id = ? AND status IN (${OPEN_JOB.map(() => '?').join(', ')})`, job.orderId, ...OPEN_JOB)) throw new StoreError('כבר נשלחה עבודה להזמנה הזאת. מבטלים אותה לפני ששולחים לספק אחר', 409);
        const number = (get('SELECT MAX(number) AS n FROM jobs')?.n || 1000) + 1, id = `job-${number}`;
        run(`INSERT INTO jobs (id, number, order_id, supplier_id, status, token, channel, carrier, destination, ship_to, items, supplier_total, shipping_cost, needed_by, expected_by, note, created_at, sent_at, updated_at, respond_by, remind_at, ready_by, courier_days, rules, repeat_of)
          VALUES (?, ?, ?, ?, 'sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, number, job.orderId, job.supplierId, job.token, channel, job.carrier, job.destination, json(job.shipTo), json(job.items),
          job.supplierTotal, job.shippingCost ?? null, job.neededBy, job.expectedBy, job.note || '', at, at, at, job.respondBy || null, job.remindAt || null,
          job.readyBy || null, job.courierDays ?? null, json(job.rules?.length ? job.rules : null), json(job.repeatOf || null));
        run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, 'shop', user, 'sent', channel);
        return id;
      });
    },
    job(id) { const row = typeof id === 'string' && /^job-\d+$/.test(id) ? get('SELECT * FROM jobs WHERE id = ?', id) : null; if (!row) throw new StoreError('העבודה לא נמצאה', 404); return jobOf(row); },
    jobByToken(token) { const row = typeof token === 'string' && /^[0-9a-f]{48}$/.test(token) ? get('SELECT * FROM jobs WHERE token = ?', token) : null; if (!row) throw new StoreError('הקישור לעבודה לא נמצא', 404); return jobOf(row); },
    jobsForOrder(orderId) { return !db && !fs.existsSync(filename) ? [] : all('SELECT * FROM jobs WHERE order_id = ? ORDER BY number DESC', orderId).map(jobOf); },
    // the latest job of every order, for the tag in the orders list
    latestJobs() {
      if (!db && !fs.existsSync(filename)) return {};
      const out = {};
      for (const r of all('SELECT j.order_id, j.number, j.status, j.expected_by, j.needed_by, s.name FROM jobs j JOIN suppliers s ON s.id = j.supplier_id ORDER BY j.number')) out[r.order_id] = {number: r.number, status: r.status, supplier: r.name, expectedBy: r.expected_by, neededBy: r.needed_by};
      return out;
    },
    // move a job on; the caller checks that the move is allowed, and every move is kept as an event. extra: other columns
    // that change with the move (the ready day, the pickup window, the offer)
    moveJob(id, to, {actor, user = '', note = '', declineReason, tracking, extra = {}} = {}) {
      const at = now().toISOString(), job = this.job(id), first = actor === 'supplier' && job.status === 'sent';
      const more = columnsOf(extra);
      // the first answer is kept: a re-approval after an update does not count as a slower answer
      const sets = ['status = ?', 'updated_at = ?', ...(first ? ['responded_at = COALESCE(responded_at, ?)'] : []), ...(declineReason !== undefined ? ['decline_reason = ?'] : []), ...(tracking !== undefined ? ['tracking = ?'] : []), ...more.map(([c]) => `${c} = ?`)];
      const values = [to, at, ...(first ? [at] : []), ...(declineReason !== undefined ? [declineReason] : []), ...(tracking !== undefined ? [tracking] : []), ...more.map(([, v]) => v)];
      transaction(() => {
        run(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`, ...values, id);
        run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, actor, user, to, note || declineReason || tracking || '');
      });
      return this.job(id);
    },
    /* ---------- phase 3: the clock, payments, the board ---------- */
    // every job, newest first, with the supplier's name (the jobs board)
    allJobs(limit = 1000) {
      if (!db && !fs.existsSync(filename)) return [];
      const names = Object.fromEntries(all('SELECT id, name FROM suppliers').map(r => [r.id, r.name]));
      return all('SELECT * FROM jobs ORDER BY number DESC LIMIT ?', limit).map(r => ({...jobOf(r), supplierName: names[r.supplier_id] || ''}));
    },
    // jobs waiting for an answer whose reminder or deadline has come
    dueJobs(at) {
      if (!db && !fs.existsSync(filename)) return [];
      return all(`SELECT * FROM jobs WHERE status = 'sent' AND ((remind_at IS NOT NULL AND reminded_at IS NULL AND remind_at <= ?) OR (respond_by IS NOT NULL AND timed_out_at IS NULL AND respond_by <= ?)) ORDER BY number`, at, at).map(jobOf);
    },
    // the clock's marks (reminder sent, no answer in time) and the supplier's invoice, each kept as an event
    markJob(id, {remindedAt, timedOutAt, invoice}, {actor = 'system', kind, note = ''} = {}) {
      const job = this.job(id), at = now().toISOString();
      const sets = [...(remindedAt ? [['reminded_at', remindedAt]] : []), ...(timedOutAt ? [['timed_out_at', timedOutAt]] : []), ...(invoice ? [['invoice', json(invoice)]] : [])];
      if (!sets.length) return job;
      transaction(() => {
        run(`UPDATE jobs SET ${sets.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...sets.map(([, v]) => v), at, id);
        if (kind) run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, actor, '', kind, note);
      });
      return this.job(id);
    },
    // a question from the supplier on its job page, or the shop's answer: kept with the job's events
    addJobMessage(id, {actor, text, user = ''}) {
      const job = this.job(id), at = now().toISOString(), clean = typeof text === 'string' ? text.trim() : '';
      if (clean.length < 2 || clean.length > 1000) throw new StoreError('כתבו את ההודעה (עד 1000 תווים)');
      if (!['supplier', 'shop'].includes(actor)) throw new StoreError('השולח אינו מוכר');
      transaction(() => {
        run('UPDATE jobs SET updated_at = ? WHERE id = ?', at, id);
        run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, actor, user, actor === 'supplier' ? 'question' : 'answer', clean);
      });
      return {job: this.job(id), at};
    },
    // any other change to a job (the supplier's price or ready day, the pickup window, an update from the shop), kept as an event.
    // The caller checks that the change is allowed.
    patchJob(id, patch, {actor, user = '', kind, note = ''}) {
      const sets = columnsOf(patch);
      this.job(id);
      const at = now().toISOString();
      transaction(() => {
        run(`UPDATE jobs SET ${[...sets.map(([c]) => `${c} = ?`), 'updated_at = ?'].join(', ')} WHERE id = ?`, ...sets.map(([, v]) => v), at, id);
        run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, actor, user, kind, String(note || ''));
      });
      return this.job(id);
    },
    /* ---------- the supplier's own page of all its jobs, behind a link of its own ---------- */
    // the link, made on first use; rotate gives a new one (the old one stops working)
    portal(id, rotate = false, user = 'admin') {
      supplierRow(id);
      let t = get('SELECT portal_token FROM suppliers WHERE id = ?', id).portal_token;
      if (!t || rotate) {
        t = crypto.randomBytes(24).toString('hex');
        const at = now().toISOString();
        transaction(() => { run('UPDATE suppliers SET portal_token = ? WHERE id = ?', t, id); log(id, at, user, 'portal', rotate ? 'rotate' : 'create', null, null); });
      }
      return t;
    },
    portalOf(id) { return !db && !fs.existsSync(filename) ? null : get('SELECT portal_token FROM suppliers WHERE id = ?', id)?.portal_token || null; },
    supplierByPortal(t) {
      const row = typeof t === 'string' && /^[0-9a-f]{48}$/.test(t) && (db || fs.existsSync(filename)) ? get("SELECT id FROM suppliers WHERE portal_token = ? AND status != 'archived'", t) : null;
      if (!row) throw new StoreError('הקישור לא נמצא', 404);
      return this.get(row.id).supplier;
    },
    // its open jobs, and the closed ones of the last `days` days
    jobsForSupplier(id, days = 60) {
      const from = new Date(now().getTime() - days * 864e5).toISOString();
      return all(`SELECT * FROM jobs WHERE supplier_id = ? AND (status IN (${OPEN_JOB.map(() => '?').join(', ')}) OR updated_at >= ?) ORDER BY number DESC LIMIT 200`, id, ...OPEN_JOB, from).map(jobOf);
    },
    /* ---------- standing notes: what goes with every job to this supplier (for one product, or for all of them) ---------- */
    rules(id) { return !db && !fs.existsSync(filename) ? [] : all('SELECT id, product_id AS productId, text, created_at AS createdAt FROM supplier_rules WHERE supplier_id = ? ORDER BY id', id); },
    // the notes a job to this supplier carries: the general ones and those of the products in it
    rulesFor(id, productIds) { const set = new Set(productIds); return this.rules(id).filter(r => !r.productId || set.has(r.productId)); },
    addRule(id, raw, user = 'admin') {
      supplierRow(id);
      if (!raw || typeof raw !== 'object') throw new StoreError('ההערה אינה תקינה');
      const productId = raw.productId ?? '', clean = text(raw.text, 'הערה', 300, true);
      if (typeof productId !== 'string' || (productId && !productsById().has(productId))) throw new StoreError('המוצר אינו קיים בקטלוג');
      if (all('SELECT 1 FROM supplier_rules WHERE supplier_id = ?', id).length >= 30) throw new StoreError('עד 30 הערות קבועות לספק');
      const at = now().toISOString();
      transaction(() => {
        run('INSERT INTO supplier_rules (supplier_id, product_id, text, created_at) VALUES (?, ?, ?, ?)', id, productId, clean, at);
        log(id, at, user, 'rule', productId, null, clean);
      });
    },
    removeRule(id, ruleId) {
      supplierRow(id);
      const row = Number.isInteger(ruleId) ? get('SELECT product_id, text FROM supplier_rules WHERE supplier_id = ? AND id = ?', id, ruleId) : null;
      if (!row) throw new StoreError('ההערה לא נמצאה', 404);
      const at = now().toISOString();
      transaction(() => {
        run('DELETE FROM supplier_rules WHERE supplier_id = ? AND id = ?', id, ruleId);
        log(id, at, 'admin', 'rule', row.product_id, row.text, null);
      });
    },
    // paying the supplier for one job (the supplier is paid per job); null takes the mark off
    setPaid(id, raw, user = 'admin') {
      const job = this.job(id), at = now().toISOString();
      if (!['accepted', 'shipped', 'ready', 'done'].includes(job.status)) throw new StoreError('מסמנים תשלום רק לעבודה שהספק אישר');
      let paid = null;
      if (raw) {
        const day = typeof raw.at === 'string' && DATE.test(raw.at) ? raw.at : (() => { throw new StoreError('תאריך התשלום אינו תקין'); })();
        if (!PAY_METHODS_JOB.includes(raw.method)) throw new StoreError('בחרו איך שולם');
        paid = {at: day, method: raw.method, ref: text(raw.ref, 'אסמכתא', 60), amount: optionalNumber(raw.amount, 'סכום', 0, 1000000) ?? job.supplierTotal};
      }
      transaction(() => {
        run('UPDATE jobs SET paid_at = ?, paid_method = ?, paid_ref = ?, paid_amount = ?, updated_at = ? WHERE id = ?', paid?.at ?? null, paid?.method ?? '', paid?.ref ?? '', paid?.amount ?? null, at, id);
        run('INSERT INTO job_events (job_id, at, actor, user, kind, note) VALUES (?, ?, ?, ?, ?, ?)', id, at, 'shop', user, paid ? 'paid' : 'unpaid', paid ? `${paid.amount}` : '');
      });
      return this.job(id);
    },
    // per supplier over the last N days (a job the shop cancelled before any answer does not count): how many it approved,
    // declined or let run out, and how fast it answers
    jobStats(days = 90) {
      if (!db && !fs.existsSync(filename)) return {};
      const from = new Date(now().getTime() - days * 864e5).toISOString(), out = {};
      for (const r of all(`SELECT supplier_id, COUNT(*) AS n,
          SUM(EXISTS (SELECT 1 FROM job_events e WHERE e.job_id = jobs.id AND e.kind = 'accepted')) AS accepted,
          SUM(EXISTS (SELECT 1 FROM job_events e WHERE e.job_id = jobs.id AND e.kind = 'declined')) AS declined,
          SUM(timed_out_at IS NOT NULL) AS timedOut,
          AVG(CASE WHEN responded_at IS NOT NULL THEN (julianday(responded_at) - julianday(sent_at)) * 1440 END) AS minutes
        FROM jobs WHERE created_at >= ? AND (status != 'cancelled' OR responded_at IS NOT NULL OR timed_out_at IS NOT NULL) GROUP BY supplier_id`, from)) {
        const answered = r.accepted + r.declined + r.timedOut;
        out[r.supplier_id] = {jobs: r.n, accepted: r.accepted, declined: r.declined, timedOut: r.timedOut, acceptRate: answered ? Math.round(r.accepted / answered * 100) : null, responseMinutes: r.minutes === null ? null : Math.round(r.minutes)};
      }
      return out;
    },
    // All supplier data as text for the nightly backup, in a stable order so an unchanged night is skipped.
    exportJson() {
      if (!db && !fs.existsSync(filename)) return null;
      const tables = {};
      for (const [table, order] of [['suppliers', 'id'], ['supplier_contacts', 'supplier_id, position, id'], ['supplier_prices', 'supplier_id, product_id, size_id'], ['supplier_notes', 'id'], ['supplier_history', 'id'], ['supplier_settings', 'key'], ['supplier_rules', 'id'], ['jobs', 'number'], ['job_events', 'id']])
        tables[table] = all(`SELECT * FROM ${table} ORDER BY ${order}`);
      return JSON.stringify({version: 1, tables});
    },
    close() { if (db) { db.close(); db = null; } },
  };
}
