/* /admin/suppliers: the suppliers, the prices agreed with them and which products they cover.
   /admin/suppliers          the list, with coverage and a "who makes it" search
   /admin/suppliers/matrix   every product against every supplier
   /admin/suppliers/jobs     every job sent to a supplier: waiting, late, to pick up, to pay
   /admin/suppliers/<id>     one supplier: price list, details, notes and history
   On a supplier page every edit collects in a draft (also kept in this browser, so a closed tab loses nothing)
   until "בדיקה ושמירה". Profit compares the site price without VAT with what the supplier charges. */
(() => {
  const pathname = location.pathname.replace(/\/+$/, '');
  if (!pathname.startsWith('/admin/suppliers')) return;
  const {$, escape, bidi, money, date, icon, api, toast, openDrawer, closeDrawer, openModal, closeModal, downloadCsv, payModal, PAY_METHOD, duration, emptyState, copyText} = window.DRA;
  const P = window.DR_PRICING, CATEGORIES = window.DR_CATEGORIES || [];
  const root = $('#view-suppliers');
  const page = pathname === '/admin/suppliers' ? 'list' : pathname === '/admin/suppliers/matrix' ? 'matrix' : pathname === '/admin/suppliers/jobs' ? 'jobs' : 'supplier';
  const supplierId = page === 'supplier' ? decodeURIComponent(pathname.split('/')[3] || '') : '';
  const clone = value => JSON.parse(JSON.stringify(value));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const local = {
    get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
    remove: k => { try { localStorage.removeItem(k); } catch { /* private window */ } },
  };

  /* ---------- shared: catalog, money and profit ---------- */
  let book = null; // GET /api/admin/suppliers: {suppliers, prices, catalog, ordered, settings, vatRate}
  let products = new Map();
  const key = (productId, sizeId = '') => `${productId}|${sizeId}`;
  const splitKey = k => { const [p, s = ''] = k.split('|'); return [p, s]; };
  const round2 = v => Math.round(v * 100) / 100;
  const ils = v => money(round2(v));
  const plain = v => String(round2(v));
  const rangeIls = (a, b) => a === b ? ils(a) : `${bidi(`${plain(a)}–${plain(b)}`)} ₪`;
  const isAmount = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 20000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
  const num = value => value === '' || value === null || value === undefined ? NaN : Number(String(value).replace(',', '.'));
  const vatFactor = () => 1 + (book?.vatRate ?? 18) / 100;
  const sitePrice = (product, sizeId, qty = 1) => P.unitPrice(product, {size: sizeId || undefined}, Math.max(qty, product.minQty || 1));
  const priceAt = (row, qty) => { const tier = (row.tiers || []).filter(t => qty >= t.min).sort((a, b) => b.min - a.min)[0]; return tier ? tier.price : row.price; };
  const costOf = (supplier, price) => supplier?.vat === 'included' ? price / vatFactor() : price;
  function profit(product, sizeId, row, supplier, qty = 1) {
    if (!row || !isAmount(row.price)) return null;
    const site = sitePrice(product, sizeId, qty);
    if (site === null || site === undefined) return null;
    const net = site / vatFactor(), cost = priceAt(row, qty), value = net - costOf(supplier, cost);
    return {site, net, cost, value, pct: Math.round(value / net * 100)};
  }
  const level = p => !p ? '' : p.value < 0 ? 'loss' : p.pct < 25 ? 'low' : 'ok';
  const profitHtml = (p, pct = true) => !p ? '<span class="muted">—</span>' : p.value < 0 ? `<span class="profit profit--loss">הפסד ${ils(-p.value)}</span>` : `<span class="profit profit--${level(p)}">${ils(p.value)}${pct ? ` <small>${p.pct}%</small>` : ''}</span>`;
  // order quantities where the price changes: the customer's discount steps and the supplier's quantity prices
  const steps = (product, row) => [...new Set([product.minQty || 1, ...(product.tiers || []).map(t => t.min), ...(row?.tiers || []).map(t => t.min)])].filter(q => q >= (product.minQty || 1) && q <= 999).sort((a, b) => a - b);
  function lossFrom(product, sizeId, row, supplier) {
    if (!row || !isAmount(row.price)) return null;
    for (const q of steps(product, row)) { const p = profit(product, sizeId, row, supplier, q); if (p && p.value < 0) return q; }
    return null;
  }
  // the most the supplier can charge (in his own VAT terms) while the shop keeps its target margin
  function targetPrice(product, sizeId, supplier) {
    const site = sitePrice(product, sizeId, 1);
    let max = site / vatFactor() * (1 - book.settings.targetMargin / 100);
    if (supplier?.vat === 'included') max *= vatFactor();
    return Math.floor(max * 2) / 2;
  }
  const monthMs = 30.44 * 864e5;
  const isStale = row => !!row?.updatedAt && Date.now() - Date.parse(row.updatedAt) > book.settings.staleMonths * monthMs;
  const monthsAgo = iso => Math.max(1, Math.round((Date.now() - Date.parse(iso)) / monthMs));
  const sizeOf = (product, sizeId) => product.sizes.find(s => s.id === sizeId)?.label || '';
  const PLURAL = {'צבע': 'צבעים', 'בד': 'בדים', 'דגם': 'דגמים', 'צורה': 'צורות', 'כיתוב': 'כיתובים', 'מסגרת': 'מסגרות', 'אות': 'אותיות', 'ספרה': 'ספרות', 'סרט': 'סרטים'};
  const optionsPlural = product => PLURAL[product.optionLabel] || product.optionLabel || 'אפשרויות';
  const tiersText = row => (row?.tiers || []).filter(t => isAmount(t.price) && Number.isInteger(t.min)).map(t => `מ־${t.min}: ${ils(t.price)}`).join(' · ');
  const dayMonth = iso => date(iso.length === 10 ? iso + 'T12:00:00' : iso, {day: 'numeric', month: 'numeric'});
  const productImage = product => `<img src="/${escape(product.image)}" alt="" loading="lazy" width="42" height="42">`;
  const categoryIndex = id => { const i = CATEGORIES.findIndex(c => c.id === id); return i < 0 ? 999 : i; };
  const catalogIndex = new Map();
  const byCatalog = (a, b) => categoryIndex(a.category) - categoryIndex(b.category) || catalogIndex.get(a.id) - catalogIndex.get(b.id);
  const groupByCategory = list => {
    const groups = [];
    for (const item of list) { const name = CATEGORIES.find(c => c.id === item.category)?.name || 'אחר'; if (groups.at(-1)?.[0] !== name) groups.push([name, []]); groups.at(-1)[1].push(item); }
    return groups;
  };
  function useBook(next) {
    book = next;
    products = new Map(book.catalog.map(p => [p.id, {...p, sizes: p.sizes || []}]));
    book.catalog.forEach((p, i) => catalogIndex.set(p.id, i));
  }
  const supplierById = id => book.suppliers.find(s => s.id === id);
  const STATUS = {active: 'פעיל', paused: 'מושהה', archived: 'בארכיון'};
  const statusBadge = s => s.status === 'active' ? '<span class="badge badge--in">פעיל</span>' : s.status === 'paused' ? `<span class="badge badge--below">מושהה${s.pausedUntil ? ` עד ${dayMonth(s.pausedUntil)}` : ''}</span>` : '<span class="badge">בארכיון</span>';
  const courierText = s => s.courier === 'own' ? `שליח משלו${s.courierCost !== null && s.courierCost !== undefined ? `, ${ils(s.courierCost)}` : ''}` : 'אנחנו אוספים';
  const VAT_TEXT = {before: 'מחירים לפני מע״מ', included: 'מחירים כולל מע״מ', exempt: 'עוסק פטור'};
  const digits = phone => String(phone || '').replace(/\D/g, '');
  const waHref = phone => { const d = digits(phone); return `https://wa.me/${d.startsWith('0') ? '972' + d.slice(1) : d}`; };
  const reachButtons = c => !c ? '' : `${c.phone ? `<a class="icon-btn icon-btn--line" href="tel:${escape(digits(c.phone))}" aria-label="התקשרות ל${escape(c.name)}">${icon('phone')}</a>` : ''}${c.whatsapp || c.phone ? `<a class="icon-btn icon-btn--line" href="${escape(waHref(c.whatsapp || c.phone))}" target="_blank" rel="noopener" aria-label="וואטסאפ ל${escape(c.name)}">${icon('chat')}</a>` : ''}${c.email ? `<a class="icon-btn icon-btn--line" href="mailto:${escape(c.email)}" aria-label="מייל ל${escape(c.name)}">${icon('mail')}</a>` : ''}`;
  const MISSING = {email: 'אימייל לעבודות', hours: 'שעות עבודה', prices: 'מחירון'};
  const empty = emptyState;
  const loadBook = () => api('/api/admin/suppliers').then(useBook);
  // list, matrix and jobs are separate pages, so this is a navigation (the current page marked), not a tab list
  const here = (page, current) => page === current ? ' aria-current="page"' : '';
  const tabsHtml = (current, openJobs = null) => `<nav class="tabs" aria-label="ספקים"><a class="tab" href="/admin/suppliers"${here('list', current)}>ספקים<b>${book.suppliers.filter(s => s.status !== 'archived').length}</b></a><a class="tab" href="/admin/suppliers/matrix"${here('matrix', current)}>מוצר מול ספק</a><a class="tab" href="/admin/suppliers/jobs"${here('jobs', current)}>עבודות${openJobs ? `<b>${openJobs}</b>` : ''}</a></nav>`;
  // how a supplier does with its jobs (last 90 days)
  const minutesText = m => m === null || m === undefined ? '' : m < 60 ? `${m} דק׳` : m < 1440 ? `${Math.round(m / 6) / 10} שע׳` : `${Math.round(m / 144) / 10} ימים`;
  const statsHtml = st => !st || !st.jobs ? '<span class="muted">עוד אין עבודות</span>' : `${st.acceptRate === null ? '<span class="muted">עוד לא ענה</span>' : `<b class="num">${st.acceptRate}%</b> אישרו`}<span class="sub">${st.jobs === 1 ? 'עבודה אחת' : `${st.jobs} עבודות`}${st.responseMinutes !== null ? ` · עונה תוך ${minutesText(st.responseMinutes)}` : ''}${st.timedOut ? ` · ${st.timedOut} בלי תשובה` : ''}</span>`;

  /* ---------- coverage: how many active suppliers make each product ---------- */
  function coverage() {
    const active = new Set(book.suppliers.filter(s => s.status === 'active').map(s => s.id)), map = new Map();
    for (const r of book.prices) if (r.active && active.has(r.supplierId)) { if (!map.has(r.productId)) map.set(r.productId, new Set()); map.get(r.productId).add(r.supplierId); }
    return map;
  }
  const coverKey = n => n >= 2 ? 'ok' : n === 1 ? 'one' : 'none';
  const COVER = {ok: ['עם גיבוי', 'in'], one: ['ספק אחד', 'below'], none: ['בלי ספק', 'above']};
  let coverMode = local.get('dr-cover-mode') || 'orders';
  function coverHtml(pressed = '') {
    const cov = coverage(), counts = {ok: 0, one: 0, none: 0}, orders = {ok: 0, one: 0, none: 0};
    for (const p of products.values()) { if (p.hidden) continue; const k = coverKey(cov.get(p.id)?.size || 0); counts[k]++; orders[k] += book.ordered[p.id]?.orders || 0; }
    const total = counts.ok + counts.one + counts.none, ordered = orders.ok + orders.one + orders.none, byOrders = coverMode === 'orders' && ordered > 0;
    const part = k => byOrders ? orders[k] / ordered : total ? counts[k] / total : 0;
    const pct = k => Math.round(part(k) * 100);
    const pressedKeys = pressed === 'gap' ? ['one', 'none'] : [pressed];
    return `<section class="card cover">
      <div class="cover__main">${byOrders ? `<b>${pct('ok')}%</b><span>מהפריטים שהוזמנו ב־${book.settings.coverageDays} הימים האחרונים מכוסים בספק גיבוי</span>` : `<b>${counts.ok}</b><span>מתוך ${total} המוצרים באתר יש להם ספק גיבוי</span>`}</div>
      <span class="segmented" role="group" aria-label="איך סופרים"><button type="button" data-cover-mode="orders" aria-pressed="${byOrders}" ${ordered ? '' : 'disabled title="עדיין אין הזמנות בתקופה הזו"'}>לפי הזמנות</button><button type="button" data-cover-mode="products" aria-pressed="${!byOrders}">לפי מוצרים</button></span>
      <div class="cover__bar" aria-hidden="true">${['ok', 'one', 'none'].map(k => part(k) ? `<i class="is-${k}" style="width:${(part(k) * 100).toFixed(1)}%"></i>` : '').join('')}</div>
      <div class="cover__legend">${['ok', 'one', 'none'].map(k => `<button type="button" data-cover="${k}" aria-pressed="${pressedKeys.includes(k)}"><i class="dot dot--${COVER[k][1]}"></i>${COVER[k][0]} ${byOrders ? `<b class="num">${pct(k)}%</b> מהפריטים שהוזמנו` : `<b class="num">${counts[k]}</b> מוצרים`}</button>`).join('')}</div>
    </section>`;
  }
  // a supplier's prices for one product, as a range, with the profit range (unit price, one item)
  function cellOf(supplier, product) {
    const rows = book.prices.filter(r => r.supplierId === supplier.id && r.productId === product.id && r.active);
    if (!rows.length) return null;
    const prices = rows.map(r => r.price), profits = rows.map(r => profit(product, r.sizeId, r, supplier)).filter(Boolean);
    return {rows, min: Math.min(...prices), max: Math.max(...prices), worst: profits.length ? Math.min(...profits.map(p => p.value)) : null,
      pctMin: profits.length ? Math.min(...profits.map(p => p.pct)) : null, pctMax: profits.length ? Math.max(...profits.map(p => p.pct)) : null};
  }
  // the percent sign stays inside the left-to-right run, or Hebrew text would show it on the wrong side
  const pctText = c => c.pctMin === null ? '' : c.worst < 0 ? (c.pctMax > 0 ? `הפסד עד ${c.pctMax}%` : 'הפסד') : c.pctMin === c.pctMax ? `${c.pctMin}%` : `<bdi dir="ltr">${c.pctMin}–${c.pctMax}%</bdi>`;

  /* ---------- new supplier, import shortcut, settings ---------- */
  function newSupplierModal() {
    let courier = 'own';
    openModal({
      title: 'ספק חדש',
      body: `<p>רק מה שצריך כדי להתחיל. את שאר הפרטים משלימים אחר כך בדף הספק.</p>
        <div class="form-grid">
          <label class="field">שם העסק<input class="input" id="ns-name" maxlength="100" required autocomplete="off"></label>
          <label class="field">עיר<input class="input" id="ns-city" maxlength="60" required></label>
          <label class="field">איש קשר לעבודות<input class="input" id="ns-contact" maxlength="60"></label>
          <label class="field">טלפון<input class="input" id="ns-phone" type="tel" inputmode="tel" dir="ltr" maxlength="24" required></label>
          <label class="field" style="grid-column:1/-1">אימייל לעבודות<input class="input" id="ns-email" type="email" dir="ltr" maxlength="254"></label>
          <div class="field" style="grid-column:1/-1">איך העבודה מגיעה ללקוח<div class="segmented segmented--wide" role="group"><button type="button" data-ns-courier="own" aria-pressed="true">יש לו שליח משלו</button><button type="button" data-ns-courier="ours" aria-pressed="false">אנחנו שולחים שליח לאסוף</button></div></div>
        </div>`,
      foot: '<button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="ns-save">יצירה והמשך למחירון</button>',
      onSubmit: async () => {
        const button = $('#ns-save');
        button.disabled = true; button.textContent = 'יוצר…';
        try {
          const {id} = await api('/api/admin/suppliers', {name: $('#ns-name').value, city: $('#ns-city').value, contactName: $('#ns-contact').value, phone: $('#ns-phone').value, email: $('#ns-email').value.trim(), courier});
          location.href = `/admin/suppliers/${encodeURIComponent(id)}`;
        } catch (error) { toast(error.message, true); button.disabled = false; button.textContent = 'יצירה והמשך למחירון'; }
      },
    });
    $('#modal-body').onclick = event => {
      const b = event.target.closest('[data-ns-courier]');
      if (!b) return;
      courier = b.dataset.nsCourier;
      document.querySelectorAll('[data-ns-courier]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    };
    setTimeout(() => $('#ns-name')?.focus(), 30);
  }
  function importShortcut() {
    const list = book.suppliers.filter(s => s.status !== 'archived');
    if (!list.length) { newSupplierModal(); return; }
    openModal({title: 'ייבוא מחירון', body: `<p>לאיזה ספק שייך המחירון?</p><label class="field">ספק<select class="select" id="is-supplier">${list.map(s => `<option value="${escape(s.id)}">${escape(s.name)}</option>`).join('')}</select></label>`,
      foot: '<button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit">להמשך</button>',
      onSubmit: () => { location.href = `/admin/suppliers/${encodeURIComponent($('#is-supplier').value)}#import`; }});
  }
  function settingsModal(after) {
    const s = book.settings;
    openModal({title: 'הגדרות ספקים', body: `<div class="field" style="margin-bottom:12px">איך נבחר ספק להזמנה<div class="segmented segmented--wide" id="st-mode" role="group"><button type="button" data-mode="profit" aria-pressed="${s.pickMode !== 'speed'}">הכי רווחי בזמן</button><button type="button" data-mode="speed" aria-pressed="${s.pickMode === 'speed'}">הכי מהיר</button></div></div>
      <div class="form-grid">
        <label class="field">זמן לתשובה של ספק, בשעות עבודה<span class="inline-fields"><input class="input input--qty" id="st-response" type="number" min="15" max="1440" step="15" dir="ltr" value="${s.responseMinutes}"> דקות</span><span class="hint muted" id="st-response-hint">${duration(s.responseMinutes)}</span></label>
        <div class="field"><span>תזכורת לספק</span><label class="switch"><input type="checkbox" id="st-reminders" ${s.reminders ? 'checked' : ''}><span class="switch__track"></span><span class="switch__label">במייל, בחצי הזמן</span></label></div>
        <div class="field" style="grid-column:1/-1"><span>מצב אוטומטי</span><label class="switch"><input type="checkbox" id="st-auto" ${s.autoMode ? 'checked' : ''}><span class="switch__track"></span><span class="switch__label">שליחה ומעבר לגיבוי בלי אישור</span></label></div>
        <label class="field">השליח שלנו עולה<span class="money"><input class="input" id="st-courier" type="number" min="0" step="1" dir="ltr" value="${s.ourCourierCost}"><span class="money__sym">₪</span></span></label>
        <label class="field">והוא לוקח<span class="inline-fields"><input class="input input--qty" id="st-courier-days" type="number" min="0" max="10" step="1" dir="ltr" value="${s.ourCourierDays}"> ימי עבודה</span></label>
        <label class="field">יעד רווח<span class="money money--pct"><input class="input" id="st-target" type="number" min="1" max="90" step="1" dir="ltr" value="${s.targetMargin}"><span class="money__sym">%</span></span></label>
        <label class="field">מחיר נחשב ישן אחרי<span class="inline-fields"><input class="input input--qty" id="st-stale" type="number" min="1" max="36" step="1" dir="ltr" value="${s.staleMonths}"> חודשים</span></label>
        <label class="field">כיסוי לפי הזמנות של<span class="inline-fields"><input class="input input--qty" id="st-days" type="number" min="7" max="730" step="1" dir="ltr" value="${s.coverageDays}"> הימים האחרונים</span></label>
      </div>`,
      foot: '<button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="st-save">שמירה</button>',
      onSubmit: async () => {
        try {
          await api('/api/admin/suppliers/settings', {targetMargin: num($('#st-target').value), staleMonths: num($('#st-stale').value), coverageDays: num($('#st-days').value), pickMode: $('#st-mode [aria-pressed="true"]').dataset.mode, ourCourierCost: num($('#st-courier').value), ourCourierDays: num($('#st-courier-days').value), responseMinutes: num($('#st-response').value), reminders: $('#st-reminders').checked, autoMode: $('#st-auto').checked});
          closeModal(); await loadBook(); after(); toast('ההגדרות נשמרו');
        } catch (error) { toast(error.message, true); }
      }});
    $('#modal-body').onclick = event => { const b = event.target.closest('#st-mode [data-mode]'); if (b) b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
    $('#modal-body').oninput = event => { if (event.target.id === 'st-response') { const m = num(event.target.value); $('#st-response-hint').textContent = m > 0 ? duration(m) : ''; } };
  }

  /* ---------- the list ---------- */
  function listPage() {
    document.title = 'ספקים | דפוס ראובן';
    let query = '', status = 'current';
    root.innerHTML = `
      <header class="page-head"><div><h1>ספקים</h1></div>
        <div class="actions"><button class="btn" type="button" id="sp-settings">${icon('sliders')}הגדרות</button><button class="btn" type="button" id="sp-import">${icon('upload')}ייבוא מחירון</button><button class="btn btn--primary" type="button" id="sp-new">${icon('plus')}ספק חדש</button></div></header>
      <div id="sp-top"></div>
      <div class="card"><div id="sp-tabs"></div>
        <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="sp-search" placeholder="חיפוש ספק, או מוצר כדי לראות מי מייצר אותו" dir="auto"></label>
          <select class="select" id="sp-status" aria-label="מצב"><option value="current">פעילים ומושהים</option><option value="active">פעילים</option><option value="paused">מושהים</option><option value="archived">בארכיון</option><option value="">כולם</option></select>
          <span class="toolbar__count" id="sp-count"></span></div>
        <div id="sp-who"></div><div id="sp-table"><p class="empty">טוען ספקים…</p></div></div>`;
    const startHtml = () => {
      const priced = new Set(book.prices.filter(r => r.active).map(r => r.supplierId));
      const activePriced = book.suppliers.filter(s => s.status === 'active' && priced.has(s.id));
      const done = [book.suppliers.length > 0, priced.size > 0, activePriced.length >= 2];
      if (done.every(Boolean)) return '';
      const first = book.suppliers[0];
      const step = (i, title, text, action) => `<li class="${done[i] ? 'is-done' : ''}"><b class="step">${done[i] ? icon('check') : i + 1}</b><span><b>${title}</b>${text ? `<span class="sub">${text}</span>` : ''}</span>${done[i] ? '' : action}</li>`;
      const next = done.indexOf(false);
      return `<section class="card start"><div class="start__head"><h2>שלושה צעדים להמלצה על ספק</h2><span class="muted">${done.filter(Boolean).length} מתוך 3</span></div>
        <div class="start__bar" aria-hidden="true"><i style="width:${Math.round(done.filter(Boolean).length / 3 * 100)}%"></i></div>
        <ol>${step(0, 'ספק ראשון', done[0] ? `${escape(first.name)} נוסף` : '', `<button class="btn ${next === 0 ? 'btn--primary ' : ''}btn--sm" type="button" data-start="new">ספק חדש</button>`)}
          ${step(1, 'מחירון ראשון', '', first ? `<a class="btn ${next === 1 ? 'btn--primary ' : ''}btn--sm" href="/admin/suppliers/${encodeURIComponent(first.id)}">למחירון של ${escape(first.name)}</a>` : '')}
          ${step(2, 'ספק גיבוי', '', `<button class="btn ${next === 2 ? 'btn--primary ' : ''}btn--sm" type="button" data-start="new">ספק חדש</button>`)}</ol></section>`;
    };
    function whoHtml(q) {
      if (q.length < 2) return '';
      const cov = coverage();
      const found = [...products.values()].filter(p => !p.hidden && (p.name.toLowerCase().includes(q) || String(p.sku).toLowerCase().startsWith(q)))
        .sort((a, b) => (cov.get(b.id)?.size || 0) - (cov.get(a.id)?.size || 0) || (book.ordered[b.id]?.orders || 0) - (book.ordered[a.id]?.orders || 0)).slice(0, 3);
      return found.map(p => {
        const cells = book.suppliers.filter(s => s.status !== 'archived').map(s => [s, cellOf(s, p)]).filter(([, c]) => c).sort((a, b) => (a[0].status === 'active' ? 0 : 1) - (b[0].status === 'active' ? 0 : 1) || (b[1].worst ?? -1e9) - (a[1].worst ?? -1e9));
        const best = cells.find(([s]) => s.status === 'active');
        return `<div class="who"><div class="who__head"><img src="/${escape(p.image)}" alt=""><span style="flex:1"><b>${escape(p.name)}</b><span class="sub">${ils(sitePrice(p, p.sizes[0]?.id))} באתר · ${cells.length ? `${cells.length === 1 ? 'ספק אחד' : `${cells.length} ספקים`}` : 'אין עדיין ספק'}</span></span><a class="link" href="/admin/suppliers/matrix?q=${encodeURIComponent(p.sku || p.name)}">במטריצה</a></div>
          ${cells.length ? `<ul class="who__list">${cells.map(([s, c]) => `<li class="${s.status !== 'active' ? 'is-paused' : best && best[0] === s && cells.length > 1 ? 'is-best' : ''}"><a href="/admin/suppliers/${encodeURIComponent(s.id)}">${escape(s.name)}${s.status !== 'active' ? ' · מושהה' : ''}</a><span class="profit profit--${c.worst === null ? 'ok' : c.worst < 0 ? 'loss' : c.pctMin < 25 ? 'low' : 'ok'}">${rangeIls(c.min, c.max)} <small>${pctText(c)}${best && best[0] === s && cells.length > 1 ? ' · הכי רווחי' : ''}</small></span></li>`).join('')}</ul>` : ''}</div>`;
      }).join('');
    }
    function render() {
      $('#sp-top').innerHTML = startHtml() + (book.suppliers.length ? coverHtml() : '');
      $('#sp-tabs').innerHTML = tabsHtml('list');
      const q = query.toLowerCase(), qDigits = digits(query);
      const who = whoHtml(q);
      $('#sp-who').innerHTML = who;
      const making = new Set(q.length >= 2 ? book.prices.filter(r => { const p = products.get(r.productId); return p && (p.name.toLowerCase().includes(q) || String(p.sku).toLowerCase().startsWith(q)); }).map(r => r.supplierId) : []);
      const list = book.suppliers.filter(s => (status === 'current' ? s.status !== 'archived' : !status || s.status === status)
        && (!q || [s.name, s.city, s.contact?.name, s.contact?.email].some(v => String(v || '').toLowerCase().includes(q)) || (qDigits.length >= 3 && digits(s.contact?.phone).includes(qDigits)) || making.has(s.id)));
      const total = book.suppliers.length;
      $('#sp-count').textContent = list.length === total ? `${total} ספקים` : `${list.length} מתוך ${total}`;
      $('#sp-table').innerHTML = !total ? empty('עוד אין ספקים', 'מתחילים מהספק הראשי: מוסיפים אותו ואת המחירון שסוכם איתו.', `<button class="btn btn--primary" type="button" data-start="new">${icon('plus')}ספק חדש</button>`)
        : !list.length ? (who ? '' : empty('לא נמצאו ספקים', 'נסו חיפוש אחר או הסירו את הסינון.', '<button class="btn" type="button" data-clear-filters>ניקוי הסינון</button>'))
        : `<table class="table suppliers-table"><thead><tr><th>ספק</th><th>איש קשר לעבודות</th><th>משלוח</th><th>מחירון</th><th>ימי ייצור</th><th>אמינות</th><th>מצב</th></tr></thead><tbody>${list.map(s => `
          <tr class="is-click${s.status !== 'active' ? ' is-paused' : ''}" data-href="/admin/suppliers/${encodeURIComponent(s.id)}">
            <td class="c-supplier"><span class="sup"><span class="sup__mark" aria-hidden="true">${escape([...s.name.replace(/^ספק\s+/, '')][0] || '?')}</span><span><a class="row-link" href="/admin/suppliers/${encodeURIComponent(s.id)}"><b>${escape(s.name)}</b></a><span class="sub">${escape(s.city)}</span></span></span></td>
            <td class="c-reach">${s.contact ? `<span class="reach"><b>${escape(s.contact.name)}</b>${reachButtons(s.contact)}</span>` : '<span class="muted">אין איש קשר</span>'}</td>
            <td class="c-ship">${s.courier === 'own' ? `<span class="badge badge--custom">${icon('truck')}שליח משלו</span>` : '<span class="badge">אנחנו אוספים</span>'}</td>
            <td class="c-list">${s.priceCount ? `<b class="num">${s.priceCount}</b> מחירים${s.pricesUpdatedAt ? `<span class="sub">עודכן ${dayMonth(s.pricesUpdatedAt)}</span>` : ''}` : '<span class="muted">עוד אין מחירון</span>'}</td>
            <td class="c-days num">${s.productionDays === 1 ? 'יום אחד' : `${s.productionDays} ימים`}</td>
            <td class="c-stats">${statsHtml(book.stats?.[s.id])}</td>
            <td class="c-status">${statusBadge(s)}${s.missing.includes('email') ? '<span class="sub">חסר אימייל לעבודות</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
    }
    root.addEventListener('click', event => {
      const t = event.target;
      if (t.closest('#sp-new') || t.closest('[data-start="new"]')) { newSupplierModal(); return; }
      if (t.closest('#sp-import')) { importShortcut(); return; }
      if (t.closest('#sp-settings')) { settingsModal(render); return; }
      const mode = t.closest('[data-cover-mode]');
      if (mode) { coverMode = mode.dataset.coverMode; local.set('dr-cover-mode', coverMode); render(); return; }
      const cover = t.closest('[data-cover]');
      if (cover) { location.href = `/admin/suppliers/matrix?cover=${cover.dataset.cover}`; return; }
      if (t.closest('[data-clear-filters]')) { query = ''; status = 'current'; $('#sp-search').value = ''; $('#sp-status').value = 'current'; render(); return; }
      const row = t.closest('tr[data-href]');
      if (row && !t.closest('a, button')) location.href = row.dataset.href;
    });
    let timer;
    $('#sp-search').addEventListener('input', event => { clearTimeout(timer); timer = setTimeout(() => { query = event.target.value.trim(); render(); }, 150); });
    $('#sp-status').addEventListener('change', event => { status = event.target.value; render(); });
    loadBook().then(render).catch(error => { $('#sp-table').innerHTML = empty('לא ניתן לטעון ספקים', escape(error.message)); });
  }

  /* ---------- the jobs board: every job at a supplier, what needs attention first ---------- */
  const JOB = {sent: 'נשלח לספק', offered: 'הציע מחיר אחר', accepted: 'אושר, בייצור', declined: 'הספק לא יכול', shipped: 'נמסר לשליח', ready: 'מוכן לאיסוף', done: 'הושלם', cancelled: 'בוטל'};
  const {when} = window.DRA;
  function jobsPage() {
    document.title = 'עבודות אצל ספקים | דפוס ראובן';
    let board = null, query = '', filter = '';
    root.innerHTML = `
      <header class="page-head"><div><h1>ספקים</h1></div>
        <div class="actions"><button class="btn" type="button" id="jb-export">${icon('download')}ייצוא לאקסל</button></div></header>
      <div class="kpis" id="jb-kpis"></div>
      <div class="card"><div id="jb-tabs"></div>
        <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="jb-search" placeholder="חיפוש לפי ספק, מספר עבודה, הזמנה או לקוח" dir="auto"></label>
          <select class="select" id="jb-filter" aria-label="סינון"><option value="">פתוחות ודורשות טיפול</option><option value="attention">דורשות תשומת לב</option><option value="sent">מחכות לתשובה</option><option value="accepted">בייצור</option><option value="out">נמסרו או מוכנות לאיסוף</option><option value="unpaid">עוד לא שולם לספק</option><option value="done">הושלמו</option><option value="closed">בוטלו או נדחו</option><option value="all">כל העבודות</option></select>
          <span class="toolbar__count" id="jb-count"></span></div>
        <div id="jb-table"><p class="empty">טוען עבודות…</p></div></div>`;
    const attention = j => j.flags.overdue || j.flags.late || j.flags.offer || j.flags.missesDate || (j.status === 'declined' && !board.jobs.some(x => x.orderId === j.orderId && x.number > j.number));
    const isOpen = j => ['sent', 'offered', 'accepted', 'shipped', 'ready'].includes(j.status);
    const match = j => !query || [j.number, j.supplierName, j.orderId, j.order.number, j.order.name, ...j.items.map(i => i.name)].some(v => String(v ?? '').toLowerCase().includes(query.replace(/^#/, '')));
    const pass = j => filter === 'all' ? true : filter === 'attention' ? attention(j) : filter === 'sent' ? ['sent', 'offered'].includes(j.status) : filter === 'accepted' ? j.status === 'accepted' : filter === 'out' ? ['shipped', 'ready'].includes(j.status)
      : filter === 'unpaid' ? j.flags.unpaid : filter === 'done' ? j.status === 'done' : filter === 'closed' ? ['cancelled', 'declined'].includes(j.status) : isOpen(j) || attention(j) || j.flags.unpaid;
    const owed = j => j.supplierTotal + (j.carrier === 'supplier' ? j.shippingCost || 0 : 0);
    function stateHtml(j) {
      const sub = j.status === 'sent' ? (j.flags.overdue ? `<span class="late-tag">לא ענה בזמן</span>` : `עד ${when(j.respondBy)}${j.remindedAt ? ' · תזכורת נשלחה' : ''}`)
        : j.status === 'offered' ? `<span class="late-tag">מציע ${money(j.offer?.price)} במקום ${money(j.offer?.was)}</span>`
        : j.flags.late ? `<span class="late-tag">באיחור, היה צפוי ${dayMonth(j.neededBy || j.expectedBy)}</span>` : j.flags.missesDate ? `<span class="late-tag">יגיע ${dayMonth(j.expectedBy)}, אחרי התאריך של הלקוח</span>`
        : j.status === 'declined' ? escape(j.declineReason) : j.status === 'ready' ? (j.pickup ? `לאסוף ${dayMonth(j.pickup.day)}, <bdi dir="ltr">${escape(j.pickup.from)}–${escape(j.pickup.to)}</bdi>` : 'להזמין שליח')
        : j.status === 'accepted' && j.readyBy ? `מוכן ${dayMonth(j.readyBy)}` : j.respondedAt ? `ענה ${when(j.respondedAt)}` : '';
      return `<span class="job-status job-status--${j.status}">${JOB[j.status]}</span>${sub ? `<span class="sub">${sub}</span>` : ''}`;
    }
    function payHtml(j) {
      if (!['accepted', 'shipped', 'ready', 'done'].includes(j.status)) return '<span class="muted">—</span>';
      return (j.paid ? `<span class="pill pill--done">${icon('check')}שולם ${dayMonth(j.paid.at)}</span><span class="sub">${PAY_METHOD[j.paid.method] || ''}${j.paid.ref ? ` · ${escape(j.paid.ref)}` : ''}</span>` : `<button class="btn btn--sm" type="button" data-pay="${escape(j.id)}">סימון ששולם</button>`)
        + (j.invoice ? `<a class="link sub" href="/api/admin/jobs/${encodeURIComponent(j.id)}/invoice" target="_blank" rel="noopener">חשבונית${Number.isFinite(j.invoice.amount) ? ` · ${money(j.invoice.amount)}` : ''}</a>` : '')
        + (j.flags.invoiceOff ? '<span class="late-tag">לא תואמת למה שסוכם</span>' : '') + (j.flags.question ? '<span class="late-tag">שאלה מהספק</span>' : '');
    }
    function render() {
      const jobs = board.jobs, open = jobs.filter(isOpen).length;
      $('#jb-tabs').innerHTML = tabsHtml('jobs', open);
      const kpi = (key, label, value, hint, dot, alert = false) => `<button class="kpi${alert && value ? ' kpi--alert' : ''}" type="button" data-kpi="${key}" aria-pressed="${filter === key}"><span class="kpi__label"><i class="dot dot--${dot}"></i>${label}</span><span class="kpi__value">${value}</span><span class="kpi__hint">${hint}</span></button>`;
      // "עוד לא שולם": every job the supplier approved and nobody marked paid, the same jobs that have the "סימון ששולם" button
      const unpaid = jobs.filter(j => j.flags.unpaid), delivered = unpaid.filter(j => ['shipped', 'ready', 'done'].includes(j.status)).length;
      $('#jb-kpis').innerHTML = [
        kpi('sent', 'מחכות לתשובה', jobs.filter(j => ['sent', 'offered'].includes(j.status) && !j.flags.overdue).length, `תשובה תוך ${duration(board.settings.responseMinutes)} עבודה`, 'request_saved'),
        kpi('attention', 'דורשות תשומת לב', jobs.filter(attention).length, 'לא ענו בזמן, באיחור, מחיר אחר, לא יכולים', 'above', true),
        kpi('out', 'לאסוף או בדרך', jobs.filter(j => ['shipped', 'ready'].includes(j.status)).length, `${jobs.filter(j => j.status === 'ready').length} מחכות לשליח שלנו`, 'in'),
        kpi('unpaid', 'עוד לא שולם לספקים', money(unpaid.reduce((sum, j) => sum + owed(j), 0)), unpaid.length ? `${unpaid.length === 1 ? 'עבודה אחת שאושרה' : `${unpaid.length} עבודות שאושרו`}${delivered ? `, ${delivered} כבר נמסרו` : ''}` : 'הכול שולם', 'below'),
      ].join('');
      const list = jobs.filter(j => match(j) && pass(j)).sort((a, b) => Number(attention(b)) - Number(attention(a)) || b.number - a.number);
      $('#jb-filter').value = filter;
      $('#jb-count').textContent = `${list.length} עבודות`;
      $('#jb-table').innerHTML = !jobs.length ? empty('עוד לא נשלחו עבודות', 'שולחים עבודה לספק מחלון ההזמנה, בחלק "ספק".', `<a class="btn" href="/admin">${icon('inbox')}להזמנות</a>`)
        : !list.length ? empty('אין עבודות בקבוצה הזו', 'נסו סינון אחר.', '<button class="btn" type="button" data-kpi="all">כל העבודות</button>')
        : `<table class="table jobs-table"><thead><tr><th>עבודה</th><th>ספק</th><th>הזמנה</th><th>פריטים</th><th>לספק</th><th>מצב</th><th>תשלום</th></tr></thead><tbody>${list.map(j => `
          <tr class="${attention(j) ? 'is-attention' : ''}"><td class="c-job"><b class="num">${j.number}</b><span class="sub">${when(j.sentAt || j.createdAt)}</span></td>
            <td class="c-sup"><a class="link" href="/admin/suppliers/${encodeURIComponent(j.supplierId)}">${escape(j.supplierName)}</a><span class="sub">${{email: 'במייל', whatsapp: 'בוואטסאפ', link: 'בקישור'}[j.channel]}</span></td>
            <td class="c-order"><a class="link" href="/admin#${encodeURIComponent(j.orderId)}"><bdi dir="ltr">${j.order.number ? `#${j.order.number}` : escape(j.orderId)}</bdi></a><span class="sub">${escape(j.order.name || '')}</span></td>
            <td class="c-items">${escape(j.items.map(i => `${i.name} ×${i.quantity}`).join(', '))}</td>
            <td class="c-total num">${money(owed(j))}</td>
            <td class="c-state">${stateHtml(j)}</td>
            <td class="c-pay">${payHtml(j)}</td></tr>`).join('')}</tbody></table>`;
    }
    root.addEventListener('click', event => {
      const k = event.target.closest('[data-kpi]');
      if (k) { filter = filter === k.dataset.kpi ? '' : k.dataset.kpi; render(); return; }
      const pay = event.target.closest('[data-pay]');
      if (pay) { const job = board.jobs.find(j => j.id === pay.dataset.pay); payModal(job, `/api/admin/jobs/${encodeURIComponent(job.id)}/paid?board`, result => { board = result; render(); }); }
    });
    let timer;
    $('#jb-search').addEventListener('input', event => { clearTimeout(timer); timer = setTimeout(() => { query = event.target.value.trim().toLowerCase(); render(); }, 150); });
    $('#jb-filter').addEventListener('change', event => { filter = event.target.value; render(); });
    $('#jb-export').addEventListener('click', () => {
      const stamp = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
      downloadCsv(`supplier-jobs-${stamp}.csv`, [['עבודה', 'נשלחה', 'ספק', 'הזמנה', 'מזהה הזמנה', 'לקוח', 'פריטים', 'לספק', 'מצב', 'שולם', 'תאריך תשלום', 'אמצעי', 'אסמכתא'],
        ...board.jobs.filter(j => match(j) && pass(j)).map(j => [j.number, when(j.sentAt || j.createdAt), j.supplierName, j.order.number || '', j.orderId, j.order.name || '', j.items.map(i => `${i.name} ×${i.quantity}`).join('; '), owed(j), JOB[j.status], j.paid ? 'כן' : 'לא', j.paid?.at || '', j.paid ? PAY_METHOD[j.paid.method] : '', j.paid?.ref || ''])]);
    });
    const load = () => Promise.all([book ? null : loadBook(), api('/api/admin/jobs')]).then(([, result]) => { board = result; if (!filter && board.jobs.some(attention)) filter = 'attention'; render(); });
    load().catch(error => { $('#jb-table').innerHTML = empty('לא ניתן לטעון עבודות', escape(error.message)); });
    setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) api('/api/admin/jobs').then(result => { board = result; render(); }).catch(() => {}); }, 60000);
  }

  /* ---------- the product drawer: one supplier's prices for one product ---------- */
  // ctx: {supplier, product, row(sizeId), set(sizeId, row|null), mode: 'draft' | 'direct', save?, removable}
  let drawerCtx = null, drawerSize = '';
  const newRow = () => ({price: NaN, tiers: [], productionDays: null, options: null, active: true});
  function rowError(row) {
    if (!row) return '';
    if (!isAmount(row.price)) return Number.isNaN(row.price) || row.price === null || row.price === undefined ? 'חסר מחיר' : 'מחיר לא תקין';
    for (const [i, t] of row.tiers.entries()) {
      if (!Number.isInteger(t.min) || t.min < 2) return 'מחיר כמות מתחיל מ־2 יחידות ומעלה';
      if (i && t.min <= row.tiers[i - 1].min) return 'כל מחיר כמות מתחיל מכמות גדולה מהקודם';
      if (!isAmount(t.price)) return `חסר מחיר לכמות ${t.min}`;
    }
    if (row.productionDays !== null && row.productionDays !== undefined && (!Number.isInteger(row.productionDays) || row.productionDays < 0 || row.productionDays > 60)) return 'ימי ייצור בין 0 ל־60';
    return '';
  }
  const drawerSizes = ctx => ctx.product.sizes.length ? ctx.product.sizes.map(s => s.id) : [''];
  function drawerBody() {
    const {product: p, supplier: s} = drawerCtx, sizes = drawerSizes(drawerCtx), present = sizes.filter(id => drawerCtx.row(id));
    if (!present.includes(drawerSize)) drawerSize = present[0] ?? '';
    const row = drawerCtx.row(drawerSize);
    const anyRow = present.length ? drawerCtx.row(present[0]) : null;
    const priceRows = sizes.map(id => {
      const r = drawerCtx.row(id);
      return `<tr><td>${id ? bidi(sizeOf(p, id)) : 'מחיר ליחידה'}</td><td>${ils(sitePrice(p, id))}</td>
        <td>${r ? `<span class="inline-fields" style="gap:4px;flex-wrap:nowrap"><span class="money"><input class="input" type="number" min="0.01" step="0.01" inputmode="decimal" dir="ltr" data-dprice="${id}" value="${Number.isFinite(r.price) ? r.price : ''}" aria-label="מחיר אצל הספק ${escape(sizeOf(p, id))}"><span class="money__sym">₪</span></span>${sizes.length > 1 ? `<button class="icon-btn icon-btn--sm" type="button" data-dremove="${id}" aria-label="לא מייצר ${escape(sizeOf(p, id))}">${icon('x')}</button>` : ''}</span>` : `<button class="btn btn--sm" type="button" data-dadd="${id}">${icon('plus')}הוספה</button>`}</td>
        <td data-dprofit="${id}"></td><td class="muted" data-dtarget="${id}"></td></tr>`;
    }).join('');
    const tierRows = row ? row.tiers.map((t, i) => `<tr><td><input class="input input--qty" type="number" min="2" step="1" inputmode="numeric" dir="ltr" data-tmin="${i}" value="${Number.isFinite(t.min) ? t.min : ''}" aria-label="מכמות"></td><td><span class="money"><input class="input" type="number" min="0.01" step="0.01" inputmode="decimal" dir="ltr" data-tprice="${i}" value="${Number.isFinite(t.price) ? t.price : ''}" aria-label="מחיר מ־${t.min}"><span class="money__sym">₪</span></span></td><td><button class="icon-btn icon-btn--sm" type="button" data-tremove="${i}" aria-label="הסרת מחיר הכמות">${icon('trash')}</button></td></tr>`).join('') : '';
    const options = p.colors.length > 1 && anyRow ? (anyRow.options || p.colors) : null;
    return `
      <section class="section"><h3>${p.pack ? 'מחיר לחבילה' : `מחיר לכל ${p.sizes.length ? escape(p.sizeLabel || 'גודל') : 'יחידה'}`} <span class="muted" style="font-weight:400">${VAT_TEXT[s.vat] || ''}</span></h3>
        <div class="scroll-x"><table class="mini"><thead><tr><th>${p.sizes.length ? escape(p.sizeLabel || 'גודל') : ''}</th><th>באתר</th><th>אצל הספק</th><th>${p.pack ? 'רווח לחבילה' : 'רווח ליחידה'}</th><th>ליעד ${book.settings.targetMargin}%</th></tr></thead><tbody>${priceRows}</tbody></table></div>
</section>
      ${row && !p.pack ? `<section class="section"><h3>מחיר לפי כמות${present.length > 1 ? `<span class="segmented" role="group">${present.map(id => `<button type="button" data-dsize="${id}" aria-pressed="${id === drawerSize}">${bidi(sizeOf(p, id))}</button>`).join('')}</span>` : ''}</h3>
        <table class="mini tiers-edit"><thead><tr><th>מכמות</th><th>הספק לוקח ליחידה</th><th><span class="sr-only">הסרה</span></th></tr></thead><tbody><tr class="is-base"><td>${p.minQty || 1}</td><td data-dbase></td><td></td></tr>${tierRows}</tbody></table>
        <button class="btn btn--sm" type="button" data-daction="add-tier" style="margin-top:8px">${icon('plus')}מחיר לכמות</button>
        <p class="err" data-derr></p>
        <div class="scroll-x" style="margin-top:14px" data-dladder></div>
        <p class="hint" data-dloss></p></section>` : ''}
      ${options ? `<section class="section"><h3>${escape(optionsPlural(p))} שהספק מייצר <span class="sub">${options.length} מתוך ${p.colors.length}</span></h3>
        <div class="chips">${p.colors.map(c => `<button class="chip" type="button" data-dopt="${escape(c)}" aria-pressed="${options.includes(c)}">${escape(c)}</button>`).join('')}</div></section>` : ''}
      ${anyRow ? `<section class="section"><h3>ימי ייצור</h3><div class="inline-fields"><input class="input input--qty" type="number" min="0" max="60" step="1" inputmode="numeric" dir="ltr" data-ddays value="${anyRow.productionDays ?? ''}" placeholder="${s.productionDays}" aria-label="ימי ייצור"><span class="muted">ריק = ברירת המחדל של הספק, ${s.productionDays === 1 ? 'יום אחד' : `${s.productionDays} ימים`}</span></div></section>
      <section class="section"><div class="toggle-row" style="padding:0;border:0"><span><b>פעיל במחירון</b><span class="muted">כבוי: המוצר לא נספר אצל הספק הזה, והמחיר נשמר</span></span><label class="switch"><input type="checkbox" data-dactive ${present.every(id => drawerCtx.row(id).active) ? 'checked' : ''}><span class="switch__track"></span></label></div></section>` : ''}`;
  }
  function drawerFoot() {
    const has = drawerSizes(drawerCtx).some(id => drawerCtx.row(id));
    return drawerCtx.mode === 'direct'
      ? `${has && drawerCtx.removable ? `<button class="btn" type="button" data-daction="remove">${icon('trash')}הסרה מהמחירון</button>` : ''}<span class="spacer"></span><button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="button" data-daction="save">שמירה</button>`
      : `${has ? `<button class="btn" type="button" data-daction="remove">${icon('trash')}הסרה מהמחירון</button>` : ''}<span class="spacer"></span><button class="btn btn--primary" type="button" data-close>סיום</button>`;
  }
  function openProductDrawer(ctx) {
    drawerCtx = ctx; drawerSize = drawerSizes(ctx).find(id => ctx.row(id)) ?? '';
    const {product: p, supplier: s} = ctx;
    openDrawer({title: `<div class="dhead"><img src="/${escape(p.image)}" alt=""><div><h2>${escape(p.name)}</h2><span class="sub">${escape(p.sku)} · אצל ${escape(s.name)}${p.hidden ? ' · <span class="hidden-tag">מוסתר באתר</span>' : ''}</span></div></div>`,
      body: drawerBody(), foot: drawerFoot(), onClose: () => { const done = drawerCtx?.onClose; drawerCtx = null; done?.(); }});
    refreshDrawer();
  }
  function renderDrawer() {
    if (!drawerCtx) return;
    const body = $('#drawer-body'), top = body.scrollTop;
    body.innerHTML = drawerBody(); $('#drawer-foot').innerHTML = drawerFoot();
    body.scrollTop = top;
    refreshDrawer();
  }
  function refreshDrawer() {
    if (!drawerCtx) return;
    const {product: p, supplier: s} = drawerCtx, body = $('#drawer-body');
    for (const id of drawerSizes(drawerCtx)) {
      const r = drawerCtx.row(id), cell = body.querySelector(`[data-dprofit="${id}"]`);
      if (cell) cell.innerHTML = r ? profitHtml(profit(p, id, r, s)) : '<span class="muted">לא מייצר</span>';
      const target = body.querySelector(`[data-dtarget="${id}"]`), max = targetPrice(p, id, s);
      if (target) target.innerHTML = max > 0 ? (r && isAmount(r.price) && r.price > max ? `<b>עד ${ils(max)}</b>` : `עד ${ils(max)}`) : '—';
      const input = body.querySelector(`[data-dprice="${id}"]`);
      if (input) input.setAttribute('aria-invalid', String(!!r && !isAmount(r.price)));
    }
    const row = drawerCtx.row(drawerSize), base = body.querySelector('[data-dbase]');
    if (!row || !base) return;
    base.textContent = isAmount(row.price) ? ils(row.price) : '—';
    body.querySelector('[data-derr]').textContent = rowError(row);
    const ladder = body.querySelector('[data-dladder]'), loss = body.querySelector('[data-dloss]');
    if (rowError(row)) { ladder.innerHTML = ''; loss.innerHTML = ''; return; }
    const qtys = steps(p, row);
    ladder.innerHTML = `<table class="mini ladder"><thead><tr><th>כמות בהזמנה</th><th>הלקוח משלם ליחידה</th><th>בלי מע״מ</th><th>הספק לוקח</th><th>רווח ליחידה</th></tr></thead><tbody>${qtys.map((q, i) => {
      const pr = profit(p, drawerSize, row, s, q), next = qtys[i + 1];
      return `<tr><td>${next ? (next - 1 === q ? q : `${q} עד ${next - 1}`) : `${q} ומעלה`}</td><td>${ils(pr.site)}</td><td>${ils(pr.net)}</td><td>${ils(pr.cost)}</td><td>${profitHtml(pr, false)}</td></tr>`;
    }).join('')}</tbody></table>`;
    const from = lossFrom(p, drawerSize, row, s);
    loss.innerHTML = from === null ? '' : from <= (p.minQty || 1) ? 'המחיר של הספק גבוה מהמחיר באתר בלי מע״מ, כבר מהיחידה הראשונה.'
      : `מ־${from} יחידות ההזמנה בהפסד אצל הספק הזה. אפשר לבקש ממנו מחיר לכמות, לשנות את הנחת הכמות במסך <a class="link" href="/admin/prices?q=${encodeURIComponent(p.sku || p.name)}">מחירים</a>, או למצוא ספק זול יותר.`;
  }
  const drawerEl = $('#drawer');
  // every product of the drawer shares options, production days and "active" across its sizes
  // a copy that keeps empty prices (NaN) as they are; JSON would turn them into null
  const copyRow = r => ({...r, tiers: r.tiers.map(t => ({...t})), options: r.options ? [...r.options] : null});
  const eachRow = mutate => { for (const id of drawerSizes(drawerCtx)) { const r = drawerCtx.row(id); if (r) { const next = copyRow(r); mutate(next, id); drawerCtx.set(id, next); } } };
  const editRow = (id, mutate) => { const r = drawerCtx.row(id); if (!r) return; const next = copyRow(r); mutate(next); drawerCtx.set(id, next); };
  $('#drawer-body').addEventListener('input', event => {
    if (!drawerCtx) return;
    const el = event.target;
    if (el.dataset.dprice !== undefined) editRow(el.dataset.dprice, r => { r.price = num(el.value); });
    else if (el.dataset.tmin !== undefined) editRow(drawerSize, r => { r.tiers[el.dataset.tmin].min = num(el.value); });
    else if (el.dataset.tprice !== undefined) editRow(drawerSize, r => { r.tiers[el.dataset.tprice].price = num(el.value); });
    else if (el.dataset.ddays !== undefined) eachRow(r => { r.productionDays = el.value === '' ? null : num(el.value); });
    else return;
    refreshDrawer();
  });
  $('#drawer-body').addEventListener('change', event => {
    if (!drawerCtx || !event.target.matches('[data-dactive]')) return;
    const on = event.target.checked;
    eachRow(r => { r.active = on; });
  });
  drawerEl.addEventListener('click', async event => {
    if (!drawerCtx) return;
    const t = event.target, size = t.closest('[data-dsize]'), add = t.closest('[data-dadd]'), drop = t.closest('[data-dremove]'), opt = t.closest('[data-dopt]'), tierRemove = t.closest('[data-tremove]'), action = t.closest('[data-daction]')?.dataset.daction;
    if (size) { drawerSize = size.dataset.dsize; renderDrawer(); return; }
    if (drop) { drawerCtx.set(drop.dataset.dremove, null); renderDrawer(); return; }
    if (add) {
      const template = drawerSizes(drawerCtx).map(id => drawerCtx.row(id)).find(Boolean);
      drawerCtx.set(add.dataset.dadd, {...newRow(), options: template?.options ?? null, productionDays: template?.productionDays ?? null});
      renderDrawer(); drawerEl.querySelector(`[data-dprice="${add.dataset.dadd}"]`)?.focus(); return;
    }
    if (opt) {
      const p = drawerCtx.product, current = drawerSizes(drawerCtx).map(id => drawerCtx.row(id)).find(Boolean)?.options || p.colors;
      const next = current.includes(opt.dataset.dopt) ? current.filter(c => c !== opt.dataset.dopt) : p.colors.filter(c => current.includes(c) || c === opt.dataset.dopt);
      if (!next.length) { toast(`צריך לפחות ${p.optionLabel || 'אפשרות'} אחד`, true); return; }
      eachRow(r => { r.options = next.length === p.colors.length ? null : next; });
      renderDrawer(); return;
    }
    if (tierRemove) { editRow(drawerSize, r => { r.tiers.splice(Number(tierRemove.dataset.tremove), 1); }); renderDrawer(); return; }
    if (action === 'add-tier') {
      editRow(drawerSize, r => { const last = r.tiers.at(-1); const min = last && Number.isFinite(last.min) ? last.min * 2 : Math.max(10, (drawerCtx.product.minQty || 1) + 1); r.tiers.push({min, price: NaN}); });
      renderDrawer(); drawerEl.querySelector(`[data-tprice="${drawerCtx.row(drawerSize).tiers.length - 1}"]`)?.focus(); return;
    }
    if (action === 'remove') {
      for (const id of drawerSizes(drawerCtx)) if (drawerCtx.row(id)) drawerCtx.set(id, null);
      if (drawerCtx.mode === 'direct') { await drawerCtx.save?.(); return; }
      closeDrawer(); return;
    }
    if (action === 'save') await drawerCtx.save?.();
  });

  /* ---------- the matrix: every product against every supplier ---------- */
  function matrixPage() {
    document.title = 'מוצר מול ספק | דפוס ראובן';
    const params = new URLSearchParams(location.search);
    const filters = {query: params.get('q') || '', category: '', cover: params.get('cover') || (params.get('q') ? '' : 'gap'), ordered: null, show: local.get('dr-matrix-show') || 'profit'};
    root.innerHTML = `
      <header class="page-head"><div><h1>ספקים</h1></div>
        <div class="actions"><button class="btn" type="button" id="mx-export">${icon('download')}ייצוא לאקסל</button></div></header>
      <div id="mx-cover"></div>
      <div class="card"><div id="mx-tabs"></div>
        <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="mx-search" placeholder="חיפוש מוצר או מק״ט" dir="auto" value="${escape(filters.query)}"></label>
          <select class="select" id="mx-category" aria-label="קטגוריה"><option value="">כל הקטגוריות</option>${CATEGORIES.map(c => `<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select>
          <select class="select" id="mx-cover-filter" aria-label="כיסוי"><option value="">כל המוצרים</option><option value="gap">בלי גיבוי</option><option value="none">בלי ספק</option><option value="one">ספק אחד</option><option value="ok">עם גיבוי</option></select>
          <label class="switch"><input type="checkbox" id="mx-ordered"><span class="switch__track"></span><span class="switch__label">רק מה שהוזמן</span></label>
          <span class="segmented" role="group" aria-label="מה מוצג מתחת למחיר"><button type="button" data-show="profit">רווח</button><button type="button" data-show="price">מחירי כמות</button></span>
          <span class="toolbar__count" id="mx-count"></span></div>
        <div id="mx-table"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div></div>`;
    const columns = () => book.suppliers.filter(s => s.status !== 'archived').sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1));
    function visible() {
      const q = filters.query.toLowerCase(), cov = coverage();
      const list = [...products.values()].filter(p => {
        if (p.hidden && !book.prices.some(r => r.productId === p.id)) return false;
        if (filters.category && p.category !== filters.category) return false;
        if (q && ![p.name, p.sku, p.subtype].some(v => String(v || '').toLowerCase().includes(q))) return false;
        if (filters.ordered && !book.ordered[p.id]?.orders) return false;
        const k = coverKey(cov.get(p.id)?.size || 0);
        return !filters.cover || (filters.cover === 'gap' ? k !== 'ok' : k === filters.cover);
      });
      return filters.ordered ? list.sort((a, b) => (book.ordered[b.id]?.orders || 0) - (book.ordered[a.id]?.orders || 0) || byCatalog(a, b)) : list.sort(byCatalog);
    }
    function cellHtml(s, p, best) {
      const c = cellOf(s, p);
      if (!c) return `<td class="is-empty" data-label="${escape(s.name)}"><button class="cell cell--empty" type="button" data-cell="${escape(s.id)}|${escape(p.id)}" aria-label="הוספת ${escape(p.name)} אצל ${escape(s.name)}">+</button></td>`;
      const isBest = best === s.id;
      // the big number is always the supplier's price; below it the profit (₪ and %), or his quantity prices
      const tiers = c.rows.length === 1 ? tiersText(c.rows[0]) : '';
      const small = filters.show === 'profit' ? (c.worst === null ? '' : c.worst < 0 ? pctText(c) : `רווח ${ils(c.worst)} · ${pctText(c)}`) : (tiers || (c.rows.some(r => r.tiers.length) ? 'יש מחירי כמות' : ''));
      return `<td data-label="${escape(s.name)}${s.status !== 'active' ? ' (מושהה)' : ''}"><button class="cell${isBest ? ' cell--best' : ''}${c.worst !== null && c.worst < 0 ? ' cell--loss' : ''}${s.status !== 'active' ? ' cell--paused' : ''}" type="button" data-cell="${escape(s.id)}|${escape(p.id)}"><b>${rangeIls(c.min, c.max)}</b><small>${small}${isBest ? ' · הכי רווחי' : ''}</small></button></td>`;
    }
    function render() {
      $('#mx-cover').innerHTML = coverHtml(filters.cover);
      $('#mx-tabs').innerHTML = tabsHtml('matrix');
      if (filters.ordered === null) filters.ordered = Object.values(book.ordered).some(o => o.orders > 0) && !filters.query;
      $('#mx-ordered').checked = filters.ordered;
      $('#mx-cover-filter').value = filters.cover;
      document.querySelectorAll('[data-show]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.show === filters.show)));
      const list = visible(), cols = columns(), cov = coverage();
      $('#mx-count').textContent = `${list.length} מוצרים${filters.ordered ? ', לפי הזמנות' : ''}`;
      if (!list.length) { $('#mx-table').innerHTML = empty('אין מוצרים להצגה', filters.cover ? 'אין מוצרים בקבוצה הזו. נסו לבטל את הסינון.' : 'נסו חיפוש אחר או הסירו את הסינון.'); return; }
      const rowHtml = p => {
        const n = cov.get(p.id)?.size || 0, ordered = book.ordered[p.id]?.orders || 0;
        let best = null, bestValue = -Infinity, bestCount = 0;
        for (const s of cols) { if (s.status !== 'active') continue; const c = cellOf(s, p); if (c && c.worst !== null) { bestCount++; if (c.worst > bestValue) { bestValue = c.worst; best = s.id; } } }
        return `<tr><td class="c-product"><button class="product" type="button" data-product="${escape(p.id)}">${productImage(p)}<span><b>${escape(p.name)}</b><span class="sub">${escape(p.sku)}${p.sizes.length ? ` · ${p.sizes.length} ${escape(p.sizeLabel === 'מידה' ? 'מידות' : 'גדלים')}` : ''}${ordered ? ` · ${ordered === 1 ? 'הזמנה אחת' : `${ordered} הזמנות`}` : ''}${p.hidden ? ' · <span class="hidden-tag">מוסתר</span>' : ''}</span></span></button></td>
          <td class="c-cov">${n >= 2 ? `<span class="badge badge--in">${n} ספקים</span>` : n === 1 ? '<span class="badge badge--below">ספק אחד</span>' : '<span class="badge badge--above">אין ספק</span>'}</td>
          ${cols.map(s => cellHtml(s, p, bestCount > 1 ? best : null)).join('')}</tr>`;
      };
      const head = `<thead><tr><th class="c-product">מוצר</th><th>כיסוי</th>${cols.map(s => `<th><span class="sup-head"><a href="/admin/suppliers/${encodeURIComponent(s.id)}">${escape(s.name)}</a><small>${s.status === 'active' ? escape(s.city) : statusBadge(s).replace(/<[^>]+>/g, '')}</small></span></th>`).join('')}</tr></thead>`;
      const body = filters.ordered ? list.map(rowHtml).join('') : groupByCategory(list).map(([name, items]) => `<tr class="group"><td colspan="${cols.length + 2}"><span class="sticky-start">${escape(name)} <span>· ${items.length}</span></span></td></tr>${items.map(rowHtml).join('')}`).join('');
      $('#mx-table').innerHTML = cols.length ? `<div class="matrix-wrap"><table class="table matrix">${head}<tbody>${body}</tbody></table></div>`
        : empty('עוד אין ספקים', '<a class="link" href="/admin/suppliers">מוסיפים ספק ראשון</a> ואת המחירון שלו, והמטריצה מתמלאת.');
    }
    function openCell(supplier, product) {
      const rows = new Map(book.prices.filter(r => r.supplierId === supplier.id && r.productId === product.id).map(r => [r.sizeId, {price: r.price, tiers: r.tiers, productionDays: r.productionDays, options: r.options, active: r.active}]));
      const original = new Map([...rows].map(([k, v]) => [k, clone(v)]));
      if (!rows.size) for (const id of product.sizes.length ? product.sizes.map(s => s.id) : ['']) rows.set(id, newRow());
      openProductDrawer({supplier, product, mode: 'direct', removable: original.size > 0, row: id => rows.get(id) || null, set: (id, r) => { if (r) rows.set(id, r); else rows.delete(id); },
        save: async () => {
          // sizes added here and left without a price are simply not saved
          for (const [id, r] of [...rows]) if (!original.has(id) && !Number.isFinite(r.price) && !r.tiers.length) rows.delete(id);
          const changes = {};
          for (const id of new Set([...rows.keys(), ...original.keys()])) { const r = rows.get(id) || null; if (!same(r, original.get(id) || null)) changes[key(product.id, id)] = r; }
          const bad = [...rows.values()].map(rowError).find(Boolean);
          if (bad) { toast(bad, true); return; }
          if (!Object.keys(changes).length) { closeDrawer(); return; }
          try {
            await api(`/api/admin/suppliers/${encodeURIComponent(supplier.id)}`, {revision: supplier.revision, prices: changes});
            closeDrawer(); await loadBook(); render();
            toast(`נשמר: ${product.name} אצל ${supplier.name}`);
          } catch (error) { toast(error.message, true); if (error.status === 409) { await loadBook(); render(); } }
        }});
    }
    root.addEventListener('click', event => {
      const t = event.target;
      const mode = t.closest('[data-cover-mode]');
      if (mode) { coverMode = mode.dataset.coverMode; local.set('dr-cover-mode', coverMode); render(); return; }
      const cover = t.closest('[data-cover]');
      if (cover) { filters.cover = filters.cover === cover.dataset.cover ? '' : cover.dataset.cover; render(); return; }
      const show = t.closest('[data-show]');
      if (show) { filters.show = show.dataset.show; local.set('dr-matrix-show', filters.show); render(); return; }
      const cell = t.closest('[data-cell]');
      if (cell) { const [sid, pid] = cell.dataset.cell.split('|'); openCell(supplierById(sid), products.get(pid)); return; }
      const product = t.closest('[data-product]');
      if (product) { const p = products.get(product.dataset.product); location.href = `/admin/prices?q=${encodeURIComponent(p.sku || p.name)}`; }
    });
    let timer;
    $('#mx-search').addEventListener('input', event => { clearTimeout(timer); timer = setTimeout(() => { filters.query = event.target.value.trim(); render(); }, 150); });
    $('#mx-category').addEventListener('change', event => { filters.category = event.target.value; render(); });
    $('#mx-cover-filter').addEventListener('change', event => { filters.cover = event.target.value; render(); });
    $('#mx-ordered').addEventListener('change', event => { filters.ordered = event.target.checked; render(); });
    $('#mx-export').addEventListener('click', () => {
      const cols = columns(), stamp = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
      const rows = [];
      for (const p of visible()) for (const sz of p.sizes.length ? p.sizes : [{id: '', label: ''}]) rows.push([p.sku, p.name, sz.label, sitePrice(p, sz.id), ...cols.map(s => book.prices.find(r => r.supplierId === s.id && r.productId === p.id && r.sizeId === sz.id && r.active)?.price ?? '')]);
      downloadCsv(`suppliers-matrix-${stamp}.csv`, [['מק״ט', 'מוצר', 'גודל', 'מחיר באתר', ...cols.map(s => s.name)], ...rows]);
      toast(`${rows.length} שורות יוצאו לקובץ`);
    });
    loadBook().then(render).catch(error => { $('#mx-table').innerHTML = empty('לא ניתן לטעון', escape(error.message)); });
  }

  /* ---------- one supplier ---------- */
  function supplierPage() {
    let full = null, base = null, draft = {details: null, contacts: null, prices: {}}, tab = ['details', 'history'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'prices';
    const filters = {query: '', category: '', extra: ''};
    const draftKey = `dr-supplier-draft:${supplierId}`;
    const details = () => draft.details || base.details;
    const contacts = () => draft.contacts || base.contacts;
    const baseRow = k => base.prices.get(k) || null;
    const rowOf = k => Object.hasOwn(draft.prices, k) ? draft.prices[k] : baseRow(k);
    const supplierNow = () => ({...base.details, ...details(), id: supplierId});
    const entry = r => r && {price: r.price, tiers: r.tiers, productionDays: r.productionDays, options: r.options, active: r.active};
    function setRow(k, row) { if (same(entry(row), entry(baseRow(k)))) delete draft.prices[k]; else draft.prices[k] = row; changed(); }
    function setDetails(next) { draft.details = same(next, base.details) ? null : next; changed(); }
    function setContacts(next) { draft.contacts = same(next, base.contacts) ? null : next; changed(); }
    const detailChanges = () => draft.details ? Object.keys(draft.details).filter(k => !same(draft.details[k], base.details[k])) : [];
    const editCount = () => Object.keys(draft.prices).length + detailChanges().length + (draft.contacts ? 1 : 0);
    function changed() {
      if (editCount()) local.set(draftKey, {at: Date.now(), revision: full.supplier.revision, draft}); else local.remove(draftKey);
      chrome();
    }
    // the products on the list: saved rows and draft additions, removed rows left out
    const listKeys = () => [...new Set([...base.prices.keys(), ...Object.keys(draft.prices)])].filter(k => rowOf(k) && products.has(splitKey(k)[0]));
    function missing() {
      const c = contacts(), d = details();
      return [...(c.some(x => x.receivesJobs && x.email) ? [] : ['email']), ...(d.hours ? [] : ['hours']), ...(listKeys().some(k => rowOf(k).active) ? [] : ['prices'])];
    }

    root.innerHTML = `<div id="sv-head"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div>
      <div class="card" id="sv-card"><div id="sv-restore"></div><div class="tabs" role="tablist" id="sv-tabs"></div>
        <div id="sv-prices" hidden>
          <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="sv-search" placeholder="חיפוש מוצר או מק״ט" dir="auto"></label>
            <select class="select" id="sv-category" aria-label="קטגוריה"><option value="">כל הקטגוריות</option>${CATEGORIES.map(c => `<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select>
            <select class="select" id="sv-extra" aria-label="סינון"><option value="">הכול</option><option value="low">רווח נמוך או הפסד</option><option value="stale">מחירים לבדיקה</option><option value="missing">חסר מחיר</option><option value="inactive">לא פעילים</option><option value="edited">שינויים שלא נשמרו</option></select>
            <button class="btn" type="button" id="sv-bulk">${icon('sliders')}עדכון גורף</button><button class="btn" type="button" id="sv-import">${icon('upload')}ייבוא</button><button class="btn btn--primary" type="button" id="sv-add">${icon('plus')}הוספת מוצרים</button>
            <span class="toolbar__count" id="sv-count"></span></div>
          <div id="sv-table"></div></div></div>
      <div id="sv-details" hidden></div><div id="sv-history" hidden></div>
      <div class="savebar" id="sv-savebar" hidden><p id="sv-savebar-text"></p><button class="btn btn--quiet" type="button" id="sv-discard">ביטול השינויים</button><button class="btn btn--primary" type="button" id="sv-review">בדיקה ושמירה</button></div>
      <div class="contact-bar" id="sv-callbar"></div>`;

    function renderHead() {
      const d = details(), c = contacts().find(x => x.receivesJobs) || contacts()[0], gaps = missing();
      document.title = `${d.name} | ספקים | דפוס ראובן`;
      $('#sv-head').innerHTML = `<header class="page-head"><div><a class="back" href="/admin/suppliers">${icon('chev')}כל הספקים</a>
          <div class="title-row"><h1>${escape(d.name)}</h1>${statusBadge(d)}</div>
          <div class="supplier-meta">${d.city ? `<span>${icon('pin')}${escape(d.city)}</span>` : ''}<span>${icon('truck')}${escape(courierText(d))}</span><span>${icon('clock')}${d.productionDays === 1 ? 'יום ייצור' : `${d.productionDays} ימי ייצור`}</span><span>${icon('tag')}${VAT_TEXT[d.vat]}</span></div>
          ${gaps.length ? `<div class="ready">${icon('note')}<span>כדי לשלוח לו עבודות בשלב 2 חסר: ${gaps.map(g => `<b>${MISSING[g]}</b>`).join(', ')}.</span><a role="button" tabindex="0" data-goto="${gaps.every(g => g === 'prices') ? 'prices' : 'details'}">השלמה</a></div>` : ''}</div>
        <div class="actions">${c?.phone ? `<a class="btn" href="tel:${escape(digits(c.phone))}">${icon('phone')}${escape(c.name)}</a>` : ''}${c?.whatsapp || c?.phone ? `<a class="btn" href="${escape(waHref(c.whatsapp || c.phone))}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}
          <button class="btn" type="button" id="sv-portal">${icon('external')}קישור לכל העבודות</button>
          <select class="select" id="sv-status" aria-label="מצב הספק" style="width:auto">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === d.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div></header>`;
      $('#sv-callbar').innerHTML = c?.phone ? `<a class="btn btn--primary" href="tel:${escape(digits(c.phone))}">${icon('phone')}התקשרות ל${escape(c.name)}</a><a class="btn" href="${escape(waHref(c.whatsapp || c.phone))}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : '';
    }
    function renderTabs() {
      const n = listKeys().length;
      $('#sv-tabs').innerHTML = `<button class="tab" type="button" role="tab" data-tab="prices" aria-selected="${tab === 'prices'}">מחירון<b>${n}</b></button><button class="tab" type="button" role="tab" data-tab="details" aria-selected="${tab === 'details'}">פרטים</button><button class="tab" type="button" role="tab" data-tab="history" aria-selected="${tab === 'history'}">הערות והיסטוריה${full.notes.length ? `<b>${full.notes.length}</b>` : ''}</button>`;
      $('#sv-prices').hidden = tab !== 'prices'; $('#sv-details').hidden = tab !== 'details'; $('#sv-history').hidden = tab !== 'history';
      $('#sv-card').style.marginBottom = tab === 'prices' ? '' : '16px';
    }
    function chrome() {
      renderHead(); renderTabs();
      const n = editCount(), errors = Object.entries(draft.prices).filter(([, r]) => r && rowError(r)).length;
      $('#sv-savebar').hidden = !n;
      $('#sv-callbar').hidden = !!n || !$('#sv-callbar').innerHTML;
      $('#sv-savebar-text').innerHTML = `${n === 1 ? 'שינוי אחד שלא נשמר' : `${n} שינויים שלא נשמרו`}${errors ? ` <small>· ${errors === 1 ? 'מחיר אחד חסר או שגוי' : `${errors} מחירים חסרים או שגויים`}</small>` : ''}`;
    }

    /* price list */
    function visibleKeys() {
      const q = filters.query.toLowerCase();
      return listKeys().filter(k => {
        const [pid] = splitKey(k), p = products.get(pid), r = rowOf(k);
        if (filters.category && p.category !== filters.category) return false;
        if (q && ![p.name, p.sku, p.subtype].some(v => String(v || '').toLowerCase().includes(q))) return false;
        if (filters.extra === 'low') { const pr = profit(p, splitKey(k)[1], r, supplierNow()); return !!pr && (pr.value < 0 || pr.pct < 25 || lossFrom(p, splitKey(k)[1], r, supplierNow()) !== null); }
        if (filters.extra === 'stale') return !Object.hasOwn(draft.prices, k) && isStale(baseRow(k));
        if (filters.extra === 'missing') return !!rowError(r);
        if (filters.extra === 'inactive') return !r.active;
        if (filters.extra === 'edited') return Object.hasOwn(draft.prices, k);
        return true;
      }).sort((a, b) => {
        const [pa, sa] = splitKey(a), [pb, sb] = splitKey(b), A = products.get(pa), B = products.get(pb);
        return byCatalog(A, B) || A.sizes.findIndex(s => s.id === sa) - B.sizes.findIndex(s => s.id === sb);
      });
    }
    function rowHtml(k, first, last) {
      const [pid, sid] = splitKey(k), p = products.get(pid);
      const productCell = first
        ? `<button class="product" type="button" data-action="open">${productImage(p)}<span><b>${escape(p.name)}</b><span class="sub">${baseRow(k) ? '' : '<span class="new-tag">נוסף עכשיו</span> · '}${escape(p.sku)} · ${sid ? `<b>${bidi(sizeOf(p, sid))}</b>` : escape(p.subtype)}${p.hidden ? ' · <span class="hidden-tag">מוסתר באתר</span>' : ''}</span></span></button>`
        : `<span class="size-row">${escape(p.name)} · <b>${bidi(sizeOf(p, sid))}</b></span>`;
      return `<tr data-key="${escape(k)}" class="${first && !last ? 'has-cont' : ''}${!first ? ' is-cont' : ''}">
        <td class="c-product">${productCell}</td>
        <td class="c-site" data-cell="site"></td>
        <td class="c-cost"><span class="money"><input class="input" type="number" min="0.01" step="0.01" inputmode="decimal" enterkeyhint="next" dir="ltr" data-field="price" aria-label="מחיר אצל הספק: ${escape(p.name)} ${escape(sizeOf(p, sid))}"><span class="money__sym">₪</span></span><span data-cell="cost"></span></td>
        <td class="c-profit" data-cell="profit"></td>
        <td class="c-opts" data-cell="opts"></td>
        <td class="c-active"><label class="switch"><input type="checkbox" data-field="active" aria-label="פעיל: ${escape(p.name)}"><span class="switch__track"></span></label></td>
        <td class="c-actions"><button class="icon-btn" type="button" data-action="remove" aria-label="הסרה מהמחירון: ${escape(p.name)} ${escape(sizeOf(p, sid))}">${icon('trash')}</button></td></tr>`;
    }
    function refreshRow(k) {
      const tr = $(`#sv-table tr[data-key="${CSS.escape(k)}"]`);
      if (!tr) return;
      const [pid, sid] = splitKey(k), p = products.get(pid), r = rowOf(k), was = baseRow(k), s = supplierNow(), error = rowError(r);
      tr.classList.toggle('is-new', !was);
      tr.classList.toggle('is-edited', !!was && Object.hasOwn(draft.prices, k));
      const input = tr.querySelector('[data-field="price"]');
      if (document.activeElement !== input) input.value = Number.isFinite(r.price) ? r.price : '';
      input.setAttribute('aria-invalid', String(!isAmount(r.price)));
      const site = sitePrice(p, sid);
      tr.querySelector('[data-cell="site"]').innerHTML = `<span class="site-price">${ils(site)}<small>${ils(site / vatFactor())} בלי מע״מ</small></span>`;
      const tiers = tiersText(r);
      tr.querySelector('[data-cell="cost"]').innerHTML = (error ? `<span class="err">${escape(error)}</span>` : '')
        + (tiers ? `<button class="tiers-hint" type="button" data-action="open">${escape(tiers)}</button>` : '')
        + (was && isAmount(r.price) && was.price !== r.price ? `<span class="sub">היה ${ils(was.price)}</span>` : '')
        + (was && !Object.hasOwn(draft.prices, k) && isStale(was) ? `<span class="stale">עודכן לפני ${monthsAgo(was.updatedAt)} חודשים</span>` : '');
      const pr = profit(p, sid, r, s), from = lossFrom(p, sid, r, s);
      tr.querySelector('[data-cell="profit"]').innerHTML = profitHtml(pr) + (pr && pr.value >= 0 && from !== null ? `<span class="profit-warn">מ־${from} יחידות בהפסד</span>` : '');
      tr.querySelector('[data-cell="opts"]').innerHTML = p.colors.length > 1 ? `<button class="opts-btn" type="button" data-action="open">${r.options ? `${r.options.length} מתוך ${p.colors.length} ${escape(optionsPlural(p))}` : `כל ה${escape(optionsPlural(p))}`}</button>` : '<span class="muted">—</span>';
      tr.querySelector('[data-field="active"]').checked = r.active;
    }
    function renderTable() {
      const keys = visibleKeys(), all = listKeys();
      $('#sv-count').textContent = keys.length === all.length ? `${all.length} שורות` : `${keys.length} מתוך ${all.length}`;
      if (!all.length) { $('#sv-table').innerHTML = `<div class="empty"><b>עוד אין מחירון</b>בוחרים את המוצרים שהספק מייצר ומכניסים את המחירים שסוכמו, או מדביקים מחירון מאקסל.<div style="display:flex;gap:8px;justify-content:center;margin-top:14px"><button class="btn btn--primary" type="button" data-empty="add">${icon('plus')}הוספת מוצרים</button><button class="btn" type="button" data-empty="import">${icon('upload')}ייבוא מאקסל</button></div></div>`; return; }
      if (!keys.length) { $('#sv-table').innerHTML = empty('לא נמצאו שורות', 'נסו חיפוש אחר או הסירו את הסינון.'); return; }
      const items = keys.map(k => ({k, category: products.get(splitKey(k)[0]).category}));
      const html = groupByCategory(items).map(([name, list]) => {
        const count = new Set(list.map(i => splitKey(i.k)[0])).size;
        return `<tr class="group"><td colspan="7">${escape(name)} <span>· ${count}</span></td></tr>` + list.map((item, i) => {
          const pid = splitKey(item.k)[0], prev = list[i - 1], next = list[i + 1];
          return rowHtml(item.k, !prev || splitKey(prev.k)[0] !== pid, !next || splitKey(next.k)[0] !== pid);
        }).join('');
      }).join('');
      $('#sv-table').innerHTML = `<table class="table pricelist"><thead><tr><th>מוצר</th><th>מחיר באתר</th><th>מחיר אצל הספק</th><th>רווח ליחידה</th><th>אפשרויות</th><th>פעיל</th><th class="c-actions"><span class="sr-only">הסרה</span></th></tr></thead><tbody>${html}</tbody></table>`;
      keys.forEach(refreshRow);
    }
    const table = () => $('#sv-table');
    root.addEventListener('input', event => {
      const input = event.target, tr = input.closest('#sv-table tr[data-key]');
      if (!tr || input.dataset.field !== 'price') return;
      const k = tr.dataset.key, r = rowOf(k);
      setRow(k, {...r, price: num(input.value)});
      refreshRow(k);
    });
    root.addEventListener('change', event => {
      const input = event.target, tr = input.closest('#sv-table tr[data-key]');
      if (tr && input.dataset.field === 'active') { const k = tr.dataset.key; setRow(k, {...rowOf(k), active: input.checked}); refreshRow(k); }
    });
    // Enter in a price moves to the next price, so a whole list goes in without the mouse
    root.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.target.dataset?.field !== 'price') return;
      event.preventDefault();
      const inputs = [...table().querySelectorAll('[data-field="price"]')], i = inputs.indexOf(event.target);
      (inputs[i + (event.shiftKey ? -1 : 1)] || event.target).focus();
      inputs[i + (event.shiftKey ? -1 : 1)]?.select();
    });
    function openProduct(pid) {
      const p = products.get(pid);
      // typing in the drawer refreshes only that row; adding or removing a size redraws the table
      openProductDrawer({supplier: supplierNow(), product: p, mode: 'draft', row: id => rowOf(key(pid, id)), set: (id, r) => { const k = key(pid, id), had = !!rowOf(k); if (r) setRow(k, r); else if (baseRow(k)) setRow(k, null); else { delete draft.prices[k]; changed(); } if (had && r) refreshRow(k); else renderTable(); },
        onClose: () => renderTable()});
    }

    /* add products, copy another supplier's list */
    function pickerModal() {
      const inList = new Set(listKeys().map(k => splitKey(k)[0])), picked = new Map();
      const others = book.suppliers.filter(s => s.id !== supplierId && book.prices.some(r => r.supplierId === s.id && r.active));
      let query = '', category = '';
      const listHtml = () => {
        const q = query.toLowerCase();
        const list = [...products.values()].filter(p => (!category || p.category === category) && (!q || p.name.toLowerCase().includes(q) || String(p.sku).toLowerCase().includes(q))).sort(byCatalog);
        if (!list.length) return '<p class="empty">לא נמצאו מוצרים</p>';
        return groupByCategory(list).map(([name, items]) => `<div class="picker__group"><span>${escape(name)} · ${items.length}</span><a class="link" role="button" tabindex="0" data-pick-all="${escape(items[0].category)}">בחירת כל הקטגוריה</a></div>${items.map(p => `
          <label class="${inList.has(p.id) ? 'is-in' : ''}"><input class="check" type="checkbox" data-pick="${escape(p.id)}" ${inList.has(p.id) || picked.has(p.id) ? 'checked' : ''} ${inList.has(p.id) ? 'disabled' : ''}><img src="/${escape(p.image)}" alt="" loading="lazy"><span>${escape(p.name)}${p.hidden ? ' <span class="hidden-tag">מוסתר</span>' : ''}</span><span class="num">${inList.has(p.id) ? 'כבר במחירון' : escape(p.sku)}</span></label>`).join('')}`).join('');
      };
      const refresh = () => { $('#pk-list').innerHTML = listHtml(); $('#pk-count').textContent = picked.size ? (picked.size === 1 ? 'מוצר אחד נבחר' : `${picked.size} מוצרים נבחרו`) : ''; $('#pk-save').disabled = !picked.size; };
      openModal({title: `הוספת מוצרים ל${details().name}`,
        body: `<div class="inline-fields" style="margin-bottom:12px"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="pk-search" placeholder="חיפוש מוצר או מק״ט" dir="auto"></label><select class="select" id="pk-category" aria-label="קטגוריה"><option value="">כל הקטגוריות</option>${CATEGORIES.map(c => `<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select></div>
          ${others.length ? `<div class="copy-from">${icon('refresh')}<span>או להתחיל מהרשימה של ספק אחר:</span><select class="select select--sm" id="pk-from">${others.map(s => `<option value="${escape(s.id)}">${escape(s.name)} (${new Set(book.prices.filter(r => r.supplierId === s.id && r.active).map(r => r.productId)).size} מוצרים)</option>`).join('')}</select><button class="btn btn--sm" type="button" id="pk-copy">העתקה</button></div>` : ''}
          <div class="picker" id="pk-list"></div>`,
        foot: '<span class="muted" id="pk-count" style="margin-inline-end:auto;align-self:center"></span><button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="pk-save">הוספה למחירון</button>',
        onSubmit: () => {
          const added = [];
          for (const [pid, sizes] of picked) {
            const p = products.get(pid);
            for (const sid of sizes || (p.sizes.length ? p.sizes.map(s => s.id) : [''])) { const k = key(pid, sid); if (!rowOf(k)) { draft.prices[k] = newRow(); added.push(k); } }
          }
          changed(); closeModal();
          filters.query = ''; filters.extra = ''; $('#sv-search').value = ''; $('#sv-extra').value = '';
          renderTable();
          const fresh = new Set(added), first = [...$('#sv-table').querySelectorAll('tr[data-key]')].find(tr => fresh.has(tr.dataset.key))?.querySelector('[data-field="price"]');
          first?.scrollIntoView({block: 'center'}); first?.focus();
          toast(`${picked.size === 1 ? 'מוצר אחד נוסף' : `${picked.size} מוצרים נוספו`}. הקלידו את המחירים ושמרו`);
        }});
      refresh();
      const body = $('#modal-body');
      body.oninput = event => { if (event.target.id === 'pk-search') { query = event.target.value.trim(); refresh(); } };
      body.onchange = event => {
        if (event.target.id === 'pk-category') { category = event.target.value; refresh(); return; }
        const box = event.target.closest('[data-pick]');
        if (box) { if (box.checked) picked.set(box.dataset.pick, null); else picked.delete(box.dataset.pick); refresh(); }
      };
      body.onclick = event => {
        const all = event.target.closest('[data-pick-all]');
        if (all) { [...products.values()].filter(p => p.category === all.dataset.pickAll && !inList.has(p.id)).forEach(p => picked.set(p.id, null)); refresh(); return; }
        if (event.target.closest('#pk-copy')) {
          const from = $('#pk-from').value, sizes = new Map();
          for (const r of book.prices) if (r.supplierId === from && r.active && !inList.has(r.productId)) { if (!sizes.has(r.productId)) sizes.set(r.productId, []); sizes.get(r.productId).push(r.sizeId); }
          sizes.forEach((list, pid) => picked.set(pid, list));
          refresh();
          toast(sizes.size ? `${sizes.size} מוצרים סומנו. המחירים לא מועתקים` : 'כל המוצרים של הספק הזה כבר במחירון');
        }
      };
      setTimeout(() => $('#pk-search')?.focus(), 30);
    }

    /* import: a template for Excel, then paste (or a CSV file) */
    const normal = value => String(value || '').toLowerCase().replace(/[״"׳'`]/g, '').replace(/\s+/g, '').replace(/[×x*]/g, 'x');
    function parseTable(text) {
      text = text.replace(/^﻿/, '');
      const first = text.split(/\r?\n/, 1)[0] || '';
      const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
      const rows = []; let row = [], cell = '', quoted = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
        else if (ch === '"' && !cell) quoted = true;
        else if (ch === sep) { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
        else cell += ch;
      }
      if (cell || row.length) { row.push(cell); rows.push(row); }
      return rows.map(r => r.map(c => c.trim()));
    }
    const parseAmount = value => { const v = String(value || '').replace(/[₪\s]/g, ''); if (!v) return null; return Number(v.replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')); };
    function readImport(text) {
      const rows = parseTable(text), errors = [], items = [];
      const headerAt = rows.findIndex(r => r.some(c => /מק["״']?ט|sku/i.test(c)) && r.some(c => /מחיר/.test(c)));
      if (headerAt < 0) return {items, errors: [{line: 0, message: 'לא נמצאה שורת כותרת עם עמודות מק״ט ומחיר. מדביקים כולל השורה הראשונה של התבנית.'}], tierColumns: []};
      const head = rows[headerAt];
      const find = test => head.findIndex(test);
      const col = {sku: find(c => /מק["״']?ט|sku/i.test(c)), name: find(c => /^(מוצר|שם)/.test(c)), size: find(c => /^(גודל|מידה|נפח)/.test(c)), days: find(c => /ימי ייצור/.test(c)),
        price: find(c => /מחיר/.test(c) && /ספק/.test(c) && !/מ[־\-\s]*\d/.test(c))};
      if (col.price < 0) col.price = find(c => /^מחיר$/.test(c));
      const tierColumns = head.map((c, i) => { const m = c.match(/מ[־\-\s]*(\d+)/); return m && /מחיר|^מ/.test(c) && i !== col.price ? {i, min: Number(m[1])} : null; }).filter(Boolean);
      if (col.price < 0) return {items, errors: [{line: headerAt + 1, message: 'לא נמצאה עמודה "מחיר אצל הספק".'}], tierColumns};
      const bySku = new Map([...products.values()].filter(p => p.sku).map(p => [String(p.sku).trim(), p]));
      const byName = new Map([...products.values()].map(p => [normal(p.name), p]));
      rows.slice(headerAt + 1).forEach((r, index) => {
        const line = headerAt + index + 2, sku = (r[col.sku] || '').trim(), name = col.name >= 0 ? r[col.name] : '';
        const price = parseAmount(r[col.price]), tiers = tierColumns.map(t => ({min: t.min, price: parseAmount(r[t.i])})).filter(t => t.price !== null);
        if (price === null && !tiers.length) return;
        const product = (sku && bySku.get(sku)) || (!sku && name && byName.get(normal(name)));
        if (!product) { errors.push({line, message: sku ? `המק״ט ${sku} לא קיים בקטלוג.` : `המוצר "${name}" לא נמצא בקטלוג.`}); return; }
        let sizeId = '';
        if (product.sizes.length) {
          const wanted = normal(col.size >= 0 ? r[col.size] : '');
          const size = wanted && (product.sizes.find(s => normal(s.label) === wanted) || product.sizes.find(s => normal(s.label).startsWith(wanted) || wanted.startsWith(normal(s.label))));
          if (!size) { errors.push({line, message: wanted ? `אין ${product.sizeLabel || 'גודל'} "${r[col.size]}" ב${product.name}. הקיימים: ${product.sizes.map(s => s.label).join(', ')}.` : `חסר ${product.sizeLabel || 'גודל'} ל${product.name}.`}); return; }
          sizeId = size.id;
        }
        if (price === null || !isAmount(price)) { errors.push({line, message: `המחיר "${r[col.price]}" של ${product.name} אינו תקין.`}); return; }
        if (tiers.some(t => !isAmount(t.price))) { errors.push({line, message: `אחד ממחירי הכמות של ${product.name} אינו תקין.`}); return; }
        const days = col.days >= 0 && r[col.days] ? Number(r[col.days]) : null;
        items.push({k: key(product.id, sizeId), product, sizeId, price: round2(price), tiers: tiers.map(t => ({min: t.min, price: round2(t.price)})), days: Number.isInteger(days) ? days : null});
      });
      return {items, errors, tierColumns};
    }
    function templateRows(onlyList) {
      const mins = [...new Set(listKeys().flatMap(k => rowOf(k).tiers.map(t => t.min)))].filter(Number.isInteger).sort((a, b) => a - b).slice(0, 4);
      const tierMins = mins.length ? mins : [25, 50, 100];
      const inList = new Set(listKeys().map(k => splitKey(k)[0]));
      const list = [...products.values()].filter(p => onlyList ? inList.has(p.id) : !p.hidden || inList.has(p.id)).sort(byCatalog);
      const rows = [];
      for (const p of list) for (const sz of p.sizes.length ? p.sizes : [{id: '', label: ''}]) {
        const r = rowOf(key(p.id, sz.id));
        rows.push([p.sku, p.name, sz.label, sitePrice(p, sz.id), r && isAmount(r.price) ? r.price : '', ...tierMins.map(m => r?.tiers.find(t => t.min === m)?.price ?? ''), r?.productionDays ?? '']);
      }
      return [['מק״ט', 'מוצר', 'גודל', 'מחיר באתר', 'מחיר אצל הספק', ...tierMins.map(m => `מחיר מ־${m}`), 'ימי ייצור'], ...rows];
    }
    function importModal() {
      let result = null;
      openModal({title: `ייבוא מחירון ל${details().name}`,
        body: `<ol class="stepper"><li class="is-on" id="im-s1"><b>1</b>תבנית</li><li id="im-s2"><b>2</b>הדבקה מאקסל</li><li id="im-s3"><b>3</b>בדיקה</li></ol>
          <p>מורידים תבנית עם כל המוצרים, ממלאים באקסל את עמודת "מחיר אצל הספק" ואת מחירי הכמות (את המספר בכותרת אפשר לשנות לכמויות של הספק), ומעתיקים לכאן את כל הטבלה כולל השורה הראשונה.</p>
          <div class="inline-fields" style="margin-bottom:12px"><button class="btn" type="button" id="im-template">${icon('download')}הורדת תבנית</button><label class="switch"><input type="checkbox" id="im-only" ${listKeys().length ? 'checked' : 'disabled'}><span class="switch__track"></span><span class="switch__label">רק מה שכבר במחירון</span></label></div>
          <label class="field">הדבקה מאקסל<textarea class="input textarea paste" id="im-paste" rows="5" dir="auto" placeholder="מסמנים באקסל את הטבלה, מעתיקים ומדביקים כאן"></textarea></label>
          <label class="field" style="margin-top:10px">או קובץ CSV<input class="input" type="file" id="im-file" accept=".csv,.tsv,.txt,text/csv"></label>
          <div id="im-result" style="margin-top:14px"></div>`,
        foot: '<button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="im-apply" disabled>העברה לטבלה</button>',
        onSubmit: () => {
          if (!result?.items.length) return;
          const hasTiers = result.tierColumns.length > 0;
          for (const item of result.items) {
            const current = rowOf(item.k) || newRow();
            setRow(item.k, {...current, price: item.price, tiers: hasTiers ? item.tiers : current.tiers, productionDays: item.days ?? current.productionDays});
          }
          closeModal(); renderTable();
          toast(`${result.items.length} מחירים עברו לטבלה. בדקו ושמרו`);
        }});
      const check = text => {
        result = readImport(text);
        const changedItems = result.items.filter(i => { const was = rowOf(i.k); return !was || was.price !== i.price || (result.tierColumns.length > 0 && !same(was.tiers, i.tiers)); });
        const fresh = result.items.filter(i => !rowOf(i.k)).length;
        $('#im-s1').className = $('#im-s2').className = 'is-done'; $('#im-s1').querySelector('b').innerHTML = $('#im-s2').querySelector('b').innerHTML = icon('check'); $('#im-s3').className = 'is-on';
        $('#im-result').innerHTML = `<div class="import-sum"><span class="badge badge--in">${result.items.length === 1 ? 'מחיר אחד זוהה' : `${result.items.length} מחירים זוהו`}</span>${fresh ? `<span class="badge badge--custom">${fresh === 1 ? 'שורה חדשה אחת במחירון' : `${fresh} שורות חדשות במחירון`}</span>` : ''}${changedItems.length - fresh > 0 ? `<span class="badge badge--custom">${changedItems.length - fresh === 1 ? 'מחיר קיים אחד משתנה' : `${changedItems.length - fresh} מחירים קיימים משתנים`}</span>` : ''}${result.errors.length ? `<span class="badge badge--below">${result.errors.length === 1 ? 'שורה אחת לא זוהתה' : `${result.errors.length} שורות לא זוהו`}</span>` : ''}</div>
          ${changedItems.length ? `<div class="scroll-x"><table class="mini"><thead><tr><th>מק״ט</th><th>מוצר</th><th>מחיר</th></tr></thead><tbody>${changedItems.slice(0, 8).map(i => { const was = rowOf(i.k); return `<tr><td>${escape(i.product.sku)}</td><td>${escape(i.product.name)}${i.sizeId ? ` · ${bidi(sizeOf(i.product, i.sizeId))}` : ''}</td><td>${was && isAmount(was.price) && was.price !== i.price ? `<span class="diff"><s>${ils(was.price)}</s>${icon('chev')}<b>${ils(i.price)}</b></span>` : `<b>${ils(i.price)}</b>`}${i.tiers.length ? ` <span class="muted">· ${escape(tiersText(i))}</span>` : ''}${was ? '' : ' <span class="muted">· חדש</span>'}</td></tr>`; }).join('')}${changedItems.length > 8 ? `<tr><td colspan="3" class="muted">ועוד ${changedItems.length - 8}</td></tr>` : ''}</tbody></table></div>` : ''}
          ${result.errors.length ? `<ul class="history" style="margin-top:10px">${result.errors.slice(0, 20).map(e => `<li><span class="err">${e.line ? `שורה ${e.line}: ` : ''}${escape(e.message)}</span></li>`).join('')}</ul>` : ''}
`;
        $('#im-apply').disabled = !result.items.length;
        $('#im-apply').textContent = result.items.length ? `העברת ${result.items.length} מחירים לטבלה` : 'העברה לטבלה';
      };
      const body = $('#modal-body');
      let timer;
      body.oninput = event => { if (event.target.id === 'im-paste') { clearTimeout(timer); timer = setTimeout(() => event.target.value.trim() ? check(event.target.value) : ($('#im-result').innerHTML = ''), 250); } };
      body.onchange = event => {
        if (event.target.id !== 'im-file' || !event.target.files[0]) return;
        const reader = new FileReader();
        reader.onload = () => { $('#im-paste').value = reader.result; check(reader.result); };
        reader.readAsText(event.target.files[0], 'utf-8');
      };
      body.onclick = event => {
        if (!event.target.closest('#im-template')) return;
        downloadCsv(`מחירון-${details().name.replace(/[\\/:*?"<>|]/g, '')}.csv`, templateRows($('#im-only').checked));
        $('#im-s1').className = 'is-done'; $('#im-s1').querySelector('b').innerHTML = icon('check'); $('#im-s2').className = 'is-on';
      };
    }

    /* bulk update of the visible rows, quantity prices included */
    function bulkModal() {
      const keys = visibleKeys().filter(k => isAmount(rowOf(k).price));
      if (!keys.length) { toast('אין מחירים להעדכן בטבלה המוצגת', true); return; }
      const filtered = filters.query || filters.category || filters.extra;
      const options = () => ({up: $('#bu-dir [aria-pressed="true"]').dataset.dir === 'up', amount: num($('#bu-amount').value), pct: $('#bu-unit [aria-pressed="true"]').dataset.unit === 'pct', round: $('#bu-round').value});
      const roundTo = (v, mode) => mode === 'half' ? Math.round(v * 2) / 2 : mode === 'whole' ? Math.round(v) : round2(v);
      const change = (v, o) => Math.max(.01, roundTo(o.pct ? v * (1 + (o.up ? 1 : -1) * o.amount / 100) : v + (o.up ? 1 : -1) * o.amount, o.round));
      const next = (r, o) => ({...r, price: change(r.price, o), tiers: r.tiers.map(t => isAmount(t.price) ? {...t, price: change(t.price, o)} : t)});
      openModal({title: `עדכון המחירון של ${details().name}`,
        body: `<p>חל על ${keys.length === 1 ? 'מחיר אחד' : `${keys.length} המחירים`} שמוצגים עכשיו בטבלה${filtered ? ' (לפי החיפוש והסינון)' : ''}, כולל מחירי הכמות שלהם. כדי לעדכן רק קטגוריה אחת, מסננים קודם.</p>
          <div class="form-grid">
            <div class="field">כיוון<div class="segmented segmented--wide" id="bu-dir" role="group"><button type="button" data-dir="up" aria-pressed="true">העלאה</button><button type="button" data-dir="down" aria-pressed="false">הורדה</button></div></div>
            <div class="field">בכמה<div class="inline-fields"><input class="input input--qty" id="bu-amount" type="number" min="0" step="0.5" value="5" inputmode="decimal" dir="ltr" aria-label="בכמה"><span class="segmented" id="bu-unit" role="group"><button type="button" data-unit="pct" aria-pressed="true">אחוזים</button><button type="button" data-unit="ils" aria-pressed="false">שקלים</button></span></div></div>
            <label class="field">עיגול<select class="select" id="bu-round"><option value="half">לחצי שקל הקרוב</option><option value="whole">לשקל שלם</option><option value="cents">בלי עיגול (אגורות)</option></select></label>
          </div>
          <div class="preview" id="bu-preview"></div>`,
        foot: '<button class="btn btn--quiet" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="bu-apply">העברה לטבלה</button>',
        onSubmit: () => {
          const o = options();
          if (!(o.amount > 0)) return;
          keys.forEach(k => setRow(k, next(rowOf(k), o)));
          closeModal(); renderTable();
          toast(`${keys.length} מחירים עודכנו בטבלה. בדקו ושמרו`);
        }});
      const preview = () => {
        const o = options(), s = supplierNow();
        if (!(o.amount > 0)) { $('#bu-preview').textContent = 'הזינו בכמה לשנות.'; $('#bu-apply').disabled = true; return; }
        let low = 0, loss = 0;
        const lines = keys.map(k => { const [pid, sid] = splitKey(k), p = products.get(pid), r = rowOf(k), n = next(r, o), pr = profit(p, sid, n, s); if (pr && pr.value < 0) loss++; else if (pr && pr.pct < 25) low++; return [p, sid, r, n]; });
        $('#bu-preview').innerHTML = `<ul>${lines.slice(0, 5).map(([p, sid, r, n]) => `<li><span>${escape(p.name)}${sid ? ` · ${bidi(sizeOf(p, sid))}` : ''}</span><span class="diff"><s>${ils(r.price)}</s>${icon('chev')}<b>${ils(n.price)}</b></span></li>`).join('')}${lines.length > 5 ? `<li><span class="muted">ועוד ${lines.length - 5}</span><span></span></li>` : ''}</ul>${low || loss ? `<p class="hint"><span class="profit profit--${loss ? 'loss' : 'low'}">אחרי העדכון: ${[low ? `${low === 1 ? 'מחיר אחד' : `${low} מחירים`} ברווח נמוך` : '', loss ? `${loss === 1 ? 'מחיר אחד' : `${loss} מחירים`} בהפסד` : ''].filter(Boolean).join(' ו')}.</span></p>` : ''}`;
        $('#bu-apply').disabled = false;
      };
      const body = $('#modal-body');
      body.oninput = body.onchange = preview;
      body.onclick = event => { const b = event.target.closest('#bu-dir [data-dir], #bu-unit [data-unit]'); if (!b) return; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); preview(); };
      preview();
    }

    /* details */
    const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];
    const DEFAULT_HOURS = {0: ['08:00', '17:00'], 1: ['08:00', '17:00'], 2: ['08:00', '17:00'], 3: ['08:00', '17:00'], 4: ['08:00', '17:00'], 5: ['08:00', '13:00']};
    const PAY = {'': 'לא נקבע', transfer: 'העברה בנקאית', bit: 'ביט', check: 'צ׳ק', cash: 'מזומן', other: 'אחר'};
    const TECHNIQUES = ['סובלימציה', 'UV', 'לייזר', 'הדפסה דיגיטלית', 'רקמה', 'DTF', 'הדפסת משי'];
    const FIELD = {name: 'שם העסק', businessId: 'ח״פ', address: 'כתובת', city: 'עיר', website: 'אתר', courier: 'משלוח', courierCost: 'עלות משלוח', courierDays: 'ימי משלוח', hasBags: 'שקיות של דפוס ראובן',
      productionDays: 'ימי ייצור', hours: 'שעות עבודה', maxPerDay: 'מקסימום ליום', vat: 'מע״מ', payMethod: 'אמצעי תשלום', payDetails: 'פרטים לתשלום', minOrder: 'הזמנת מינימום', terms: 'הערות להסכם',
      techniques: 'טכניקות', notesText: 'הערות', status: 'מצב', pausedUntil: 'מושהה עד', priority: 'עדיפות'};
    const fieldText = (k, v) => v === null || v === undefined || v === '' ? '—' : k === 'courier' ? (v === 'own' ? 'שליח משלו' : 'אנחנו אוספים') : k === 'vat' ? VAT_TEXT[v] : k === 'status' ? STATUS[v] : k === 'payMethod' ? PAY[v]
      : k === 'hasBags' ? (v ? 'כן' : 'לא') : k === 'priority' ? ({1: 'מועדף', 0: 'רגילה', '-1': 'אחרון'}[v]) : k === 'hours' ? Object.entries(v).map(([d, s]) => `${DAYS[d]} ${s ? s.join('–') : 'סגור'}`).join(', ')
      : k === 'techniques' ? v.join(', ') || '—' : k === 'courierCost' || k === 'minOrder' ? ils(v) : String(v);
    const input = (k, label, attrs = '', span = false) => `<label class="field"${span ? ' style="grid-column:1/-1"' : ''}>${label}<input class="input" data-d="${k}" value="${escape(details()[k] ?? '')}" ${attrs}></label>`;
    const numberInput = (k, label, attrs = '', money = false) => `<label class="field">${label}${money ? '<span class="money">' : ''}<input class="input${money ? '' : ' input--qty'}" type="number" data-d="${k}" data-number value="${details()[k] ?? ''}" dir="ltr" inputmode="decimal" ${attrs}>${money ? '<span class="money__sym">₪</span></span>' : ''}</label>`;
    const segmented = (k, options) => `<div class="segmented segmented--wide" role="group">${options.map(([v, label]) => `<button type="button" data-dset="${k}" data-value="${escape(String(v))}" aria-pressed="${details()[k] === v}">${label}</button>`).join('')}</div>`;
    function detailsHtml() {
      const d = details(), hours = d.hours || DEFAULT_HOURS;
      return `<div class="settings">
        <section class="card settings__card"><h2>העסק</h2><p>מופיע רק אצלכם. הספק לא רואה את הכרטיס.</p>
          <div class="form-grid">${input('name', 'שם העסק', 'maxlength="100" required')}${input('businessId', 'ח״פ או עוסק מורשה', 'maxlength="20" dir="ltr"')}${input('address', 'כתובת', 'maxlength="150"')}${input('city', 'עיר', 'maxlength="60"')}${input('website', 'אתר', 'maxlength="200" dir="ltr"', true)}</div></section>
        <section class="card settings__card"><h2>אנשי קשר</h2><p>מי שמסומן מקבל את העבודות במייל. בלי אימייל לא תהיה שליחה בשלב 2.</p>
          <div class="contacts-edit">${contacts().map((c, i) => `<div class="contact-edit">
            <div class="contact-edit__head"><label class="radio"><input type="radio" name="sv-receiver" data-c-receiver="${i}" ${c.receivesJobs ? 'checked' : ''}>מקבל העבודות</label><button class="icon-btn icon-btn--sm" type="button" data-c-remove="${i}" aria-label="הסרת ${escape(c.name)}">${icon('trash')}</button></div>
            <label class="field">שם<input class="input" data-c="${i}:name" value="${escape(c.name)}" maxlength="60"></label><label class="field">תפקיד<input class="input" data-c="${i}:role" value="${escape(c.role)}" maxlength="40"></label>
            <label class="field">טלפון<input class="input" type="tel" dir="ltr" inputmode="tel" data-c="${i}:phone" value="${escape(c.phone)}" maxlength="24"></label><label class="field">וואטסאפ (אם שונה)<input class="input" type="tel" dir="ltr" inputmode="tel" data-c="${i}:whatsapp" value="${escape(c.whatsapp)}" maxlength="24"></label>
            <label class="field" style="grid-column:1/-1">אימייל<input class="input" type="email" dir="ltr" data-c="${i}:email" value="${escape(c.email)}" maxlength="254"></label></div>`).join('')}</div>
          <button class="btn btn--sm" type="button" data-c-add style="margin-top:10px">${icon('plus')}איש קשר</button></section>
        <section class="card settings__card"><h2>משלוחים</h2><p>קובע אם הספק מקבל את פרטי הלקוח (שם, כתובת וטלפון) או שאנחנו שולחים שליח לאסוף.</p>
          ${segmented('courier', [['own', 'יש לו שליח משלו'], ['ours', 'אנחנו שולחים שליח']])}
          ${d.courier === 'own' ? `<div class="form-grid" style="margin-top:12px">${numberInput('courierCost', 'עלות משלוח', 'min="0" step="0.5"', true)}${numberInput('courierDays', 'ימי משלוח', 'min="0" max="30" step="1"')}</div>
          <div class="toggle-row" style="margin-top:12px"><span><b>יש אצלו שקיות של דפוס ראובן</b><span class="muted">אורז בהן במקום באריזה שלו</span></span><label class="switch"><input type="checkbox" data-d="hasBags" ${d.hasBags ? 'checked' : ''}><span class="switch__track"></span></label></div>` : ''}</section>
        <section class="card settings__card"><h2>זמנים</h2><p>זמן התשובה של הספק (${duration(book.settings.responseMinutes)} עבודה) נספר רק בשעות האלה. בשבת ובחג לא נשלחות עבודות.</p>
          <div class="form-grid" style="margin-bottom:12px">${numberInput('productionDays', 'ימי ייצור רגילים', 'min="0" max="60" step="1"')}${numberInput('maxPerDay', 'מקסימום יחידות ביום', 'min="1" step="1" placeholder="ללא"')}</div>
          ${d.hours ? '' : '<p class="hint" style="margin:0 0 10px;color:var(--amber)">הצעה, עוד לא נשמרה</p>'}
          <div class="hours">${DAYS.map((name, i) => `<b>${name}</b><label class="switch"><input type="checkbox" data-hday="${i}" ${hours[i] ? 'checked' : ''} aria-label="עובד ביום ${name}"><span class="switch__track"></span></label>${hours[i] ? `<span class="times"><input class="input" type="time" data-hfrom="${i}" value="${hours[i][0]}" aria-label="${name} מ־">–<input class="input" type="time" data-hto="${i}" value="${hours[i][1]}" aria-label="${name} עד"></span>` : '<span class="closed">סגור</span>'}`).join('')}
            <b>שבת</b><span></span><span class="closed">סגור</span></div>
          ${d.hours ? '' : '<button class="btn btn--sm" type="button" data-hours-confirm style="margin-top:12px">' + icon('check') + 'השעות נכונות</button>'}</section>
        <section class="card settings__card"><h2>תשלום</h2><p>משלמים על כל עבודה בנפרד. מעקב "שולם" לכל עבודה נוסף בשלב 3.</p>
          <div class="field">המחירים שלו${segmented('vat', [['before', 'לפני מע״מ'], ['included', 'כולל מע״מ'], ['exempt', 'עוסק פטור']])}</div>
          <div class="form-grid" style="margin-top:12px"><label class="field">איך משלמים<select class="select" data-d="payMethod">${Object.entries(PAY).map(([k, v]) => `<option value="${k}" ${k === d.payMethod ? 'selected' : ''}>${v}</option>`).join('')}</select></label>${numberInput('minOrder', 'הזמנת מינימום', 'min="0" step="1" placeholder="ללא"', true)}
            <label class="field" style="grid-column:1/-1">פרטים לתשלום<textarea class="input textarea" data-d="payDetails" maxlength="500" rows="2">${escape(d.payDetails)}</textarea></label>
            <label class="field" style="grid-column:1/-1">הערות להסכם<textarea class="input textarea" data-d="terms" maxlength="1000" rows="2">${escape(d.terms)}</textarea></label></div></section>
        <section class="card settings__card"><h2>מה הוא עושה</h2><p>לחיפוש ולהחלטות. מה שהוא מייצר בפועל נקבע במחירון.</p>
          <div class="chips">${[...new Set([...TECHNIQUES, ...d.techniques])].map(t => `<button class="chip" type="button" data-tech="${escape(t)}" aria-pressed="${d.techniques.includes(t)}">${escape(t)}</button>`).join('')}</div>
          <label class="field" style="margin-top:12px">הערות<textarea class="input textarea" data-d="notesText" maxlength="2000" rows="3" placeholder="למשל: לא עושה ספלים בגוון ירוק בהיר. מעדיף הזמנות עד 14:00.">${escape(d.notesText)}</textarea></label>
          <div class="form-grid" style="margin-top:12px"><label class="field">עדיפות כשהרווח שווה<select class="select" data-d="priority" data-number>${[[1, 'מועדף'], [0, 'רגילה'], [-1, 'אחרון']].map(([v, l]) => `<option value="${v}" ${v === d.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></section>
        <section class="card settings__card"><h2>מצב</h2><p>ספק מושהה (למשל בחופשה) לא נספר בכיסוי ולא יקבל עבודות. המחירון שלו נשמר.</p>
          ${segmented('status', [['active', 'פעיל'], ['paused', 'מושהה'], ['archived', 'בארכיון']])}
          ${d.status === 'paused' ? `<label class="field" style="margin-top:12px">חוזר בתאריך<input class="input" type="date" data-d="pausedUntil" value="${escape(d.pausedUntil)}" dir="ltr"></label>` : ''}</section>
      </div>`;
    }
    const renderDetails = () => { const el = $('#sv-details'), active = document.activeElement?.closest('#sv-details') ? document.activeElement.dataset : null; el.innerHTML = detailsHtml(); if (active?.d) el.querySelector(`[data-d="${active.d}"]`)?.focus(); };
    const setDetail = (k, v) => setDetails({...details(), [k]: v});
    $('#sv-details').addEventListener('input', event => {
      const el = event.target;
      if (el.dataset.d && el.type !== 'checkbox' && el.tagName !== 'SELECT') setDetail(el.dataset.d, el.dataset.number !== undefined ? (el.value === '' ? null : num(el.value)) : el.value);
      else if (el.dataset.c) { const [i, f] = el.dataset.c.split(':'), list = clone(contacts()); list[i][f] = el.value; setContacts(list); }
      else if (el.dataset.hfrom || el.dataset.hto) { const i = el.dataset.hfrom || el.dataset.hto, h = clone(details().hours || DEFAULT_HOURS); h[i][el.dataset.hfrom ? 0 : 1] = el.value; setDetail('hours', h); }
    });
    $('#sv-details').addEventListener('change', event => {
      const el = event.target;
      if (el.dataset.d && el.type === 'checkbox') setDetail(el.dataset.d, el.checked);
      else if (el.dataset.d && el.tagName === 'SELECT') setDetail(el.dataset.d, el.dataset.number !== undefined ? Number(el.value) : el.value);
      else if (el.dataset.hday) { const h = clone(details().hours || DEFAULT_HOURS); h[el.dataset.hday] = el.checked ? clone(DEFAULT_HOURS[el.dataset.hday]) : null; setDetail('hours', h); renderDetails(); }
      else if (el.dataset.cReceiver) { setContacts(contacts().map((c, i) => ({...c, receivesJobs: i === Number(el.dataset.cReceiver)}))); }
    });
    $('#sv-details').addEventListener('click', event => {
      const t = event.target, set = t.closest('[data-dset]'), tech = t.closest('[data-tech]'), remove = t.closest('[data-c-remove]');
      if (set) { const v = set.dataset.value; setDetail(set.dataset.dset, v); renderDetails(); return; }
      if (tech) { const list = details().techniques, v = tech.dataset.tech; setDetail('techniques', list.includes(v) ? list.filter(x => x !== v) : [...list, v]); renderDetails(); return; }
      if (t.closest('[data-c-add]')) { setContacts([...contacts(), {name: '', role: '', phone: '', whatsapp: '', email: '', receivesJobs: !contacts().length}]); renderDetails(); $('#sv-details').querySelector(`[data-c="${contacts().length - 1}:name"]`)?.focus(); return; }
      if (remove) { const list = contacts().filter((_, i) => i !== Number(remove.dataset.cRemove)); if (list.length && !list.some(c => c.receivesJobs)) list[0] = {...list[0], receivesJobs: true}; setContacts(list); renderDetails(); return; }
      if (t.closest('[data-hours-confirm]')) { setDetail('hours', clone(DEFAULT_HOURS)); renderDetails(); }
    });

    /* notes and history */
    function historyHtml() {
      let day = '';
      const rows = full.history.map(h => {
        const d = date(h.at, {dateStyle: 'full'}), heading = d !== day ? `<li class="history__day">${d}</li>` : '';
        day = d;
        const time = `<time>${date(h.at, {timeStyle: 'short'})}</time>`;
        if (h.kind === 'create') return `${heading}<li><div class="history__top"><b>הספק נוסף</b>${time}</div></li>`;
        if (h.kind === 'rule') return `${heading}<li><div class="history__top"><b>${h.after ? 'הערה קבועה נוספה' : 'הערה קבועה הוסרה'}</b>${time}</div><span${h.after ? '' : ' class="muted"'}>${h.ref && products.get(h.ref) ? `${escape(products.get(h.ref).name)}: ` : ''}${escape(h.after || h.before)}</span></li>`;
        if (h.kind === 'details') return `${heading}<li><div class="history__top"><b>${FIELD[h.ref] || escape(h.ref)}</b>${time}</div><span class="muted">לפני: ${escape(fieldText(h.ref, h.before))}</span><span>אחרי: ${escape(fieldText(h.ref, h.after))}</span></li>`;
        if (h.kind === 'contacts') return `${heading}<li><div class="history__top"><b>אנשי הקשר עודכנו</b>${time}</div><span>${escape((h.after || []).map(c => c.name + (c.receivesJobs ? ' (מקבל העבודות)' : '')).join(', ') || 'אין אנשי קשר')}</span></li>`;
        if (h.kind === 'price') {
          const [pid, sid] = splitKey(h.ref), p = products.get(pid), name = p ? `${p.name}${sid ? ` · ${sizeOf(p, sid)}` : ''}` : h.ref;
          const text = r => `${ils(r.price)}${r.tiers.length ? ` (${tiersText(r)})` : ''}${r.active ? '' : ', לא פעיל'}`;
          return `${heading}<li><div class="history__top"><b>${bidi(name)}</b>${time}</div>${!h.before ? `<span>נוסף למחירון: ${escape(text(h.after))}</span>` : !h.after ? `<span>הוסר מהמחירון <span class="muted">(היה ${escape(text(h.before))})</span></span>` : `<span class="muted">לפני: ${escape(text(h.before))}</span><span>אחרי: ${escape(text(h.after))}</span>`}</li>`;
        }
        return '';
      }).join('');
      return `<div class="settings">
        <section class="card settings__card"><h2>הערות פנימיות</h2><p>רק אצלכם. למשל: מה סוכם בטלפון, ממי לבקש כשיוסי בחופש.</p>
          ${full.notes.length ? `<ul class="notes">${full.notes.map(n => `<li><p>${escape(n.text)}</p><span class="notes__meta">${when(n.at)}<button class="icon-btn icon-btn--sm" type="button" data-note-delete="${n.id}" aria-label="מחיקת ההערה">${icon('trash')}</button></span></li>`).join('')}</ul>` : ''}
          <div class="note-form"><textarea class="input textarea" id="sv-note" rows="2" maxlength="1000" dir="auto" placeholder="הערה חדשה"></textarea><button class="btn btn--sm" type="button" data-note-add>${icon('plus')}הוספת הערה</button></div></section>
        ${rulesHtml()}
        <section class="card settings__card" id="sv-jobs"><h2>עבודות</h2><p class="muted">טוען…</p></section>
        <section class="card settings__card"><h2>היסטוריה</h2><p>כל שמירה נרשמת כאן: מחירים, פרטים ואנשי קשר.</p><ul class="history">${rows || '<li>עדיין אין שינויים.</li>'}</ul></section></div>`;
    }
    // what goes with every job to this supplier: for all its products, or for one of them
    function rulesHtml() {
      const mine = [...new Set(listKeys().map(k => splitKey(k)[0]))].map(id => products.get(id)).filter(Boolean).sort(byCatalog);
      return `<section class="card settings__card" id="sv-rules"><h2>קבוע בכל עבודה</h2>
        ${full.rules?.length ? `<ul class="notes">${full.rules.map(r => `<li><p>${r.productId ? `<b>${escape(products.get(r.productId)?.name || r.productId)}</b>: ` : ''}${escape(r.text)}</p><span class="notes__meta">${r.productId ? '' : 'כל המוצרים · '}${when(r.createdAt)}<button class="icon-btn icon-btn--sm" type="button" data-rule-delete="${r.id}" aria-label="מחיקת ההערה">${icon('trash')}</button></span></li>`).join('')}</ul>` : ''}
        <div class="rule-form"><select class="select" id="sv-rule-product" aria-label="מוצר"><option value="">כל המוצרים</option>${mine.map(p => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('')}</select>
          <input class="input" id="sv-rule-text" maxlength="300" dir="rtl" aria-label="ההערה" placeholder="למשל: PDF עם סימני חיתוך"><button class="btn btn--sm" type="button" data-rule-add>${icon('plus')}הוספה</button></div></section>`;
    }
    $('#sv-history').addEventListener('click', async event => {
      const add = event.target.closest('[data-note-add]'), remove = event.target.closest('[data-note-delete]');
      const ruleAdd = event.target.closest('[data-rule-add]'), ruleDelete = event.target.closest('[data-rule-delete]');
      try {
        if (ruleAdd) {
          const text = $('#sv-rule-text').value.trim();
          if (!text) { $('#sv-rule-text').focus(); return; }
          ruleAdd.disabled = true;
          useFull(await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/rule`, {productId: $('#sv-rule-product').value, text}), false);
          toast('נשמר. יצורף לכל עבודה');
          return;
        }
        if (ruleDelete) {
          useFull(await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/rule-delete`, {ruleId: Number(ruleDelete.dataset.ruleDelete)}), false);
          toast('ההערה הוסרה');
          return;
        }
        if (add) {
          const text = $('#sv-note').value.trim();
          if (!text) { $('#sv-note').focus(); return; }
          add.disabled = true;
          useFull(await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/note`, {text}), false);
          toast('ההערה נשמרה');
        } else if (remove) {
          useFull(await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/note-delete`, {noteId: Number(remove.dataset.noteDelete)}), false);
          toast('ההערה נמחקה');
        }
      } catch (error) { toast(error.message, true); if (add) add.disabled = false; if (ruleAdd) ruleAdd.disabled = false; }
    });

    /* review and save */
    function reviewModal() {
      const errors = Object.entries(draft.prices).filter(([, r]) => r && rowError(r));
      if (errors.length) {
        openModal({title: 'יש מחירים לתיקון', body: `<p>תקנו את השורות האלה לפני השמירה:</p><ul class="history">${errors.map(([k, r]) => { const [pid, sid] = splitKey(k), p = products.get(pid); return `<li><b>${escape(p.name)}${sid ? ` · ${bidi(sizeOf(p, sid))}` : ''}</b><span class="err">${escape(rowError(r))}</span></li>`; }).join('')}</ul>`,
          foot: '<button class="btn btn--primary" type="button" data-close>חזרה לתיקון</button>', onSubmit: () => {}});
        return;
      }
      if (draft.details && !draft.details.name.trim()) { toast('מלאו שם עסק', true); return; }
      const describe = r => !r ? 'הוסר' : `${isAmount(r.price) ? ils(r.price) : '—'}${r.tiers.length ? ` · ${tiersText(r)}` : ''}${r.active ? '' : ' · לא פעיל'}`;
      const priceRows = Object.entries(draft.prices).map(([k, r]) => { const [pid, sid] = splitKey(k), p = products.get(pid), was = baseRow(k); return `<tr><td>${escape(p?.name || pid)}${sid && p ? ` · ${bidi(sizeOf(p, sid))}` : ''}</td><td class="muted">${was ? escape(describe(entry(was))) : 'חדש'}</td><td><b>${escape(describe(r))}</b></td></tr>`; }).join('');
      const detailRows = detailChanges().map(k => `<tr><td>${FIELD[k] || k}</td><td class="muted">${escape(fieldText(k, base.details[k]))}</td><td><b>${escape(fieldText(k, draft.details[k]))}</b></td></tr>`).join('') + (draft.contacts ? `<tr><td>אנשי קשר</td><td class="muted">${escape(base.contacts.map(c => c.name).join(', ') || '—')}</td><td><b>${escape(draft.contacts.map(c => c.name).join(', ') || '—')}</b></td></tr>` : '');
      openModal({title: 'בדיקה לפני שמירה', body: `<p>${editCount() === 1 ? 'שינוי אחד יישמר' : `${editCount()} שינויים יישמרו`} בכרטיס של ${escape(details().name)}.</p><div class="scroll-x"><table class="mini"><thead><tr><th></th><th>לפני</th><th>אחרי</th></tr></thead><tbody>${detailRows}${priceRows}</tbody></table></div>`,
        foot: `<button class="btn" type="button" data-close>חזרה לעריכה</button><button class="btn btn--primary" type="submit" id="sv-save">${icon('check')}שמירה</button>`,
        onSubmit: save});
    }
    async function save() {
      const button = $('#sv-save');
      button.disabled = true; button.textContent = 'שומר…';
      try {
        const body = {revision: full.supplier.revision}, savedKeys = Object.keys(draft.prices);
        if (draft.details) body.details = draft.details;
        if (draft.contacts) body.contacts = draft.contacts;
        if (Object.keys(draft.prices).length) body.prices = Object.fromEntries(Object.entries(draft.prices).map(([k, r]) => [k, r && entry(r)]));
        const result = await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}`, body);
        draft = {details: null, contacts: null, prices: {}};
        local.remove(draftKey);
        closeModal();
        await loadBook().catch(() => {});
        useFull(result);
        markSaved(savedKeys);
        toast(result.changed === 1 ? 'נשמר. שינוי אחד עודכן' : `נשמר. ${result.changed} שינויים עודכנו`);
      } catch (error) {
        closeModal();
        toast(error.status === 409 ? 'הספק עודכן בינתיים בחלון אחר. טענו את הדף מחדש: השינויים שלכם שמורים בדפדפן ויוצעו לשחזור' : error.message, true);
      }
    }
    $('#sv-discard').addEventListener('click', () => {
      const n = editCount();
      openModal({title: 'ביטול השינויים', body: `<p>${n === 1 ? 'השינוי שלא נשמר יימחק' : `${n} השינויים שלא נשמרו יימחקו`}.</p>`, foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--primary" type="submit">ביטול השינויים</button>',
        onSubmit: () => { draft = {details: null, contacts: null, prices: {}}; local.remove(draftKey); closeModal(); closeDrawer(); renderAll(); }});
    });
    $('#sv-review').addEventListener('click', reviewModal);

    function renderRestore() {
      const saved = local.get(draftKey), el = $('#sv-restore');
      const count = saved?.draft ? Object.keys(saved.draft.prices || {}).length + (saved.draft.details ? 1 : 0) + (saved.draft.contacts ? 1 : 0) : 0;
      el.innerHTML = count && !editCount() ? `<div class="restore">${icon('history')}<span>${count === 1 ? 'שינוי אחד' : `${count} שינויים`} מ־${date(new Date(saved.at).toISOString(), {dateStyle: 'short', timeStyle: 'short'})} ${count === 1 ? 'לא נשמר. הוא שמור' : 'לא נשמרו. הם שמורים'} בדפדפן הזה.</span><button class="btn btn--sm" type="button" data-restore="yes">שחזור</button><button class="btn btn--sm btn--quiet" type="button" data-restore="no">מחיקה</button></div>` : '';
    }
    $('#sv-restore').addEventListener('click', event => {
      const b = event.target.closest('[data-restore]');
      if (!b) return;
      if (b.dataset.restore === 'yes') {
        const saved = local.get(draftKey).draft;
        draft = {details: saved.details || null, contacts: saved.contacts || null, prices: Object.fromEntries(Object.entries(saved.prices || {}).filter(([k]) => products.has(splitKey(k)[0])).map(([k, r]) => [k, r && {...r, price: r.price ?? NaN, tiers: (r.tiers || []).map(t => ({min: t.min, price: t.price ?? NaN}))}]))};
        changed(); renderAll(); toast('השינויים שוחזרו. בדקו ושמרו');
      } else { local.remove(draftKey); $('#sv-restore').innerHTML = ''; }
    });

    // "נשמר ✓" next to each price that was just saved, for a few seconds
    function markSaved(keys) {
      for (const k of keys) {
        const tr = $(`#sv-table tr[data-key="${CSS.escape(k)}"]`);
        if (!tr) continue;
        tr.classList.add('is-saved');
        tr.querySelector('.c-cost').insertAdjacentHTML('beforeend', `<span class="saved-tag">${icon('check')}נשמר</span>`);
      }
      setTimeout(() => document.querySelectorAll('#sv-table tr.is-saved').forEach(tr => { tr.classList.remove('is-saved'); tr.querySelector('.saved-tag')?.remove(); }), 6000);
    }
    function renderAll() {
      chrome(); renderRestore(); renderTable();
      $('#sv-details').innerHTML = detailsHtml();
      $('#sv-history').innerHTML = historyHtml();
      renderJobsCard();
    }
    // this supplier's jobs (newest first) and what is still owed to it
    let supplierJobs = null;
    function renderJobsCard() {
      const el = $('#sv-jobs');
      if (!el || !supplierJobs) return;
      const st = book.stats?.[supplierId], owedJobs = supplierJobs.filter(j => j.flags.unpaid), owed = owedJobs.reduce((sum, j) => sum + j.supplierTotal + (j.carrier === 'supplier' ? j.shippingCost || 0 : 0), 0);
      el.innerHTML = `<h2>עבודות</h2><p>${statsHtml(st).replace('class="sub"', 'class="muted"')}${owedJobs.length ? ` · <b>לתשלום: ${money(owed)}</b> על ${owedJobs.length === 1 ? 'עבודה אחת' : `${owedJobs.length} עבודות`}` : ''}</p>`
        + (supplierJobs.length ? `<div class="scroll-x"><table class="mini"><thead><tr><th>עבודה</th><th>הזמנה</th><th>לספק</th><th>מצב</th><th>תשלום</th></tr></thead><tbody>${supplierJobs.slice(0, 30).map(j => `<tr><td>${j.number}<span class="sub">${dayMonth(j.sentAt || j.createdAt)}</span></td><td><a class="link" href="/admin#${encodeURIComponent(j.orderId)}"><bdi dir="ltr">${j.order?.number ? `#${j.order.number}` : escape(j.orderId)}</bdi></a></td><td>${money(j.supplierTotal)}</td><td><span class="job-status job-status--${j.status}">${JOB[j.status]}</span></td><td>${j.paid ? `שולם ${dayMonth(j.paid.at)}` : j.flags.unpaid ? '<b>לא שולם</b>' : '—'}</td></tr>`).join('')}</tbody></table></div><p class="hint"><a class="link" href="/admin/suppliers/jobs">לכל העבודות</a></p>` : '<p class="muted">עוד לא נשלחו לו עבודות.</p>');
    }
    function useFull(result, all = true) {
      full = result;
      base = {details: Object.fromEntries(Object.keys(FIELD).map(k => [k, full.supplier[k]])), contacts: full.supplier.contacts, prices: new Map(full.prices.map(r => [key(r.productId, r.sizeId), r]))};
      if (all) renderAll(); else { chrome(); $('#sv-history').innerHTML = historyHtml(); renderJobsCard(); }
    }
    // the supplier's permanent link to all its jobs: copied, sent on WhatsApp, or replaced (the old one stops working)
    async function portalModal(rotate = false) {
      try {
        const {link} = await api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/portal`, {rotate});
        const c = contacts().find(x => x.receivesJobs) || contacts()[0], phone = c?.whatsapp || c?.phone || '';
        const text = `שלום${c?.name ? ` ${c.name}` : ''}, זה הקישור הקבוע לכל העבודות שלך מ${'דפוס ראובן'}: ${link}`;
        openModal({title: `קישור לכל העבודות של ${details().name}`, body: `<label class="field">הקישור<input class="input" id="sv-portal-link" value="${escape(link)}" readonly dir="ltr"></label>`,
          foot: `<button class="btn btn--quiet" type="button" id="sv-portal-rotate">קישור חדש</button>${phone ? `<a class="btn" href="${escape(`${waHref(phone)}?text=${encodeURIComponent(text)}`)}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}<button class="btn btn--primary" type="submit">${icon('copy')}העתקה</button>`,
          onSubmit: async () => { toast(await copyText(link) ? 'הקישור הועתק' : link); closeModal(); }});
        $('#sv-portal-rotate').addEventListener('click', () => { if (confirm('הקישור הנוכחי יפסיק לעבוד. ליצור קישור חדש?')) portalModal(true); });
        if (rotate) toast('נוצר קישור חדש. הקודם כבר לא עובד');
      } catch (error) { toast(error.message, true); }
    }
    root.addEventListener('click', event => {
      const t = event.target, tabButton = t.closest('[data-tab]'), go = t.closest('[data-goto]');
      if (t.closest('#sv-portal')) { portalModal(); return; }
      if (tabButton || go) { tab = (tabButton || go).dataset.tab || go.dataset.goto; history.replaceState(null, '', tab === 'prices' ? location.pathname : `#${tab}`); chrome(); return; }
      if (t.closest('#sv-add') || t.closest('[data-empty="add"]')) { pickerModal(); return; }
      if (t.closest('#sv-import') || t.closest('[data-empty="import"]')) { importModal(); return; }
      if (t.closest('#sv-bulk')) { bulkModal(); return; }
      const tr = t.closest('#sv-table tr[data-key]');
      if (!tr) return;
      const action = t.closest('[data-action]')?.dataset.action;
      if (action === 'open') openProduct(splitKey(tr.dataset.key)[0]);
      if (action === 'remove') { const k = tr.dataset.key; if (baseRow(k)) setRow(k, null); else { delete draft.prices[k]; changed(); } renderTable(); }
    });
    root.addEventListener('change', event => { if (event.target.id === 'sv-status') { setDetail('status', event.target.value); renderDetails(); } });
    let timer;
    root.addEventListener('input', event => { if (event.target.id === 'sv-search') { clearTimeout(timer); timer = setTimeout(() => { filters.query = event.target.value.trim(); renderTable(); }, 120); } });
    root.addEventListener('change', event => {
      if (event.target.id === 'sv-category') { filters.category = event.target.value; renderTable(); }
      if (event.target.id === 'sv-extra') { filters.extra = event.target.value; renderTable(); }
    });
    window.addEventListener('beforeunload', event => { if (full && editCount()) { event.preventDefault(); event.returnValue = ''; } });
    api('/api/admin/jobs').then(result => { supplierJobs = result.jobs.filter(j => j.supplierId === supplierId); renderJobsCard(); }).catch(() => {});
    Promise.all([loadBook(), api(`/api/admin/suppliers/${encodeURIComponent(supplierId)}`)]).then(([, result]) => {
      useFull(result);
      if (location.hash === '#import') { history.replaceState(null, '', location.pathname); importModal(); }
    }).catch(error => { $('#sv-head').innerHTML = ''; $('#sv-card').innerHTML = empty(error.status === 404 ? 'הספק לא נמצא' : 'לא ניתן לטעון את הספק', `${escape(error.message)} <a class="link" href="/admin/suppliers">לרשימת הספקים</a>`); });
  }

  if (page === 'list') listPage(); else if (page === 'matrix') matrixPage(); else if (page === 'jobs') jobsPage(); else supplierPage();
})();
