/* The customer's order notifications only ("ההזמנה מוכנה", "סקיצה מחכה לאישור"), for someone who asked for them on the
   order page. It caches nothing and handles no requests, so the store works exactly as without it. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { m = {body: event.data ? event.data.text() : ''}; }
  event.waitUntil(self.registration.showNotification(m.title || 'דפוס ראובן', {
    body: m.body || '', tag: m.tag || undefined, dir: 'rtl', lang: 'he',
    icon: '/assets/brand/icon-192.png', badge: '/assets/brand/badge-96.png', data: {url: m.url || '/orders.html'},
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/orders.html', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(async windows => {
    const open = windows.find(w => !new URL(w.url).pathname.startsWith('/admin'));
    if (open) { try { const moved = await open.navigate(url); return (moved || open).focus(); } catch { return open.focus(); } }
    return self.clients.openWindow(url);
  }));
});
