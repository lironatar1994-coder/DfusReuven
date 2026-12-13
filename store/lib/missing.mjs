import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* Pages that were asked for and not found (an old link in Google, a typo in a link someone shared), how often and
   from where, and the shop's redirects from such a path to a page that exists. Scanners looking for WordPress, .env
   and the like are left out. DATA_DIR/missing.json, in the nightly backup. */
const SCAN = /\.(?:php\d?|aspx?|jsp|cgi|env|git|sql|bak|old|zip|tar|gz|rar|7z|ini|log|ya?ml|sh|py|rb|dll|exe)(?:$|\/)|^\/(?:wp-|wordpress|xmlrpc|phpmyadmin|pma|cgi-bin|vendor\/|\.|config|actuator|owa|ecp|autodiscover|remote|solr|boaform|hudson|manager\/|console)|\/(?:wp-|\.git|\.env)/i;
const clean = p => String(p || '').split('?')[0].slice(0, 200);

export function createMissing(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'missing.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {paths: {}, ignored: [], redirects: {}};
  let timer = null;
  const write = () => { timer = null; const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book), {mode: 0o600}); fs.renameSync(tmp, filename); };
  const later = () => { timer ||= setTimeout(write, 5000); timer.unref?.(); };
  return {
    record(pathname, referer = '') {
      const p = clean(pathname);
      if (!p.startsWith('/') || SCAN.test(p) || book.ignored.includes(p) || book.redirects[p]) return false;
      let from = ''; try { from = referer ? new URL(referer).host : ''; } catch { from = ''; }
      const e = book.paths[p] || (Object.keys(book.paths).length >= 300 ? null : {count: 0, first: now().toISOString()});
      if (!e) return false;
      e.count++; e.last = now().toISOString(); if (from) e.from = from.slice(0, 80);
      book.paths[p] = e; later();
      return true;
    },
    redirectFor: pathname => book.redirects[clean(pathname)] || '',
    list: () => ({paths: Object.entries(book.paths).map(([p, e]) => ({path: p, ...e})).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)), redirects: book.redirects}),
    // a redirect to a page of the site ("/product.html?id=…"), or none; ignore hides a path for good
    set({from, to, ignore}) {
      const p = clean(from);
      if (!p.startsWith('/') || p.startsWith('//')) throw new StoreError('הכתובת אינה תקינה');
      if (ignore === true) { book.ignored = [...new Set([...book.ignored, p])].slice(-500); delete book.paths[p]; }
      else if (to === null || to === '') delete book.redirects[p];
      else {
        let target = String(to).trim();
        try { const u = new URL(target, 'https://x.invalid'); if (u.host !== 'x.invalid' && !/(^|\.)dfusreuven\.co\.il$/.test(u.host)) throw new Error(); target = u.pathname + u.search + u.hash; } catch { throw new StoreError('אפשר להפנות רק לדף באתר'); }
        if (!target.startsWith('/') || target.startsWith('//') || target === p) throw new StoreError('אפשר להפנות רק לדף אחר באתר');
        book.redirects[p] = target.slice(0, 300); delete book.paths[p];
      }
      write();
      return this.list();
    },
    flush: write,
  };
}
