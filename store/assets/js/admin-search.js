/* One search for the whole admin (Ctrl+K, "/" outside the orders list, the search button in the side bar or the page
   head on a phone): orders by number, name, phone or product, customers by phone, quote requests, products,
   suppliers, designs and the admin's own screens. Enter or a tap goes straight to it. */
(() => {
  const {$, escape, money, icon, api, typing} = window.DRA;
  const STATUS = {request_saved: 'חדשה', in_review: 'בטיפול', ready: 'מוכנה', completed: 'הושלמה', cancelled: 'בוטלה'};
  const MAX = 6;
  document.body.insertAdjacentHTML('beforeend', `<dialog class="gsearch" id="gsearch" aria-label="חיפוש בכל הניהול">
    <div class="gsearch__bar">${icon('search')}<input class="gsearch__input" id="gs-input" type="search" placeholder="הזמנה, לקוח, טלפון, מוצר או ספק" dir="auto" autocomplete="off" spellcheck="false" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="gs-list" aria-autocomplete="list"><button class="icon-btn" type="button" data-close aria-label="סגירה">${icon('x')}</button></div>
    <div class="gsearch__list" id="gs-list" role="listbox" aria-label="תוצאות"></div></dialog>`);
  const box = $('#gsearch'), input = $('#gs-input'), list = $('#gs-list');
  let cache = null, loadedAt = 0, loading = null, active = 0, opener = null;

  const norm = s => String(s ?? '').toLowerCase().replace(/[״"׳'`]/g, '').replace(/\s+/g, ' ').trim();
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const phoneKey = p => digits(p).replace(/^972/, '0');
  const designDue = o => (o.designs || []).filter(d => ['working', 'proof', 'changes', 'approved'].includes(d.status)).reduce((sum, d) => sum + (d.hours || 0) * (d.hourly || 100), 0);
  const no = o => o.number ? `#${o.number}` : o.id;

  // everything is fetched when the search opens (and again after a minute), each part on its own
  function load() {
    if (cache && Date.now() - loadedAt < 60000) return Promise.resolve(cache);
    loading ||= Promise.all([
      api('/api/admin/requests').catch(() => null), api('/api/admin/products').catch(() => null),
      api('/api/admin/suppliers').catch(() => null), api('/api/admin/designs').catch(() => null),
    ]).then(([requests, products, suppliers, designs]) => {
      const orders = requests?.orders || [], customers = new Map();
      for (const o of orders) {
        const key = phoneKey(o.customer?.phone);
        if (key.length < 9 || o.test) continue;
        const c = customers.get(key) || {key, name: o.customer.name, phone: o.customer.phone, orders: 0, last: ''};
        c.orders++; if (o.createdAt > c.last) { c.last = o.createdAt; c.name = o.customer.name || c.name; }
        customers.set(key, c);
      }
      cache = {orders, customers: [...customers.values()], contacts: requests?.contacts || [], products: products?.products || [], suppliers: suppliers?.suppliers || [], designs: designs?.designs || [], designStatus: designs?.statuses || {}};
      loadedAt = Date.now(); loading = null;
      return cache;
    });
    return loading;
  }
  const pages = () => [...document.querySelectorAll('.side__nav a[data-view]')].filter(a => !a.hidden).map(a => ({title: a.querySelector('span')?.textContent || '', href: a.getAttribute('href'), icon: (a.querySelector('use')?.getAttribute('href') || '#a-grid').replace('#a-', '')}));

  // a score per entry: an exact order number first, then the start of a name, then anywhere in it
  function search(q) {
    const t = norm(q).replace(/^#/, ''), d = digits(t), numeric = /^\d+$/.test(t), groups = [];
    const hit = (text, base) => { const n = norm(text); return !t || !n ? 0 : n.startsWith(t) ? base + 5 : n.includes(t) ? base : 0; };
    const phoneHit = (p, base) => d.length >= 3 && phoneKey(p).includes(d.replace(/^972/, '0')) ? base : 0;
    // each group remembers its best score, so a product's own name comes before orders that only contain it
    let best = 0;
    const top = (entries, score) => { const found = entries.map(e => [score(e), e]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]); best = found[0]?.[0] || 0; return found.slice(0, MAX).map(([, e]) => e); };
    const add = (title, entries) => { if (entries.length) groups.push({title, entries, best}); };
    if (!t) { add('מסכים', pages().map(p => ({...p, kind: 'page'}))); return groups; }
    const c = cache;
    add('מסכים', top(pages(), p => hit(p.title, 30)).map(p => ({...p, kind: 'page'})));
    if (!c) return groups;
    // a test order stays findable, below the real ones
    add('הזמנות', top(c.orders, o => ((numeric && String(o.number) === t ? 100 : 0) || (o.id.toLowerCase().includes(t) ? 80 : 0) || phoneHit(o.customer?.phone, 70)
        || hit(o.customer?.name, 60) || hit(o.customer?.email, 50) || Math.max(0, ...o.items.map(i => hit(i.name, 40))) || hit(o.coupon, 30)) - (o.test ? 25 : 0))
      .map(o => ({kind: 'order', href: `/admin#${encodeURIComponent(o.id)}`, title: `הזמנה ${no(o)} · ${o.customer?.name || ''}`, sub: `${o.items[0]?.name || ''}${o.items.length > 1 ? ` ועוד ${o.items.length - 1}` : ''} · ${money((o.total || 0) + designDue(o))}`, tag: o.test ? 'בדיקה' : STATUS[o.status] || ''})));
    add('לקוחות', top(c.customers, k => phoneHit(k.phone, 70) || hit(k.name, 60))
      .map(k => ({kind: 'customer', href: `/admin#c:${k.key}`, title: k.name || k.phone, sub: k.phone, tag: k.orders === 1 ? 'הזמנה אחת' : `${k.orders} הזמנות`})));
    add('הצעות מחיר', top(c.contacts, q => (q.id.toLowerCase().includes(t) ? 80 : 0) || phoneHit(q.customer?.phone, 70) || hit(q.customer?.name, 60) || hit(q.message, 30))
      .map(q => ({kind: 'quote', href: `/admin#${encodeURIComponent(q.id)}`, title: q.customer?.name || q.id, sub: String(q.message || '').slice(0, 70), tag: (q.status || 'open') === 'open' ? 'פתוחה' : 'טופלה'})));
    add('מוצרים', top(c.products, p => (p.sku && norm(p.sku) === t ? 90 : 0) || hit(p.name, 60) || hit(p.sku, 50))
      .map(p => ({kind: 'product', href: `/admin/products?id=${encodeURIComponent(p.id)}`, title: p.name, sub: [p.sku && `מק״ט ${p.sku}`, p.price ? `מ־${money(p.price)}` : ''].filter(Boolean).join(' · '), tag: p.hidden ? 'מוסתר' : ''})));
    add('ספקים', top(c.suppliers, s => hit(s.name, 60) || phoneHit(s.contact?.phone, 55) || hit(s.city, 40) || hit(s.contact?.name, 35))
      .map(s => ({kind: 'supplier', href: `/admin/suppliers/${encodeURIComponent(s.id)}`, title: s.name, sub: [s.city, s.contact?.name].filter(Boolean).join(' · '), tag: s.status === 'paused' ? 'מושהה' : s.status === 'archived' ? 'בארכיון' : ''})));
    add('עיצובים', top(c.designs, x => (numeric && String(x.orderNumber) === t ? 90 : 0) || hit(x.customer?.name, 60) || hit(x.item?.name, 45))
      .map(x => ({kind: 'design', href: `/admin/designs#${encodeURIComponent(x.id)}`, title: `${x.item?.name || ''} · ${x.customer?.name || ''}`, sub: `הזמנה ${x.orderNumber ? `#${x.orderNumber}` : x.orderId}`, tag: c.designStatus[x.status] || ''})));
    return groups.sort((a, b) => b.best - a.best);
  }
  // what was typed, marked where it appears in a result
  const mark = text => { const str = String(text ?? ''), typed = input.value.trim(), at = typed ? str.toLowerCase().indexOf(typed.toLowerCase()) : -1;
    return at < 0 ? escape(str) : `${escape(str.slice(0, at))}<mark>${escape(str.slice(at, at + typed.length))}</mark>${escape(str.slice(at + typed.length))}`; };
  const ICON = {page: 'grid', order: 'inbox', customer: 'user', quote: 'chat', product: 'box', supplier: 'truck', design: 'pen'};
  function render() {
    const groups = search(input.value);
    let i = 0;
    const rows = groups.map(g => `<div class="gs-group" role="group" aria-label="${escape(g.title)}"><h3 aria-hidden="true">${escape(g.title)}</h3>${g.entries.map(e => `<a class="gs-item" role="option" id="gs-${i}" data-i="${i++}" href="${escape(e.href)}" aria-selected="false"><span class="gs-ic">${icon(e.icon || ICON[e.kind])}</span><span class="gs-main"><b>${mark(e.title)}</b>${e.sub ? `<span class="sub">${mark(e.sub)}</span>` : ''}</span>${e.tag ? `<span class="gs-tag">${escape(e.tag)}</span>` : ''}</a>`).join('')}</div>`).join('');
    list.innerHTML = rows || (input.value.trim() ? (cache ? '<p class="gs-empty">לא נמצא</p>' : '<p class="gs-empty">טוען…</p>') : '');
    select(0);
  }
  function select(n) {
    const items = [...list.querySelectorAll('.gs-item')];
    if (!items.length) { input.removeAttribute('aria-activedescendant'); return; }
    active = (n + items.length) % items.length;
    items.forEach((el, k) => el.setAttribute('aria-selected', String(k === active)));
    input.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({block: 'nearest'});
  }
  // the same page with another #: the page opens it without reloading (orders, customers, designs)
  function go(href) {
    const url = new URL(href, location.origin);
    box.close();
    if (url.pathname === location.pathname && url.search === location.search && url.hash) { if (location.hash === url.hash) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = url.hash; }
    else location.href = url.href;
  }
  function open() {
    if (box.open) { input.select(); return; }
    opener = document.activeElement;
    box.showModal(); input.value = ''; render(); input.focus();
    load().then(() => { if (box.open) render(); }).catch(() => {});
  }
  box.addEventListener('close', () => { const back = opener; opener = null; if (back?.isConnected) setTimeout(() => back.focus()); });
  box.addEventListener('click', event => {
    if (event.target === box || event.target.closest('[data-close]')) { box.close(); return; }
    const item = event.target.closest('.gs-item');
    if (item && !event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); go(item.getAttribute('href')); }
  });
  list.addEventListener('mousemove', event => { const item = event.target.closest('.gs-item'); if (item && Number(item.dataset.i) !== active) select(Number(item.dataset.i)); });
  input.addEventListener('input', render);
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); select(active + (event.key === 'ArrowDown' ? 1 : -1)); }
    else if (event.key === 'Enter') { event.preventDefault(); const item = list.querySelector(`#gs-${active}`); if (item) go(item.getAttribute('href')); }
  });
  document.addEventListener('click', event => { if (event.target.closest('[data-gsearch]')) open(); });
  // Ctrl+K anywhere; "/" too, except in the orders list where it searches the list
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') { event.preventDefault(); open(); return; }
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !typing(event.target) && !document.querySelector('dialog[open]') && !$('#view-inbox:not([hidden])')) { event.preventDefault(); open(); }
  });
})();
