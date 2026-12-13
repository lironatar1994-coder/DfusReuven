/* The admin's service worker, served as /admin-sw.js for the scope /admin: it shows the shop's notifications (a new
   order, a quote request) on a phone or computer even when the admin is closed, and a tap opens that order.
   It also keeps the last copy of the admin's pages, code and data, so with no signal the admin still opens and shows
   what it showed last (the page says from when). Signing out empties it. */
const CACHE = 'dr-admin-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dr-admin-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// the network first; when it fails, the last good copy (data marked with the time it was saved)
const DATA = /^\/api\/(?:admin\/(?:requests|designs|jobs|products|suppliers|push|reports|site)|catalog)(?:$|\?)/;
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const page = request.mode === 'navigate' && /^\/admin(?:\/|$)/.test(url.pathname), data = DATA.test(url.pathname + url.search), code = /^\/(?:admin\/)?assets\//.test(url.pathname);
  if (!page && !data && !code) return;
  // every admin address is the same page; it is kept once
  const key = page ? '/admin' : url.pathname + url.search, saving = [];
  const answer = (async () => {
    // no cache storage (full, or a private window): the network as if there were no worker
    const cache = await caches.open(CACHE).catch(() => null), saved = () => cache ? cache.match(key, {ignoreVary: true}).catch(() => null) : null;
    if (cache && code && url.searchParams.has('v')) { const hit = await saved(); if (hit) return hit; }
    let response;
    try { response = await fetch(request); }
    catch (error) {
      const hit = await saved();
      if (!hit) throw error;
      if (!data) return hit;
      return new Response(await hit.blob(), {headers: {'Content-Type': 'application/json; charset=utf-8', 'X-DR-Offline': hit.headers.get('X-DR-Saved') || ''}});
    }
    if (cache && response.ok && !response.redirected) {
      const copy = response.clone();
      saving.push(page || code ? cache.put(key, copy) : copy.blob().then(body => cache.put(key, new Response(body, {headers: {'Content-Type': 'application/json; charset=utf-8', 'X-DR-Saved': new Date().toISOString()}}))));
      // a new version of a file replaces the old one
      if (code) saving.push(cache.keys().then(keys => Promise.all(keys.filter(k => { const u = new URL(k.url); return u.pathname === url.pathname && u.search !== url.search; }).map(k => cache.delete(k)))));
    }
    return response;
  })();
  event.respondWith(answer);
  // the copy is written after the answer goes out; the worker stays up until it is
  event.waitUntil(answer.then(() => Promise.all(saving)).catch(() => {}));
});

self.addEventListener('push', event => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { m = {body: event.data ? event.data.text() : ''}; }
  // the number of new orders on the app's icon (where the phone supports it)
  const badge = typeof m.count === 'number' && self.navigator.setAppBadge ? (m.count ? self.navigator.setAppBadge(m.count) : self.navigator.clearAppBadge()).catch(() => {}) : null;
  event.waitUntil(Promise.all([badge, self.registration.showNotification(m.title || 'דפוס ראובן', {
    body: m.body || '', tag: m.tag || undefined, renotify: Boolean(m.tag), dir: 'rtl', lang: 'he',
    icon: '/assets/brand/icon-192.png', badge: '/assets/brand/badge-96.png', data: {url: m.url || '/admin/today', order: m.order || '', title: m.title || ''},
    actions: Array.isArray(m.actions) ? m.actions.slice(0, 2) : [],
  })]));
});

// "אישור" on a new order's notification: approved without opening the app, only if it is still new; otherwise the order opens
async function approve(data, url) {
  try {
    const r = await fetch('/api/admin/orders/status', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: data.order, status: 'in_review', expect: 'request_saved'})});
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(answer.error || '');
    const n = answer.entry?.number ? `#${answer.entry.number}` : '';
    await self.registration.showNotification(`הזמנה ${n} אושרה`, {body: answer.job ? `נשלחה ל${answer.job.supplierName}` : 'עברה לטיפול', tag: `approved-${data.order}`, dir: 'rtl', lang: 'he', icon: '/assets/brand/icon-192.png', badge: '/assets/brand/badge-96.png', data: {url}});
  } catch { return openAdmin(url); }
}
function openAdmin(url) {
  return self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(async windows => {
    const open = windows.find(w => new URL(w.url).pathname.startsWith('/admin'));
    if (open) { try { const moved = await open.navigate(url); return (moved || open).focus(); } catch { return open.focus(); } }
    return self.clients.openWindow(url);
  });
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/admin/today', self.location.origin).href;
  event.waitUntil(event.action === 'approve' && event.notification.data?.order ? approve(event.notification.data, url) : openAdmin(url));
});
