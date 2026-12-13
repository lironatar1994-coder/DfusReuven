/* Admin shell (navigation, side drawer, modal, toast, the ⋯ menu, new-order alerts) shared by every view, and the
   requests inbox at /admin. The prices view is assets/js/admin-prices.js; the products view is assets/js/admin-products.js;
   suppliers are assets/js/admin-suppliers.js; reports assets/js/admin-reports.js; email alerts assets/js/admin-settings.js. */
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  // "20×30" and "119–210" would show reversed inside Hebrew text; keep each number group left to right.
  const bidi = value => escape(value).replace(/\d+(?:[.:]\d+)?(?:\s*[×–]\s*\d+(?:[.:]\d+)?)+/g, m => `<bdi dir="ltr">${m}</bdi>`);
  // a moment as people say it: היום 16:11, אתמול 09:51, יום ג׳ 14:00 this week, 19.10 · 16:11 this year, 19.10.25 before
  const when = iso => {
    if (!iso) return '';
    const d = new Date(iso), tz = {timeZone: 'Asia/Jerusalem'}, key = x => x.toLocaleDateString('en-CA', tz), now = new Date();
    const time = d.toLocaleTimeString('he-IL', {...tz, hour: '2-digit', minute: '2-digit'}), days = Math.round((Date.parse(key(now)) - Date.parse(key(d))) / 864e5);
    if (days === 0) return `היום ${time}`;
    if (days === 1) return `אתמול ${time}`;
    if (days > 1 && days < 7) return `${d.toLocaleDateString('he-IL', {...tz, weekday: 'short'})} ${time}`;
    if (key(d).slice(0, 4) === key(now).slice(0, 4)) return `${d.toLocaleDateString('he-IL', {...tz, day: 'numeric', month: 'numeric'})} · ${time}`;
    return d.toLocaleDateString('he-IL', {...tz, day: 'numeric', month: 'numeric', year: '2-digit'});
  };
  const money = value => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2}).format(value);
  const date = (iso, options = {dateStyle: 'short', timeStyle: 'short'}) => new Date(iso).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', ...options});
  const icon = name => `<svg class="ic" aria-hidden="true"><use href="#a-${name}"/></svg>`;
  async function api(path, body) {
    let response;
    try { response = await fetch(location.origin + path, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {}); }
    catch { offlineBar(new Date().toISOString(), true); throw Object.assign(Error('אין חיבור לאינטרנט. נסו שוב כשיש קליטה'), {status: 0}); }
    // with no signal the service worker answers with the last copy, and says from when
    if (!body) offlineBar(response.headers.get('X-DR-Offline'));
    const data = await response.json().catch(() => ({}));
    // signed out (or the sign-in ran out): to the sign-in page, and back here after it
    if (response.status === 401 && path.startsWith('/api/admin/')) location.href = `/admin-login?next=${encodeURIComponent(location.pathname + location.search)}`;
    if (!response.ok) throw Object.assign(Error(data.error || 'הפעולה נכשלה. נסו שוב'), {status: response.status});
    return data;
  }
  // A spreadsheet file Excel opens with Hebrew intact (UTF-8 with a byte-order mark).
  function downloadCsv(filename, rows) {
    const cell = value => { const text = String(value ?? ''); return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
    const blob = new Blob(['﻿' + rows.map(row => row.map(cell).join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'});
    const link = Object.assign(document.createElement('a'), {href: URL.createObjectURL(blob), download: filename});
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  // script errors reach the shop (lib/errors.mjs): the message, file, line and page path; nothing about the visitor
  (() => {
    let sent = 0;
    const quiet = /Failed to fetch|Load failed|NetworkError|AbortError|aborted|cancelled|Network request failed/i;
    const report = (message, source = '', line = 0) => {
      if (sent >= 5 || !message || quiet.test(String(message))) return; sent++;
      try { const body = JSON.stringify({message: String(message).slice(0, 300), source: String(source || '').slice(0, 200), line: Number(line) || 0, page: location.pathname}); if (!navigator.sendBeacon?.('/api/err', new Blob([body], {type: 'application/json'}))) fetch('/api/err', {method: 'POST', body, keepalive: true, headers: {'Content-Type': 'application/json'}}).catch(() => {}); } catch { /* not reported */ }
    };
    addEventListener('error', e => { if (e.filename && !e.filename.startsWith(location.origin)) return; report(e.message, e.filename, e.lineno); });
    addEventListener('unhandledrejection', e => report(e.reason?.message || String(e.reason || '')));
  })();
  const typing = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const phone = () => matchMedia('(max-width: 760px)').matches;
  // minutes the way people say them: "30 דקות", "שעה", "2.5 שעות"
  const duration = m => m === null || m === undefined ? '' : m < 60 ? `${m} דקות` : m === 60 ? 'שעה' : m === 120 ? 'שעתיים' : `${Math.round(m / 6) / 10} שעות`;
  // the same empty state on every screen: what is missing, why, and what to do about it
  const emptyState = (title, text = '', actions = '') => `<div class="empty"><b>${title}</b>${text ? `<p>${text}</p>` : ''}${actions ? `<div class="empty__actions">${actions}</div>` : ''}</div>`;
  // the strip at the top while the admin shows its last copy: "אין חיבור · מוצג מ־14:32"
  let offlineAt = '';
  function offlineBar(savedAt, failed = false) {
    if (!savedAt && !failed) { if (offlineAt) { offlineAt = ''; document.querySelector('#offline-bar')?.remove(); } return; }
    if (failed && offlineAt) return;
    offlineAt = savedAt || offlineAt;
    let bar = document.querySelector('#offline-bar');
    if (!bar) { bar = Object.assign(document.createElement('div'), {id: 'offline-bar', className: 'offline-bar'}); bar.setAttribute('role', 'status'); document.body.prepend(bar); }
    bar.textContent = failed ? 'אין חיבור לאינטרנט' : `אין חיבור · מוצג מ־${new Date(savedAt).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'})}`;
  }
  addEventListener('online', () => { if (offlineAt) location.reload(); });
  const copyText = async text => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

  /* ---------- toast: one line, and at most one action (e.g. "ביטול" for five seconds) ---------- */
  let toastTimer, toastAction = null;
  const hideToast = () => { $('#toast').hidden = true; toastAction = null; };
  function toast(text, error = false, {action = null, ms = 0} = {}) {
    const el = $('#toast');
    el.className = 'toast' + (error ? ' toast--error' : '');
    el.innerHTML = (error ? '' : icon('check')) + `<span>${escape(text)}</span>` + (action ? `<button class="toast__action" type="button">${escape(action.label)}</button>` : '');
    toastAction = action;
    el.hidden = false;
    el.dataset.ms = ms || (action ? 5000 : error ? 7000 : 3500);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, Number(el.dataset.ms));
  }
  const runToastAction = () => { const action = toastAction; clearTimeout(toastTimer); hideToast(); action?.run(); };
  $('#toast').addEventListener('click', event => { if (event.target.closest('.toast__action') && toastAction) runToastAction(); });
  // the pointer on the toast keeps it; leaving it gives two more seconds
  $('#toast').addEventListener('mouseenter', () => clearTimeout(toastTimer));
  $('#toast').addEventListener('mouseleave', () => { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 2000); });

  /* ---------- drawer, modal and the "עוד" sheet; each gives focus back to what opened it ---------- */
  const opener = () => { const el = document.activeElement; return el && el !== document.body ? {el, key: el.closest('[data-focus]')?.dataset.focus || ''} : null; };
  // the same control after a redraw is found by its data-focus key
  const giveBack = o => { if (!o) return; const el = o.el.isConnected ? o.el : o.key ? document.querySelector(`[data-focus="${CSS.escape(o.key)}"]`) : null; el?.focus(); };
  const drawer = $('#drawer');
  let drawerClosed = null, drawerOpener = null;
  function openDrawer({title, body, foot = '', onClose = null}) {
    $('#drawer-title').innerHTML = title;
    $('#drawer-body').innerHTML = body;
    $('#drawer-foot').innerHTML = foot;
    drawerClosed = onClose;
    if (!drawer.open) { drawerOpener = opener(); drawer.showModal(); drawer.focus(); }
    $('#drawer-body').scrollTop = 0;
  }
  const closeDrawer = () => { if (drawer.open) drawer.close(); };
  drawer.addEventListener('close', () => { const done = drawerClosed, back = drawerOpener; drawerClosed = drawerOpener = null; done?.(); setTimeout(() => giveBack(back)); });
  drawer.addEventListener('click', event => { if (event.target === drawer || event.target.closest('[data-close]')) closeDrawer(); });

  const modal = $('#modal');
  let modalSubmit = null, modalClosed = null, modalOpener = null;
  function openModal({title, body, foot, onSubmit, onClose = null}) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = body;
    $('#modal-foot').innerHTML = foot;
    modalSubmit = onSubmit; modalClosed = onClose;
    $('#modal-body').oninput = $('#modal-body').onchange = $('#modal-body').onclick = null;
    if (!modal.open) { modalOpener = opener(); modal.showModal(); }
    modal.focus();
  }
  const closeModal = () => { if (modal.open) modal.close(); };
  $('#modal-form').addEventListener('submit', event => { event.preventDefault(); modalSubmit?.(event.submitter?.value || ''); });
  modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-close]')) closeModal(); });
  modal.addEventListener('close', () => { const done = modalClosed, back = modalOpener; modalClosed = modalOpener = null; done?.(); setTimeout(() => giveBack(back)); });

  const view = location.pathname.startsWith('/admin/team') ? 'team' : location.pathname.startsWith('/admin/today') ? 'today' : location.pathname.startsWith('/admin/customers') ? 'customers' : location.pathname.startsWith('/admin/site') ? 'site' : location.pathname.startsWith('/admin/prices') ? 'prices' : location.pathname.startsWith('/admin/products') ? 'products' : location.pathname.startsWith('/admin/settings') ? 'settings' : location.pathname.startsWith('/admin/suppliers') ? 'suppliers' : location.pathname.startsWith('/admin/reports') ? 'reports' : location.pathname.startsWith('/admin/designs') ? 'designs' : 'inbox';
  $('#view-' + view).hidden = false;
  document.title = ({team: 'צוות', today: 'היום', customers: 'לקוחות', site: 'האתר', inbox: 'הזמנות ופניות', prices: 'מחירים', products: 'מוצרים', settings: 'התראות במייל', suppliers: 'ספקים', reports: 'דוחות', designs: 'עיצובים'}[view]) + ' | דפוס ראובן';
  document.querySelectorAll('.side__nav a, #more-sheet a[data-view]').forEach(link => { if (link.dataset.view === view) link.setAttribute('aria-current', 'page'); });
  // phones: five tabs at the bottom; "עוד" opens the rest (products, email alerts, the site)
  const sheet = $('#more-sheet');
  let sheetOpener = null;
  $('.side__more').classList.toggle('is-current', ['team', 'customers', 'products', 'settings', 'prices', 'site', 'reports'].includes(view));
  $('.side__more').addEventListener('click', () => { sheetOpener = opener(); sheet.showModal(); });
  sheet.addEventListener('click', event => { if (event.target === sheet || event.target.closest('[data-close]')) sheet.close(); });
  sheet.addEventListener('close', () => { const back = sheetOpener; sheetOpener = null; setTimeout(() => giveBack(back)); });

  /* phones: the order panel and the "עוד" sheet can be swiped away, following the finger (past a third, or a quick flick, closes);
     a touch in a field or in something that scrolls the same way is left alone */
  const scrollsAlong = (el, panel, axis) => {
    for (let n = el; n && n !== panel.parentElement; n = n.parentElement) {
      if (axis === 'x' && /(auto|scroll)/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth + 2) return true;
      if (axis === 'y' && n.scrollTop > 0) return true;
    }
    return false;
  };
  function swipeAway(panel, {axis = 'x', sign = 1, close}) {
    let from = null, d = 0, t0 = 0;
    const pos = e => axis === 'x' ? [e.touches[0].clientX, e.touches[0].clientY] : [e.touches[0].clientY, e.touches[0].clientX];
    panel.addEventListener('touchstart', e => {
      from = phone() && e.touches.length === 1 && !e.target.closest('input, textarea, select, [contenteditable], canvas') && !scrollsAlong(e.target, panel, axis) ? pos(e) : null;
      d = 0; t0 = Date.now();
    }, {passive: true});
    panel.addEventListener('touchmove', e => {
      if (!from) return;
      const [a, c] = pos(e), along = (a - from[0]) * sign, across = c - from[1];
      if (!d && (Math.abs(across) > Math.abs(along) || along < -4)) { from = null; return; }
      d = Math.max(0, along);
      panel.style.animation = 'none'; panel.style.transition = 'none';
      panel.style.transform = axis === 'x' ? `translateX(${d * sign}px)` : `translateY(${d * sign}px)`;
    }, {passive: true});
    const end = () => {
      if (!from) return;
      from = null;
      const go = d > (axis === 'x' ? panel.offsetWidth : panel.offsetHeight) / 3 || (d > 40 && Date.now() - t0 < 250);
      panel.style.transition = 'transform .18s ease'; panel.style.transform = '';
      setTimeout(() => { panel.style.transition = ''; panel.style.animation = ''; }, 200);
      if (go) close();
    };
    panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
  }
  swipeAway(drawer, {axis: 'x', sign: -1, close: closeDrawer});
  swipeAway(sheet, {axis: 'y', sign: 1, close: () => sheet.close()});
  // "התראות במייל" is marked until a Gmail account is connected (in the sidebar, on "עוד" and in its sheet)
  const mailFlag = configured => ['#count-settings', '#count-more', '#count-sheet'].forEach(id => { $(id).hidden = configured; });

  /* ---------- page heads on phones: secondary actions in a ⋯ menu ---------- */
  let uid = 0;
  function enhanceHead(head) {
    head.dataset.enhanced = '';
    if (!head.querySelector('.actions')) head.insertAdjacentHTML('beforeend', '<div class="actions"></div>');
    const actions = head.querySelector('.actions');
    // phones: the admin-wide search sits in every page head (the side bar holds it on a computer)
    actions.insertAdjacentHTML('beforeend', `<button class="icon-btn head-bell" type="button" data-alerts aria-label="מה חדש">${icon('bell')}</button><button class="icon-btn head-search" type="button" data-gsearch aria-label="חיפוש בכל הניהול">${icon('search')}</button>`);
    // buttons and links that are not the page's main action; data-menu-only ones live only in the menu
    const secondary = [...actions.children].filter(el => el.matches('.btn:not(.btn--primary)') && !el.hasAttribute('data-keep'));
    secondary.forEach(el => el.classList.add('is-secondary'));
    const always = [...actions.querySelectorAll('[data-menu-only]')].some(el => el.dataset.menuOnly !== 'mobile');
    if (secondary.length) actions.insertAdjacentHTML('beforeend', `<div class="more${always ? ' more--always' : ''}"><button class="icon-btn more__btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="פעולות נוספות">${icon('dots')}</button><div class="more__menu" role="menu" hidden></div></div>`);
  }
  const menuItems = more => [...more.parentElement.children].filter(el => el !== more && el.classList.contains('is-secondary')
    && el.dataset.off !== '1' && (el.dataset.menuOnly !== undefined ? (el.dataset.menuOnly === 'mobile' ? phone() : el.dataset.menuOnly === 'desktop' ? !phone() : true) : phone() && !el.hidden));
  function openMenu(more) {
    const menu = more.querySelector('.more__menu'), items = menuItems(more);
    menu.innerHTML = items.map((el, i) => `<button type="button" role="menuitem" tabindex="-1" data-item="${i}"${el.disabled ? ' disabled' : ''}>${el.innerHTML}</button>`).join('');
    menu.items = items;
    menu.hidden = false;
    more.querySelector('.more__btn').setAttribute('aria-expanded', 'true');
    menu.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
  }
  function closeMenu(more, focus = true) {
    more.querySelector('.more__menu').hidden = true;
    more.querySelector('.more__btn').setAttribute('aria-expanded', 'false');
    if (focus) more.querySelector('.more__btn').focus();
  }
  document.addEventListener('click', event => {
    const openMenuEl = document.querySelector('.more__menu:not([hidden])');
    const button = event.target.closest('.more__btn');
    if (button) { const more = button.parentElement, wasOpen = !more.querySelector('.more__menu').hidden; if (openMenuEl) closeMenu(openMenuEl.parentElement, false); if (!wasOpen) openMenu(more); return; }
    const item = event.target.closest('.more__menu [role="menuitem"]');
    if (item) { const menu = item.closest('.more__menu'), target = menu.items[item.dataset.item]; closeMenu(menu.parentElement); target.click(); return; }
    if (openMenuEl && !event.target.closest('.more')) closeMenu(openMenuEl.parentElement, false);
  });
  document.addEventListener('keydown', event => {
    const menu = event.target.closest?.('.more__menu');
    if (!menu) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')], i = items.indexOf(event.target);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
    else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); (event.key === 'Home' ? items[0] : items.at(-1))?.focus(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(menu.parentElement); }
    else if (event.key === 'Tab') closeMenu(menu.parentElement, false);
  });
  /* tabs: one tab stop per tab list (the selected tab); the arrows move between tabs and open them */
  const syncTabs = () => document.querySelectorAll('[role="tablist"]').forEach(list => {
    const tabs = [...list.querySelectorAll('[role="tab"]')], current = tabs.find(t => t.getAttribute('aria-selected') === 'true') || tabs[0];
    tabs.forEach(t => { if (t.tabIndex !== (t === current ? 0 : -1)) t.tabIndex = t === current ? 0 : -1; });
  });
  document.addEventListener('keydown', event => {
    const tab = event.target.closest?.('[role="tab"]'), list = tab?.closest('[role="tablist"]');
    if (!list || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...list.querySelectorAll('[role="tab"]')], i = tabs.indexOf(tab), rtl = getComputedStyle(list).direction === 'rtl';
    const step = event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : rtl ? -1 : 1;
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[(i + step + tabs.length) % tabs.length];
    event.preventDefault();
    const key = next.dataset.tab;
    next.click();
    (key ? list.querySelector(`[data-tab="${CSS.escape(key)}"]`) : next)?.focus();
  });
  const enhance = () => { document.querySelectorAll('.page-head:not([data-enhanced])').forEach(enhanceHead); syncTabs(); };
  new MutationObserver(enhance).observe($('#main'), {childList: true, subtree: true});
  // Ctrl+Z takes back the last status change while its toast is up
  document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ' && !event.shiftKey && toastAction?.undo && !typing(event.target)) { event.preventDefault(); runToastAction(); } });

  // Marking a supplier job as paid (suppliers are paid per job): date, how, reference and amount.
  const PAY_METHOD = {transfer: 'העברה בנקאית', bit: 'ביט', check: 'צ׳ק', cash: 'מזומן', other: 'אחר'};
  function payModal(job, path, done) {
    const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'}), amount = job.supplierTotal + (job.carrier === 'supplier' ? job.shippingCost || 0 : 0);
    openModal({title: `תשלום לספק על עבודה ${job.number}`, body: `<p>${escape(job.supplierName)} · ${money(job.supplierTotal)} לעבודה${job.carrier === 'supplier' && job.shippingCost ? ` + ${money(job.shippingCost)} משלוח` : ''}</p>
      <div class="form-grid"><label class="field">תאריך התשלום<input class="input" type="date" id="pay-at" value="${today}" dir="ltr" required></label>
        <label class="field">איך שולם<select class="select" id="pay-method">${Object.entries(PAY_METHOD).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="field">סכום<span class="money"><input class="input" type="number" id="pay-amount" min="0" step="0.01" dir="ltr" value="${Math.round(amount * 100) / 100}"><span class="money__sym">₪</span></span></label>
        <label class="field">אסמכתא (לא חובה)<input class="input" id="pay-ref" maxlength="60" dir="auto" placeholder="מספר העברה או צ׳ק"></label></div>`,
      foot: '<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="pay-save">סימון ששולם</button>',
      onSubmit: async () => {
        try { const result = await api(path, {at: $('#pay-at').value, method: $('#pay-method').value, ref: $('#pay-ref').value, amount: Number($('#pay-amount').value)}); closeModal(); toast(`עבודה ${job.number} סומנה כשולמה`); done(result); }
        catch (error) { toast(error.message, true); }
      }});
  }

  /* ---------- a new order: a short sound, a browser notification (once allowed) and the count in the tab title ---------- */
  let audio = null;
  const wakeAudio = () => { try { audio ||= new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound on this browser */ } };
  // browsers start sound only after a tap or a key, so the first one wakes it
  document.addEventListener('pointerdown', wakeAudio, {once: true});
  document.addEventListener('keydown', wakeAudio, {once: true});
  function chime() {
    try {
      wakeAudio();
      const t = audio.currentTime;
      for (const [freq, at] of [[880, 0], [1320, .16]]) {
        const tone = audio.createOscillator(), gain = audio.createGain();
        tone.frequency.value = freq;
        gain.gain.setValueAtTime(.0001, t + at); gain.gain.exponentialRampToValueAtTime(.22, t + at + .02); gain.gain.exponentialRampToValueAtTime(.0001, t + at + .35);
        tone.connect(gain).connect(audio.destination); tone.start(t + at); tone.stop(t + at + .4);
      }
    } catch { /* no sound */ }
  }
  const canNotify = () => 'Notification' in window;
  const alertsState = () => !canNotify() ? 'none' : Notification.permission;
  const alertsLabel = () => ({granted: 'התראות על הזמנות: פעילות', denied: 'ההתראות חסומות בדפדפן', none: 'צליל על הזמנה חדשה (בלי התראות)'}[alertsState()] || 'הפעלת התראות על הזמנות חדשות');
  function notifyNew(fresh, open) {
    chime();
    // the server's notification already came to this device
    if (alertsState() !== 'granted' || pushOn) return;
    const o = fresh[0];
    try {
      const note = new Notification(fresh.length === 1 ? `הזמנה חדשה${o.number ? ` #${o.number}` : ''} מ${o.customer.name}` : `${fresh.length} הזמנות חדשות`,
        {body: fresh.length === 1 ? `${o.items[0]?.name || ''}${o.items.length > 1 ? ` ועוד ${o.items.length - 1}` : ''} · ${money(o.total || 0)}` : fresh.map(x => x.customer.name).join(', '), tag: 'dr-new-order', icon: '/assets/brand/favicon-32.png'});
      note.onclick = () => { window.focus(); note.close(); open(o); };
    } catch { /* phones show notifications only from an installed app; the sound and the toast still come */ }
  }
  // permission is asked only from a button the shop presses (the inbox ⋯ menu, or the email alerts page)
  async function askAlerts() {
    wakeAudio();
    const iphone = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (!canNotify()) { chime(); toast(iphone && !installed ? 'באייפון: בספארי לוחצים ״שיתוף״ ואז ״הוספה למסך הבית״, פותחים את הניהול מהמסך ומפעילים כאן התראות' : 'הדפדפן הזה לא מציג התראות. כשדף הניהול פתוח יושמע צליל על כל הזמנה חדשה', false, {ms: 9000}); return; }
    if (Notification.permission === 'denied') { toast('ההתראות חסומות. מאפשרים אותן בהגדרות האתר בדפדפן (המנעול ליד הכתובת), ואז לוחצים כאן שוב', true); return; }
    const result = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    const pushed = result === 'granted' && await pushSubscribe(true).catch(() => false);
    chime();
    toast(result !== 'granted' ? 'בלי התראות. כשדף הניהול פתוח יושמע צליל על הזמנה חדשה' : pushed ? 'מעכשיו: התראה על כל הזמנה חדשה, גם כשהניהול סגור' : 'מעכשיו: צליל והתראה על כל הזמנה חדשה, כל עוד דף הניהול פתוח', result !== 'granted');
    document.dispatchEvent(new Event('dr-alerts'));
  }

  /* ---------- the admin as an app: installed on the home screen, notified by the server even when it is closed ---------- */
  const swReady = 'serviceWorker' in navigator ? navigator.serviceWorker.register('/admin-sw.js', {scope: '/admin'}).catch(() => null) : Promise.resolve(null);
  let pushOn = false, installEvent = null;
  const keyBytes = b64 => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - b64.length % 4) % 4)), c => c.charCodeAt(0));
  const sameKey = (sub, key) => { const a = new Uint8Array(sub.options?.applicationServerKey || new ArrayBuffer(0)), b = keyBytes(key); return a.length === b.length && a.every((x, i) => x === b[i]); };
  const deviceLabel = () => /iPhone|iPad/.test(navigator.userAgent) ? 'אייפון' : /Android/.test(navigator.userAgent) ? 'אנדרואיד' : 'מחשב';
  // once notifications are allowed: this device's subscription, renewed if the server's key changed
  async function pushSubscribe(test = false) {
    if (!(await swReady) || !('PushManager' in window) || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready, {key} = await api('/api/admin/push');
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    sub ||= await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: keyBytes(key)});
    await api('/api/admin/push/subscribe', {subscription: sub.toJSON(), label: deviceLabel(), test});
    pushOn = true;
    return true;
  }
  if (canNotify() && Notification.permission === 'granted') pushSubscribe().catch(() => {});
  // Android and computers offer "install"; the email-alerts page shows the button while it is offered
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); installEvent = event; document.dispatchEvent(new Event('dr-alerts')); });
  addEventListener('appinstalled', () => { installEvent = null; document.dispatchEvent(new Event('dr-alerts')); });
  const canInstall = () => !!installEvent;
  const install = async () => { const e = installEvent; if (!e) return; installEvent = null; e.prompt(); await e.userChoice.catch(() => null); document.dispatchEvent(new Event('dr-alerts')); };

  // signing out of this device (the sign-in page then); the email-alerts page can sign out every device
  async function logout(all = false) {
    try { await api(all ? '/api/admin/logout-all' : '/api/admin/logout', {}); } catch { /* signed out already */ }
    // the copies kept for no-signal times go too
    try { for (const key of await caches.keys()) if (key.startsWith('dr-admin-')) await caches.delete(key); } catch { /* no cache storage */ }
    location.href = '/admin-login';
  }
  document.addEventListener('click', event => { if (event.target.closest('[data-logout]')) logout(); });

  /* light, dark, or like the device (13/12/2026: light by default; dark was the phone's setting, not a choice) */
  const THEMES = [['light', 'בהיר'], ['dark', 'כהה'], ['auto', 'כמו המכשיר']];
  const themeNow = () => window.DRA_THEME?.get() || 'light';
  const themePicker = () => `<div class="theme-pick" role="radiogroup" aria-label="מראה">${THEMES.map(([id, label]) => `<button type="button" role="radio" data-theme-set="${id}" aria-checked="${themeNow() === id}">${label}</button>`).join('')}</div>`;
  const drawThemePickers = () => document.querySelectorAll('[data-theme-pick]').forEach(el => { el.innerHTML = themePicker(); });
  document.addEventListener('click', event => {
    const b = event.target.closest('[data-theme-set]'); if (!b) return;
    window.DRA_THEME?.set(b.dataset.themeSet);
    document.querySelectorAll('[data-theme-set]').forEach(x => x.setAttribute('aria-checked', String(x.dataset.themeSet === b.dataset.themeSet)));
  });
  drawThemePickers();

  /* who is signed in, and what they may use (the server checks every request; this only keeps the screens tidy):
     the menu shows their areas, a screen outside them says so, the owner alone sees "צוות" */
  const VIEW_CAP = {today: 'orders', inbox: ['orders'], customers: ['customers'], designs: ['designs'], products: ['catalog'], prices: ['catalog'], suppliers: ['suppliers'], site: ['site'], reports: ['reports'], settings: 'any', team: 'owner'};
  const mayUse = (who, cap) => cap === 'any' || who.owner || (cap !== 'owner' && [].concat(cap).some(c => who.caps.includes(c)));
  const me = api('/api/admin/me').then(who => {
    document.querySelectorAll('.side__nav a[data-view], #more-sheet a[data-view]').forEach(a => { if (!mayUse(who, VIEW_CAP[a.dataset.view] ?? 'owner')) a.hidden = true; });
    document.body.dataset.owner = who.owner ? '1' : '0';
    // who is signed in: their initial, name and role, under the menu (and at the top of "עוד" on a phone)
    const me = `<div class="me-chip"><span class="avatar" aria-hidden="true">${escape((who.name || '?').trim()[0] || '?')}</span><span><b>${escape(who.name || '')}</b><small>${escape(who.roleName || '')}</small></span></div>`;
    ($('.side__theme') || $('.side__site'))?.insertAdjacentHTML('beforebegin', me.replace('me-chip', 'me-chip side__me'));
    $('#more-sheet .sheet__head')?.insertAdjacentHTML('afterend', me.replace('me-chip', 'me-chip sheet__me'));
    // a phone: "הזמנה חדשה" is a round button above the tabs, so the page title keeps its line
    if (mayUse(who, ['orders']) && ['today', 'inbox', 'customers'].includes(view)) document.body.insertAdjacentHTML('beforeend', `<button class="fab-new" type="button" data-new-order aria-label="הזמנה חדשה">${icon('plus')}</button>`);
    // a staff member's settings are their own (alerts on their device, signing out)
    if (!who.owner) document.querySelectorAll('a[data-view="settings"]').forEach(link => { const label = link.querySelector('span') || link; if (link.querySelector('span')) label.textContent = 'ההגדרות שלי'; else link.lastChild.textContent = 'ההגדרות שלי'; link.dataset.short = 'הגדרות'; });
    if (!mayUse(who, VIEW_CAP[view] ?? 'owner')) { $('#view-' + view).hidden = true; $('#main').insertAdjacentHTML('beforeend', `<section class="view">${emptyState('אין לך הרשאה למסך הזה', '', '<a class="btn btn--primary" href="/admin">לרשימת ההזמנות</a>')}</section>`); }
    return who;
  }).catch(() => ({owner: true, caps: [], name: ''}));

  window.DRA = {$, escape, bidi, money, date, when, icon, api, toast, openDrawer, closeDrawer, openModal, closeModal, downloadCsv, payModal, PAY_METHOD, duration, emptyState, copyText, typing, mailFlag, askAlerts, alertsLabel, alertsState, chime, canInstall, install, logout, me, drawThemePickers};
  me.then(who => { if (who.owner) api('/api/admin/mail').then(mail => mailFlag(mail.configured)).catch(() => {}); });

  /* ---------- "מה חדש": the last things the shop was told about, for whoever missed a notification ---------- */
  const ALERT_ICON = {orders: 'inbox', designs: 'pen', suppliers: 'truck', reports: 'chart', system: 'bell'};
  const seenAt = () => { try { return localStorage.getItem('dr-alerts-seen') || ''; } catch { return ''; } };
  let alertList = [];
  const markNew = () => { const fresh = alertList.some(a => a.at > seenAt()); document.querySelectorAll('[data-alerts]').forEach(b => b.classList.toggle('has-new', fresh)); };
  const loadAlerts = () => api('/api/admin/alerts').then(r => { alertList = r.alerts; markNew(); return alertList; }).catch(() => alertList);
  async function openAlerts() {
    const seen = seenAt(), list = await loadAlerts();
    openModal({title: 'מה חדש', body: list.length ? `<ul class="alert-list">${list.slice(0, 40).map(a => `<li${a.at > seen ? ' class="is-new"' : ''}><a href="${escape(a.url || '/admin/today')}"><span class="alert-ic alert-ic--${escape(a.kind)}">${icon(ALERT_ICON[a.kind] || 'bell')}</span><span class="alert-main"><b>${escape(a.title)}</b>${a.body ? `<span class="sub">${escape(a.body)}</span>` : ''}</span><time>${when(a.at)}</time></a></li>`).join('')}</ul>` : emptyState('אין חדש', ''),
      foot: '<button class="btn" type="button" data-close>סגירה</button>', onSubmit: () => {}});
    $('#modal').querySelector('.alert-list')?.addEventListener('click', event => { if (event.target.closest('a')) closeModal(); });
    try { if (list[0]) localStorage.setItem('dr-alerts-seen', list[0].at); } catch { /* private mode */ }
    markNew();
  }
  document.addEventListener('click', event => { if (event.target.closest('[data-alerts]')) openAlerts(); });
  loadAlerts(); setInterval(() => { if (!document.hidden) loadAlerts(); }, 60000);

  /* this device's choices: which kinds of notification, and quiet hours (the server keeps them with the device) */
  const KIND_NAME = {orders: 'הזמנות ובקשות', designs: 'עיצובים', suppliers: 'ספקים', reports: 'סיכום שבועי', system: 'כניסות ותקלות'};
  const KIND_CAP = {orders: 'orders', designs: 'designs', suppliers: 'suppliers', reports: 'reports', system: 'owner'};
  async function alertPrefs(el) {
    if (!el) return;
    const [who, sub] = await Promise.all([me, swReady.then(reg => reg?.pushManager?.getSubscription() || null).catch(() => null)]);
    let prefs = null;
    if (sub) try { prefs = (await api('/api/admin/push/prefs', {endpoint: sub.endpoint})).prefs; } catch { prefs = null; }
    if (!prefs) { el.hidden = true; el.innerHTML = ''; return; }
    const kinds = Object.keys(KIND_NAME).filter(k => who.owner || (KIND_CAP[k] !== 'owner' && who.caps.includes(KIND_CAP[k])));
    const hours = Array.from({length: 24}, (_, h) => `${String(h).padStart(2, '0')}:00`), q = prefs.quiet || {from: '22:00', to: '07:00'};
    const pick = (id, label, value) => `<select class="select select--sm" id="${id}" aria-label="${label}">${hours.map(h => `<option${h === value ? ' selected' : ''}>${h}</option>`).join('')}</select>`;
    el.hidden = false;
    el.innerHTML = `<fieldset class="cap-picks ap-kinds"><legend>מה מגיע למכשיר הזה</legend>${kinds.map(k => `<label class="cap-pick"><input type="checkbox" value="${k}"${prefs.mute.includes(k) ? '' : ' checked'}><span>${KIND_NAME[k]}</span></label>`).join('')}</fieldset>
      <div class="ap-quiet"><label class="switch"><input type="checkbox" id="ap-quiet"${prefs.quiet ? ' checked' : ''}><span class="switch__track"></span><span class="switch__label">שעות שקט</span></label><span class="ap-hours"${prefs.quiet ? '' : ' hidden'}>${pick('ap-from', 'משעה', q.from)}<span>עד</span>${pick('ap-to', 'עד שעה', q.to)}</span></div>`;
    el.onchange = async () => {
      const on = el.querySelector('#ap-quiet').checked; el.querySelector('.ap-hours').hidden = !on;
      const next = {mute: kinds.filter(k => !el.querySelector(`.ap-kinds input[value="${k}"]`).checked), quiet: on ? {from: el.querySelector('#ap-from').value, to: el.querySelector('#ap-to').value} : null};
      try { await api('/api/admin/push/prefs', {endpoint: sub.endpoint, prefs: next}); toast('נשמר'); } catch (error) { toast(error.message, true); }
    };
  }
  window.DRA.alertPrefs = alertPrefs;

  /* ---------- the installed app has no reload button: pulling down from the top reloads the screen ---------- */
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
    const ring = document.createElement('div'); ring.className = 'ptr'; ring.setAttribute('aria-hidden', 'true'); ring.innerHTML = icon('refresh'); document.body.append(ring);
    let startY = null, pulled = 0;
    const reset = () => { startY = null; pulled = 0; ring.removeAttribute('style'); ring.classList.remove('is-ready'); };
    addEventListener('touchstart', event => { startY = scrollY <= 0 && event.touches.length === 1 && !document.querySelector('dialog[open]') ? event.touches[0].clientY : null; pulled = 0; }, {passive: true});
    addEventListener('touchmove', event => {
      if (startY === null) return;
      if (scrollY > 0) return reset();
      pulled = Math.max(0, event.touches[0].clientY - startY);
      ring.style.opacity = Math.min(1, pulled / 60); ring.style.transform = `translateY(${Math.min(pulled, 130) * .6}px) rotate(${pulled * 2}deg)`;
      ring.classList.toggle('is-ready', pulled > 90);
    }, {passive: true});
    addEventListener('touchend', () => { if (startY !== null && pulled > 90) { ring.classList.add('is-loading'); location.reload(); } else reset(); });
  }

  /* ---------- requests inbox ---------- */
  const STATUS = {request_saved: 'חדשה', in_review: 'בטיפול', ready: 'מוכנה', completed: 'הושלמה', cancelled: 'בוטלה'};
  const STATUS_KEYS = Object.keys(STATUS);
  const CONTACT_STATUS = {open: 'פתוחה', done: 'טופלה'};
  const DELIVERY = {pickup: 'איסוף מהדפוס', standard: 'משלוח רגיל', express: 'משלוח מהיר'};
  const OPEN = ['request_saved', 'in_review', 'ready'];
  const todayIL = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const isOpen = o => OPEN.includes(o.status);
  const isArchived = o => ['completed', 'cancelled'].includes(o.status) && Date.now() - Date.parse(o.updatedAt || o.createdAt) > 30 * 864e5;
  // the customer by phone: how many orders (cancelled left out), to mark a returning one
  const phoneKey = c => String(c?.phone || '').replace(/\D/g, '').replace(/^972/, '0');
  // how close the customer's date is, for open orders: late, today, tomorrow, soon (within three days) or later
  const dueLevel = o => { const d = o.customer.neededBy, t = todayIL(); return !d || !isOpen(o) ? '' : d < t ? 'late' : d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : d <= addDays(t, 3) ? 'soon' : 'later'; };
  const dueSoon = o => ['late', 'today', 'tomorrow', 'soon'].includes(dueLevel(o));
  const dueToday = o => ['late', 'today'].includes(dueLevel(o));
  const contactOpen = c => (c.status || 'open') === 'open';
  // the short number to say on the phone; the DR- id stays the key (and shows small)
  const orderNo = o => o.number ? `#${o.number}` : o.id;
  const noHtml = o => `<bdi dir="ltr">${escape(orderNo(o))}</bdi>`;
  let data = null;
  // "(3) " in the tab title: new requests waiting
  const setCount = () => {
    const fresh = data.orders.filter(o => !o.test && o.status === 'request_saved').length;
    $('#count-inbox').hidden = !fresh;
    $('#count-inbox').textContent = fresh;
    document.title = (fresh ? `(${fresh}) ` : '') + document.title.replace(/^\(\d+\) /, '');
    if (navigator.setAppBadge) (fresh ? navigator.setAppBadge(fresh) : navigator.clearAppBadge()).catch(() => {});
  };
  const openLink = o => { location.href = '/admin#' + encodeURIComponent(o.id); };
  if (view !== 'inbox') {
    let seen = null;
    const refreshCount = () => api('/api/admin/requests').then(result => {
      data = result; setCount();
      const fresh = seen ? result.orders.filter(o => !seen.has(o.id)) : [];
      seen = new Set(result.orders.map(o => o.id));
      if (fresh.length) { notifyNew(fresh, openLink); toast(fresh.length === 1 ? `הזמנה חדשה מ${fresh[0].customer.name}` : `${fresh.length} הזמנות חדשות`, false, {action: {label: 'פתיחה', run: () => openLink(fresh[0])}, ms: 10000}); }
    }).catch(() => {});
    refreshCount(); setInterval(refreshCount, 60000);
    return;
  }
  const root = $('#view-inbox');
  // /admin?status=… opens on that view (the today screen links here)
  let tab = 'orders', query = '', status = ['request_saved', 'in_review', 'ready', 'completed', 'cancelled', 'open', 'today', 'supplier', 'due', 'unpaid', 'archive', 'test', 'mine'].includes(new URLSearchParams(location.search).get('status')) ? new URLSearchParams(location.search).get('status') : '', sort = 'due', products = {}, business = {}, openId = null, known = null;
  const selected = new Set();
  root.innerHTML = `
    <header class="page-head"><div><h1>הזמנות ופניות</h1></div>
      <div class="actions"><button class="btn btn--primary" type="button" data-new-order>${icon('plus')}הזמנה חדשה</button><button class="btn" type="button" id="ib-export">${icon('download')}ייצוא לאקסל</button>
        <button class="btn" type="button" id="ib-alerts" data-menu-only hidden></button><button class="btn" type="button" id="ib-select-mode" data-menu-only="mobile" hidden>${icon('select')}בחירת כמה הזמנות</button><button class="btn" type="button" id="ib-keys" data-menu-only="desktop" hidden>${icon('keyboard')}קיצורי מקלדת</button></div></header>
    <div class="kpis" id="ib-kpis"></div>
    <div class="card">
      <div class="tabs" role="tablist" aria-label="סוג הבקשה" id="ib-tabs"></div>
      <div class="toolbar inbox-toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="ib-search" placeholder="שם, טלפון או מספר" dir="auto" enterkeyhint="search"></label>
        <select class="select" id="ib-status" aria-label="סינון"></select>
        <select class="select" id="ib-sort" aria-label="מיון"><option value="due">דחוף קודם</option><option value="new">החדשות קודם</option><option value="total">הסכום הגבוה קודם</option></select>
        <span class="toolbar__count" id="ib-count"></span></div>
      <div id="ib-table" role="tabpanel" aria-labelledby="ib-tabs"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div>
      <p class="kbd-hint" id="ib-hint"><button class="link" type="button" data-shortcuts><kbd>?</kbd> קיצורי מקלדת</button></p>
    </div>
    <div class="bulkbar" id="ib-bulk" hidden><b id="ib-bulk-count"></b>
      <select class="select" id="ib-bulk-status" aria-label="סטטוס להזמנות שנבחרו"><option value="">שינוי סטטוס…</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <button class="btn" type="button" id="ib-bulk-print">${icon('printer')}כרטיסי עבודה</button><button class="btn btn--quiet" type="button" id="ib-bulk-clear">ניקוי הבחירה</button></div>`;
  const renderAlertsButton = () => { $('#ib-alerts').innerHTML = `${icon('bell')}${alertsLabel()}`; };
  renderAlertsButton();
  document.addEventListener('dr-alerts', renderAlertsButton);

  const customerOf = entry => entry.customer || {name: entry.fullname || entry.name, phone: entry.phone, email: entry.email};
  // a bare number that is an order's number finds just that order; anything else searches every field
  const exactNumber = () => /^\d{1,6}$/.test(query) && data.orders.some(o => String(o.number) === query);
  const matches = entry => !query || (exactNumber() && entry.number !== undefined ? String(entry.number) === query : JSON.stringify(entry).toLowerCase().includes(query));
  const waitingSupplier = o => isOpen(o) && ['sent', 'offered', 'accepted'].includes(data.jobs?.[o.id]?.status);
  // quick views: the KPI tiles and the filter list share them
  const VIEWS = {open: isOpen, today: dueToday, supplier: waitingSupplier, due: dueSoon, archive: isArchived, unpaid: o => !o.paid && ['ready', 'completed'].includes(o.status), test: o => !!o.test, mine: o => isOpen(o) && o.assignedTo?.username === myName};
  // test orders show only in their own view
  const statusMatch = order => (status === 'test' ? !!order.test : !order.test) && (!status || (VIEWS[status] ? VIEWS[status](order) : order.status === status));
  const statusSelect = order => `<span class="status-wrap"><select class="select status-select status-select--${order.status}" data-order="${escape(order.id)}" aria-label="סטטוס הזמנה ${escape(orderNo(order))}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === order.status ? 'selected' : ''}>${v}</option>`).join('')}</select></span>`;
  const who = c => `<b>${escape(c.name || 'ללא שם')}</b><span class="sub"><bdi>${escape(c.phone || '')}</bdi></span>`;
  const clip = (text, n = 90) => { const t = String(text || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
  const shortDay = day => date(day + 'T12:00:00', {day: 'numeric', month: 'numeric'});
  const dueTag = o => {
    if (!o.customer.neededBy) return '';
    const level = dueLevel(o), text = {late: `באיחור · עד ${shortDay(o.customer.neededBy)}`, today: 'להיום', tomorrow: 'למחר'}[level] || `עד ${shortDay(o.customer.neededBy)}`;
    return `<span class="needed-tag${level === 'late' || level === 'today' || level === 'tomorrow' ? ` needed-tag--${level}` : !isOpen(o) ? ' needed-tag--done' : ''}">${text}</span>`;
  };
  const noteTag = e => e.notes?.length ? `<span class="note-tag" title="הערות פנימיות">${icon('note')}${e.notes.length}</span>` : '';
  const JOB = {sent: 'נשלח לספק', accepted: 'אושר, בייצור', declined: 'הספק לא יכול', shipped: 'נמסר לשליח', ready: 'מוכן לאיסוף', done: 'הושלם', cancelled: 'בוטל', timeout: 'לא ענה בזמן', reminded: 'נשלחה תזכורת', paid: 'סומן ששולם', unpaid: 'סימון התשלום בוטל', invoice: 'הספק העלה חשבונית', question: 'שאלה מהספק', answer: 'תשובה לספק', offered: 'הציע מחיר אחר', 'offer-accepted': 'המחיר של הספק אושר', 'offer-declined': 'המחיר של הספק נדחה', updated: 'העבודה עודכנה', redated: 'שינה את יום המסירה', repicked: 'שינה את שעות האיסוף', undone: 'ביטל את הסימון', photo: 'צילם את העבודה', 'photo-deleted': 'מחק תמונה'};
  // an order with a design still open: where it stands (what waits on the shop is marked)
  const designTag = o => { const d = (o.designs || []).find(x => !['approved', 'cancelled'].includes(x.status)); return d ? `<a class="design-status design-status--${d.status} design-tag" href="/admin/designs#${encodeURIComponent(d.id)}">עיצוב: ${DESIGN_STATUS[d.status] || d.status}</a>` : ''; };
  const jobTag = o => { const j = data.jobs?.[o.id]; if (!j) return ''; const misses = j.status === 'accepted' && j.neededBy && j.expectedBy > j.neededBy;
    return `<span class="job-tag job-tag--${misses ? 'declined' : j.status}" title="עבודה ${j.number}">${escape(j.supplier)}: ${misses ? `מגיע ${shortDay(j.expectedBy)}` : JOB[j.status] || j.status}</span>`; };
  // a print line shows its first image file (the front of a template, or the customer's image)
  const thumbOf = o => {
    const item = o.items[0]; if (!item) return '';
    const printImage = isPrint(item) ? (item.files || []).find(isImageFile) : null, image = products[item.productId]?.image || (isPrint(item) ? item.image : '');
    const src = item.design?.preview ? fileUrl(item.design.preview) : printImage ? fileUrl(printImage) : image ? '/' + image : '';
    return src ? `<img class="row-thumb" src="${escape(src)}" alt="" loading="lazy">` : '';
  };
  // "דחוף קודם": open orders with a date (soonest first), then open ones without a date, then closed ones; newest first inside each
  const rank = o => !isOpen(o) ? 2 : o.customer.neededBy ? 0 : 1;
  const sorted = list => sort === 'due' ? [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.customer.neededBy.localeCompare(b.customer.neededBy) : 0) || b.createdAt.localeCompare(a.createdAt))
    : sort === 'total' ? [...list].sort((a, b) => (b.total || 0) - (a.total || 0)) : list;
  const statusOptions = () => tab === 'orders'
    ? `<option value="">כל ההזמנות</option><optgroup label="תצוגות">${people.length > 1 ? '<option value="mine">שלי</option>' : ''}<option value="open">פתוחות (לא נסגרו)</option><option value="today">להיום (כולל באיחור)</option><option value="supplier">ממתינות לספק</option><option value="due">ב־3 הימים הקרובים</option><option value="unpaid">מוכנות ולא שולמו</option><option value="archive">ארכיון (נסגרו לפני 30+ יום)</option>${data?.orders.some(o => o.test) ? '<option value="test">הזמנות בדיקה</option>' : ''}</optgroup><optgroup label="סטטוס">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</optgroup>`
    : `<option value="">כל הבקשות</option>${Object.entries(CONTACT_STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}`;
  const digitsOf = phone => String(phone || '').replace(/\D/g, '');
  // 050-1234567 → 972501234567 (the international form WhatsApp and tel: links need)
  const waNumber = phone => { const digits = digitsOf(phone); return digits.startsWith('0') ? '972' + digits.slice(1) : digits; };
  const waHref = (phone, text = '') => `https://wa.me/${waNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  const reachHtml = c => c.phone ? `<a class="reach-btn" href="tel:+${escape(waNumber(c.phone))}" aria-label="התקשרות ל${escape(c.name || 'לקוח')}">${icon('phone')}</a><a class="reach-btn reach-btn--wa" href="${escape(waHref(c.phone))}" target="_blank" rel="noopener" aria-label="וואטסאפ ל${escape(c.name || 'לקוח')}">${icon('chat')}</a>` : '';

  // the rows of the current tab after search and filters (also what the export writes)
  function currentList() {
    if (tab === 'orders') return sorted(data.orders.filter(o => (status || query ? true : !isArchived(o)) && statusMatch(o) && matches(o)));
    if (tab === 'contacts') return data.contacts.filter(c => (!status || (c.status || 'open') === status) && matches(c));
    if (tab === 'legacy') return data.legacy.filter(matches);
    return data.subscriptions.filter(matches);
  }
  // tags and a note per customer (lib/customers.mjs), loaded with the list
  let customerMeta = {};
  const TAG_SUGGEST = ['עסק', 'לקוח קבוע', 'משלם באשראי', 'לשים לב'];
  const metaOf = c => customerMeta[phoneKey(c)] || {};
  const tagChips = tags => tags?.length ? `<span class="ctags">${tags.map(t => `<span class="ctag">${escape(t)}</span>`).join('')}</span>` : '';
  function metaSection(key) {
    const m = customerMeta[key] || {}, mine = m.tags || [];
    return `<section class="section" id="cmeta" data-key="${escape(key)}"><h3>תגיות והערה</h3>
      <div class="tag-picks">${[...new Set([...TAG_SUGGEST, ...mine])].map(t => `<button type="button" class="tag-pick" aria-pressed="${mine.includes(t)}" data-tag="${escape(t)}">${escape(t)}</button>`).join('')}<label class="sr-only" for="ctag-new">תגית חדשה</label><input class="input tag-new" id="ctag-new" data-tag-new maxlength="24" dir="auto" placeholder="+ תגית"></div>
      <label class="field" style="margin-top:12px">הערה על הלקוח<textarea class="input" data-cnote rows="3" maxlength="1000" dir="auto">${escape(m.note || '')}</textarea></label>
      <div class="cmeta-save"><button class="btn btn--sm" type="button" data-cnote-save>${icon('check')}שמירת ההערה</button></div></section>`;
  }
  async function saveMeta(key, change) {
    try { const r = await api('/api/admin/customers', {key, ...change}); customerMeta = r.customers; return true; }
    catch (error) { toast(error.message, true); return false; }
  }
  document.addEventListener('click', async event => {
    const box = event.target.closest('#cmeta'); if (!box) return;
    const key = box.dataset.key, pick = event.target.closest('[data-tag]');
    if (pick) { const on = pick.getAttribute('aria-pressed') !== 'true'; const tags = [...box.querySelectorAll('[data-tag][aria-pressed="true"]')].map(b => b.dataset.tag).filter(t => t !== pick.dataset.tag).concat(on ? [pick.dataset.tag] : []); if (await saveMeta(key, {tags})) pick.setAttribute('aria-pressed', String(on)); return; }
    if (event.target.closest('[data-cnote-save]')) { if (await saveMeta(key, {note: box.querySelector('[data-cnote]').value})) toast('ההערה נשמרה'); }
  });
  document.addEventListener('keydown', async event => {
    const input = event.target.closest?.('[data-tag-new]'); if (!input || event.key !== 'Enter') return;
    event.preventDefault();
    const box = input.closest('#cmeta'), t = input.value.trim(); if (!t) return;
    const tags = [...new Set([...box.querySelectorAll('[data-tag][aria-pressed="true"]')].map(b => b.dataset.tag).concat(t))];
    if (await saveMeta(box.dataset.key, {tags})) { input.value = ''; box.outerHTML = metaSection(box.dataset.key); document.querySelector('#ctag-new')?.focus(); }
  });
  let canSuppliers = true, myName = '', people = [];
  me.then(who => { canSuppliers = who.owner || who.caps.includes('suppliers'); myName = who.username; });
  // who handles an order: a select in the order, an initial on its row, "שלי" in the views
  const assigneeTag = o => o.assignedTo ? `<span class="assignee" title="אצל ${escape(o.assignedTo.name)}">${escape(o.assignedTo.name.trim()[0] || '?')}</span>` : '';
  const assignSelect = o => people.length > 1 ? `<label class="assign">אצל<select class="select select--sm" data-assign="${escape(o.id)}"><option value="">אף אחד</option>${people.map(p => `<option value="${escape(p.username)}"${o.assignedTo?.username === p.username ? ' selected' : ''}>${escape(p.name)}</option>`).join('')}</select></label>` : '';
  document.addEventListener('change', async event => {
    const sel = event.target.closest('[data-assign]'); if (!sel) return;
    try { const r = await api('/api/admin/orders/assign', {id: sel.dataset.assign, to: sel.value}); store('orders', r.entry); toast(sel.value ? `ההזמנה אצל ${r.entry.assignedTo.name}` : 'השיוך בוטל'); }
    catch (error) { toast(error.message, true); }
  });
  const customerOrders = c => { const k = phoneKey(c); return k ? data.orders.filter(o => !o.test && phoneKey(o.customer) === k) : []; };
  const repeatTag = c => { const n = customerOrders(c).filter(o => o.status !== 'cancelled').length; return n > 1 ? `<button class="repeat-tag" type="button" data-customer="${escape(phoneKey(c))}">לקוח חוזר · ${n}</button>` : ''; };
  const NEXT_SHORT = {in_review: 'אישור', ready: 'מוכנה', completed: 'נמסרה'};
  const rowNext = o => { const n = nextStep(o); return n ? `<button class="btn btn--sm row-next" type="button" data-row-next="${escape(o.id)}">${icon('check')}${NEXT_SHORT[n[0]]}</button>` : ''; };
  const openButton = (key, label) => `<button class="row-open" type="button" data-open-row data-focus="${escape(key)}"><span class="sr-only">פתיחה: </span>${label}</button>`;
  function render() {
    const orders = data.orders.filter(o => !o.test), open = orders.filter(isOpen), today = orders.filter(dueToday), lateCount = orders.filter(o => dueLevel(o) === 'late').length;
    const ready = orders.filter(o => o.status === 'ready'), pickups = ready.filter(o => o.delivery === 'pickup').length, openContacts = data.contacts.filter(contactOpen).length;
    const kpi = (label, value, hint, dot, target, {extra = false, alert = false} = {}) => `<button class="kpi${alert ? ' kpi--alert' : ''}${extra ? ' kpi--extra' : ''}${value ? '' : ' kpi--zero'}" type="button" data-kpi="${target}" aria-pressed="${target === `${tab}:${status}`}"><span class="kpi__label"><span class="dot dot--${dot}"></span>${label}</span><span class="kpi__value">${value}</span><span class="kpi__hint">${hint}</span></button>`;
    $('#ib-kpis').innerHTML = [
      kpi('חדשות', orders.filter(o => o.status === 'request_saved').length, 'ממתינות לטיפול', 'request_saved', 'orders:request_saved'),
      kpi('להיום', today.length, lateCount ? `${lateCount} באיחור` : 'הלקוח צריך עד היום', 'due', 'orders:today', {alert: today.length > 0}),
      kpi('ממתינות לספק', orders.filter(waitingSupplier).length, 'נשלחו לספק או בייצור אצלו', 'supplier', 'orders:supplier'),
      kpi('מוכנות', ready.length, ready.length ? `${pickups} לאיסוף · ${ready.length - pickups} למשלוח` : 'לאיסוף או למשלוח', 'ready', 'orders:ready'),
    ].join('');
    const tabs = [['orders', 'הזמנות', orders.length], ['contacts', 'הצעות מחיר', openContacts], ...(data.legacy.length ? [['legacy', 'מהאתר הקודם', data.legacy.length]] : []), ['subs', 'הרשמות', data.subscriptions.length]];
    const TAB_SHORT = {contacts: 'הצעות', legacy: 'אתר קודם'};
    $('#ib-tabs').innerHTML = tabs.map(([id, label, n]) => `<button class="tab" type="button" role="tab" id="ib-tab-${id}" data-tab="${id}" aria-selected="${id === tab}" aria-controls="ib-table">${TAB_SHORT[id] ? `<span class="tab__long">${label}</span><span class="tab__short" aria-hidden="true">${TAB_SHORT[id]}</span>` : label}<b${n ? '' : ' class="tab__zero"'}>${n}</b></button>`).join('');
    $('#ib-table').setAttribute('aria-labelledby', `ib-tab-${tab}`);
    const statusEl = $('#ib-status');
    statusEl.hidden = tab !== 'orders' && tab !== 'contacts';
    if (statusEl.dataset.tab !== tab) { statusEl.innerHTML = statusOptions(); statusEl.dataset.tab = tab; }
    statusEl.value = status;
    $('#ib-sort').hidden = tab !== 'orders';
    $('#ib-export').hidden = tab === 'legacy';
    $('#ib-select-mode').dataset.off = tab === 'orders' ? '' : '1';
    $('#ib-hint').hidden = tab !== 'orders';
    for (const id of selected) if (!data.orders.some(o => o.id === id)) selected.delete(id);
    const list = currentList();
    let rows = [], head = '', total = 0;
    if (tab === 'orders') {
      total = orders.length;
      const shown = list.filter(o => selected.has(o.id)).length;
      head = `<th class="c-check"><label class="check-hit"><input class="check" type="checkbox" data-select-all ${list.length && shown === list.length ? 'checked' : ''} aria-label="בחירת כל ההזמנות שמוצגות"></label></th><th>הזמנה</th><th>לקוח</th><th>פריטים</th><th>קבלה</th><th>סה״כ</th><th>סטטוס</th><th class="c-reach"><span class="sr-only">יצירת קשר</span></th>`;
      rows = list.map(o => `<tr class="is-click${known && !known.has(o.id) ? ' is-fresh' : ''}${selected.has(o.id) ? ' is-selected' : ''}" data-open="order" data-id="${escape(o.id)}">
        <td class="c-check"><label class="check-hit"><input class="check" type="checkbox" data-select="${escape(o.id)}" ${selected.has(o.id) ? 'checked' : ''} aria-label="בחירת הזמנה ${escape(orderNo(o))}"></label></td>
        <td class="c-id">${openButton(`order:${o.id}`, `<b class="order-no">${noHtml(o)}</b>`)}<span class="sub">${when(o.createdAt)}</span><span class="sub id-small">${escape(o.id)}</span>${o.test ? '<span class="test-tag">בדיקה</span>' : ''}${o.source ? `<span class="src-tag">${SOURCE[o.source] || ''}</span>` : ''}${dueTag(o)}${noteTag(o)}${jobTag(o)}${designTag(o)}</td>
        <td class="c-who">${who(o.customer)}${repeatTag(o.customer)}${tagChips(metaOf(o.customer).tags)}</td>
        <td class="c-wide">${thumbOf(o)}${escape(o.items[0]?.name || '')}${o.items.length > 1 ? `<span class="sub">${o.items.length === 2 ? 'ועוד פריט אחד' : `ועוד ${o.items.length - 1} פריטים`}</span>` : `<span class="sub">${isPrint(o.items[0]) ? escape(packText(o.items[0])) : `כמות ${o.items[0]?.quantity || 0}`}</span>`}<span class="sub deliv-m">${DELIVERY[o.delivery] || ''}</span></td>
        <td class="c-deliv" data-label>${DELIVERY[o.delivery] || ''}</td><td class="c-total"><b class="num">${money(dueOf(o))}</b>${designDue(o) ? '<span class="sub">כולל עיצוב</span>' : ''}</td><td class="c-status"><span class="status-tag status-tag--${o.status}">${STATUS[o.status]}</span>${statusSelect(o)}${assigneeTag(o)}${rowNext(o)}</td><td class="c-reach">${reachHtml(o.customer)}</td></tr>`);
    } else if (tab === 'contacts') {
      total = data.contacts.length;
      head = '<th>פנייה</th><th>לקוח</th><th>הבקשה</th><th>סטטוס</th>';
      rows = list.map(c => `<tr class="is-click${contactOpen(c) ? '' : ' is-done'}" data-open="contact" data-id="${escape(c.id)}"><td>${openButton(`contact:${c.id}`, `<b class="num">${escape(c.id)}</b>`)}<span class="sub">${when(c.createdAt)}</span>${noteTag(c)}</td><td>${who(c.customer)}</td><td class="c-wide">${escape(clip(c.message))}</td><td><span class="pill pill--${c.status || 'open'}">${CONTACT_STATUS[c.status || 'open']}</span></td></tr>`);
    } else if (tab === 'legacy') {
      total = data.legacy.length;
      head = '<th>פנייה</th><th>לקוח</th><th>מוצר</th><th>פרטים</th>';
      rows = list.map(l => `<tr class="is-click" data-open="legacy" data-id="${escape(l.id)}"><td>${openButton(`legacy:${l.id}`, `<b class="num">${escape(l.id)}</b>`)}<span class="sub">${escape(l.receivedAt || '')}</span></td><td>${who(customerOf(l))}</td><td>${escape(l.product || '')}${l.qty ? `<span class="sub">כמות ${escape(l.qty)}</span>` : ''}</td><td class="c-wide">${escape(clip(l.details, 70))}</td></tr>`);
    } else {
      total = data.subscriptions.length;
      head = '<th>אימייל</th><th>תאריך הרשמה</th>';
      rows = list.map(s => `<tr><td><a class="link" href="mailto:${escape(s.email)}" dir="ltr">${escape(s.email)}</a></td><td data-label>${when(s.createdAt)}</td></tr>`);
    }
    $('#ib-count').textContent = query || status ? `${rows.length} מתוך ${total}` : `${total} בסך הכול`;
    const emptyText = query || status ? emptyState('לא נמצאו תוצאות', '', '<button class="btn" type="button" data-clear-filters>ניקוי הסינון</button>')
      : {orders: emptyState('עדיין אין הזמנות', '', `<a class="btn" href="/" target="_blank" rel="noopener">${icon('external')}צפייה באתר</a>`),
        contacts: emptyState('עדיין אין בקשות להצעת מחיר', '', `<button class="btn btn--primary" type="button" data-copy-quote>${icon('copy')}העתקת קישור לטופס הצעת מחיר</button>`),
        legacy: emptyState('אין פניות', ''), subs: emptyState('אין הרשמות')}[tab];
    $('#ib-table').innerHTML = rows.length ? `<table class="table inbox inbox--${tab}"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>` : emptyText;
    const all = $('#ib-table [data-select-all]');
    if (all) all.indeterminate = !all.checked && list.some(o => selected.has(o.id));
    renderBulk();
    setCount();
  }
  // many orders at once: the bar shows while something is selected
  function renderBulk() {
    const n = tab === 'orders' ? selected.size : 0;
    $('#ib-bulk').hidden = !n;
    $('#ib-bulk-count').textContent = n === 1 ? 'הזמנה אחת נבחרה' : `${n} הזמנות נבחרו`;
    $('#ib-select-mode').innerHTML = `${icon('select')}${root.classList.contains('is-selecting') ? 'סיום הבחירה' : 'בחירת כמה הזמנות'}`;
  }
  const selectedOrders = () => sorted(data.orders.filter(o => selected.has(o.id)));
  function clearSelection() { selected.clear(); root.classList.remove('is-selecting'); render(); }

  const fileUrl = f => `/files/${encodeURIComponent(f.id)}?token=${encodeURIComponent(f.token)}`;
  const FONT_NAMES = {rubik: 'מודרני (Rubik)', secular: 'בולט (Secular One)', frank: 'קלאסי (Frank Ruhl Libre)', amatic: 'כתב יד (Amatic SC)', suez: 'חגיגי (Suez One)'};
  // The print file the customer approved in the designer, with how its texts were set.
  const designHtml = (order, item) => {
    const d = item.design; if (!d?.preview) return '';
    const size = `${Math.round(d.print.w * 10) / 10}×${Math.round(d.print.h * 10) / 10}`;
    return `<div class="design-file"><a href="${fileUrl(d.preview)}" target="_blank" rel="noopener"><img src="${fileUrl(d.preview)}" alt="העיצוב של ${escape(item.name)}" loading="lazy"></a><div class="design-file__meta"><span>העיצוב להדפסה · <bdi dir="ltr">${size}</bdi> ס״מ${d.print.shape === 'circle' ? ' · עגול' : d.print.shape === 'heart' ? ' · לב' : ''}${d.layout > 1 ? ` · ${d.layout} תמונות` : ''}</span><a class="btn btn--sm" href="${fileUrl(d.preview)}" download="${escape(`${order.number || order.id}-${item.sku || 'design'}.jpg`)}">${icon('download')}הורדה</a></div>${d.texts.length ? `<ul class="design-file__texts">${d.texts.map(t => `<li><span class="swatch" style="background:${escape(t.color)}"></span>${escape(t.text)} <small>${FONT_NAMES[t.font] || ''}</small></li>`).join('')}</ul>` : ''}</div>`;
  };
  /* design-and-print lines (business cards, flyers): the options, the pack, and how it was designed (a template filled in
     on the site with its rendered front and back, the customer's own print files, or a brief for graphic work by the hour) */
  const isPrint = item => item?.kind === 'print';
  const PRINT_METHOD = {template: 'עיצוב מוכן', upload: 'קובץ של הלקוח', custom: 'עיצוב אישי'};
  // graphic work, once the hours are agreed, is paid on top of the order (lib/designs.mjs designDue)
  const designDue = o => Math.round((o.designs || []).filter(d => ['working', 'proof', 'changes', 'approved'].includes(d.status)).reduce((sum, d) => sum + (d.hours || 0) * (d.hourly || 100), 0) * 100) / 100;
  const dueOf = o => (o.total || 0) + designDue(o);
  const DESIGN_STATUS = {new: 'חדש', estimate: 'מחכה לאישור השעות', working: 'בעבודה', proof: 'סקיצה אצל הלקוח', changes: 'ביקשו תיקון', approved: 'אושר', cancelled: 'בוטל'};
  const printSetup = item => products[item.productId]?.print || null;
  const printOptions = item => [...(printSetup(item)?.groups?.map(g => g.id) || ['size', 'paper', 'sides', 'finish']).map(id => item.options?.[`${id}Label`]).filter(Boolean),
    ...(item.print?.foil ? [item.print.foilFrame ? 'הטבעת זהב בשמות, במסגרת ובקישוטים' : 'הטבעת זהב בשמות'] : []), ...(item.print?.sample ? ['דוגמה מודפסת אחת'] : [])];
  const packText = item => { const unit = printSetup(item)?.unit; return item.print?.sample ? 'דוגמה אחת' : unit ? `${item.quantity} ${unit}` : String(item.quantity); };
  const templateName = item => printSetup(item)?.templates?.find(t => t.id === item.print?.template)?.label || item.print?.template || '';
  // the filled-in texts, in the order of the product's fields
  function printFields(item) {
    const values = item.print?.fields || {}, known = printSetup(item)?.fields || [];
    // a date reads with its Hebrew date, a tick as "כן"
    const text = (f, v) => f.type === 'check' ? (v === '1' ? 'כן' : '') : f.type === 'date' && window.DR_HEBDATE?.valid(v) ? `${DR_HEBDATE.weekday(v)}, ${DR_HEBDATE.hebrew(v)} · ${DR_HEBDATE.gregorian(v)}` : v;
    return [...known.filter(f => text(f, values[f.id])).map(f => ({label: f.label, value: text(f, values[f.id]), ltr: f.dir === 'ltr'})),
      ...Object.keys(values).filter(id => values[id] && !known.some(f => f.id === id)).map(id => ({label: id, value: values[id], ltr: false})),
      ...(item.print?.addresses ? [{label: `כתובות על המעטפות (${item.print.addressCount || item.print.addresses.split('\n').length})`, value: item.print.addresses, ltr: false}] : [])];
  }
  const isImageFile = f => /^image\//.test(f?.type || 'image/');
  const extOf = f => ({'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf'}[f.type] || /\.([a-z0-9]{2,5})$/i.exec(f.name || '')?.[1] || 'bin');
  // a template's files are its front and back; download names like "512-1-front.jpg"
  const sideOf = (item, k) => { const n = (item.files || []).length, foil = !!item.print?.foil, sides = n - (foil ? 1 : 0); return foil && k === n - 1 ? 'foil' : k === 0 ? 'front' : k === 1 && sides === 2 ? 'back' : `side-${k + 1}`; };
  const SIDE = {front: 'חזית', back: 'גב'};
  // a pad's sides are the original and the copy, a bentcher's its cover and dedication
  const sideLabel = (item, k) => ((item.files || []).length === 2 && printSetup(item)?.sideLabels?.[k]) || SIDE[sideOf(item, k)] || `צד ${k + 1}`;
  const swatch = color => color ? `<i class="swatch" style="background:${escape(color)}"></i><bdi class="muted" dir="ltr">${escape(color)}</bdi>` : '';
  // one file of a print line: an image shows itself, a PDF shows as a file tile
  const fileTile = (f, name, label = f.name) => `<li>${isImageFile(f) ? `<a href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${escape(f.name)}" loading="lazy"></a>` : `<a class="file-tile" href="${fileUrl(f)}" target="_blank" rel="noopener">${icon('file')}<b>${escape(extOf(f).toUpperCase())}</b></a>`}<span class="name" title="${escape(f.name)}">${escape(label)}</span><a class="btn btn--sm" href="${fileUrl(f)}" download="${escape(name)}">${icon('download')}הורדה</a></li>`;
  // what the shop prints from a list: a page for every guest's card, a page for every envelope, the addresses for a mail merge
  const listOf = text => String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
  function printTools(item, line) {
    const p = item.print || {}, guests = listOf(p.fields?.guests), addresses = listOf(p.addresses);
    const cards = printSetup(item)?.renderer === 'seating' && p.method === 'template' && guests.length;
    const attached = kind => (p.extras || []).some(f => f.kind === kind) ? `<span class="badge badge--in">${icon('check')}מצורף לעבודה לספק</span>` : '';
    const tools = [cards && `<button class="btn btn--sm" type="button" data-print-cards="${line}">${icon('download')}כל ${guests.length} הכרטיסים (PDF)</button>${attached('cards')}`,
      addresses.length && `<button class="btn btn--sm" type="button" data-print-envelopes="${line}">${icon('download')}${addresses.length} מעטפות (PDF)</button>${attached('envelopes')}`,
      addresses.length && `<button class="btn btn--sm btn--quiet" type="button" data-print-csv="${line}">${icon('download')}הכתובות לאקסל</button>`].filter(Boolean);
    return tools.length ? `<div class="print-tools">${tools.join('')}</div>` : '';
  }
  const addressRows = item => item.print?.addresses ? [[`כתובות על המעטפות (${listOf(item.print.addresses).length})`, escape(item.print.addresses)]] : [];
  function printHtml(order, item, line) {
    const p = item.print || {}, files = item.files || [], no = order.number || order.id;
    const dl = rows => rows.length ? `<dl class="print-fields">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>` : '';
    if (p.method === 'template') {
      const fields = printFields(item).map(f => [escape(f.label), f.ltr ? `<bdi dir="ltr">${escape(f.value)}</bdi>` : escape(f.value)]);
      if (p.logo) fields.push([escape(printSetup(item)?.imageLabel || 'לוגו'), `<a class="link" href="${fileUrl(p.logo)}" target="_blank" rel="noopener">${escape(p.logo.name || printSetup(item)?.imageLabel || 'לוגו')}</a> <a class="btn btn--sm" href="${fileUrl(p.logo)}" download="${escape(`${no}-${line + 1}-logo.${extOf(p.logo)}`)}">${icon('download')}הורדה</a>`]);
      const sides = files.map((f, k) => `<div class="design-file"><a href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${escape(`${sideLabel(item, k)}: ${item.name}`)}" loading="lazy"></a><div class="design-file__meta"><span>${sideLabel(item, k)}</span><a class="btn btn--sm" href="${fileUrl(f)}" download="${escape(`${no}-${line + 1}-${sideOf(item, k)}.${extOf(f)}`)}">${icon('download')}הורדה</a></div></div>`).join('');
      return `<div class="print-spec"><p class="print-spec__how"><b>${PRINT_METHOD.template}</b><span>${escape(templateName(item))}</span>${swatch(p.color)}</p>${dl(fields)}${sides ? `<div class="print-sides">${sides}</div>` : ''}${printTools(item, line)}</div>`;
    }
    if (p.method === 'custom') {
      const d = (order.designs || []).find(x => x.line === line);
      const status = d ? `<a class="link print-design" href="/admin/designs#${encodeURIComponent(d.id)}">${icon('pen')}עיצוב: ${DESIGN_STATUS[d.status] || d.status}${d.hours ? ` · ${d.hours} שעות, ${money(d.hours * d.hourly)}` : ''}</a>` : '';
      return `<div class="print-spec"><p class="print-spec__how"><b>${PRINT_METHOD.custom}</b>${p.style ? `<span>${escape(p.style)}</span>` : ''}</p>${status}${p.brief ? `<p class="message print-brief">${escape(p.brief)}</p>` : ''}<p class="print-hourly">${icon('clock')}עבודה גרפית לפי ${p.hourly || 100} ₪ לשעה</p>${dl(addressRows(item))}${printTools(item, line)}
        ${files.length ? `<div class="originals"><h4>קבצים שהלקוח צירף (${files.length})</h4><ul>${files.map((f, k) => fileTile(f, `${no}-${line + 1}-${k + 1}-${f.name}`)).join('')}</ul></div>` : ''}</div>`;
    }
    return `<div class="print-spec"><p class="print-spec__how"><b>${PRINT_METHOD[p.method] || PRINT_METHOD.upload}</b></p>${files.length ? `<div class="originals"><ul>${files.map((f, k) => fileTile(f, `${no}-${line + 1}-${k + 1}-${f.name}`)).join('')}</ul></div>` : ''}${dl(addressRows(item))}${printTools(item, line)}</div>`;
  }
  const loadScript = src => new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)?.dataset.ready) return resolve();
    const s = Object.assign(document.createElement('script'), {src, onload: () => { s.dataset.ready = '1'; resolve(); }, onerror: () => reject(new Error('לא ניתן לטעון את הכלי. רעננו ונסו שוב'))});
    s.dataset.src = src; document.head.append(s);
  });
  async function printTool(order, button) {
    const line = Number(button.dataset.printCards ?? button.dataset.printEnvelopes ?? button.dataset.printCsv), item = order.items[line], p = item.print || {}, setup = printSetup(item), no = order.number || order.id;
    if (button.dataset.printCsv !== undefined) {
      downloadCsv(`${no}-${line + 1}-addresses.csv`, [['שם', 'כתובת'], ...listOf(p.addresses).map(a => { const i = a.indexOf(','); return i > 0 ? [a.slice(0, i).trim(), a.slice(i + 1).trim()] : [a, '']; })]);
      return;
    }
    const label = button.innerHTML; button.disabled = true;
    try {
      if (!setup) throw new Error('המוצר לא נמצא בקטלוג');
      await loadScript('/assets/js/print-templates.js'); await loadScript('/assets/js/print-pdf.js');
      const progress = (i, n) => { button.textContent = `מכינים ${i} מתוך ${n}…`; };
      const size = setup.groups.find(g => g.id === 'size')?.choices.find(c => c.id === item.options?.size);
      const font = (setup.fonts || []).find(f => f.id === p.font) || null;
      let blob, name;
      if (button.dataset.printCards !== undefined) {
        const labels = Object.fromEntries(setup.groups.map(g => [g.id, item.options?.[`${g.id}Label`] || '']));
        blob = await DR_PDF.cards({renderArgs: {product: setup.renderer, variant: item.productId, size: {w: size.w, h: size.h}, template: p.template, color: p.color, fields: p.fields || {}, font, labels, options: item.options || {}}, guests: listOf(p.fields?.guests), onProgress: progress});
        name = `${no}-${line + 1}-cards.pdf`;
      } else {
        // the envelope that comes with the card's size, else a centimetre around the card
        const env = size?.env || [Math.max(size.w, size.h) + 1, Math.min(size.w, size.h) + 1];
        blob = await DR_PDF.envelopes({addresses: listOf(p.addresses), size: env, font, onProgress: progress});
        name = `${no}-${line + 1}-envelopes.pdf`;
      }
      const link = Object.assign(document.createElement('a'), {href: URL.createObjectURL(blob), download: name});
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      // the same file goes with the order line, so a job sent to a supplier carries it
      button.textContent = 'מצרפים להזמנה…';
      const kind = button.dataset.printCards !== undefined ? 'cards' : 'envelopes';
      const response = await fetch('/api/uploads', {method: 'POST', headers: {'Content-Type': 'application/pdf', 'x-file-name': encodeURIComponent(name)}, body: blob});
      const file = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(file.error || 'הקובץ ירד, אבל לא צורף להזמנה');
      const {entry} = await api('/api/admin/orders/print-extra', {id: order.id, line, kind, file: {id: file.id, token: file.token}});
      data.orders = data.orders.map(o => o.id === entry.id ? entry : o);
      if (openId === entry.id) openOrder(entry);
      toast(`${name} ירד וצורף לעבודה לספק`);
    } catch (error) { toast(error.message || 'לא ניתן להכין את הקובץ', true); }
    finally { button.disabled = false; button.innerHTML = label; }
  }
  // the design next to the customer's original photos, each one with its own download
  function filesHtml(order, item, line) {
    if (isPrint(item)) return printHtml(order, item, line);
    const design = designHtml(order, item), files = item.files || [];
    if (!design && !files.length) return '';
    const originals = files.length ? `<div class="originals"><h4>${design ? 'התמונות המקוריות' : 'התמונות של הלקוח'} (${files.length})</h4><ul>${files.map((f, i) => `<li><a href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${escape(f.name)}" loading="lazy"></a><span class="name" title="${escape(f.name)}">${escape(f.name)}</span><a class="btn btn--sm" href="${fileUrl(f)}" download="${escape(`${order.number || order.id}-${line + 1}-${i + 1}-${f.name}`)}">${icon('download')}הורדה</a></li>`).join('')}</ul></div>` : '';
    return `<div class="design-pair${design && originals ? '' : ' design-pair--single'}">${design}${originals}</div>`;
  }
  const phoneLinks = c => `<div class="contact">${c.phone ? `<a class="btn btn--sm" href="tel:+${escape(waNumber(c.phone))}">${icon('phone')}<bdi>${escape(c.phone)}</bdi></a><a class="btn btn--sm" href="${escape(waHref(c.phone))}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}${c.email ? `<a class="btn btn--sm" href="mailto:${escape(c.email)}">${icon('mail')}<span dir="ltr">${escape(c.email)}</span></a>` : ''}</div>`;
  const PAID = {cash: 'מזומן', bit: 'ביט', card: 'אשראי', transfer: 'העברה', other: 'אחר'};
  // an order the shop took itself, and where (lib: ORDER_SOURCES)
  const SOURCE = {phone: 'בטלפון', whatsapp: 'בוואטסאפ', shop: 'בחנות'};
  // (the old separate payment section became paidControl in the order card, 13/12/2026)
  // the customer card: every order from the same phone, what they spent, and one tap into each
  function openCustomer(key) {
    const list = data.orders.filter(o => !o.test && phoneKey(o.customer) === key).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!list.length) return;
    const c = list[0].customer, live = list.filter(o => o.status !== 'cancelled'), spent = live.reduce((sum, o) => sum + dueOf(o), 0);
    openId = null;
    openDrawer({title: `<div class="dhead"><div><h2>${escape(c.name || 'לקוח')}</h2><span class="sub"><bdi>${escape(c.phone || '')}</bdi>${c.email ? ` · ${escape(c.email)}` : ''}</span></div></div>`,
      body: `<div class="facts"><div class="fact"><span>הזמנות</span><b>${live.length}</b></div><div class="fact"><span>סה״כ</span><b>${money(spent)}</b></div><div class="fact"><span>לקוח מאז</span><b>${date(list.at(-1).createdAt, {day: 'numeric', month: 'numeric', year: '2-digit'})}</b></div></div>
        <section class="section"><h3>ההזמנות</h3><ul class="customer-orders">${list.map(o => `<li><button type="button" data-open-customer-order="${escape(o.id)}"><b>${noHtml(o)}</b><span>${escape(o.items[0]?.name || '')}${o.items.length > 1 ? ` ועוד ${o.items.length - 1}` : ''}</span><span class="muted">${date(o.createdAt, {dateStyle: 'short'})}</span><span class="num">${money(dueOf(o))}</span><span class="pill pill--${o.status}">${STATUS[o.status]}</span></button></li>`).join('')}</ul></section>
        ${phoneLinks(c)}
        ${metaSection(key)}`,
      foot: '<span class="spacer"></span><button class="btn" type="button" data-close>סגירה</button>'});
  }
  $('#drawer').addEventListener('click', event => { const b = event.target.closest('[data-open-customer-order]'); if (b) { const o = data.orders.find(x => x.id === b.dataset.openCustomerOrder); if (o) openOrder(o); } });
  const customerSection = c => `<section class="section"><h3>לקוח</h3><p><b>${escape(c.name || 'ללא שם')}</b>${tagChips(metaOf(c).tags)}</p>${metaOf(c).note ? `<p class="cnote">${icon('note')}${escape(metaOf(c).note)}</p>` : ''}${c.address ? `<p class="muted">${escape(c.address)}</p>` : ''}${phoneLinks(c)}${c.notes ? `<p class="message" style="margin-top:12px">${escape(c.notes)}</p>` : ''}</section>`;

  // Ready-made WhatsApp messages: they open in WhatsApp with the text filled in, and the shop presses send there.
  // The greeting uses the whole name: a first word alone breaks names like ״משפחת כהן״ or ״גן פרפרים״.
  const greet = c => `שלום${c.name ? ` ${String(c.name).trim()}` : ''},`;
  function orderMessages(o) {
    const hi = greet(o.customer), shop = business.name || 'דפוס ראובן';
    const pickup = o.delivery === 'pickup';
    return [
      ['received', 'קיבלנו את הבקשה', `${hi} קיבלנו את בקשת ההזמנה ${o.id} ב${shop}. נעבור על הפרטים ונחזור אליך לאישור המחיר ומועד ההכנה. תודה!`],
      ['question', 'שאלה על ההזמנה', `${hi} לגבי ההזמנה ${o.id} ב${shop}: לפני שנתחיל להדפיס, `],
      ['ready', pickup ? 'מוכנה לאיסוף' : 'יצאה למשלוח', pickup
        ? `${hi} ההזמנה ${o.id} מוכנה לאיסוף ב${shop}, ${business.address || ''}.${business.hours ? ` שעות פתיחה: ${business.hours}.` : ''} סה״כ לתשלום: ${money(dueOf(o))}.`
        : `${hi} ההזמנה ${o.id} מוכנה ויוצאת אליך במשלוח${o.customer.address ? ` ל${o.customer.address}` : ''}. סה״כ לתשלום: ${money(dueOf(o))}.`],
      ...(pickup ? [['reminder', 'תזכורת לאיסוף', `${hi} תזכורת: ההזמנה ${o.id} מחכה לך לאיסוף ב${shop}, ${business.address || ''}. נשמח לראותך!`]] : []),
    ];
  }
  const suggested = o => ({request_saved: 'received', in_review: 'question', ready: 'ready'}[o.status]);
  const messagesSection = (entry, messages, suggestion) => entry.customer?.phone ? `<section class="section"><h3>הודעה ללקוח בוואטסאפ</h3><div class="wa-list">${messages.map(([id, label, text]) => `<a class="wa${id === suggestion ? ' wa--suggested' : ''}" href="${escape(waHref(entry.customer.phone, text))}" target="_blank" rel="noopener"><span class="wa__label">${icon('chat')}${label}${id === suggestion ? '<small>מומלץ עכשיו</small>' : ''}</span><span class="wa__text">${escape(clip(text, 120))}</span></a>`).join('')}</div></section>` : '';
  const notesSection = entry => `<section class="section"><h3>הערות פנימיות <span class="muted" style="font-weight:400">${entry.notes?.length || 'הלקוח לא רואה אותן'}</span></h3>${entry.notes?.length ? `<ul class="notes">${[...entry.notes].reverse().map(n => `<li><p>${escape(n.text)}</p><span class="notes__meta">${when(n.at)}<button class="icon-btn icon-btn--sm" type="button" data-note-delete="${escape(n.id)}" aria-label="מחיקת ההערה">${icon('trash')}</button></span></li>`).join('')}</ul>` : ''}<div class="note-form"><textarea class="input textarea" id="note-text" rows="2" maxlength="1000" placeholder="למשל: הלקוח יאסוף ביום חמישי, לבדוק צבע לפני הדפסה" dir="auto" aria-label="הערה חדשה"></textarea><button class="btn btn--sm" type="button" data-note-add>${icon('plus')}הוספת הערה</button></div></section>`;
  const timeline = (entry, labels) => {
    const steps = [{at: entry.createdAt, text: entry.source ? `נרשמה בניהול, התקבלה ${SOURCE[entry.source] || ''}` : 'הבקשה נשלחה מהאתר'}, ...(entry.history || []).map(h => ({at: h.at, text: `${labels[h.from] || h.from} ← ${labels[h.to] || h.to}`, status: h.to}))];
    return `<ol class="timeline">${steps.map(s => `<li${s.status ? ` class="timeline--${s.status}"` : ''}><span>${escape(s.text)}</span><time>${when(s.at)}</time></li>`).join('')}</ol>`;
  };

  /* ---------- supplier: the recommended one, the alternatives, and the job sent ---------- */
  const jobsCache = {}, picked = {};
  const shortDate = day => date(day + 'T12:00:00', {weekday: 'short', day: 'numeric', month: 'numeric'});
  const CARRIER = {supplier: 'שליח של הספק', ours: 'אנחנו שולחים שליח'};
  // the supplier's questions and the shop's answers, with a box to answer
  const threadHtml = job => {
    const msgs = (job.events || []).filter(e => e.kind === 'question' || e.kind === 'answer');
    if (!msgs.length) return '';
    const waiting = msgs.at(-1).kind === 'question';
    return `<div class="thread${waiting ? ' thread--waiting' : ''}"><h4>${icon('chat')}${waiting ? 'שאלה מהספק מחכה לתשובה' : 'שאלות ותשובות'}</h4>${msgs.map(m => `<p class="thread__msg thread__msg--${m.kind === 'question' ? 'supplier' : 'shop'}"><span>${escape(m.note)}</span><time>${m.kind === 'question' ? escape(job.supplierName) : 'אנחנו'} · ${when(m.at)}</time></p>`).join('')}
      <div class="note-form"><textarea class="input textarea" id="job-answer-${escape(job.id)}" rows="2" maxlength="1000" dir="auto" aria-label="תשובה לספק" placeholder="${waiting ? 'התשובה לספק' : 'עוד הודעה לספק'}"></textarea><button class="btn btn--sm${waiting ? ' btn--primary' : ''}" type="button" data-job-answer="${escape(job.id)}">${icon('chat')}שליחה לספק</button></div></div>`;
  };
  function jobsHtml(orderId) {
    const d = jobsCache[orderId];
    if (!d) return '<h3>ספק</h3><p class="muted">בודק אילו ספקים מייצרים את ההזמנה…</p>';
    // the job on the card: the open one, or else the last one the supplier did (it may still need paying)
    const open = d.jobs.find(j => ['sent', 'offered', 'accepted', 'shipped', 'ready'].includes(j.status)) || d.jobs.find(j => j.status === 'done' && !j.paid), past = d.jobs.filter(j => j !== open);
    const head = `<h3>ספק <a class="link" href="/admin/suppliers/matrix" style="font-weight:500">ספקים</a></h3>`;
    const pastHtml = past.length ? `<div class="job-past">${past.map(j => `<span>עבודה ${j.number} · ${escape(j.supplierName)} · <span class="job-status job-status--${j.status}">${JOB[j.status]}</span>${j.declineReason ? ` · ${escape(j.declineReason)}` : ''}</span>`).join('')}</div>` : '';
    if (open) {
      const steps = open.events.filter(e => e.kind !== 'question' && e.kind !== 'answer').map(e => `<li class="${['accepted', 'shipped', 'ready', 'done'].includes(e.kind) ? 'timeline--ready' : ['declined', 'cancelled'].includes(e.kind) ? 'timeline--cancelled' : ''}"><span>${e.actor === 'supplier' ? escape(open.supplierName) + ': ' : ''}${e.kind === 'sent' ? `נשלח ${{email: 'במייל', whatsapp: 'בוואטסאפ', link: 'בקישור'}[e.note] || ''}` : JOB[e.kind] || e.kind}${e.kind === 'reminded' ? (e.note === 'email' ? ' במייל' : '') : ['paid', 'offered', 'offer-accepted', 'offer-declined'].includes(e.kind) ? ` · ${money(Number(e.note) || 0)}` : ['accepted', 'redated'].includes(e.kind) && /^\d{4}-\d\d-\d\d$/.test(e.note) ? ` · מוכן ${shortDate(e.note)}` : e.kind !== 'sent' && e.note ? ` · ${escape(e.note)}` : ''}</span><time>${when(e.at)}</time></li>`).join('');
      return `${head}<div class="job-card"><div class="job-card__top"><span><b>${escape(open.supplierName)}</b> <span class="muted">· עבודה ${open.number}${open.revision > 1 ? ` · גרסה ${open.revision}` : ''}</span>${open.repeatOf ? `<span class="rec-tag">חוזרת על עבודה ${open.repeatOf.number}</span>` : ''}</span><span class="job-status job-status--${open.status}">${JOB[open.status]}</span></div>
        <span class="sub">${CARRIER[open.carrier]}${open.readyBy && ['accepted', 'shipped', 'ready'].includes(open.status) ? ` · מוכן ${shortDate(open.readyBy)}` : ''}${open.expectedBy ? ` · צפוי ${shortDate(open.expectedBy)}` : ''}${open.neededBy ? ` · הלקוח צריך עד ${shortDate(open.neededBy)}` : ''} · ${money(open.supplierTotal)} לספק</span>
        ${open.flags.missesDate ? `<p class="needed needed--late" style="margin:0">${icon('history')}לפי הספק יגיע ${shortDate(open.expectedBy)}, אחרי התאריך של הלקוח</p>` : ''}
        ${open.status === 'ready' && open.pickup ? `<p class="needed" style="margin:0">${icon('truck')}לאסוף ${shortDate(open.pickup.day)}, <bdi dir="ltr">${escape(open.pickup.from)}–${escape(open.pickup.to)}</bdi></p>` : ''}
        ${open.status === 'offered' ? offerHtml(open) : ''}
        ${open.status === 'sent' ? `<p class="${open.flags.overdue ? 'needed needed--late' : 'needed'}" style="margin:0">${icon('history')}${open.flags.overdue ? `לא ענה בזמן (היה צריך עד ${date(open.respondBy, {weekday: 'short', hour: '2-digit', minute: '2-digit'})})` : `מחכים לתשובה עד ${date(open.respondBy, {weekday: 'short', hour: '2-digit', minute: '2-digit'})}${open.remindedAt ? ' · נשלחה תזכורת' : ''}`}</p>` : ''}
        ${open.flags.late ? `<p class="needed needed--late" style="margin:0">${icon('history')}באיחור: היה צפוי עד ${shortDate(open.neededBy || open.expectedBy)}</p>` : ''}
        <ol class="timeline">${steps}</ol>
        ${open.photos?.length ? `<div class="job-photos job-photos--admin">${open.photos.map(p => `<a href="/api/admin/jobs/${encodeURIComponent(open.id)}/photos/${escape(p.id)}" target="_blank" rel="noopener"><img src="/api/admin/jobs/${encodeURIComponent(open.id)}/photos/${escape(p.id)}" alt="צילום של העבודה" loading="lazy"></a>`).join('')}</div>` : ''}
        ${threadHtml(open)}
        ${['sent', 'offered'].includes(open.status) ? switchHtml(d, open) : ''}
        ${['accepted', 'shipped', 'ready', 'done'].includes(open.status) ? `<div class="job-pay">${open.paid ? `${icon('check')}<span>שולם לספק ${date(open.paid.at + 'T12:00:00', {day: 'numeric', month: 'numeric'})} · ${money(open.paid.amount)} · ${PAY_METHOD[open.paid.method] || ''}${open.paid.ref ? ` · ${escape(open.paid.ref)}` : ''}</span><button class="btn btn--sm btn--quiet" type="button" data-job-unpay="${escape(open.id)}">ביטול הסימון</button>` : `<span>עוד לא שולם לספק</span><button class="btn btn--sm" type="button" data-job-pay="${escape(open.id)}">סימון ששולם</button>`}${open.invoice ? `<a class="btn btn--sm btn--quiet" href="/api/admin/jobs/${encodeURIComponent(open.id)}/invoice" target="_blank" rel="noopener">${icon('file')}חשבונית${Number.isFinite(open.invoice.amount) ? ` · ${money(open.invoice.amount)}` : ''}</a>` : ''}</div>${open.flags.invoiceOff ? `<p class="needed needed--late" style="margin:0">${icon('history')}החשבונית לא תואמת: ${money(open.invoice.amount)} במקום ${money(open.due)}</p>` : ''}` : ''}
        <div class="job-send">${['sent', 'offered', 'accepted'].includes(open.status) ? `<button class="btn btn--sm" type="button" data-job-update="${escape(open.id)}">${icon('pen')}עדכון העבודה</button>` : ''}<button class="btn btn--sm" type="button" data-job-copy="${escape(open.id)}">${icon('file')}העתקת הקישור לספק</button>${open.phone ? `<a class="btn btn--sm" href="${escape(waHref(open.phone, open.status === 'sent' ? open.reminder : open.whatsapp))}" target="_blank" rel="noopener">${icon('chat')}${open.status === 'sent' ? 'תזכורת בוואטסאפ' : 'וואטסאפ לספק'}</a>` : ''}
          ${open.status === 'sent' && d.mail.configured && open.email && open.channel === 'email' ? `<button class="btn btn--sm" type="button" data-job-remind="${escape(open.id)}">${icon('mail')}תזכורת במייל</button>` : ''}
          ${['accepted', 'shipped', 'ready'].includes(open.status) ? `<button class="btn btn--sm" type="button" data-job-done="${escape(open.id)}">${icon('check')}סימון: הושלמה</button>` : ''}${open.status !== 'done' ? `<button class="btn btn--sm btn--quiet" type="button" data-job-cancel="${escape(open.id)}">ביטול העבודה</button>` : ''}</div></div>${pastHtml}`;
    }
    const rec = d.recommendation, cands = rec.candidates;
    const onlyPrint = false;   // every product, print included, is priced in "מוצר מול ספק"
    if (!cands.length) return `${head}<p class="needed needed--late">${icon('history')}אין ספק אחד שמכין את כל ההזמנה</p>
      ${rec.uncovered.length ? `<p style="margin-top:8px">אין ספק בכלל ל: ${rec.uncovered.map(u => `<b>${escape(u.name)}</b>${u.sizeLabel ? ` (${bidi(u.sizeLabel)})` : ''}`).join(', ')}.</p>` : ''}
      ${rec.partial.length ? `<p class="muted" style="margin-top:6px">מכינים רק חלק: ${rec.partial.map(x => escape(x.name)).join(', ')}.</p>` : ''}
      ${onlyPrint ? '' : '<p style="margin-top:8px"><a class="link" href="/admin/suppliers/matrix">להוספת מחירים במוצר מול ספק</a></p>'}${pastHtml}`;
    const chosen = picked[orderId] && cands.some(c => c.supplierId === picked[orderId]) ? picked[orderId] : cands[0].supplierId, c = cands.find(x => x.supplierId === chosen);
    return `${head}<p class="muted" style="margin-bottom:10px">${rec.mode === 'speed' ? 'לפי "מהירות קודם": מי שההזמנה תגיע ממנו הכי מהר.' : 'לפי "רווח קודם": הכי רווחי מבין מי שמספיק בזמן.'} הרווח: מה שהלקוח שילם בלי מע״מ, פחות הספק והמשלוח.</p>
      <ul class="pick" role="radiogroup" aria-label="בחירת ספק">${cands.slice(0, 5).map((x, i) => `<li role="radio" aria-checked="${x.supplierId === chosen}" tabindex="0" data-job-pick="${escape(x.supplierId)}"><input type="radio" name="job-pick" ${x.supplierId === chosen ? 'checked' : ''} tabindex="-1" aria-hidden="true">
        <span><b>${escape(x.name)}</b>${i === 0 ? '<span class="rec-tag">מומלץ</span>' : ''}${x.repeat ? `<span class="rec-tag rec-tag--repeat">עשה את ההזמנה הקודמת (${x.repeat.number})</span>` : ''}</span><span class="profit profit--${x.profit < 0 ? 'loss' : x.pct < 25 ? 'low' : 'ok'}">${x.profit < 0 ? `הפסד ${money(-x.profit)}` : money(x.profit)} <small>${x.pct}%</small></span>
        <span class="sub">${money(x.supplierTotal)} לספק${x.shippingCost ? ` + ${money(x.shippingCost)} משלוח` : ''} · ${CARRIER[x.carrier]} · מגיע ${shortDate(x.arrival)}${x.meetsDate ? '' : ' · <span class="late-tag">אחרי התאריך של הלקוח</span>'}</span></li>`).join('')}</ul>
      <label class="field" style="margin-top:10px">הערה לספק (לא חובה)<textarea class="input textarea" id="job-note" rows="2" maxlength="1000" dir="auto" placeholder="למשל: להדגיש את הצבעים, הלקוח רגיש לאיכות"></textarea></label>
      ${c.rules?.length ? `<div class="standing-preview"><b>קבוע אצל ${escape(c.name)}</b><ul>${c.rules.map(r => `<li>${r.product ? `${escape(r.product)}: ` : ''}${escape(r.text)}</li>`).join('')}</ul></div>` : ''}
      <div class="job-send"><button class="btn btn--primary btn--sm" type="button" data-job-send="email" ${d.mail.configured && c.email ? '' : 'disabled'}>${icon('mail')}שליחה במייל ל${escape(c.name)}</button><button class="btn btn--sm" type="button" data-job-send="whatsapp" ${c.phone ? '' : 'disabled'}>${icon('chat')}שליחה בוואטסאפ</button><button class="btn btn--sm" type="button" data-job-send="link">${icon('file')}העתקת קישור</button></div>
      ${!d.mail.configured ? '<p class="hint muted"><a class="link" href="/admin/settings">המייל של האתר לא מחובר</a></p>' : !c.email ? `<p class="hint muted">אין אימייל ל${escape(c.name)}. <a class="link" href="/admin/suppliers/${encodeURIComponent(c.supplierId)}#details">להוספה</a></p>` : ''}
      ${pastHtml}`;
  }
  // the supplier's own price: what the shop keeps at it, next to the agreed one, and the two answers
  const offerHtml = job => { const o = job.offer || {}, tone = v => v < 0 ? 'loss' : 'ok';
    return `<div class="job-offer"><div class="job-offer__top"><span>מציע <b class="num">${money(o.price)}</b> במקום <span class="num">${money(o.was)}</span></span>${Number.isFinite(job.offerProfit) ? `<span class="profit profit--${tone(job.offerProfit)}">${job.offerProfit < 0 ? `הפסד ${money(-job.offerProfit)}` : `רווח ${money(job.offerProfit)}`} <small>במקום ${money(job.wasProfit)}</small></span>` : ''}</div>
      ${o.note ? `<p class="job-offer__note">${escape(o.note)}</p>` : ''}
      <div class="job-send" style="margin:0"><button class="btn btn--primary btn--sm" type="button" data-job-offer-accept="${escape(job.id)}">${icon('check')}אישור המחיר</button><button class="btn btn--sm" type="button" data-job-offer-decline="${escape(job.id)}">לא מתאים</button></div></div>`; };
  // a change after the job went out: new texts or a new print file per line, and what changed in words for the supplier
  function updateModal(job, orderId, done) {
    const lines = job.items.map(item => `<fieldset class="update-line" data-line="${item.line}"><legend>${escape(item.name)} <span class="muted">${item.kind === 'print' ? escape(item.pack || '') : `×${item.quantity}`}</span></legend>
      ${item.kind === 'print' ? (item.fields || []).map((f, i) => `<label class="field">${escape(f.label)}${String(f.value).length > 60 || String(f.value).includes('\n') ? `<textarea class="input textarea" rows="3" data-u-field="${i}" dir="auto">${escape(f.value)}</textarea>` : `<input class="input" data-u-field="${i}" value="${escape(f.value)}" dir="auto">`}</label>`).join('')
        : `<label class="field">טקסט<input class="input" data-u-text value="${escape(item.text || '')}" maxlength="500" dir="auto"></label>`}
      <div class="upload"><input type="file" id="u-file-${item.line}" data-u-file accept="application/pdf,image/jpeg,image/png,image/webp"><label class="btn btn--sm" for="u-file-${item.line}">${icon('upload')}קובץ הדפסה חדש</label><span class="upload__name" data-u-name></span></div></fieldset>`).join('');
    openModal({title: `עדכון עבודה ${job.number} · ${job.supplierName}`, body: `<label class="field">מה השתנה<textarea class="input textarea" id="u-note" rows="2" maxlength="500" dir="auto" required></textarea></label>${lines}`,
      foot: `<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--primary" type="submit">${icon('check')}שליחת העדכון לספק</button>`,
      onSubmit: async () => {
        const note = $('#u-note').value.trim();
        if (note.length < 2) { toast('כתבו לספק מה השתנה', true); $('#u-note').focus(); return; }
        const submit = $('#modal-foot [type="submit"]'); submit.disabled = true;
        try {
          const changes = {};
          for (const box of $('#modal-body').querySelectorAll('[data-line]')) {
            const line = Number(box.dataset.line), item = job.items.find(x => x.line === line), change = {};
            const text = box.querySelector('[data-u-text]'); if (text && text.value.trim() !== (item.text || '')) change.text = text.value.trim();
            const fields = [...box.querySelectorAll('[data-u-field]')].map(el => el.value.trim());
            if (fields.some((v, i) => v !== item.fields[i].value)) change.fields = fields;
            const file = box.querySelector('[data-u-file]').files[0];
            if (file) {
              if (file.size > 25 * 1024 * 1024) throw new Error('הקובץ גדול מ־25MB');
              const response = await fetch('/api/uploads', {method: 'POST', headers: {'Content-Type': file.type, 'x-file-name': encodeURIComponent(file.name)}, body: file});
              const up = await response.json().catch(() => ({}));
              if (!response.ok) throw new Error(up.error || 'הקובץ לא עלה. נסו שוב');
              change.file = {id: up.id, token: up.token};
            }
            if (Object.keys(change).length) changes[line] = change;
          }
          const result = await api(`/api/admin/jobs/${encodeURIComponent(job.id)}/update`, {note, lines: changes});
          closeModal(); done(result);
          const fresh = result.jobs.find(j => j.id === job.id);
          toast(fresh?.email && result.mail?.configured ? `העדכון נשלח במייל ל${job.supplierName}` : 'העבודה עודכנה. שולחים לספק את הקישור בוואטסאפ');
        } catch (error) { toast(error.message, true); submit.disabled = false; }
      }});
    $('#modal-body').onchange = event => { const input = event.target.closest('[data-u-file]'); if (input) input.parentElement.querySelector('[data-u-name]').textContent = input.files[0]?.name || ''; };
  }
  // while a job waits for an answer: the next supplier to move to, approved in one click
  function switchHtml(d, open) {
    const next = d.recommendation.candidates.find(c => c.supplierId !== open.supplierId && !c.tried);
    if (!next) return `<p class="hint muted">${open.flags.overdue ? 'אין ספק גיבוי שמכין את כל ההזמנה.' : ''}</p>`;
    return `<div class="job-switch${open.flags.overdue ? ' is-due' : ''}"><span>${open.flags.overdue ? '<b>להעביר לספק הבא?</b> ' : 'ספק הגיבוי: '}${escape(next.name)} · ${next.profit < 0 ? `הפסד ${money(-next.profit)}` : `רווח ${money(next.profit)}`} · מגיע ${shortDate(next.arrival)}</span>
      <span class="job-send" style="margin:0">${d.mail.configured && next.email ? `<button class="btn btn--sm${open.flags.overdue ? ' btn--primary' : ''}" type="button" data-job-switch="${escape(open.id)}" data-to="${escape(next.supplierId)}" data-channel="email">${icon('mail')}מעבר ל${escape(next.name)}</button>` : ''}${next.phone ? `<button class="btn btn--sm" type="button" data-job-switch="${escape(open.id)}" data-to="${escape(next.supplierId)}" data-channel="whatsapp">${icon('chat')}מעבר בוואטסאפ</button>` : ''}</span></div>`;
  }
  const renderJobs = orderId => { const el = $('#order-jobs'); if (el && openId === orderId) el.innerHTML = jobsHtml(orderId); };
  function loadJobs(orderId) {
    api(`/api/admin/order-suppliers?id=${encodeURIComponent(orderId)}`).then(result => { jobsCache[orderId] = result; renderJobs(orderId); })
      .catch(error => { const el = $('#order-jobs'); if (el && openId === orderId) el.innerHTML = `<h3>ספק</h3><p class="err">${escape(error.message)}</p>`; });
  }
  async function jobAction(target) {
    const orderId = openId, send = target.closest('[data-job-send]'), cancel = target.closest('[data-job-cancel]'), done = target.closest('[data-job-done]'), copy = target.closest('[data-job-copy]'), pick = target.closest('[data-job-pick]');
    const sw = target.closest('[data-job-switch]'), pay = target.closest('[data-job-pay]'), unpay = target.closest('[data-job-unpay]'), remind = target.closest('[data-job-remind]'), answer = target.closest('[data-job-answer]');
    const offerYes = target.closest('[data-job-offer-accept]'), offerNo = target.closest('[data-job-offer-decline]'), update = target.closest('[data-job-update]');
    const jobOf = id => jobsCache[orderId].jobs.find(j => j.id === id), refresh = (result, status) => { jobsCache[orderId] = result; if (status) data.jobs = {...data.jobs, [orderId]: {...data.jobs?.[orderId], ...status}}; render(); renderJobs(orderId); };
    if (sw) {
      const win = sw.dataset.channel === 'whatsapp' ? window.open('about:blank', '_blank') : null;
      sw.disabled = true;
      try {
        const result = await api(`/api/admin/jobs/${encodeURIComponent(sw.dataset.jobSwitch)}/switch`, {supplierId: sw.dataset.to, channel: sw.dataset.channel});
        if (win) win.location.href = waHref(result.job.phone, result.job.whatsapp);
        refresh(result, {number: result.job.number, status: 'sent', supplier: result.job.supplierName});
        toast(`העבודה עברה ל${result.job.supplierName}`);
      } catch (error) { win?.close(); toast(error.message, true); sw.disabled = false; }
      return true;
    }
    if (answer) {
      const box = document.getElementById(`job-answer-${answer.dataset.jobAnswer}`), text = box.value.trim();
      if (text.length < 2) { toast('כתבו את התשובה', true); box.focus(); return true; }
      answer.disabled = true;
      try { refresh(await api(`/api/admin/jobs/${encodeURIComponent(answer.dataset.jobAnswer)}/answer`, {text})); toast('התשובה נשלחה לספק'); }
      catch (error) { toast(error.message, true); answer.disabled = false; }
      return true;
    }
    if (pay) { const job = jobOf(pay.dataset.jobPay); payModal(job, `/api/admin/jobs/${encodeURIComponent(job.id)}/paid`, result => refresh(result)); return true; }
    if (update) { const job = jobOf(update.dataset.jobUpdate); updateModal(job, orderId, result => refresh(result, {status: 'sent'})); return true; }
    if (offerYes) {
      offerYes.disabled = true;
      try { const result = await api(`/api/admin/jobs/${encodeURIComponent(offerYes.dataset.jobOfferAccept)}/offer-accept`, {}); refresh(result, {status: 'accepted'}); const j = result.jobs.find(x => x.id === offerYes.dataset.jobOfferAccept); toast(j?.email && result.mail.configured ? `המחיר אושר. ${j.supplierName} קיבל מייל` : 'המחיר אושר. כדאי לעדכן את הספק בוואטסאפ'); }
      catch (error) { toast(error.message, true); offerYes.disabled = false; }
      return true;
    }
    if (offerNo) {
      const job = jobOf(offerNo.dataset.jobOfferDecline);
      openModal({title: `המחיר של ${job.supplierName} לא מתאים`, body: `<p>עבודה ${job.number} תבוטל, ו${escape(job.supplierName)} יראה בדף העבודה שהמחיר לא התאים. אחר כך שולחים לספק אחר.</p>`,
        foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--danger" type="submit">ביטול העבודה</button>',
        onSubmit: async () => {
          try { const result = await api(`/api/admin/jobs/${encodeURIComponent(job.id)}/offer-decline`, {}); closeModal(); const next = result.jobs.find(j => ['sent', 'accepted'].includes(j.status)); refresh(result, next ? {number: next.number, status: next.status, supplier: next.supplierName} : {status: 'cancelled'}); toast(next ? `העבודה עברה ל${next.supplierName}` : `עבודה ${job.number} בוטלה`); }
          catch (error) { toast(error.message, true); }
        }});
      return true;
    }
    if (unpay) { try { refresh(await api(`/api/admin/jobs/${encodeURIComponent(unpay.dataset.jobUnpay)}/paid`, {clear: true})); toast('סימון התשלום בוטל'); } catch (error) { toast(error.message, true); } return true; }
    if (remind) { remind.disabled = true; try { refresh(await api(`/api/admin/jobs/${encodeURIComponent(remind.dataset.jobRemind)}/remind`, {})); toast('התזכורת נשלחה במייל'); } catch (error) { toast(error.message, true); remind.disabled = false; } return true; }
    if (pick) { picked[orderId] = pick.dataset.jobPick; renderJobs(orderId); return true; }
    if (copy) { const job = jobsCache[orderId].jobs.find(j => j.id === copy.dataset.jobCopy); toast(await copyText(job.link) ? 'הקישור הועתק. אפשר להדביק לספק' : job.link); return true; }
    if (send) {
      const channel = send.dataset.jobSend, rec = jobsCache[orderId].recommendation, supplierId = picked[orderId] && rec.candidates.some(c => c.supplierId === picked[orderId]) ? picked[orderId] : rec.candidates[0].supplierId;
      // WhatsApp opens in the same click, before the job exists, or the browser would block the new window
      const win = channel === 'whatsapp' ? window.open('about:blank', '_blank') : null;
      send.disabled = true;
      try {
        const result = await api('/api/admin/jobs', {orderId, supplierId, channel, note: $('#job-note')?.value || ''});
        jobsCache[orderId] = result;
        if (win) win.location.href = waHref(result.job.phone, result.job.whatsapp);
        if (channel === 'link') toast(await copyText(result.job.link) ? 'העבודה נוצרה והקישור הועתק. מדביקים לספק' : 'העבודה נוצרה. הקישור בחלון ההזמנה');
        else toast(channel === 'email' ? `העבודה נשלחה במייל ל${result.job.supplierName}` : 'העבודה נוצרה. שולחים את ההודעה בוואטסאפ');
        data.jobs = {...data.jobs, [orderId]: {number: result.job.number, status: 'sent', supplier: result.job.supplierName}};
        store('orders', result.entry);
        renderJobs(orderId);
      } catch (error) { win?.close(); toast(error.message, true); send.disabled = false; }
      return true;
    }
    if (cancel) {
      const job = jobsCache[orderId].jobs.find(j => j.id === cancel.dataset.jobCancel);
      openModal({title: `ביטול עבודה ${job.number}`, body: `<p>העבודה אצל ${escape(job.supplierName)} תבוטל${job.channel === 'email' ? ', והספק יקבל מייל שאין צורך לייצר אותה' : '. כדאי לעדכן את הספק'}. אחר כך אפשר לשלוח לספק אחר.</p><label class="field">סיבה (לא חובה, הספק רואה אותה)<input class="input" id="job-cancel-reason" maxlength="500"></label>`,
        foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--danger" type="submit">ביטול העבודה</button>',
        onSubmit: async () => {
          try { jobsCache[orderId] = await api(`/api/admin/jobs/${encodeURIComponent(job.id)}/cancel`, {reason: $('#job-cancel-reason').value}); closeModal(); data.jobs = {...data.jobs, [orderId]: {...data.jobs?.[orderId], status: 'cancelled'}}; render(); renderJobs(orderId); toast(`עבודה ${job.number} בוטלה`); }
          catch (error) { toast(error.message, true); }
        }});
      return true;
    }
    if (done) {
      try { jobsCache[orderId] = await api(`/api/admin/jobs/${encodeURIComponent(done.dataset.jobDone)}/done`, {}); data.jobs = {...data.jobs, [orderId]: {...data.jobs?.[orderId], status: 'done'}}; render(); renderJobs(orderId); toast('העבודה סומנה כהושלמה'); }
      catch (error) { toast(error.message, true); }
      return true;
    }
    return false;
  }

  /* ---------- the order drawer: items and designs first, then the status, the customer, the supplier, messages, notes ---------- */
  // the next status and the words on the drawer's main button
  const nextStep = o => ({request_saved: ['in_review', data.autoSend ? 'בטיפול ושליחה לספק' : 'לסמן: בטיפול'], in_review: ['ready', o.delivery === 'pickup' ? 'לסמן: מוכנה לאיסוף' : 'לסמן: מוכנה למשלוח'], ready: ['completed', 'לסמן: הושלמה']}[o.status] || null);
  function neededHtml(order) {
    const d = order.customer.neededBy;
    if (!d) return '';
    const level = dueLevel(order), dayText = date(d + 'T12:00:00', {dateStyle: 'full'});
    const text = level === 'late' ? `באיחור: הלקוח צריך עד ${dayText}` : level === 'today' ? `הלקוח צריך היום, ${dayText}` : level === 'tomorrow' ? `הלקוח צריך מחר, ${dayText}` : `הלקוח צריך עד ${dayText}`;
    return `<p class="needed${level === 'late' ? ' needed--late' : level === 'today' || level === 'tomorrow' ? ' needed--soon' : ''}">${icon('history')}${text}</p>`;
  }
  /* "כך הלקוח ראה": the product page on the site, opened on this line as the customer left it (store.js adminViewPage).
     A product the site no longer has (removed from the catalog) has nothing to open. */
  const orderViewUrl = (order, line) => `/product.html?${new URLSearchParams({id: order.items[line].productId, 'admin-order': order.id, 'admin-line': line})}`;
  /* …and the same view for someone outside the admin: a share link per line (server.mjs SHARE_DAYS), sent from the
     phone's share sheet or copied, shown under the line while it is open, and closed from here */
  const openShares = (order, line) => (order.viewShares || []).filter(s => s.line === line && !s.revokedAt && new Date(s.expiresAt) > new Date());
  const shareDate = iso => new Date(iso).toLocaleDateString('he-IL', {day: 'numeric', month: 'numeric'});
  const viewAsLink = (order, item, line) => !(products[item.productId] || isPrint(item)) ? '' : `<div class="view-as-row"><a class="btn btn--sm view-as" href="${escape(orderViewUrl(order, line))}" target="_blank" rel="noopener">${icon('external')}כך הלקוח ראה באתר</a><button class="btn btn--sm" type="button" data-share-line="${line}">${icon('share')}שיתוף קישור</button></div>${openShares(order, line).map(s => `<p class="share-open">${icon('share')}<span>קישור לצפייה פעיל עד ${shareDate(s.expiresAt)}</span><button class="link" type="button" data-share-copy="${escape(s.token)}">העתקה</button><button class="link link--danger" type="button" data-share-close="${escape(s.token)}">סגירת הקישור</button></p>`).join('')}`;
  document.addEventListener('click', async event => {
    const b = event.target.closest('[data-share-line], [data-share-copy], [data-share-close]'); if (!b || !openId) return;
    const order = data.orders.find(o => o.id === openId); if (!order) return;
    const update = entry => { data.orders = data.orders.map(o => o.id === entry.id ? entry : o); if (openId === entry.id) openOrder(entry); };
    b.disabled = true;
    try {
      if (b.dataset.shareClose) { update((await api('/api/admin/orders/unshare', {id: order.id, token: b.dataset.shareClose})).entry); toast('הקישור נסגר. מי שינסה לפתוח אותו יראה שהוא כבר לא פעיל'); return; }
      let url = b.dataset.shareCopy ? `${location.origin}/v/${b.dataset.shareCopy}` : '', line = Number(b.dataset.shareLine);
      if (!url) { const result = await api('/api/admin/orders/share', {id: order.id, line}); update(result.entry); url = result.share.url; }
      if (!b.dataset.shareCopy && navigator.share) { try { await navigator.share({title: `העיצוב: ${order.items[line]?.name || ''} · דפוס ראובן`, url}); return; } catch (error) { if (error.name === 'AbortError') return; } }
      toast(await copyText(url) ? 'הקישור הועתק. הוא פתוח לצפייה בלבד, 14 יום' : url);
    } catch (error) { toast(error.message || 'לא ניתן ליצור קישור', true); }
    finally { b.disabled = false; }
  });
  /* ---------- the order card (13/12/2026): the first screen answers who, how to reach them, where it stands and what's
     next, when it is needed, how it goes out and whether it is paid; then the items, compact, each with its design as a
     picture and its files folded away; then suppliers, messages, notes, and the history at the end ---------- */
  const reachRow = c => !c.phone && !c.email ? '' : `<div class="reach-row">${c.phone ? `<a class="btn" href="tel:+${escape(waNumber(c.phone))}">${icon('phone')}התקשרות</a><a class="btn reach-row__wa" href="${escape(waHref(c.phone))}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}${c.email ? `<a class="btn" href="mailto:${escape(c.email)}">${icon('mail')}מייל</a>` : ''}</div>`;
  // paid, how and when (with a way back); or not yet, with the ways to mark it in one menu
  const paidControl = o => o.paid
    ? `<span class="paid-state paid-state--yes">${icon('check')}שולם · ${PAID[o.paid.method] || ''} · ${when(o.paid.at)}</span><button class="link" type="button" data-paid="no">ביטול</button>`
    : `<span class="paid-state">לא שולם</span><select class="select select--sm paid-pick" data-paid-select aria-label="סימון ששולם"><option value="">סימון ששולם…</option>${['cash', 'bit', 'card', 'transfer'].map(m => `<option value="${m}">שולם ב${PAID[m]}</option>`).join('')}</select>`;
  // when the customer needs it, in one short line (the long form is neededHtml)
  const neededShort = o => { const level = dueLevel(o), day = date(o.customer.neededBy + 'T12:00:00', {weekday: 'long', day: 'numeric', month: 'numeric'});
    return `<p class="needed${level === 'late' ? ' needed--late' : level === 'today' || level === 'tomorrow' ? ' needed--soon' : ''}">${icon('history')}${level === 'late' ? `באיחור · היה צריך עד ${day}` : level === 'today' ? `היום, ${day}` : level === 'tomorrow' ? `מחר, ${day}` : `עד ${day}`}</p>`; };
  function orderHero(o) {
    const c = o.customer, meta = metaOf(c), many = customerOrders(c).length;
    return `<section class="ohero" aria-label="הלקוח וההזמנה">
      <div class="ohero__who"><div><h3>${escape(c.name || 'ללא שם')}</h3>${tagChips(meta.tags)}<p class="sub"><bdi>${escape(c.phone || '')}</bdi>${c.email ? ` · <span dir="ltr">${escape(c.email)}</span>` : ''}</p>${many > 1 ? `<button class="link" type="button" data-customer="${escape(phoneKey(c))}">${icon('history')}לקוח חוזר · ${many} הזמנות</button>` : ''}</div>
        <b class="num ohero__sum">${money(dueOf(o))}</b></div>
      ${reachRow(c)}
      ${meta.note ? `<p class="cnote">${icon('note')}${escape(meta.note)}</p>` : ''}
      ${c.notes ? `<p class="ohero__msg"><b>הלקוח כתב:</b> ${escape(c.notes)}</p>` : ''}
      <dl class="ohero__facts">
        <div><dt>סטטוס</dt><dd>${statusSelect(o)}${assignSelect(o)}</dd></div>
        ${c.neededBy ? `<div><dt>מתי</dt><dd>${neededShort(o)}</dd></div>` : ''}
        <div><dt>קבלה</dt><dd>${DELIVERY[o.delivery] || ''}${c.address ? ` · ${escape(c.address)}` : ''}</dd></div>
        <div><dt>תשלום</dt><dd>${paidControl(o)}</dd></div>
      </dl>
      ${o.status === 'cancelled' && o.cancelReason ? `<p class="needed needed--late">בוטלה: ${escape(o.cancelReason)}</p>` : ''}
    </section>`;
  }
  function orderItem(order, item, line, options) {
    const printImage = isPrint(item) && item.files?.find(f => /^image\//.test(f.type || ''));
    const art = item.design?.preview || printImage, image = products[item.productId]?.image || (isPrint(item) ? item.image : '');
    const pic = art ? `<a class="oitem__pic" href="${fileUrl(art)}" target="_blank" rel="noopener" aria-label="העיצוב של ${escape(item.name)}, בגודל מלא"><img src="${fileUrl(art)}" alt="" loading="lazy"></a>` : image ? `<span class="oitem__pic"><img src="/${escape(image)}" alt="" loading="lazy"></span>` : '';
    const files = filesHtml(order, item, line), count = (item.files || []).length + (item.design?.preview ? 1 : 0);
    const words = item.design?.texts?.map(t => t.text).filter(Boolean) || [];
    return `<li class="oitem${pic ? '' : ' oitem--nopic'}">${pic}<div class="oitem__main"><b>${escape(item.name)}</b> <span class="muted">${isPrint(item) ? `· ${escape(packText(item))}` : `× ${item.quantity}`}</span><span class="sub">${options(item)}${item.quantityDiscount ? ` · הנחת כמות ${item.quantityDiscount}%` : ''}</span>${words.length ? `<span class="oitem__words">״${escape(words.join(' · '))}״</span>` : ''}</div><b class="num oitem__total">${money(item.total)}</b>
      ${viewAsLink(order, item, line)}
      ${files ? `<details class="oitem__files"><summary>${icon('file')}${isPrint(item) ? 'פרטי העיצוב והקבצים' : 'קובץ ההדפסה והתמונות'}${count ? ` <span class="muted">(${count})</span>` : ''}</summary>${files}</details>` : ''}
      ${item.text && !item.design ? `<p class="text">${escape(item.text)}</p>` : ''}</li>`;
  }
  function openOrder(order) {
    openId = order.id;
    const options = item => [item.sku ? `מק״ט ${escape(item.sku)}` : '', ...(isPrint(item) ? printOptions(item).map(bidi) : [escape(item.options?.color || ''), bidi(item.options?.sizeLabel || '')])].filter(Boolean).join(' · ');
    const next = nextStep(order);
    openDrawer({
      title: `<div class="dhead"><div><h2>הזמנה <span class="order-no">${noHtml(order)}</span> <span class="muted" style="font-weight:400">· ${escape(order.customer.name || '')}</span>${order.test ? ' <span class="test-tag">בדיקה</span>' : ''}</h2><span class="sub">${when(order.createdAt)} · <button class="link id-copy" type="button" data-copy-id="${escape(order.id)}" title="${escape(order.id)}">${icon('copy')}<span>העתקת מזהה</span></button></span></div></div>`,
      body: `${orderHero(order)}
        <section class="section"><h3>פריטים <span class="muted">${order.items.length}</span></h3><ul class="oitems">${order.items.map((item, line) => orderItem(order, item, line, options)).join('')}</ul>
          <div class="totals" style="margin-top:12px"><div><span>פריטים</span><span class="num">${money(order.subtotal || 0)}</span></div>${order.suiteDiscount ? `<div><span>הנחת סט (כלולה)</span><span class="num">${money(order.suiteDiscount)}</span></div>` : ''}${order.discount ? `<div><span>קופון</span><span class="num">−${money(order.discount)}</span></div>` : ''}<div><span>${DELIVERY[order.delivery] || 'משלוח'}</span><span class="num">${order.shipping ? money(order.shipping) : 'ללא עלות'}</span></div>${designDue(order) ? `<div><span>עבודה גרפית</span><span class="num">${money(designDue(order))}</span></div>` : ''}<div><span>סה״כ לתשלום</span><span class="num">${money(dueOf(order))}</span></div></div></section>
        ${canSuppliers ? `<section class="section" id="order-jobs">${jobsHtml(order.id)}</section>` : ''}
        ${messagesSection(order, orderMessages(order), suggested(order))}
        ${notesSection(order)}
        <details class="section ohistory"><summary>היסטוריה${order.coupon ? ` · קופון ${escape(order.coupon)}` : ''}${order.source ? ` · התקבלה ${SOURCE[order.source] || ''}` : ''}</summary>${timeline(order, STATUS)}</details>
        <p class="test-toggle"><button class="link" type="button" data-test-order="${order.test ? 'no' : 'yes'}">${order.test ? 'זו הזמנת בדיקה · החזרה לרשימות' : 'סימון כהזמנת בדיקה'}</button></p>`,
      foot: `<button class="btn" type="button" data-print="${escape(order.id)}" aria-label="כרטיס עבודה להדפסה">${icon('printer')}<span class="btn__label">כרטיס עבודה להדפסה</span></button><span class="spacer"></span><button class="btn" type="button" data-close>סגירה</button>${next ? `<button class="btn btn--primary" type="button" data-next-status="${next[0]}">${icon('check')}${next[1]}</button>` : ''}`,
      onClose: () => { openId = null; },
    });
    if (canSuppliers) loadJobs(order.id);
  }
  function openContact(contact) {
    openId = contact.id;
    const state = contact.status || 'open', hi = greet(contact.customer);
    const messages = [['reply', 'קיבלנו את הבקשה', `${hi} קיבלנו את בקשתך להצעת מחיר ב${business.name || 'דפוס ראובן'}. `]];
    openDrawer({title: `<div class="dhead"><div><h2>בקשת הצעת מחיר</h2><span class="sub num">${escape(contact.id)} · ${when(contact.createdAt)}</span></div></div>`,
      body: `<section class="section"><h3>הבקשה</h3><p class="message">${escape(contact.message)}</p>${contact.files?.length ? `<div class="originals"><h4>קבצים שהלקוח צירף (${contact.files.length})</h4><ul>${contact.files.map((f, i) => `<li><a href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${escape(f.name)}" loading="lazy"></a><span class="name" title="${escape(f.name)}">${escape(f.name)}</span><a class="btn btn--sm" href="${fileUrl(f)}" download="${escape(`${contact.id}-${i + 1}-${f.name}`)}">${icon('download')}הורדה</a></li>`).join('')}</ul></div>` : ''}</section>
        <section class="section"><h3>סטטוס<span class="segmented" role="group" aria-label="סטטוס">${Object.entries(CONTACT_STATUS).map(([k, v]) => `<button type="button" data-contact-status="${k}" aria-pressed="${k === state}">${v}</button>`).join('')}</span></h3>${timeline(contact, CONTACT_STATUS)}</section>
        ${customerSection(contact.customer)}${messagesSection(contact, messages, state === 'open' ? 'reply' : '')}${notesSection(contact)}`,
      foot: `<span class="spacer"></span><button class="btn" type="button" data-close>סגירה</button>${state === 'open' ? `<button class="btn" type="button" data-contact-status="done">${icon('check')}לסמן: טופלה</button><button class="btn btn--primary" type="button" data-quote-order="${escape(contact.id)}">${icon('plus')}יצירת הזמנה</button>` : ''}`});
  }
  function openLegacy(lead) {
    openId = null;
    const facts = [['מוצר', lead.product], ['כמות', lead.qty], ['גודל', lead.size]].filter(([, v]) => v);
    openDrawer({title: `<div class="dhead"><div><h2>פנייה מהאתר הקודם</h2><span class="sub num">${escape(lead.id)} · ${escape(lead.receivedAt || '')}</span></div></div>`,
      body: `<section class="section"><h3>הבקשה</h3>${facts.length ? `<p>${facts.map(([k, v]) => `${k}: <b>${bidi(v)}</b>`).join(' · ')}</p>` : ''}${lead.details ? `<p class="message" style="margin-top:10px">${escape(lead.details)}</p>` : ''}</section>${lead.files.length ? `<section class="section"><h3>קבצים</h3><div class="contact">${lead.files.map(f => `<a class="btn btn--sm" href="/api/admin/legacy/${encodeURIComponent(lead.id)}/files/${encodeURIComponent(f.stored)}">${icon('file')}${escape(f.original || f.stored)}</a>`).join('')}</div></section>` : ''}${customerSection(customerOf(lead))}`,
      foot: '<span class="spacer"></span><button class="btn" type="button" data-close>סגירה</button>'});
  }
  const reopen = () => {
    if (!openId || !drawer.open) return;
    const order = data.orders.find(o => o.id === openId), contact = data.contacts.find(c => c.id === openId);
    const top = $('#drawer-body').scrollTop, focusKey = document.activeElement?.closest('#drawer') ? document.activeElement.dataset.nextStatus ? 'next' : '' : '';
    if (order) openOrder(order); else if (contact) openContact(contact);
    $('#drawer-body').scrollTop = top;
    if (focusKey) ($('#drawer [data-next-status]') || $('#drawer [data-close]'))?.focus();
  };

  /* job ticket: one printed page per order for the workshop; a QR on it opens the order here */
  // a print line on the ticket: how it was designed, the texts of a template with its front and back, the customer's files, or the brief
  function ticketPrintHtml(item) {
    const p = item.print || {}, files = item.files || [];
    if (p.method === 'template') {
      const fields = printFields(item);
      return `<b>${PRINT_METHOD.template} · ${escape(templateName(item))} ${p.color ? `<i class="swatch" style="background:${escape(p.color)}"></i>` : ''}</b>${fields.length ? `<dl class="ticket__fields">${fields.map(f => `<div><dt>${escape(f.label)}</dt><dd>${f.ltr ? `<bdi dir="ltr">${escape(f.value)}</bdi>` : escape(f.value)}</dd></div>`).join('')}</dl>` : ''}
        ${files.length ? `<div class="ticket__sides">${files.map((f, k) => `<figure><img src="${fileUrl(f)}" alt=""><figcaption>${sideLabel(item, k)}</figcaption></figure>`).join('')}</div>` : ''}`;
    }
    if (p.method === 'custom') return `<b>${PRINT_METHOD.custom}${p.style ? ` · ${escape(p.style)}` : ''}</b>${p.brief ? `<p class="ticket__text">${escape(p.brief)}</p>` : ''}<span>עבודה גרפית לפי ${p.hourly || 100} ₪ לשעה</span>${files.length ? `<span>${files.length === 1 ? 'קובץ אחד שהלקוח צירף במערכת' : `${files.length} קבצים שהלקוח צירף במערכת`}</span>` : ''}`;
    return `<b>${PRINT_METHOD.upload}</b>${files.map(f => `${isImageFile(f) ? `<img class="ticket__design" src="${fileUrl(f)}" alt="">` : ''}<span>${escape(f.name)}</span>`).join('')}`;
  }
  function ticketHtml(order) {
    const options = item => (isPrint(item) ? printOptions(item).map(bidi) : [escape(item.options?.color || ''), bidi(item.options?.sizeLabel || '')]).filter(Boolean).join(' · ');
    const image = item => products[item.productId]?.image || (isPrint(item) ? item.image : '');
    const qr = `/api/admin/qr?text=${encodeURIComponent(`${location.origin}/admin#${order.id}`)}`;
    return `<section class="ticket__page"><header class="ticket__head"><img src="/assets/brand/logo.svg" alt="" width="150"><div><h1>כרטיס עבודה <span class="ticket__no">${noHtml(order)}</span></h1><p class="ticket__id">${escape(order.id)}</p><p>התקבלה ${date(order.createdAt)}${order.customer.neededBy ? ` · <b>נדרש עד ${date(order.customer.neededBy + 'T12:00:00', {dateStyle: 'full'})}</b>` : ''}</p></div><div class="ticket__scan"><img src="${qr}" alt="" width="98" height="98"><span>סריקה פותחת את ההזמנה</span></div></header>
      <div class="ticket__grid"><div><h2>לקוח</h2><p><b>${escape(order.customer.name)}</b></p><p><bdi>${escape(order.customer.phone)}</bdi>${order.customer.email ? ` · <span dir="ltr">${escape(order.customer.email)}</span>` : ''}</p>${order.customer.address ? `<p>${escape(order.customer.address)}</p>` : ''}${order.customer.notes ? `<p class="ticket__note">${escape(order.customer.notes)}</p>` : ''}</div>
        <div><h2>מסירה ותשלום</h2><p><b>${DELIVERY[order.delivery] || ''}</b></p><p>סה״כ לתשלום: <b>${money(dueOf(order))}</b>${order.coupon ? ` (קופון ${escape(order.coupon)})` : ''}</p><p>סטטוס: ${STATUS[order.status]}</p></div></div>
      <table class="ticket__items"><thead><tr><th>מוצר</th><th>אפשרויות</th><th>כמות</th><th>להדפסה</th><th>✓</th></tr></thead><tbody>${order.items.map(item => isPrint(item) ? `<tr><td>${image(item) ? `<img src="/${escape(image(item))}" alt="">` : ''}<b>${escape(item.name)}</b><span>מק״ט ${escape(item.sku || '')}</span></td><td>${options(item)}</td><td class="num"><b>${item.quantity}</b>${printSetup(item)?.unit ? `<span>${escape(printSetup(item).unit)}</span>` : ''}</td><td>${ticketPrintHtml(item)}</td><td><span class="ticket__box"></span></td></tr>` : `<tr><td>${image(item) ? `<img src="/${escape(image(item))}" alt="">` : ''}<b>${escape(item.name)}</b><span>מק״ט ${escape(item.sku || '')}</span></td><td>${options(item)}</td><td class="num"><b>${item.quantity}</b></td><td>${item.design?.preview ?`<img class="ticket__design" src="${fileUrl(item.design.preview)}" alt=""><span>קובץ עיצוב <bdi dir="ltr">${Math.round(item.design.print.w * 10) / 10}×${Math.round(item.design.print.h * 10) / 10}</bdi> ס״מ</span>` : ''}${item.text ? `<p class="ticket__text">${escape(item.text)}</p>` : ''}${item.files?.length ? `<span>${item.files.length} תמונות מקוריות במערכת</span>` : ''}</td><td><span class="ticket__box"></span></td></tr>`).join('')}</tbody></table>
      ${order.notes?.length ? `<div class="ticket__notes"><h2>הערות</h2><ul>${order.notes.map(n => `<li>${escape(n.text)}</li>`).join('')}</ul></div>` : ''}
      <footer class="ticket__steps">${['הודפס', 'נבדק', 'נארז', 'נמסר ללקוח'].map(s => `<span><i></i>${s}</span>`).join('')}</footer></section>`;
  }
  function printTickets(orders) {
    const sheetEl = $('#print-sheet');
    sheetEl.innerHTML = orders.map(ticketHtml).join('');
    const images = [...sheetEl.querySelectorAll('img')];
    Promise.all(images.map(img => img.complete ? null : new Promise(done => { img.onload = img.onerror = done; }))).then(() => window.print());
  }

  /* ---------- status changes, one place for all of them: "בוטלה" asks first, and any change can be undone for five seconds ---------- */
  const replaceEntry = (kind, entry) => { const list = kind === 'orders' ? data.orders : data.contacts; const i = list.findIndex(x => x.id === entry.id); if (i >= 0) list[i] = entry; };
  // replace a request with what the server saved and redraw what shows it
  const store = (kind, entry) => { replaceEntry(kind, entry); render(); reopen(); };
  function advance(order, next) {
    if (next === 'ready' && order.customer?.phone) { const msg = orderMessages(order).find(([k]) => k === 'ready'); if (msg) window.open(waHref(order.customer.phone, msg[2]), '_blank', 'noopener'); }
    setOrderStatus([order], next);
  }
  // "אחר" opens a line to type the reason
  document.addEventListener('change', event => { if (event.target.name === 'cancel-reason') { const other = $('#cancel-other'); if (other) { other.hidden = event.target.value !== 'אחר'; if (!other.hidden) other.focus(); } } });
  const CANCEL_REASONS = ['מחיר', 'התאריך לא מתאים', 'הלקוח התחרט', 'כפילות או טעות', 'אחר'];
  function setOrderStatus(orders, next, {asked = false, reason = ''} = {}) {
    const list = orders.filter(o => o && o.status !== next);
    if (!list.length) { render(); reopen(); return; }
    if (next === 'cancelled' && !asked) {
      let confirmed = false;
      openModal({title: list.length === 1 ? `לבטל את הזמנה ${orderNo(list[0])}?` : `לבטל ${list.length} הזמנות?`,
        body: `<p>${list.length === 1 ? `ההזמנה של ${escape(list[0].customer.name || 'הלקוח')} תסומן כבוטלה` : 'ההזמנות יסומנו כבוטלו'} ותצא מהרשימות הפתוחות. הלקוח לא מקבל על זה הודעה, ואפשר להחזיר את הסטטוס אחר כך.</p>
          <fieldset class="reason-picks"><legend>למה?</legend>${CANCEL_REASONS.map(r => `<label class="reason-pick"><input type="radio" name="cancel-reason" value="${escape(r)}"><span>${escape(r)}</span></label>`).join('')}
            <label class="sr-only" for="cancel-other">סיבה אחרת</label><input class="input reason-other" id="cancel-other" maxlength="120" dir="auto" hidden></fieldset>`,
        foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--danger" type="submit">סימון כבוטלה</button>',
        onSubmit: () => { const picked = document.querySelector('[name="cancel-reason"]:checked')?.value || '', other = $('#cancel-other')?.value.trim() || ''; confirmed = true; closeModal(); setOrderStatus(list, next, {asked: true, reason: picked === 'אחר' ? other || 'אחר' : picked}); },
        onClose: () => { if (!confirmed) { render(); reopen(); } }});
      return;
    }
    if (next === 'in_review' && data.autoSend && !asked && list.some(o => o.status === 'request_saved')) {
      let stopped = false;
      const go = setTimeout(() => { if (!stopped) setOrderStatus(list, next, {asked: true}); }, 10000);
      render(); reopen();
      toast(list.length === 1 ? `הזמנה ${orderNo(list[0])} נשלחת לספק בעוד 10 שניות` : `${list.length} הזמנות נשלחות לספק בעוד 10 שניות`, false,
        {ms: 10000, action: {label: 'ביטול', run: () => { stopped = true; clearTimeout(go); render(); reopen(); toast('לא נשלח. הסטטוס לא השתנה'); }}});
      return;
    }
    const before = list.map(o => [o.id, o.status]);
    // a keyboard user who changed a status list keeps the focus on it after the redraw
    const focused = document.activeElement?.closest?.('.status-select')?.dataset.order, inDrawer = !!document.activeElement?.closest?.('#drawer');
    document.querySelectorAll('.status-select').forEach(el => { if (list.some(o => o.id === el.dataset.order)) el.disabled = true; });
    Promise.allSettled(list.map(o => api('/api/admin/orders/status', {id: o.id, status: next, ...(reason ? {reason} : {})}))).then(results => {
      const done = [], failed = [], sent = [];
      results.forEach((r, i) => { if (r.status === 'fulfilled') { replaceEntry('orders', r.value.entry); done.push(list[i]); if (r.value.job) sent.push(r.value.job); } else failed.push(r.reason); });
      render(); reopen();
      if (focused) (inDrawer ? drawer : root).querySelector(`.status-select[data-order="${CSS.escape(focused)}"]`)?.focus();
      if (!done.length) { toast(failed[0]?.message || 'הפעולה נכשלה. נסו שוב', true); return; }
      const text = (done.length === 1 ? `הזמנה ${orderNo(done[0])}: ${STATUS[next]}` : `${done.length} הזמנות: ${STATUS[next]}`)
        + (sent.length ? ` · נשלחה במייל ל${sent[0].supplierName} (עבודה ${sent[0].number})` : '') + (failed.length ? ` · ${failed.length} לא עודכנו` : '');
      // a job already went out by email in automatic mode: putting the status back would not take it back
      const back = before.filter(([id]) => done.some(o => o.id === id));
      toast(text, false, sent.length ? {ms: 7000} : {action: {label: 'ביטול', undo: true, run: () => undoStatus(back)}});
    });
  }
  /* phones: a new order's row swiped to the left is approved, like an email swiped away; the toast's "ביטול" takes it back */
  (() => {
    let row = null, x0 = 0, y0 = 0, dx = 0, moving = false;
    const newOrder = tr => { const o = tr && data?.orders.find(x => x.id === tr.dataset.id); return o && o.status === 'request_saved' && !o.test ? o : null; };
    root.addEventListener('touchstart', event => {
      const tr = event.target.closest('#ib-table tr[data-open="order"]');
      row = phone() && event.touches.length === 1 && !event.target.closest('select, button, input, a, label') && newOrder(tr) ? tr : null;
      if (row) { x0 = event.touches[0].clientX; y0 = event.touches[0].clientY; dx = 0; moving = false; }
    }, {passive: true});
    root.addEventListener('touchmove', event => {
      if (!row) return;
      const mx = event.touches[0].clientX - x0, my = event.touches[0].clientY - y0;
      if (!moving) { if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { row = null; return; } if (Math.abs(mx) < 12) return; moving = true; row.classList.add('is-swiping'); }
      dx = Math.max(Math.min(0, mx), -150);
      row.style.transform = `translateX(${dx}px)`; row.classList.toggle('is-swipe-ready', dx < -90);
    }, {passive: true});
    const end = () => {
      if (!row) return;
      const tr = row, go = dx < -90; row = null; tr.style.transform = ''; tr.classList.remove('is-swiping', 'is-swipe-ready');
      const order = go && newOrder(tr); if (order) setOrderStatus([order], 'in_review');
    };
    root.addEventListener('touchend', end); root.addEventListener('touchcancel', end);
  })();
  async function undoStatus(pairs) {
    const results = await Promise.allSettled(pairs.map(([id, previous]) => api('/api/admin/orders/status', {id, status: previous})));
    results.forEach(r => { if (r.status === 'fulfilled') replaceEntry('orders', r.value.entry); });
    render(); reopen();
    const ok = results.filter(r => r.status === 'fulfilled').length;
    toast(ok === pairs.length ? (ok === 1 ? 'הסטטוס הוחזר' : `הסטטוס של ${ok} הזמנות הוחזר`) : 'לא כל הסטטוסים הוחזרו. בדקו את הרשימה', ok !== pairs.length);
  }

  root.addEventListener('click', async event => {
    const t = event.target;
    const kpiButton = t.closest('[data-kpi]');
    if (kpiButton) { const [nextTab, nextStatus] = kpiButton.dataset.kpi.split(':'); [tab, status] = nextTab === tab && nextStatus === status && nextStatus ? [tab, ''] : [nextTab, nextStatus]; render(); return; }
    const tabButton = t.closest('[data-tab]');
    if (tabButton) { if (tab !== tabButton.dataset.tab) { tab = tabButton.dataset.tab; status = ''; render(); } return; }
    if (t.closest('[data-clear-filters]')) { query = ''; status = ''; $('#ib-search').value = ''; render(); return; }
    if (t.closest('[data-copy-quote]')) { const link = `${location.origin}/quote`; toast(await copyText(link) ? 'הקישור לטופס הועתק. אפשר להדביק ללקוח בוואטסאפ' : link); return; }
    if (t.closest('[data-shortcuts]')) { shortcutsModal(); return; }
    if (t.closest('#ib-alerts')) { askAlerts(); return; }
    if (t.closest('#ib-keys')) { shortcutsModal(); return; }
    if (t.closest('#ib-select-mode')) { if (root.classList.toggle('is-selecting')) toast('מסמנים הזמנות בנגיעה, ואז בוחרים פעולה למטה'); else selected.clear(); render(); return; }
    if (t.closest('#ib-bulk-clear')) { clearSelection(); return; }
    if (t.closest('#ib-bulk-print')) { printTickets(selectedOrders()); return; }
    if (t.closest('.check-hit, [data-select], [data-select-all]')) return;
    const rowNextButton = t.closest('[data-row-next]');
    if (rowNextButton) { const order = data.orders.find(o => o.id === rowNextButton.dataset.rowNext); const n = order && nextStep(order); if (n) advance(order, n[0]); return; }
    const repeat = t.closest('[data-customer]');
    if (repeat) { openCustomer(repeat.dataset.customer); return; }
    const row = t.closest('[data-open]');
    if (!row || t.closest('select, a')) return;
    const id = row.dataset.id;
    // phones in selection mode: a tap marks the order instead of opening it
    if (row.dataset.open === 'order' && root.classList.contains('is-selecting') && phone()) { if (selected.has(id)) selected.delete(id); else selected.add(id); render(); return; }
    if (row.dataset.open === 'order') openOrder(data.orders.find(o => o.id === id));
    if (row.dataset.open === 'contact') openContact(data.contacts.find(c => c.id === id));
    if (row.dataset.open === 'legacy') openLegacy(data.legacy.find(l => l.id === id));
  });
  root.addEventListener('change', event => {
    const one = event.target.closest('[data-select]'), all = event.target.closest('[data-select-all]');
    if (one) { if (one.checked) selected.add(one.dataset.select); else selected.delete(one.dataset.select); one.closest('tr').classList.toggle('is-selected', one.checked); const head = $('#ib-table [data-select-all]'), list = currentList(); if (head) { head.checked = list.every(o => selected.has(o.id)); head.indeterminate = !head.checked && list.some(o => selected.has(o.id)); } renderBulk(); return; }
    if (all) { for (const o of currentList()) { if (all.checked) selected.add(o.id); else selected.delete(o.id); } render(); return; }
    if (event.target.id === 'ib-bulk-status' && event.target.value) { const next = event.target.value; event.target.value = ''; setOrderStatus(selectedOrders(), next); }
  });
  document.addEventListener('change', event => {
    const select = event.target.closest('.status-select');
    if (!select) return;
    setOrderStatus([data.orders.find(o => o.id === select.dataset.order)], select.value);
  });
  $('#drawer').addEventListener('change', async event => {
    const pick = event.target.closest('[data-paid-select]'); if (!pick?.value || !openId) return;
    const order = data.orders.find(o => o.id === openId); pick.disabled = true;
    try { const r = await api('/api/admin/orders/paid', {id: order.id, paid: true, method: pick.value}); store('orders', r.entry); toast(`הזמנה ${orderNo(order)} סומנה כשולמה ב${PAID[pick.value]}`); }
    catch (error) { toast(error.message, true); pick.value = ''; pick.disabled = false; }
  });
  $('#drawer').addEventListener('click', async event => {
    const print = event.target.closest('[data-print]');
    if (print) { printTickets([data.orders.find(o => o.id === print.dataset.print)]); return; }
    if (!openId) return;
    const tool = event.target.closest('[data-print-cards], [data-print-envelopes], [data-print-csv]');
    if (tool) { const order = data.orders.find(o => o.id === openId); if (order) await printTool(order, tool); return; }
    const nextButton = event.target.closest('[data-next-status]');
    if (nextButton) { advance(data.orders.find(o => o.id === openId), nextButton.dataset.nextStatus); return; }
    const paidButton = event.target.closest('[data-paid]');
    if (paidButton) { const order = data.orders.find(o => o.id === openId); try { const r = await api('/api/admin/orders/paid', {id: order.id, paid: paidButton.dataset.paid !== 'no', method: paidButton.dataset.paid}); store('orders', r.entry); toast(r.entry.paid ? `הזמנה ${orderNo(order)} סומנה כשולמה` : 'הסימון בוטל'); } catch (error) { toast(error.message, true); } return; }
    const copyId = event.target.closest('[data-copy-id]');
    if (copyId) { toast(await copyText(copyId.dataset.copyId) ? `המזהה ${copyId.dataset.copyId} הועתק` : copyId.dataset.copyId); return; }
    const testButton = event.target.closest('[data-test-order]');
    if (testButton) { const order = data.orders.find(o => o.id === openId); try { const r = await api('/api/admin/orders/test', {id: order.id, test: testButton.dataset.testOrder === 'yes'}); $('#ib-status').dataset.tab = ''; store('orders', r.entry); toast(r.entry.test ? `הזמנה ${orderNo(order)} סומנה כבדיקה ויצאה מהרשימות והדוחות` : `הזמנה ${orderNo(order)} חזרה לרשימות`); } catch (error) { toast(error.message, true); } return; }
    const customerButton = event.target.closest('[data-customer]');
    if (customerButton) { openCustomer(customerButton.dataset.customer); return; }
    // a quote request becomes an order: the customer and the request filled in, the price still to set
    const quoteOrder = event.target.closest('[data-quote-order]');
    if (quoteOrder) { const c = data.contacts.find(x => x.id === quoteOrder.dataset.quoteOrder); if (c) { closeDrawer(); window.DRA.newOrder?.({fromQuote: c.id, customer: c.customer || {}, item: String(c.message || '').split('\n')[0].slice(0, 80), notes: String(c.message || '').slice(0, 1000)}); } return; }
    if (data.orders.some(o => o.id === openId) && await jobAction(event.target)) return;
    const kind = data.orders.some(o => o.id === openId) ? 'orders' : 'contacts';
    const add = event.target.closest('[data-note-add]'), remove = event.target.closest('[data-note-delete]'), contactStatus = event.target.closest('[data-contact-status]');
    try {
      if (add) {
        const text = $('#note-text').value.trim();
        if (!text) { $('#note-text').focus(); return; }
        add.disabled = true;
        store(kind, (await api(`/api/admin/${kind}/note`, {id: openId, text})).entry);
        toast('ההערה נשמרה');
      } else if (remove) {
        store(kind, (await api(`/api/admin/${kind}/note-delete`, {id: openId, noteId: remove.dataset.noteDelete})).entry);
        toast('ההערה נמחקה');
      } else if (contactStatus && contactStatus.getAttribute('aria-pressed') !== 'true') {
        store('contacts', (await api('/api/admin/contacts/status', {id: openId, status: contactStatus.dataset.contactStatus})).entry);
        toast(`הבקשה סומנה: ${CONTACT_STATUS[contactStatus.dataset.contactStatus]}`);
      }
    } catch (error) { toast(error.message, true); if (add) add.disabled = false; }
  });
  $('#drawer').addEventListener('keydown', event => { if (event.target.id === 'note-text' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) $('[data-note-add]')?.click(); });

  /* ---------- keyboard (computer): / search, J/K between orders, Enter opens, 1–5 status, ? the list ---------- */
  function shortcutsModal() {
    const keys = [[['N'], 'הזמנה חדשה'], [['Ctrl', 'K'], 'חיפוש בכל הניהול'], [['/'], 'חיפוש ברשימה'], [['J', 'K'], 'ההזמנה הבאה / הקודמת (גם כשחלון ההזמנה פתוח)'], [['Enter'], 'פתיחת ההזמנה'], [['1', '5'], 'סטטוס להזמנה הפתוחה: 1 חדשה, 2 בטיפול, 3 מוכנה, 4 הושלמה, 5 בוטלה'], [['Ctrl', 'Z'], 'ביטול שינוי הסטטוס האחרון (בחמש השניות שאחריו)'], [['Esc'], 'סגירת החלון'], [['?'], 'הרשימה הזו']];
    openModal({title: 'קיצורי מקלדת', body: `<table class="shortcuts"><tbody>${keys.map(([k, text]) => `<tr><td><bdi dir="ltr">${k.map(x => `<kbd>${escape(x)}</kbd>`).join(k[0] === '1' ? '–' : ' ')}</bdi></td><td>${text}</td></tr>`).join('')}</tbody></table>`,
      foot: '<button class="btn btn--primary" type="button" data-close>הבנתי</button>', onSubmit: () => {}});
  }
  const orderButtons = () => [...document.querySelectorAll('#ib-table [data-focus^="order:"]')];
  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || modal.open || sheet.open || !data) return;
    if (event.target.closest?.('.more__menu')) return;
    const code = event.code;
    if ((event.key === '/' || code === 'Slash') && !event.shiftKey) { event.preventDefault(); closeDrawer(); setTimeout(() => { $('#ib-search').focus(); $('#ib-search').select(); }); return; }
    if (event.key === '?' || (code === 'Slash' && event.shiftKey)) { event.preventDefault(); shortcutsModal(); return; }
    if (tab !== 'orders') return;
    const drawerOrder = drawer.open && openId ? data.orders.find(o => o.id === openId) : null;
    if (code === 'KeyJ' || code === 'KeyK') {
      event.preventDefault();
      const step = code === 'KeyJ' ? 1 : -1, list = currentList();
      if (drawerOrder) { const next = list[list.findIndex(o => o.id === openId) + step]; if (next) openOrder(next); return; }
      const buttons = orderButtons(), i = buttons.indexOf(document.activeElement);
      const target = buttons[i < 0 ? (step > 0 ? 0 : buttons.length - 1) : Math.min(buttons.length - 1, Math.max(0, i + step))];
      target?.focus();
      target?.closest('tr')?.scrollIntoView({block: 'nearest'});
      return;
    }
    const n = /^(?:Digit|Numpad)([1-5])$/.exec(code)?.[1];
    if (!n) return;
    const order = drawerOrder || data.orders.find(o => o.id === document.activeElement?.closest?.('tr[data-open="order"]')?.dataset.id);
    if (!order) return;
    event.preventDefault();
    setOrderStatus([order], STATUS_KEYS[n - 1]);
  });

  $('#ib-export').addEventListener('click', () => {
    const list = currentList(), stamp = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
    if (!list.length) { toast('אין שורות לייצוא', true); return; }
    if (tab === 'orders') downloadCsv(`orders-${stamp}.csv`, [['מספר', 'מזהה בקשה', 'תאריך', 'סטטוס', 'שם', 'טלפון', 'אימייל', 'כתובת', 'נדרש עד', 'קבלה', 'פריטים', 'כמות', 'סכום פריטים', 'משלוח', 'הנחה', 'סה״כ', 'הערות'],
      ...list.map(o => [o.number || '', o.id, date(o.createdAt), STATUS[o.status], o.customer.name, o.customer.phone, o.customer.email, o.customer.address, o.customer.neededBy || '', DELIVERY[o.delivery], o.items.map(i => isPrint(i) ? `${i.name} (${printOptions(i).join(', ')}) · ${packText(i)}` : `${i.name}${i.options?.sizeLabel ? ` (${i.options.sizeLabel})` : ''} ×${i.quantity}`).join('; '), o.items.reduce((s, i) => s + i.quantity, 0), o.subtotal, o.shipping, o.discount, o.total, (o.notes || []).map(n => n.text).join(' | ')])]);
    else if (tab === 'contacts') downloadCsv(`quote-requests-${stamp}.csv`, [['מספר', 'תאריך', 'סטטוס', 'שם', 'טלפון', 'אימייל', 'הבקשה'], ...list.map(c => [c.id, date(c.createdAt), CONTACT_STATUS[c.status || 'open'], c.customer.name, c.customer.phone, c.customer.email, c.message])]);
    else downloadCsv(`subscribers-${stamp}.csv`, [['אימייל', 'תאריך הרשמה'], ...list.map(s => [s.email, date(s.createdAt)])]);
    toast(`${list.length} שורות יוצאו לקובץ`);
  });
  let searchTimer;
  // "#124" and "124" both find order 124
  $('#ib-search').addEventListener('input', event => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { query = event.target.value.trim().toLowerCase().replace(/^#/, ''); render(); }, 150); });
  $('#ib-status').addEventListener('change', event => { status = event.target.value; render(); });
  $('#ib-sort').addEventListener('change', event => { sort = event.target.value; render(); });
  // A new request shows up on its own (checked every minute), is marked until the next refresh, and rings.
  async function load(silent = false) {
    try {
      const next = await api('/api/admin/requests');
      customerMeta = (await api('/api/admin/customers').catch(() => ({customers: customerMeta}))).customers || {};
      if (!people.length) people = (await api('/api/admin/people').catch(() => ({people: []}))).people;
      const before = data ? new Set(data.orders.map(o => o.id)) : null;
      data = next;
      if (before) {
        const fresh = data.orders.filter(o => !before.has(o.id));
        known = fresh.length ? before : known;
        if (silent && fresh.length) {
          const show = o => { if (tab !== 'orders') { tab = 'orders'; status = ''; render(); } openOrder(o); };
          notifyNew(fresh, show);
          toast(fresh.length === 1 ? `הזמנה חדשה מ${fresh[0].customer.name}` : `${fresh.length} הזמנות חדשות`, false, {action: {label: 'פתיחה', run: () => show(fresh[0])}, ms: 10000});
        }
      }
      if (!silent || !document.querySelector('.status-select:focus')) { render(); reopen(); }
      if (!silent) openLinked();
    } catch (error) { if (!silent) $('#ib-table').innerHTML = emptyState('לא ניתן לטעון בקשות', escape(error.message), '<button class="btn" type="button" id="ib-retry">ניסיון נוסף</button>'); }
  }
  root.addEventListener('click', event => { if (event.target.closest('#ib-retry')) load(); });
  // a link from an email, the ticket QR or the admin search (/admin#DR-…) opens that request once; #c:0501234567 the customer
  function openLinked() {
    const linked = decodeURIComponent(location.hash.slice(1));
    if (!linked || !data) return;
    if (linked.startsWith('c:')) openCustomer(linked.slice(2));
    else { const order = data.orders.find(o => o.id === linked || `#${o.number}` === linked), contact = data.contacts.find(c => c.id === linked); if (contact) { tab = 'contacts'; render(); } if (order) openOrder(order); else if (contact) openContact(contact); }
    history.replaceState(null, '', location.pathname);
  }
  window.addEventListener('hashchange', openLinked);
  // an order made in "הזמנה חדשה" opens as soon as the list has it
  document.addEventListener('dr-order-created', async event => { await load(); const order = data.orders.find(o => o.id === event.detail.id); if (order) { if (tab !== 'orders') { tab = 'orders'; render(); } openOrder(order); } });

  api('/api/catalog').then(result => { products = Object.fromEntries(result.products.map(p => [p.id, p])); business = result.business || {}; if (data) { render(); reopen(); } }).catch(() => {});
  load();
  setInterval(() => { if (!document.hidden) load(true); }, 60000);
})();
