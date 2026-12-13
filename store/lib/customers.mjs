import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* What the shop keeps about a customer beyond the orders (one per phone number, as the admin's customer card counts
   them): tags ("עסק", "לקוח קבוע"…), a note, and when the shop last offered them to order again (the "לפני שנה"
   list in the today screen). DATA_DIR/customers.json, in the nightly backup. */
export const phoneKey = phone => String(phone || '').replace(/\D/g, '').replace(/^972/, '0');

export function createCustomerBook(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'customers.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {};
  const write = () => { const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book, null, 1), {mode: 0o600}); fs.renameSync(tmp, filename); };
  return {
    all: () => book,
    // tags and/or a note (each replaces what was there), or offered: true for "offered to order again today"
    save(raw, user = 'admin') {
      const key = phoneKey(raw?.key);
      if (!/^0\d{8,9}$/.test(key)) throw new StoreError('הלקוח לא נמצא', 404);
      const entry = {...(book[key] || {})};
      if (raw.tags !== undefined) {
        if (!Array.isArray(raw.tags) || raw.tags.length > 8 || raw.tags.some(t => typeof t !== 'string' || !t.trim() || t.trim().length > 24)) throw new StoreError('עד 8 תגיות, כל אחת עד 24 תווים');
        entry.tags = [...new Set(raw.tags.map(t => t.trim()))];
      }
      if (raw.note !== undefined) {
        if (typeof raw.note !== 'string' || raw.note.length > 1000) throw new StoreError('ההערה ארוכה מדי (עד 1000 תווים)');
        entry.note = raw.note.trim();
      }
      if (raw.offered === true) entry.offeredAt = now().toISOString();
      entry.updatedAt = now().toISOString(); entry.user = user;
      if (!entry.tags?.length && !entry.note && !entry.offeredAt) delete book[key]; else book[key] = entry;
      write();
      return book[key] || {};
    },
  };
}
