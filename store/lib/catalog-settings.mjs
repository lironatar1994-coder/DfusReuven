import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* What the shop decides per product in /admin/products: whether it shows on the site (a product that ran out
   is hidden, not deleted) and its badge ("חדש" / "רב מכר"). Saved in DATA_DIR/catalog-settings.json, so a deploy
   of a new catalog.json keeps these choices; every save is appended to DATA_DIR/catalog-history.jsonl. */

export const BADGES = ['new', 'best', 'none'];
const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};
// The badge a product shows: the shop's choice when it made one, otherwise the catalog's.
export const badgeOf = (product, settings) => {
  const chosen = settings.badges?.[product.id];
  return chosen === 'none' ? '' : chosen || product.badge || '';
};

export function createCatalogSettings(folder) {
  const filename = path.join(folder, 'catalog-settings.json');
  const historyFile = path.join(folder, 'catalog-history.jsonl');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {revision: 0, updatedAt: null, hidden: {}, badges: {}};
  book.hidden ||= {}; book.badges ||= {};
  let cache = null;
  return {
    get revision() { return book.revision; },
    get updatedAt() { return book.updatedAt; },
    isHidden: id => book.hidden[id] === true,
    badgeOf: product => badgeOf(product, book),
    // The catalog the public site sees: hidden products removed, badges as the shop set them.
    apply(catalog) {
      if (cache?.source === catalog && cache.revision === book.revision) return cache.result;
      const result = catalog.filter(p => !book.hidden[p.id]).map(p => {
        const badge = badgeOf(p, book);
        if (badge === (p.badge || '')) return p;
        const next = {...p};
        if (badge) next.badge = badge; else delete next.badge;
        return next;
      });
      cache = {source: catalog, revision: book.revision, result};
      return result;
    },
    // changes: {productId: {hidden?: boolean, badge?: 'new'|'best'|'none'|''}}; '' goes back to the catalog's badge.
    update(changes, revision, catalog, user = 'admin') {
      if (revision !== book.revision) throw new StoreError('המוצרים עודכנו בינתיים בחלון אחר. טענו את הדף מחדש', 409);
      if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) throw new StoreError('אין שינויים לשמירה');
      const hidden = {...book.hidden}, badges = {...book.badges}, at = new Date().toISOString(), log = [];
      for (const [id, raw] of Object.entries(changes)) {
        const product = catalog.find(p => p.id === id);
        if (!product) throw new StoreError('אחד המוצרים אינו קיים בקטלוג');
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new StoreError(`${product.name}: נתונים לא תקינים`);
        const before = {hidden: hidden[id] === true, badge: badgeOf(product, {badges})};
        if (Object.hasOwn(raw, 'hidden')) {
          if (typeof raw.hidden !== 'boolean') throw new StoreError(`${product.name}: נתונים לא תקינים`);
          if (raw.hidden) hidden[id] = true; else delete hidden[id];
        }
        if (Object.hasOwn(raw, 'badge')) {
          if (raw.badge !== '' && !BADGES.includes(raw.badge)) throw new StoreError(`${product.name}: תווית לא תקינה`);
          const natural = product.badge || 'none';
          if (raw.badge === '' || raw.badge === natural) delete badges[id]; else badges[id] = raw.badge;
        }
        const after = {hidden: hidden[id] === true, badge: badgeOf(product, {badges})};
        if (JSON.stringify(before) !== JSON.stringify(after)) log.push({at, user, productId: id, before, after});
      }
      if (catalog.every(p => hidden[p.id])) throw new StoreError('אי אפשר להסתיר את כל המוצרים');
      if (!log.length) return 0;
      book = {revision: book.revision + 1, updatedAt: at, hidden, badges};
      writeJson(filename, book);
      fs.appendFileSync(historyFile, log.map(e => JSON.stringify(e) + '\n').join(''), {mode: 0o600});
      return log.length;
    },
    history(limit = 200) {
      if (!fs.existsSync(historyFile)) return [];
      const rows = [];
      for (const line of fs.readFileSync(historyFile, 'utf8').split('\n').slice(-limit - 1)) {
        try { if (line) rows.push(JSON.parse(line)); } catch { /* a torn last line does not hide the rest */ }
      }
      return rows.reverse();
    },
  };
}
