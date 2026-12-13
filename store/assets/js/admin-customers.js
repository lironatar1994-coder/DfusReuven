/* /admin/customers: every customer (one per phone number, test orders left out) with how many orders, what they
   spent, the first and the last order; who came back, who is new, who has not ordered for half a year. A row opens the
   customer card in the orders screen (/admin#c:<phone>). */
(() => {
  if (!location.pathname.startsWith('/admin/customers')) return;
  const {$, escape, money, date, icon, api, downloadCsv, emptyState} = window.DRA;
  const root = $('#view-customers');
  const DAY = 864e5, HALF_YEAR = 182;
  const phoneKey = p => String(p || '').replace(/\D/g, '').replace(/^972/, '0');
  const designDue = o => (o.designs || []).filter(d => ['working', 'proof', 'changes', 'approved'].includes(d.status)).reduce((sum, d) => sum + (d.hours || 0) * (d.hourly || 100), 0);
  const waNumber = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('0') ? '972' + d.slice(1) : d; };
  const daysAgo = iso => Math.floor((Date.now() - Date.parse(iso)) / DAY);
  const VIEWS = [['all', 'הכול'], ['back', 'חוזרים'], ['new', 'חדשים'], ['year', 'הזמינו לפני שנה'], ['away', 'לא חזרו חצי שנה']];
  let list = [], view = 'all', query = '', sort = 'last', meta = {}, tag = '';

  root.innerHTML = `<header class="page-head"><div><h1>לקוחות</h1></div><div class="actions"><button class="btn" type="button" id="cu-export">${icon('download')}ייצוא לאקסל</button></div></header>
    <div class="kpis" id="cu-kpis"></div>
    <div class="card"><div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="cu-search" placeholder="שם, טלפון או אימייל" dir="auto" enterkeyhint="search"></label>
      <span class="segmented" role="group" aria-label="סינון" id="cu-views"></span>
      <select class="select" id="cu-tag" aria-label="תגית" hidden></select>
      <select class="select" id="cu-sort" aria-label="מיון"><option value="last">הזמנה אחרונה</option><option value="spent">הכי הרבה קנו</option><option value="orders">הכי הרבה הזמנות</option></select>
      <span class="toolbar__count" id="cu-count"></span></div>
      <div id="cu-table"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div></div>`;

  // one entry per phone: the newest name and details, cancelled orders not counted in what they spent
  function build(orders) {
    const by = new Map();
    for (const o of orders) {
      const key = phoneKey(o.customer?.phone);
      if (key.length < 9 || o.test) continue;
      const c = by.get(key) || {key, name: '', phone: '', email: '', city: '', orders: 0, cancelled: 0, spent: 0, first: o.createdAt, last: o.createdAt};
      if (o.createdAt >= c.last || !c.name) { c.name = o.customer.name || c.name; c.phone = o.customer.phone; c.email = o.customer.email || c.email; c.city = o.customer.city || c.city; }
      if (o.status === 'cancelled') c.cancelled++; else { c.orders++; c.spent += (o.total || 0) + designDue(o); }
      if (o.createdAt < c.first) c.first = o.createdAt;
      if (o.createdAt > c.last) c.last = o.createdAt;
      by.set(key, c);
    }
    return [...by.values()].filter(c => c.orders);
  }
  const MATCH = {all: () => true, back: c => c.orders > 1, new: c => daysAgo(c.first) <= 30, year: c => daysAgo(c.last) >= 335 && daysAgo(c.last) <= 395, away: c => daysAgo(c.last) > HALF_YEAR};
  const tagsOf = c => meta[c.key]?.tags || [];
  const shown = () => {
    const t = query.toLowerCase(), d = t.replace(/\D/g, '');
    return list.filter(c => MATCH[view](c) && (!tag || tagsOf(c).includes(tag)) && (!t || c.name.toLowerCase().includes(t) || c.email.toLowerCase().includes(t) || (d.length >= 3 && c.key.includes(d))))
      .sort((a, b) => sort === 'spent' ? b.spent - a.spent : sort === 'orders' ? b.orders - a.orders || b.spent - a.spent : b.last.localeCompare(a.last));
  };
  function render() {
    const back = list.filter(MATCH.back).length, spent = list.reduce((s, c) => s + c.spent, 0);
    const kpi = (label, value, hint, dot) => `<div class="kpi"><span class="kpi__label"><i class="dot dot--${dot}"></i>${label}</span><span class="kpi__value">${value}</span>${hint ? `<span class="kpi__hint">${hint}</span>` : ''}</div>`;
    $('#cu-kpis').innerHTML = [kpi('לקוחות', list.length, `${list.filter(MATCH.new).length} חדשים החודש`, 'request_saved'), kpi('חוזרים', back, list.length ? `${Math.round(back / list.length * 100)}% מהלקוחות` : '', 'in'),
      kpi('ממוצע ללקוח', money(list.length ? Math.round(spent / list.length) : 0), '', 'custom'), kpi('לא חזרו חצי שנה', list.filter(MATCH.away).length, '', 'below')].join('');
    const allTags = [...new Set(Object.values(meta).flatMap(m => m.tags || []))].sort((a, b) => a.localeCompare(b, 'he'));
    $('#cu-tag').hidden = !allTags.length;
    $('#cu-tag').innerHTML = `<option value="">כל התגיות</option>${allTags.map(x => `<option${x === tag ? ' selected' : ''}>${escape(x)}</option>`).join('')}`;
    $('#cu-views').innerHTML = VIEWS.map(([k, label]) => `<button type="button" data-view-filter="${k}" aria-pressed="${k === view}">${label}</button>`).join('');
    const rows = shown();
    $('#cu-count').textContent = rows.length === list.length ? `${list.length} בסך הכול` : `${rows.length} מתוך ${list.length}`;
    $('#cu-table').innerHTML = !list.length ? emptyState('עדיין אין לקוחות', '') : !rows.length ? emptyState('לא נמצאו לקוחות', '', '<button class="btn" type="button" data-clear>ניקוי הסינון</button>')
      : `<table class="table customers"><thead><tr><th>לקוח</th><th>הזמנות</th><th>קנו ב־</th><th>הזמנה ראשונה</th><th>הזמנה אחרונה</th><th class="c-reach"><span class="sr-only">יצירת קשר</span></th></tr></thead><tbody>${rows.slice(0, 300).map(c => `<tr class="is-click" data-key="${escape(c.key)}">
        <td class="c-who"><a class="cu-name" href="/admin#c:${escape(c.key)}">${escape(c.name || c.phone)}</a>${tagsOf(c).length ? `<span class="ctags">${tagsOf(c).map(x => `<span class="ctag">${escape(x)}</span>`).join('')}</span>` : ''}<span class="sub"><bdi dir="ltr">${escape(c.phone)}</bdi>${c.city ? ` · ${escape(c.city)}` : ''}</span></td>
        <td class="num c-orders" data-label="הזמנות">${c.orders}${c.orders > 1 ? ' <span class="cu-back">חוזר</span>' : ''}</td><td class="num c-spent" data-label="קנו ב־"><b>${money(Math.round(c.spent))}</b></td>
        <td class="c-first" data-label="ראשונה">${date(c.first, {day: 'numeric', month: 'numeric', year: '2-digit'})}</td><td class="c-last" data-label="אחרונה">${date(c.last, {day: 'numeric', month: 'numeric', year: '2-digit'})}${daysAgo(c.last) > HALF_YEAR ? ' <span class="cu-away">לא חזר</span>' : ''}</td>
        <td class="c-reach"><a class="reach-btn" href="tel:+${escape(waNumber(c.phone))}" aria-label="התקשרות ל${escape(c.name)}">${icon('phone')}</a><a class="reach-btn reach-btn--wa" href="https://wa.me/${escape(waNumber(c.phone))}" target="_blank" rel="noopener" aria-label="וואטסאפ ל${escape(c.name)}">${icon('chat')}</a></td></tr>`).join('')}</tbody></table>${rows.length > 300 ? `<p class="hint muted">מוצגים 300 מתוך ${rows.length}. הייצוא לאקסל כולל את כולם.</p>` : ''}`;
  }
  root.addEventListener('click', event => {
    const v = event.target.closest('[data-view-filter]');
    if (v) { view = v.dataset.viewFilter; render(); return; }
    if (event.target.closest('[data-clear]')) { view = 'all'; query = ''; $('#cu-search').value = ''; render(); return; }
    if (event.target.closest('#cu-export')) { downloadCsv(`customers-${new Date().toISOString().slice(0, 10)}.csv`, [['שם', 'טלפון', 'אימייל', 'עיר', 'הזמנות', 'קנו ב־', 'הזמנה ראשונה', 'הזמנה אחרונה'], ...shown().map(c => [c.name, c.phone, c.email, c.city, c.orders, Math.round(c.spent * 100) / 100, c.first.slice(0, 10), c.last.slice(0, 10)])]); return; }
    const row = event.target.closest('tr[data-key]');
    if (row && !event.target.closest('a')) location.href = `/admin#c:${row.dataset.key}`;
  });
  let timer;
  $('#cu-search').addEventListener('input', event => { clearTimeout(timer); timer = setTimeout(() => { query = event.target.value.trim(); render(); }, 150); });
  $('#cu-sort').addEventListener('change', event => { sort = event.target.value; render(); });
  $('#cu-tag').addEventListener('change', event => { tag = event.target.value; render(); });
  Promise.all([api('/api/admin/requests'), api('/api/admin/customers').catch(() => ({customers: {}}))]).then(([r, m]) => { meta = m.customers || {}; list = build(r.orders); render(); }).catch(error => { $('#cu-table').innerHTML = emptyState('לא ניתן לטעון', escape(error.message)); });
})();
