import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {StoreError} from './store.mjs';

/* Products the shop edits in /admin/products: a product's name, description and photo, and new products made by
   copying one (its options, sizes, print area and current prices come along; the shop then changes what differs).
   Saved in DATA_DIR/product-edits.json, so a deploy of a new catalog.json keeps them; photos in
   DATA_DIR/product-images, served at /media/<file>. Every change is appended to DATA_DIR/product-edits.jsonl. */

const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};
const PHOTO_TYPES = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
export const MEDIA = /^media\/([0-9a-f]{24}\.(?:jpg|png|webp))$/;
const text = (value, label, max, min = 0) => {
  const t = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < min) throw new StoreError(`${label}: לפחות ${min} תווים`);
  if (t.length > max) throw new StoreError(`${label}: עד ${max} תווים`);
  return t;
};

export function createProductEdits(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'product-edits.json'), logFile = path.join(folder, 'product-edits.jsonl');
  const images = path.join(folder, 'product-images');
  fs.mkdirSync(images, {recursive: true});
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {revision: 0, edits: {}, added: []};
  book.edits ||= {}; book.added ||= [];
  const log = entry => fs.appendFileSync(logFile, JSON.stringify({at: now().toISOString(), ...entry}) + '\n', {mode: 0o600});
  const commit = next => { book = {...next, revision: book.revision + 1}; writeJson(filename, book); };
  const applyOne = p => { const e = book.edits[p.id]; return e ? {...p, ...e} : p; };
  let cache = new WeakMap(), cacheRevision = book.revision;
  return {
    get revision() { return book.revision; },
    edited: id => Object.keys(book.edits[id] || {}),
    // the products the shop added, built from the products they copy (catalog: the full gift catalog)
    addedProducts(catalog) {
      return book.added.map(a => { const from = catalog.find(p => p.id === a.from); return from ? {...from, id: a.id, sku: '', badge: 'new', featured: false, copiedFrom: a.from} : null; }).filter(Boolean);
    },
    // a catalog with the shop's names, descriptions and photos (cached per catalog array and revision)
    apply(catalog) {
      if (cacheRevision !== book.revision) { cache = new WeakMap(); cacheRevision = book.revision; }
      if (!cache.has(catalog)) cache.set(catalog, catalog.map(applyOne));
      return cache.get(catalog);
    },
    // changes: {name?, description?, image? ('' = back to the catalog's photo)}; product: as the catalog has it
    edit(product, raw, user = 'admin') {
      if (!product) throw new StoreError('המוצר לא נמצא', 404);
      const prior = book.edits[product.id] || {}, next = {...prior};
      if (Object.hasOwn(raw, 'name')) { const v = text(raw.name, 'שם המוצר', 80, 2); if (v === product.name) delete next.name; else next.name = v; }
      if (Object.hasOwn(raw, 'description')) { const v = text(raw.description, 'התיאור', 600); if (v === product.description) delete next.description; else next.description = v; }
      if (Object.hasOwn(raw, 'image')) {
        if (raw.image === '' || raw.image === product.image) delete next.image;
        else if (MEDIA.test(raw.image) && fs.existsSync(path.join(images, raw.image.match(MEDIA)[1]))) next.image = raw.image;
        else throw new StoreError('התמונה לא נמצאה. העלו אותה שוב');
      }
      const edits = {...book.edits};
      if (Object.keys(next).length) edits[product.id] = next; else delete edits[product.id];
      commit({...book, edits});
      log({user, productId: product.id, kind: 'edit', before: prior, after: next});
      return applyOne(product);
    },
    // a new product, copied from one (its id is the copy's own); name and description are the new one's
    add(from, raw, user = 'admin') {
      if (!from) throw new StoreError('בחרו מוצר להעתקה', 404);
      if (from.kind === 'print') throw new StoreError('מוצרי עיצוב ודפוס לא מעתיקים כאן');
      const id = `${String(from.copiedFrom || from.id).slice(0, 30)}-${crypto.randomBytes(2).toString('hex')}`;
      const name = text(raw.name, 'שם המוצר', 80, 2), description = text(raw.description ?? from.description, 'התיאור', 600);
      commit({...book, added: [...book.added, {id, from: from.copiedFrom || from.id, createdAt: now().toISOString()}], edits: {...book.edits, [id]: {name, description, ...(raw.image && MEDIA.test(raw.image) ? {image: raw.image} : {})}}});
      log({user, productId: id, kind: 'add', from: from.id, name});
      return id;
    },
    // a photo for a product: checked by its bytes, kept under a random name
    savePhoto(bytes, type) {
      const ext = PHOTO_TYPES[type];
      if (!ext) throw new StoreError('העלו תמונה (JPG, PNG או WebP)', 415);
      const file = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(images, file), bytes, {mode: 0o644});
      return `media/${file}`;
    },
    photoPath: name => { const m = MEDIA.exec(`media/${name}`); const file = m && path.join(images, m[1]); return file && fs.existsSync(file) ? file : null; },
    history(limit = 200) {
      if (!fs.existsSync(logFile)) return [];
      return fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).slice(-limit).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
    },
  };
}
