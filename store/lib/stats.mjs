import fs from 'node:fs';
import path from 'node:path';

/* The shop's own visit counts, without cookies and without anything about the visitor: the storefront sends a step
   (a visit, a product page, adding to the cart, the checkout page) with a random id kept for that browser tab only
   (sessionStorage), and here each step is counted once per tab per day; product pages and carts per product too, and
   where a visit came from (search, social networks, WhatsApp, direct, other sites). No IP, no address, no device.
   Days are kept in DATA_DIR/stats.json for 400 days; the ids stay in memory only. */

export const STEPS = ['visit', 'product', 'cart', 'checkout'];
const SOURCES = ['search', 'social', 'whatsapp', 'direct', 'other', 'ads'];
const dayIL = (at = new Date()) => at.toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
// the referrer's host (only that is sent) → a kind of source
export function sourceOf(host = '', campaign = '') {
  const h = String(host).toLowerCase();
  if (campaign) return 'ads';
  if (!h) return 'direct';
  if (/(^|\.)(google|bing|yahoo|duckduckgo|yandex)\./.test(h)) return 'search';
  if (/(^|\.)(facebook|fb|instagram|tiktok|twitter|x|linkedin|pinterest|youtube)\.|^t\.co$|^l\.facebook|^lm\.facebook/.test(h)) return 'social';
  if (/whatsapp|^wa\.me$/.test(h)) return 'whatsapp';
  return 'other';
}

export function createStats(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'stats.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {days: {}};
  const seen = new Map();
  let dirty = false, timer = null;
  const write = () => { timer = null; if (!dirty) return; dirty = false; const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book), {mode: 0o600}); fs.renameSync(tmp, filename); };
  const later = () => { dirty = true; timer ||= setTimeout(write, 20000); timer.unref?.(); };
  const blank = () => ({steps: Object.fromEntries(STEPS.map(s => [s, 0])), sources: {}, products: {}});
  return {
    // one step from the storefront; repeats from the same tab on the same day count once
    record({step, sid, product = '', host = '', campaign = '', q = ''}) {
      if (step === 'search') return this.miss(sid, q);
      if (!STEPS.includes(step) || typeof sid !== 'string' || !/^[0-9a-f]{12,32}$/.test(sid)) return false;
      if (product && (typeof product !== 'string' || !/^[a-z0-9-]{1,60}$/.test(product))) return false;
      const day = dayIL(now());
      if (!seen.has(day)) { seen.clear(); seen.set(day, new Set()); }
      // the step once per tab; each product once per tab and step
      const done = seen.get(day), stepKey = `${sid}|${step}`, productKey = product ? `${stepKey}|${product}` : '';
      const newStep = !done.has(stepKey), newProduct = !!productKey && !done.has(productKey);
      if ((!newStep && !newProduct) || done.size > 200000) return false;
      done.add(stepKey); if (productKey) done.add(productKey);
      const d = book.days[day] ||= blank();
      if (newStep) d.steps[step]++;
      if (newStep && step === 'visit') { const s = sourceOf(typeof host === 'string' ? host.slice(0, 120) : '', campaign); d.sources[s] = (d.sources[s] || 0) + 1; }
      if (newProduct && (step === 'product' || step === 'cart')) { const p = d.products[product] ||= {views: 0, carts: 0}; p[step === 'product' ? 'views' : 'carts']++; }
      const keep = Object.keys(book.days).sort().slice(-400); if (keep.length < Object.keys(book.days).length) book.days = Object.fromEntries(keep.map(k => [k, book.days[k]]));
      later();
      return true;
    },
    // a search that found nothing: the words (letters, digits up to 4 in a row, spaces), once per tab and day
    miss(sid, q) {
      if (typeof sid !== 'string' || !/^[0-9a-f]{12,32}$/.test(sid) || typeof q !== 'string') return false;
      const words = q.toLowerCase().replace(/\d{5,}/g, '').replace(/[^\p{L}\p{N}\s"'״׳-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (words.length < 2) return false;
      const day = dayIL(now());
      if (!seen.has(day)) { seen.clear(); seen.set(day, new Set()); }
      const done = seen.get(day), key = `${sid}|search|${words}`;
      if (done.has(key) || done.size > 200000) return false;
      done.add(key);
      const d = book.days[day] ||= blank(); d.misses ||= {};
      if (!(words in d.misses) && Object.keys(d.misses).length >= 300) return false;
      d.misses[words] = (d.misses[words] || 0) + 1;
      later();
      return true;
    },
    // the sums for a range of Israel days, both ends included
    range(from, to) {
      const out = blank(), byDay = [], misses = {};
      for (const [day, d] of Object.entries(book.days)) {
        if (day < from || day > to) continue;
        byDay.push({day, ...d.steps});
        for (const s of STEPS) out.steps[s] += d.steps[s] || 0;
        for (const [k, v] of Object.entries(d.sources || {})) out.sources[k] = (out.sources[k] || 0) + v;
        for (const [id, p] of Object.entries(d.products || {})) { const o = out.products[id] ||= {views: 0, carts: 0}; o.views += p.views; o.carts += p.carts; }
        for (const [w, n] of Object.entries(d.misses || {})) misses[w] = (misses[w] || 0) + n;
      }
      return {...out, misses: Object.entries(misses).map(([words, count]) => ({words, count})).sort((a, b) => b.count - a.count).slice(0, 40), days: byDay.sort((a, b) => a.day.localeCompare(b.day)), sources: SOURCES.map(s => ({source: s, visits: out.sources[s] || 0})).filter(s => s.visits)};
    },
    flush: write,
  };
}
