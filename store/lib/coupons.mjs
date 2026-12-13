import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* Coupon codes the shop manages in /admin/site: a percentage or a fixed amount off the products, an optional last
   day and an optional number of uses. Saved in DATA_DIR/coupons.json; WELCOME10 (10%, the newsletter's code) is
   there from the start. Uses are counted from the orders themselves (cancelled ones do not count). */

const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};
const dayIL = (date = new Date()) => date.toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
export const normalCode = value => String(value ?? '').trim().toUpperCase();

export function createCoupons(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'coupons.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : null;
  if (!book) {
    book = {revision: 1, codes: {WELCOME10: {code: 'WELCOME10', kind: 'pct', value: 10, until: '', limit: 0, active: true, note: 'קוד ההרשמה לניוזלטר', createdAt: now().toISOString()}}};
    writeJson(filename, book);
  }
  return {
    list: () => Object.values(book.codes).sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt.localeCompare(a.createdAt)),
    get revision() { return book.revision; },
    // the discount a code gives, or why it does not; used: how many orders already took it
    resolve(raw, used = 0) {
      const code = normalCode(raw);
      const c = Object.hasOwn(book.codes, code) ? book.codes[code] : null;
      if (!c || !c.active) throw new StoreError('קוד הקופון אינו תקין');
      if (c.until && c.until < dayIL(now())) throw new StoreError('תוקף הקופון הסתיים');
      if (c.limit && used >= c.limit) throw new StoreError('הקופון כבר נוצל עד הסוף');
      return {code, kind: c.kind, value: c.value};
    },
    // a new code, or changes to one (its code itself does not change)
    save(raw, revision) {
      if (revision !== book.revision) throw new StoreError('הקופונים עודכנו בינתיים בחלון אחר. טענו את הדף מחדש', 409);
      if (!raw || typeof raw !== 'object') throw new StoreError('נתוני הקופון אינם תקינים');
      const code = normalCode(raw.code);
      if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new StoreError('קוד של 3 עד 20 אותיות באנגלית או ספרות');
      const kind = raw.kind === 'fixed' ? 'fixed' : 'pct';
      const value = Number(raw.value);
      if (kind === 'pct' && !(Number.isInteger(value) && value >= 1 && value <= 90)) throw new StoreError('הנחה באחוזים: מספר שלם בין 1 ל־90');
      if (kind === 'fixed' && !(value >= 1 && value <= 2000 && value * 2 === Math.round(value * 2))) throw new StoreError('הנחה בשקלים: בין 1 ל־2,000');
      const until = raw.until ? String(raw.until) : '';
      if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new StoreError('תאריך התפוגה אינו תקין');
      const limit = raw.limit ? Number(raw.limit) : 0;
      if (!Number.isInteger(limit) || limit < 0 || limit > 100000) throw new StoreError('מספר השימושים: מספר שלם');
      const note = String(raw.note ?? '').trim().slice(0, 80);
      const prior = book.codes[code];
      if (raw.create && prior) throw new StoreError('הקוד הזה כבר קיים');
      const entry = {code, kind, value, until, limit, active: raw.active !== false, note, createdAt: prior?.createdAt || now().toISOString(), updatedAt: now().toISOString()};
      book = {revision: book.revision + 1, codes: {...book.codes, [code]: entry}};
      writeJson(filename, book);
      return entry;
    },
  };
}

// the discount on the products' subtotal: a percentage, or a fixed amount up to the subtotal
export const couponDiscount = (off, subtotal) => !off ? 0 : off.kind === 'fixed' ? Math.min(off.value, subtotal) : Math.round(subtotal * off.value) / 100;
