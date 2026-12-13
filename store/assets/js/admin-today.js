/* /admin/today: everything that waits on the shop, from every screen, in one list, each with its one action:
   new orders to approve, orders due today or late, designs that need hours or changes, suppliers that answered or
   did not, orders ready but not collected, ready orders not paid, and quote requests not answered. */
(() => {
  if (!location.pathname.startsWith('/admin/today')) return;
  const {$, escape, money, date, when, icon, api, toast, emptyState} = window.DRA;
  const root = $('#view-today');
  root.innerHTML = `<header class="page-head"><div><h1>היום</h1><p class="page-sub" id="td-sub"></p></div><div class="actions"><button class="btn btn--primary" type="button" data-new-order>${icon('plus')}הזמנה חדשה</button><a class="btn" href="/admin">${icon('inbox')}לכל ההזמנות</a></div></header><div id="td-body"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div>`;

  const todayIL = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const no = o => o.number ? `#${o.number}` : o.id;
  const days = iso => Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  const waNumber = phone => { const d = String(phone || '').replace(/\D/g, ''); return d.startsWith('0') ? '972' + d.slice(1) : d; };
  const waHref = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
  const DESIGN = {new: 'צריך הערכת שעות', changes: 'הלקוח ביקש תיקון'};
  const PAID = {cash: 'מזומן', bit: 'ביט', card: 'אשראי', transfer: 'העברה'};
  let business = {};

  const orderLink = o => `/admin#${encodeURIComponent(o.id)}`;
  const item = ({key, title, sub, tag = '', tagKind = '', actions, href = ''}) => `<li class="today-item" data-key="${escape(key)}"><${href ? `a href="${escape(href)}"` : 'div'} class="today-item__main"><b>${title}</b><span class="sub">${sub}</span></${href ? 'a' : 'div'}>${tag ? `<span class="today-tag today-tag--${tagKind}">${tag}</span>` : ''}<div class="today-item__actions">${actions}</div></li>`;
  // six to a section; the rest are one tap away in the orders list
  const MORE = {new: 'request_saved', due: 'today', unpaid: 'unpaid'};
  const phoneKey = p => String(p || '').replace(/\D/g, '').replace(/^972/, '0');
  let meta = {};
  // customers whose last order was 11 to 13 months ago and who were not offered again in the last ten months
  function yearAgo(orders) {
    const last = new Map();
    for (const o of orders) { if (o.status === 'cancelled') continue; const k = phoneKey(o.customer?.phone); if (k.length >= 9 && (!last.has(k) || o.createdAt > last.get(k).createdAt)) last.set(k, o); }
    return [...last.entries()].filter(([k, o]) => days(o.createdAt) >= 335 && days(o.createdAt) <= 395 && !(meta[k]?.offeredAt && days(meta[k].offeredAt) < 300)).map(([key, o]) => ({key, o}));
  }
  const SECTION_ICON = {mine: 'user', new: 'inbox', due: 'clock', designs: 'pen', jobs: 'truck', pickup: 'box', unpaid: 'wallet', year: 'history', contacts: 'chat'};
  const section = (id, title, list, dot) => list.length ? `<section class="card today-section" id="td-${id}"><h2><span class="today-ic today-ic--${dot}">${icon(SECTION_ICON[id] || 'inbox')}</span>${title}<b class="today-count">${list.length}</b></h2><ul class="today-list">${list.slice(0, 6).join('')}</ul>${list.length > 6 ? `<a class="today-more" href="${MORE[id] ? `/admin?status=${MORE[id]}` : id === 'designs' ? '/admin/designs' : id === 'jobs' ? '/admin/suppliers' : '/admin'}">לכל ה־${list.length}</a>` : ''}</section>` : '';
  const what = o => `${escape(o.customer.name || 'ללא שם')} · ${escape(o.items[0]?.name || '')}${o.items.length > 1 ? ` ועוד ${o.items.length - 1}` : ''} · ${money(o.total || 0)}`;

  function render(data, designs, jobs) {
    const t = todayIL(), open = ['request_saved', 'in_review', 'ready'];
    const fresh = data.orders.filter(o => o.status === 'request_saved');
    const due = data.orders.filter(o => open.includes(o.status) && o.status !== 'request_saved' && o.customer.neededBy && o.customer.neededBy <= t);
    const designWait = designs.filter(d => DESIGN[d.status]);
    const jobWait = jobs.filter(j => j.flags.offer || j.flags.question || j.flags.overdue || j.flags.late || ['declined'].includes(j.status));
    const pickups = data.orders.filter(o => o.status === 'ready' && o.delivery === 'pickup' && days(o.updatedAt || o.createdAt) >= 3);
    const unpaid = data.orders.filter(o => !o.paid && ['ready', 'completed'].includes(o.status) && days(o.createdAt) <= 60);
    const contacts = data.contacts.filter(c => (c.status || 'open') === 'open');
    const yearList = yearAgo(data.orders);
    const mine = data.orders.filter(o => open.includes(o.status) && o.assignedTo?.username === me.username);

    const parts = {
      mine: section('mine', 'אצלי', mine.map(o => item({key: o.id, href: orderLink(o), title: `הזמנה ${escape(no(o))}`, sub: what(o), tag: o.customer.neededBy ? `עד ${date(o.customer.neededBy + 'T12:00:00', {day: 'numeric', month: 'numeric'})}` : '', tagKind: 'date', actions: `<a class="btn btn--sm btn--primary" href="${orderLink(o)}">פתיחה</a>`})), 'in_review'),
      new: section('new', 'הזמנות חדשות לאישור', fresh.map(o => item({key: o.id, href: orderLink(o), title: `הזמנה ${escape(no(o))}`, sub: what(o),
        tag: o.customer.neededBy ? `עד ${date(o.customer.neededBy + 'T12:00:00', {day: 'numeric', month: 'numeric'})}` : '', tagKind: 'date',
        actions: `<a class="btn btn--sm btn--open" href="${orderLink(o)}">פתיחה</a><button class="btn btn--sm btn--primary" type="button" data-approve="${escape(o.id)}">${icon('check')}אישור</button>`})), 'request_saved'),
      due: section('due', 'להיום ובאיחור', due.map(o => item({key: o.id, href: orderLink(o), title: `הזמנה ${escape(no(o))}`, sub: what(o),
        tag: o.customer.neededBy < t ? 'באיחור' : 'להיום', tagKind: o.customer.neededBy < t ? 'late' : 'today',
        actions: `<a class="btn btn--sm btn--primary" href="${orderLink(o)}">פתיחה</a>`})), 'due'),
      designs: section('designs', 'עיצובים שמחכים לכם', designWait.map(d => item({key: d.id, href: `/admin/designs#${encodeURIComponent(d.id)}`, title: `${escape(d.item.name)} · ${escape(d.customer.name)}`, sub: `הזמנה ${d.orderNumber ? `#${d.orderNumber}` : escape(d.orderId)}`,
        tag: DESIGN[d.status], tagKind: d.status === 'changes' ? 'late' : 'today', actions: `<a class="btn btn--sm btn--primary" href="/admin/designs#${encodeURIComponent(d.id)}">לעיצוב</a>`})), 'custom'),
      jobs: section('jobs', 'ספקים', jobWait.map(j => item({key: j.id, href: `/admin#${encodeURIComponent(j.order.id)}`, title: `${escape(j.supplierName || '')} · עבודה ${j.number}`, sub: `הזמנה ${j.order.number ? `#${j.order.number}` : escape(j.order.id)}${j.order.name ? ` · ${escape(j.order.name)}` : ''}`,
        tag: j.flags.offer ? 'הצעת מחיר מהספק' : j.flags.question ? 'הספק שאל שאלה' : j.flags.overdue ? 'לא ענה בזמן' : j.status === 'declined' ? 'הספק לא יכול' : 'באיחור', tagKind: j.flags.offer || j.flags.question ? 'today' : 'late',
        actions: `<a class="btn btn--sm btn--primary" href="/admin#${encodeURIComponent(j.order.id)}">לטיפול</a>`})), 'supplier'),
      pickup: section('pickup', 'מוכנות ולא נאספו', pickups.map(o => item({key: o.id, href: orderLink(o), title: `הזמנה ${escape(no(o))}`, sub: what(o), tag: `${days(o.updatedAt || o.createdAt)} ימים`, tagKind: 'date',
        actions: o.customer.phone ? `<a class="btn btn--sm btn--wa" href="${escape(waHref(o.customer.phone, `שלום ${o.customer.name || ''}, תזכורת: ההזמנה ${o.id} מחכה לך לאיסוף ב${business.name || 'דפוס ראובן'}, ${business.address || ''}. נשמח לראותך!`))}" target="_blank" rel="noopener">${icon('chat')}תזכורת</a>` : `<a class="btn btn--sm btn--open" href="${orderLink(o)}">פתיחה</a>`})), 'ready'),
      unpaid: section('unpaid', 'מוכנות ולא שולמו', unpaid.map(o => item({key: o.id, href: orderLink(o), title: `הזמנה ${escape(no(o))}`, sub: what(o),
        actions: `<label class="sr-only" for="pay-${escape(o.id)}">איך שולם</label><select class="select select--sm" id="pay-${escape(o.id)}" data-pay="${escape(o.id)}"><option value="">שולם…</option>${Object.entries(PAID).map(([k, v]) => `<option value="${k}">ב${v}</option>`).join('')}</select>`})), 'in_review'),
      year: section('year', 'הזמינו לפני שנה', yearList.map(({key, o}) => item({key, href: `/admin#c:${key}`, title: escape(o.customer.name || o.customer.phone), sub: `${escape(o.items[0]?.name || '')} · ${date(o.createdAt, {day: 'numeric', month: 'numeric', year: '2-digit'})}`,
        actions: `<a class="btn btn--sm btn--wa" href="${escape(waHref(o.customer.phone, `שלום ${o.customer.name || ''}, כאן ${business.name || 'דפוס ראובן'}. לפני שנה הכנו לך ${o.items[0]?.name || 'הזמנה'}. אם צריך שוב השנה, נשמח לעזור.`))}" target="_blank" rel="noopener" data-offered="${escape(key)}">${icon('chat')}הצעה</a><button class="btn btn--sm btn--open" type="button" data-offered="${escape(key)}" data-skip>לא עכשיו</button>`})), 'custom'),
      contacts: section('contacts', 'בקשות להצעת מחיר', contacts.map(c => item({key: c.id, href: `/admin#${encodeURIComponent(c.id)}`, title: escape(c.customer?.name || c.name || 'פנייה'), sub: `${when(c.createdAt)} · ${escape(String(c.message || '').slice(0, 60))}`,
        actions: `<a class="btn btn--sm btn--primary" href="/admin#${encodeURIComponent(c.id)}">לתשובה</a>`})), 'none'),
    };
    // a designer starts with designs; the counter with new orders and pickups; the owner with the full day
    const ORDER = {designer: ['mine', 'designs', 'due', 'new', 'pickup', 'jobs', 'unpaid', 'contacts', 'year'], counter: ['mine', 'new', 'due', 'pickup', 'unpaid', 'contacts', 'designs', 'jobs', 'year']}[me.role] || ['mine', 'new', 'due', 'designs', 'jobs', 'pickup', 'unpaid', 'contacts', 'year'];
    const body = ORDER.map(k => parts[k] || '').join('');
    const total = new Set([...fresh, ...due, ...pickups, ...unpaid, ...mine].map(o => o.id)).size + designWait.length + jobWait.length + contacts.length + yearList.length;
    $('#td-sub').textContent = total ? `${total === 1 ? 'דבר אחד מחכה' : `${total} דברים מחכים`} לטיפול` : '';
    $('#td-body').innerHTML = body || emptyState('הכול מטופל', 'אין הזמנות, עיצובים או ספקים שמחכים לכם כרגע.', '<a class="btn" href="/admin">לכל ההזמנות</a>');
    const count = $('#count-today'); if (count) { count.hidden = !total; count.textContent = total; }
  }

  let last = null, me = {role: 'owner', username: ''};
  window.DRA.me.then(who => { me = who; if (last) render(last.data, last.designs, last.jobs); });
  async function load() {
    try {
      const [data, designs, board, customers] = await Promise.all([api('/api/admin/requests'), api('/api/admin/designs').catch(() => ({designs: []})), api('/api/admin/jobs').catch(() => ({jobs: []})), api('/api/admin/customers').catch(() => ({customers: {}}))]);
      meta = customers.customers || {};
      // test orders (and their designs and supplier jobs) wait on nobody
      const tests = new Set(data.orders.filter(o => o.test).map(o => o.id));
      data.orders = data.orders.filter(o => !o.test);
      last = {data, designs: (designs.designs || []).filter(d => !tests.has(d.orderId)), jobs: (board.jobs || []).filter(j => !tests.has(j.order?.id))};
      render(last.data, last.designs, last.jobs);
    } catch (error) { $('#td-body').innerHTML = emptyState('לא ניתן לטעון', escape(error.message), '<button class="btn" type="button" data-retry>ניסיון נוסף</button>'); }
  }
  root.addEventListener('click', async event => {
    if (event.target.closest('[data-retry]')) return load();
    // the offer was sent (or put off): the customer leaves the list for ten months
    const offered = event.target.closest('[data-offered]');
    if (offered) { if (offered.hasAttribute('data-skip')) event.preventDefault(); try { await api('/api/admin/customers', {key: offered.dataset.offered, offered: true}); offered.closest('.today-item')?.remove(); } catch (error) { toast(error.message, true); } return; }
    const approve = event.target.closest('[data-approve]');
    if (approve) {
      approve.disabled = true;
      try { const r = await api('/api/admin/orders/status', {id: approve.dataset.approve, status: 'in_review'}); toast(r.job ? `אושרה ונשלחה ל${r.job.supplierName}` : 'ההזמנה אושרה ועברה לטיפול'); load(); }
      catch (error) { approve.disabled = false; toast(error.message, true); }
    }
  });
  root.addEventListener('change', async event => {
    const pay = event.target.closest('[data-pay]');
    if (!pay || !pay.value) return;
    try { await api('/api/admin/orders/paid', {id: pay.dataset.pay, paid: true, method: pay.value}); toast('סומן ששולם'); load(); }
    catch (error) { toast(error.message, true); pay.value = ''; }
  });
  api('/api/catalog').then(r => { business = r.business || {}; if (last) render(last.data, last.designs, last.jobs); }).catch(() => {});
  load();
  setInterval(() => { if (!document.hidden) load(); }, 60000);
})();
