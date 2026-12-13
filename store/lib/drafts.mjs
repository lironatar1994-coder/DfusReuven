import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {StoreError} from './store.mjs';

/* A print design shared before ordering ("what do you think?" on WhatsApp, 16/10/2026): the print page's own state,
   saved under a short private link for 60 days. Lives in drafts.json beside store.json, so orders stay small. */

const DAYS = 60, MAX = 3000, BYTES = 24000;
const hex = /^[0-9a-f]{48}$/;
const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
const ref = r => r && hex.test(r.id) && hex.test(r.token) ? {id: r.id, token: r.token} : null;
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const short = (v, max) => { try { const s = JSON.stringify(v); return s && s.length <= max ? JSON.parse(s) : undefined; } catch { return undefined; } };
const map = (v, max, len) => plain(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[\w-]{1,40}$/.test(k) && typeof x === 'string').slice(0, max).map(([k, x]) => [k, x.slice(0, len)])) : {};

// only what the print page keeps: the way, template, colour, texts, options, quantity and the files' private links
export function cleanDraft(s) {
  if (!plain(s)) throw new StoreError('אין מה לשתף');
  const files = (list, extra) => (Array.isArray(list) ? list : []).slice(0, 6).map(f => ({ref: ref(f?.ref), name: str(f?.name, 180), type: str(f?.type, 60), ...(extra ? extra(f) : {})})).filter(f => f.ref);
  const logo = ref(s.logo?.ref);
  const draft = {method: ['template', 'upload', 'custom'].includes(s.method) ? s.method : 'template', template: str(s.template, 40), color: str(s.color, 20), font: str(s.font, 20), fields: map(s.fields, 40, 2000), touched: s.touched === true,
    logo: logo ? {ref: logo, name: str(s.logo.name, 180)} : null, uploads: files(s.uploads, f => ({checks: short(f?.checks, 2000), pages: Number.isInteger(f?.pages) ? f.pages : undefined})),
    style: str(s.style, 60), brief: str(s.brief, 3000), files: files(s.files), addressing: s.addressing === true, addresses: str(s.addresses, 12000), options: map(s.options, 20, 60), quantity: Number.isInteger(s.quantity) && s.quantity > 0 && s.quantity <= 100000 ? s.quantity : undefined};
  if (JSON.stringify(draft).length > BYTES) throw new StoreError('הטיוטה ארוכה מדי לשיתוף');
  return draft;
}

export function createDrafts(folder, {now = () => Date.now()} = {}) {
  const file = path.join(folder, 'drafts.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = all => { const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(all), {mode: 0o600}); fs.renameSync(tmp, file); };
  function create(productId, state) {
    const draft = cleanDraft(state), id = crypto.randomBytes(8).toString('hex'), at = now();
    // old links run out, and the file never grows past a few thousand
    const keep = Object.entries(read()).filter(([, d]) => at - Date.parse(d.createdAt) < DAYS * 864e5).sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt)).slice(-(MAX - 1));
    write({...Object.fromEntries(keep), [id]: {productId, state: draft, createdAt: new Date(at).toISOString()}});
    return id;
  }
  function get(id) {
    const d = typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? read()[id] : null;
    if (!d || d.kind === 'cart' || now() - Date.parse(d.createdAt) >= DAYS * 864e5) throw new StoreError('הטיוטה לא נמצאה או שפג תוקפה', 404);
    return {productId: d.productId, state: d.state};
  }
  /* A whole cart shared on WhatsApp ("what do you think?", or a question to the shop, 19/10/2026): its lines as the cart keeps
     them, already checked by the caller against the catalog and the uploads. A design's editing state is left out when the
     cart is too big to share with it; the designs themselves (their previews and files) always go. */
  const KEEP = ['productId', 'kind', 'quantity', 'options', 'text', 'files', 'design', 'print', 'printState', 'editorState'];
  function createCart(lines) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 30) throw new StoreError('אין מה לשתף');
    let clean = lines.map(l => Object.fromEntries(KEEP.filter(k => l?.[k] !== undefined).map(k => [k, l[k]])));
    if (JSON.stringify(clean).length > 150000) clean = clean.map(({editorState, printState, ...l}) => l);
    if (JSON.stringify(clean).length > 150000) throw new StoreError('הסל גדול מדי לשיתוף');
    const id = crypto.randomBytes(8).toString('hex'), at = now();
    const keep = Object.entries(read()).filter(([, d]) => at - Date.parse(d.createdAt) < DAYS * 864e5).sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt)).slice(-(MAX - 1));
    write({...Object.fromEntries(keep), [id]: {kind: 'cart', lines: clean, createdAt: new Date(at).toISOString()}});
    return id;
  }
  function getCart(id) {
    const d = typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? read()[id] : null;
    if (!d || d.kind !== 'cart' || now() - Date.parse(d.createdAt) >= DAYS * 864e5) throw new StoreError('הסל ששותף לא נמצא או שפג תוקפו', 404);
    return {lines: d.lines, createdAt: d.createdAt};
  }
  return {create, get, createCart, getCart};
}
