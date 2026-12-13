/* /admin/reports: sales, payments, visits (the funnel), products, suppliers, profit, cities and gaps for a date range. Each tab exports to Excel.
   The numbers come from /api/admin/reports (lib/reports.mjs); cancelled orders count only as cancelled. */
(() => {
  if (!location.pathname.startsWith('/admin/reports')) return;
  const {$, escape, bidi, money, date, icon, api, downloadCsv, duration, emptyState} = window.DRA;
  const root = $('#view-reports');
  const CATEGORIES = window.DR_CATEGORIES || [];
  const local = {get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } }};
  const TABS = [['sales', 'מכירות'], ['payments', 'תשלומים'], ['visits', 'ביקורים'], ['products', 'מוצרים'], ['suppliers', 'ספקים'], ['profit', 'רווחיות'], ['cities', 'ערים'], ['gaps', 'חוסרים']];
  const PRESETS = [['7', '7 ימים'], ['30', '30 ימים'], ['month', 'החודש'], ['lastmonth', 'החודש שעבר'], ['90', '90 ימים'], ['year', 'השנה']];
  const DELIVERY = {pickup: 'איסוף מהדפוס', standard: 'משלוח רגיל', express: 'משלוח מהיר'};
  const SOURCE = {site: 'מהאתר', phone: 'בטלפון', whatsapp: 'בוואטסאפ', shop: 'בחנות'};
  const JOB = {sent: 'נשלח לספק', accepted: 'אושר, בייצור', shipped: 'נמסר לשליח', ready: 'מוכן לאיסוף', done: 'הושלם'};
  const STATUS = {request_saved: 'חדשה', in_review: 'בטיפול', ready: 'מוכנה', completed: 'הושלמה', cancelled: 'בוטלה'};
  const today = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  // the same ranges as lib/reports.mjs rangeOf
  function rangeOf(preset) {
    const t = today();
    if (preset === '7') return [addDays(t, -6), t];
    if (preset === '90') return [addDays(t, -89), t];
    if (preset === 'month') return [`${t.slice(0, 7)}-01`, t];
    if (preset === 'lastmonth') { const end = addDays(`${t.slice(0, 7)}-01`, -1); return [`${end.slice(0, 7)}-01`, end]; }
    if (preset === 'year') return [`${t.slice(0, 4)}-01-01`, t];
    return [addDays(t, -29), t];
  }
  let tab = TABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'sales';
  let preset = local.get('dr-report-range') || '30', [from, to] = rangeOf(preset), data = null, productsView = 'top', profitView = 'orders';
  const dm = day => date(day + 'T12:00:00', {day: 'numeric', month: 'numeric'});
  const dmy = day => date(day + 'T12:00:00', {day: 'numeric', month: 'numeric', year: '2-digit'});
  const pct = v => v === null || v === undefined ? '—' : `${v}%`;
  const minutes = m => m === null ? '—' : m < 1440 ? duration(m) : `${Math.round(m / 144) / 10} ימים`;
  // print products (business cards, flyers) are not in the gift categories
  const categoryName = id => id === 'print' ? 'מוצרי דפוס' : id === 'custom' ? 'פריטים חופשיים' : CATEGORIES.find(c => c.id === id)?.name || 'אחר';
  const pricesLink = r => r.category === 'print' ? '/admin/prices' : `/admin/prices/gifts?q=${encodeURIComponent(r.name)}`;
  const kpis = (...tiles) => `<div class="kpis kpis--flat">${tiles.join('')}</div>`;
  const kpi = (label, value, hint = '', dot = 'none') => `<div class="kpi"><span class="kpi__label"><i class="dot dot--${dot}"></i>${label}</span><span class="kpi__value">${value}</span>${hint ? `<span class="kpi__hint">${hint}</span>` : ''}</div>`;
  const empty = emptyState;
  const share = (value, max) => `<span class="rp-share"><i style="width:${max ? Math.max(2, Math.round(value / max * 100)) : 0}%"></i></span>`;
  // an order: the short number to say on the phone (the DR- id when there is none)
  const orderLink = (id, number) => `<a class="link" href="/admin#${encodeURIComponent(id)}"><bdi dir="ltr">${number ? `#${number}` : escape(id)}</bdi></a>`;
  // the sales chart's scale: a round top value split in four ("₪2,000", "15 אלף")
  const niceTop = max => { if (max <= 0) return 100; const step = 10 ** Math.floor(Math.log10(max / 4)); return [1, 2, 2.5, 5, 10].find(u => u * step * 4 >= max) * step * 4; };
  const axisMoney = v => v >= 10000 ? `${Math.round(v / 100) / 10} אלף` : money(v);
  const profitCell = (v, margin) => v === null ? '<span class="muted">אין נתון</span>' : `<span class="profit profit--${v < 0 ? 'loss' : margin !== null && margin < 25 ? 'low' : 'ok'}">${v < 0 ? `הפסד ${money(-v)}` : money(v)}${margin !== null && v >= 0 ? ` <small>${margin}%</small>` : ''}</span>`;

  root.innerHTML = `
    <header class="page-head"><div><h1>דוחות</h1></div>
      <div class="actions"><button class="btn" type="button" id="rp-export">${icon('download')}ייצוא לאקסל</button></div></header>
    <div class="card rp-range"><span class="segmented" role="group" aria-label="טווח">${PRESETS.map(([k, label]) => `<button type="button" data-preset="${k}">${label}</button>`).join('')}</span>
      <span class="rp-dates"><label class="sr-only" for="rp-from">מתאריך</label><input class="input" type="date" id="rp-from" dir="ltr"><span class="muted">עד</span><label class="sr-only" for="rp-to">עד תאריך</label><input class="input" type="date" id="rp-to" dir="ltr"></span></div>
    <div class="card"><div class="tabs tabs--grid" role="tablist" aria-label="סוג הדוח" id="rp-tabs"></div><div id="rp-body" class="rp-body" role="tabpanel"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div></div>`;

  /* ---------- tabs ---------- */
  function salesHtml() {
    const s = data.sales;
    if (!s.orders && !s.cancelled) return empty('אין הזמנות בטווח הזה', 'נסו טווח ארוך יותר.');
    const max = Math.max(...s.periods.map(p => p.revenue), 1), top = niceTop(max), label = p => s.unit === 'month' ? date(p.key + '-01T12:00:00', {month: 'short', year: '2-digit'}) : s.unit === 'week' ? `מ־${dm(p.key)}` : dm(p.key);
    const every = Math.max(1, Math.ceil(s.periods.length / 12)), best = s.periods.reduce((a, b) => b.revenue > a.revenue ? b : a, s.periods[0]);
    return `${kpis(kpi('הזמנות', s.orders, s.cancelled ? `ועוד ${s.cancelled} שבוטלו` : '', 'request_saved'), kpi('הכנסות', money(s.revenue), 'כולל מע״מ ומשלוח', 'in'), kpi('ממוצע להזמנה', money(Math.round(s.average)), '', 'custom'), s.design ? kpi('עבודה גרפית', money(s.design), 'שעות שאושרו', 'custom') : kpi('יחידות', s.units, '', 'below'))}
      <section class="rp-section"><h2>הכנסות ${{day: 'לפי יום', week: 'לפי שבוע', month: 'לפי חודש'}[s.unit]}</h2>
        <div class="rp-plot"><div class="rp-axis" aria-hidden="true">${[0, .25, .5, .75, 1].map(f => `<span style="bottom:${f * 100}%">${axisMoney(f * top)}</span>`).join('')}</div>
        <div class="rp-chart" role="img" aria-label="הכנסות ${{day: 'לפי יום', week: 'לפי שבוע', month: 'לפי חודש'}[s.unit]}: סך הכול ${money(s.revenue)}, הכי גבוה ${escape(label(best))} עם ${money(best.revenue)}. הפירוט המלא בטבלה למטה.">${s.periods.map((p, i) => `<div class="rp-col"><i style="height:${p.revenue / top * 100}%"><b class="rp-tip">${escape(label(p))}<br>${money(p.revenue)} · ${p.orders === 1 ? 'הזמנה אחת' : `${p.orders} הזמנות`}</b></i><span>${i % every === 0 ? escape(label(p)) : ''}</span></div>`).join('')}</div></div>
</section>
      ${s.suite?.orders || s.addressing?.orders ? `<section class="rp-section"><h2>סטים והדפסת כתובות</h2><div class="rp-split">${s.suite?.orders ? `<span><b class="num">${s.suite.orders}</b> הזמנות בסט · מכירות ${money(s.suite.revenue)} · הנחה ${money(s.suite.discount)}</span>` : ''}${s.addressing?.orders ? `<span><b class="num">${s.addressing.envelopes}</b> מעטפות עם כתובת · ${money(s.addressing.revenue)}</span>` : ''}</div></section>` : ''}
      ${s.sources?.some(x => x.source !== 'site' && x.orders) ? `<section class="rp-section"><h2>מאיפה הגיעו ההזמנות</h2><div class="rp-split">${s.sources.filter(x => x.orders).map(x => `<span><b class="num">${x.orders}</b> ${SOURCE[x.source]} · ${money(x.revenue)}</span>`).join('')}</div></section>` : ''}
      ${s.cancelReasons?.length ? `<section class="rp-section"><h2>למה בוטלו</h2><div class="rp-split">${s.cancelReasons.map(x => `<span><b class="num">${x.orders}</b> ${escape(x.reason)}</span>`).join('')}</div></section>` : ''}
      <section class="rp-section"><h2>איך הלקוחות קיבלו</h2><div class="rp-split">${s.delivery.map(d => `<span><b class="num">${d.orders}</b> ${DELIVERY[d.delivery]}</span>`).join('')}</div></section>
      <section class="rp-section"><h2>פירוט</h2><div class="scroll-x"><table class="mini rp-table" aria-label="הכנסות לפי תקופה"><thead><tr><th>${{day: 'יום', week: 'שבוע', month: 'חודש'}[s.unit]}</th><th>הזמנות</th><th>הכנסות</th><th>ממוצע</th></tr></thead><tbody>${s.periods.filter(p => p.orders).reverse().map(p => `<tr><td>${escape(label(p))}</td><td class="num">${p.orders}</td><td class="num">${money(p.revenue)}</td><td class="num">${money(Math.round(p.revenue / p.orders))}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">אין הזמנות</td></tr>'}</tbody></table></div></section>`;
  }
  const METHOD = {cash: 'מזומן', bit: 'ביט', card: 'אשראי', transfer: 'העברה', other: 'אחר'};
  function paymentsHtml() {
    const p = data.payments, max = Math.max(...p.methods.map(m => m.amount), 1), owed = p.unpaid.rows;
    const since = iso => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d < 1 ? 'היום' : d === 1 ? 'אתמול' : `לפני ${d} ימים`; };
    if (!p.count && !owed.length) return empty('לא סומנו תשלומים בטווח הזה', 'נסו טווח ארוך יותר.');
    return `${kpis(kpi('התקבל', money(p.received), p.count === 1 ? 'הזמנה אחת' : `${p.count} הזמנות`, 'in'), kpi('עוד לא שולם', money(p.unpaid.amount), owed.length ? `${owed.length} מוכנות או שנמסרו` : 'הכול שולם', owed.length ? 'above' : 'none'))}
      ${p.count ? `<section class="rp-section"><h2>לפי אמצעי תשלום</h2><div class="rp-list">${p.methods.filter(m => m.orders).map(m => `<div class="rp-row"><span>${METHOD[m.method]}</span>${share(m.amount, max)}<b class="num">${money(m.amount)}</b><span class="muted num">${m.orders === 1 ? 'הזמנה אחת' : `${m.orders} הזמנות`} · ${Math.round(m.amount / (p.received || 1) * 100)}%</span></div>`).join('')}</div></section>` : ''}
      ${owed.length ? `<section class="rp-section"><h2>מוכנות ולא שולמו (${owed.length})</h2><div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>הזמנה</th><th>לקוח</th><th>מצב</th><th>מחכה</th><th>סכום</th></tr></thead><tbody>${owed.slice(0, 100).map(o => `<tr><td>${orderLink(o.orderId, o.number)}</td><td data-label="לקוח">${escape(o.customer)}</td><td data-label="מצב">${STATUS[o.status] || ''}</td><td data-label="מחכה">${since(o.since)}</td><td class="num rp-card__end">${money(o.amount)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      ${p.count ? `<section class="rp-section"><h2>תשלומים שהתקבלו (${p.count})</h2><div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>תאריך</th><th>הזמנה</th><th>לקוח</th><th>איך</th><th>סכום</th></tr></thead><tbody>${p.rows.slice(0, 100).map(r => `<tr><td>${dmy(r.paidAt.slice(0, 10))}</td><td data-label="הזמנה">${orderLink(r.orderId, r.number)}</td><td data-label="לקוח">${escape(r.customer)}</td><td data-label="איך">${METHOD[r.method] || ''}</td><td class="num rp-card__end">${money(r.amount)}</td></tr>`).join('')}</tbody></table></div>${p.count > 100 ? `<p class="hint muted">מוצגים 100 מתוך ${p.count}. הייצוא לאקסל כולל את כולם.</p>` : ''}</section>` : ''}`;
  }
  /* visits: the storefront counts each step once per browser tab and day (lib/stats.mjs), from 20/10/2026 */
  const FROM_SOURCE = {search: 'חיפוש (גוגל ודומיו)', ads: 'פרסום ממומן', social: 'רשתות חברתיות', whatsapp: 'וואטסאפ', direct: 'ישירות', other: 'אתרים אחרים'};
  const STEP = [['visit', 'ביקרו באתר'], ['product', 'צפו במוצר'], ['cart', 'הוסיפו לסל'], ['checkout', 'הגיעו לתשלום'], ['orders', 'הזמינו']];
  function visitsHtml() {
    const f = data.funnel;
    if (!f || !f.visit) return empty('אין ביקורים בטווח הזה', 'הספירה התחילה ב־20.10.2026.');
    const of = n => f.visit ? Math.round(n / f.visit * 1000) / 10 : 0, maxSource = Math.max(...f.sources.map(x => x.visits), 1);
    const rows = STEP.map(([k, label], i) => { const prev = i ? f[STEP[i - 1][0]] : 0, kept = i && prev ? Math.min(100, Math.round(f[k] / prev * 100)) : null;
      return `<div class="rp-row rp-funnel"><span>${label}</span>${share(f[k], f.visit)}<b class="num">${f[k]}</b><span class="muted num">${i ? `${of(f[k])}%${kept !== null ? ` · ${kept}% מהשלב הקודם` : ''}` : ''}</span></div>`; }).join('');
    return `${kpis(kpi('ביקורים', f.visit, '', 'request_saved'), kpi('הזמינו באתר', f.orders, `${of(f.orders)}% מהביקורים`, 'in'), kpi('הוסיפו לסל', f.cart, `${of(f.cart)}% מהביקורים`, 'custom'), kpi('לא סיימו', Math.max(0, f.checkout - f.orders), 'הגיעו לתשלום ולא הזמינו', 'below'))}
      <section class="rp-section"><h2>מביקור להזמנה</h2><div class="rp-list">${rows}</div></section>
      ${f.sources.length ? `<section class="rp-section"><h2>מאיפה הגיעו</h2><div class="rp-list">${f.sources.sort((a, b) => b.visits - a.visits).map(x => `<div class="rp-row"><span>${FROM_SOURCE[x.source] || x.source}</span>${share(x.visits, maxSource)}<b class="num">${x.visits}</b><span class="muted num">${of(x.visits)}%</span></div>`).join('')}</div></section>` : ''}
      ${f.misses?.length ? `<section class="rp-section"><h2>חיפשו ולא מצאו</h2><div class="rp-misses">${f.misses.map(m => `<span class="rp-miss"><bdi>${escape(m.words)}</bdi><b class="num">${m.count}</b></span>`).join('')}</div></section>` : ''}
      ${f.products.length ? `<section class="rp-section"><h2>מוצרים</h2><div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>מוצר</th><th>צפיות</th><th>הוספות לסל</th><th>הזמנות</th></tr></thead><tbody>${f.products.slice(0, 40).map(r => `<tr><td>${escape(r.name)}${r.views >= 15 && !r.orders ? ' <span class="badge badge--below">נצפה ולא הוזמן</span>' : ''}</td><td class="num" data-label="צפיות">${r.views}</td><td class="num" data-label="הוספות לסל">${r.carts}</td><td class="num" data-label="הזמנות">${r.orders}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  }
  function productsHtml() {
    const p = data.products;
    if (!p.rows.length) return empty('לא הוזמנו מוצרים בטווח הזה', 'נסו טווח ארוך יותר.') + notOrderedHtml(p);
    const rows = productsView === 'top' ? p.rows.slice(0, 50) : [...p.rows].reverse().slice(0, 50), maxUnits = Math.max(...p.rows.map(r => r.units)), maxCat = Math.max(...p.categories.map(c => c.revenue), 1);
    return `${kpis(kpi('מוצרים שהוזמנו', p.rows.length, `מתוך ${p.rows.length + p.notOrdered.length} באתר`, 'in'), kpi('יחידות', p.rows.reduce((s, r) => s + r.units, 0), '', 'below'), kpi('לא הוזמנו בכלל', p.notOrdered.length, 'בטווח הזה', 'above'))}
      <section class="rp-section"><h2>לפי קטגוריה</h2><div class="rp-list">${p.categories.map(c => `<div class="rp-row"><span>${escape(categoryName(c.category))}</span>${share(c.revenue, maxCat)}<b class="num">${money(c.revenue)}</b><span class="muted num">${c.units} יח׳</span></div>`).join('')}</div></section>
      <section class="rp-section"><h2>מוצרים <span class="segmented" role="group"><button type="button" data-pview="top" aria-pressed="${productsView === 'top'}">הכי נמכרים</button><button type="button" data-pview="bottom" aria-pressed="${productsView === 'bottom'}">הכי פחות</button></span></h2>
        <div class="scroll-x"><table class="mini rp-table"><thead><tr><th>#</th><th>מוצר</th><th>יחידות</th><th>הזמנות</th><th>הכנסות</th><th>חלק מההכנסות</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="muted num">${productsView === 'top' ? i + 1 : p.rows.length - i}</td><td><a class="link" href="${pricesLink(r)}">${escape(r.name)}</a><span class="sub">${escape(categoryName(r.category))}</span></td><td class="num">${share(r.units, maxUnits)} ${r.units}${r.category === 'print' ? ' <span class="muted">חב׳</span>' : ''}</td><td class="num">${r.orders}</td><td class="num">${money(r.revenue)}</td><td class="num">${r.share}%</td></tr>`).join('')}</tbody></table></div>
        ${p.rows.length > 50 ? `<p class="hint muted">מוצגים 50 מתוך ${p.rows.length}. הייצוא לאקסל כולל את כולם.</p>` : ''}</section>${notOrderedHtml(p)}`;
  }
  const notOrderedHtml = p => p.notOrdered.length ? `<section class="rp-section"><details class="rp-details"><summary>לא הוזמנו בכלל בטווח הזה (${p.notOrdered.length})</summary><ul class="rp-names">${p.notOrdered.map(n => `<li>${escape(n.name)} <span class="muted">· ${escape(categoryName(n.category))}</span></li>`).join('')}</ul></details></section>` : '';
  function suppliersHtml() {
    const s = data.suppliers, rows = s.rows.filter(r => r.jobs);
    if (!s.rows.length) return empty('עוד אין ספקים', '<a class="link" href="/admin/suppliers">מוסיפים ספקים ומחירונים</a>, והדוח מתמלא כשנשלחות עבודות.');
    const totals = rows.reduce((t, r) => ({jobs: t.jobs + r.jobs, amount: t.amount + r.amount, unpaid: t.unpaid + r.unpaid}), {jobs: 0, amount: 0, unpaid: 0});
    return `${kpis(kpi('עבודות שנשלחו', totals.jobs, `ל־${rows.length} ספקים`, 'request_saved'), kpi('עלות עבודות שאושרו', money(totals.amount), 'כולל משלוח של הספק', 'custom'), kpi('עוד לא שולם', money(totals.unpaid), `${s.unpaid.length} עבודות שאושרו`, 'below'))}
      <section class="rp-section"><h2>ספקים</h2><div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>ספק</th><th>עבודות</th><th>אישרו</th><th>לא יכלו</th><th>לא ענו</th><th>באיחור</th><th>זמן תגובה</th><th>לתשלום</th><th>שולם</th><th>לא שולם</th></tr></thead>
        <tbody>${s.rows.map(r => `<tr${r.jobs ? '' : ' class="is-base"'}><td><a class="link" href="/admin/suppliers/${encodeURIComponent(r.supplierId)}">${escape(r.name)}</a></td><td class="num" data-label="עבודות">${r.jobs}</td><td class="num" data-label="אישרו">${pct(r.acceptRate)}</td><td class="num" data-label="לא יכלו">${r.declined}</td><td class="num" data-label="לא ענו">${r.timedOut}</td><td class="num" data-label="באיחור">${r.late}</td><td class="num" data-label="זמן תגובה">${minutes(r.responseMinutes)}</td><td class="num" data-label="לתשלום">${money(r.amount)}</td><td class="num" data-label="שולם">${money(r.paid)}</td><td class="num rp-card__end">${r.unpaid ? `<b>${money(r.unpaid)}</b><span class="sub">לא שולם</span>` : money(0)}</td></tr>`).join('')}</tbody></table></div></section>
      ${s.unpaid.length ? `<section class="rp-section"><h2>עבודות שעוד לא שולמו (${s.unpaid.length})</h2><div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>עבודה</th><th>ספק</th><th>הזמנה</th><th>מצב</th><th>סכום</th></tr></thead><tbody>${s.unpaid.map(j => `<tr><td>עבודה ${j.number}<span class="sub">${dmy(j.createdAt.slice(0, 10))}</span></td><td data-label="ספק">${escape(j.supplier)}</td><td data-label="הזמנה">${orderLink(j.orderId, j.orderNumber)}</td><td data-label="מצב">${JOB[j.status] || ''}</td><td class="num rp-card__end"><b>${money(j.amount)}</b></td></tr>`).join('')}</tbody></table></div><p class="hint"><a class="link" href="/admin/suppliers/jobs">לסימון תשלום בלוח העבודות</a></p></section>` : ''}`;
  }
  function profitHtml() {
    const p = data.profit;
    if (!p.orders.length) return empty('אין הזמנות בטווח הזה', 'נסו טווח ארוך יותר.');
    const head = `${kpis(kpi('הכנסות בלי מע״מ', money(p.net), `${p.counted} הזמנות בחישוב`, 'in'), kpi('עלות ספקים', money(p.cost), 'בלי מע״מ', 'custom'), kpi('משלוחים לספקים', money(p.shipping), '', 'below'), kpi('רווח', p.profit < 0 ? `הפסד ${money(-p.profit)}` : money(p.profit), p.margin !== null ? `<bdi dir="ltr">${p.margin}%</bdi> מההכנסות` : '', p.profit < 0 ? 'above' : 'in'))}
      <p class="hint muted rp-note">${p.fromJobs} מעבודות שאושרו · ${p.counted - p.fromJobs} לפי הערכה${p.uncounted ? ` · ${p.uncounted} בלי ספק` : ''}</p>`;
    const byOrder = `<div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>הזמנה</th><th>לקוח</th><th>הכנסה בלי מע״מ</th><th>ספק</th><th>עלות</th><th>משלוח</th><th>רווח</th></tr></thead><tbody>${p.orders.map(o => `<tr><td>${orderLink(o.orderId, o.number)}<span class="sub">${dmy(o.createdAt.slice(0, 10))} · ${STATUS[o.status] || ''}</span></td><td data-label="לקוח">${escape(o.customer)}</td><td class="num" data-label="הכנסה בלי מע״מ">${money(o.net)}</td><td data-label="ספק">${o.source === 'none' ? '<span class="muted">אין ספק</span>' : `<span>${escape(o.supplier)} <span class="muted">· ${o.source === 'job' ? 'לפי העבודה' : 'הערכה'}</span></span>`}</td><td class="num" data-label="עלות">${o.cost === null ? '—' : money(o.cost)}</td><td class="num" data-label="משלוח">${o.shipping === null ? '—' : money(o.shipping)}</td><td class="rp-card__end">${profitCell(o.profit, o.margin)}</td></tr>`).join('')}</tbody></table></div>`;
    const byProduct = `<div class="scroll-x"><table class="mini rp-table rp-cards"><thead><tr><th>מוצר</th><th>יחידות</th><th>הכנסה בלי מע״מ</th><th>עלות ספקים</th><th>רווח</th></tr></thead><tbody>${p.products.map(r => `<tr><td>${escape(r.name)}</td><td class="num" data-label="יחידות">${r.units}</td><td class="num" data-label="הכנסה בלי מע״מ">${money(r.net)}</td><td class="num" data-label="עלות ספקים">${r.cost === null ? '<span class="muted">חסר מחיר ספק</span>' : money(r.cost)}</td><td class="rp-card__end">${profitCell(r.profit, r.margin)}</td></tr>`).join('')}</tbody></table></div>`;
    return `${head}<section class="rp-section"><h2>רווח <span class="segmented" role="group"><button type="button" data-fview="orders" aria-pressed="${profitView === 'orders'}">לפי הזמנה</button><button type="button" data-fview="products" aria-pressed="${profitView === 'products'}">לפי מוצר</button></span></h2>${profitView === 'orders' ? byOrder : byProduct}</section>`;
  }
  function citiesHtml() {
    const c = data.cities;
    if (!c.length) return empty('אין הזמנות בטווח הזה', 'נסו טווח ארוך יותר.');
    const max = Math.max(...c.map(r => r.orders)), shipped = c.filter(r => r.city !== 'איסוף מהדפוס');
    return `${kpis(kpi('ערים', shipped.filter(r => r.city !== 'לא ידוע').length, 'עם משלוח', 'in'), kpi('איסוף מהדפוס', c.find(r => r.city === 'איסוף מהדפוס')?.orders || 0, 'הזמנות', 'custom'), kpi('העיר המובילה', escape(shipped[0]?.city || '—'), shipped[0] ? `${shipped[0].orders} הזמנות` : '', 'below'))}
      <section class="rp-section"><h2>מאיפה מגיעות ההזמנות</h2><div class="rp-list">${c.map(r => `<div class="rp-row"><span>${escape(r.city)}</span>${share(r.orders, max)}<b class="num">${r.orders}</b><span class="muted num">${r.share}% · ${money(r.revenue)}</span></div>`).join('')}</div>
</section>`;
  }
  function gapsHtml() {
    const g = data.gaps;
    return `${kpis(kpi('בלי ספק', g.counts.none, 'מוצרים באתר', 'above'), kpi('ספק אחד בלבד', g.counts.one, 'בלי גיבוי', 'below'), kpi('עם גיבוי', g.counts.ok, 'שני ספקים או יותר', 'in'))}
      <section class="rp-section"><h2>הוזמנו בטווח ואין להם גיבוי (${g.ordered.length})</h2>${g.ordered.length ? `<div class="scroll-x"><table class="mini rp-table"><thead><tr><th>מוצר</th><th>הזמנות</th><th>יחידות</th><th>ספקים</th></tr></thead><tbody>${g.ordered.map(r => `<tr><td>${escape(r.name)}</td><td class="num">${r.orders}</td><td class="num">${r.units}</td><td>${r.suppliers ? '<span class="badge badge--below">ספק אחד</span>' : '<span class="badge badge--above">אין ספק</span>'}</td></tr>`).join('')}</tbody></table></div><p class="hint"><a class="link" href="/admin/suppliers/matrix">להוספת ספקים במוצר מול ספק</a></p>` : '<p class="muted">לכל מה שהוזמן יש לפחות שני ספקים.</p>'}</section>
      <section class="rp-section"><h2>הזמנות פתוחות שאין להן ספק אחד לכל הסל (${g.orders.length})</h2>${g.orders.length ? `<div class="scroll-x"><table class="mini rp-table"><thead><tr><th>הזמנה</th><th>לקוח</th><th>אין ספק ל</th><th>מכינים רק חלק</th></tr></thead><tbody>${g.orders.map(o => `<tr><td>${orderLink(o.orderId, o.number)}<span class="sub">${dmy(o.createdAt.slice(0, 10))}</span></td><td>${escape(o.customer)}</td><td>${escape(o.uncovered.join(', ') || '—')}</td><td class="muted">${escape(o.partial.join(', ') || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">לכל ההזמנות הפתוחות יש ספק שמכין את כל הסל.</p>'}</section>`;
  }
  const RENDER = {sales: salesHtml, payments: paymentsHtml, visits: visitsHtml, products: productsHtml, suppliers: suppliersHtml, profit: profitHtml, cities: citiesHtml, gaps: gapsHtml};

  function render() {
    document.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === preset)));
    $('#rp-from').value = from; $('#rp-to').value = to;
    $('#rp-tabs').innerHTML = TABS.map(([k, label]) => `<button class="tab" type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${label}</button>`).join('');
    if (data) $('#rp-body').innerHTML = RENDER[tab]();
  }
  async function load() {
    $('#rp-body').innerHTML = '<div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div>';
    render();
    try { data = await api(`/api/admin/reports?from=${from}&to=${to}`); render(); }
    catch (error) { $('#rp-body').innerHTML = empty('לא ניתן לטעון את הדוח', escape(error.message), '<button class="btn" type="button" data-retry>ניסיון נוסף</button>'); }
  }
  // the export writes the whole table of the open tab (not only what is on screen)
  function exportTab() {
    if (!data) return;
    const name = `report-${tab}-${from}-${to}.csv`, d = data;
    const rows = {
      sales: () => [['תקופה', 'הזמנות', 'הכנסות'], ...d.sales.periods.map(p => [p.key, p.orders, p.revenue])],
      visits: () => d.funnel ? [['שלב', 'מספר'], ...STEP.map(([k, label]) => [label, d.funnel[k]]), [], ['מקור', 'ביקורים'], ...d.funnel.sources.map(x => [FROM_SOURCE[x.source] || x.source, x.visits]), [], ['יום', ...STEP.slice(0, 4).map(([, l]) => l)], ...d.funnel.days.map(x => [x.day, x.visit, x.product, x.cart, x.checkout]), [], ['מוצר', 'צפיות', 'הוספות לסל', 'הזמנות'], ...d.funnel.products.map(r => [r.name, r.views, r.carts, r.orders]), [], ['חיפשו ולא מצאו', 'פעמים'], ...(d.funnel.misses || []).map(m => [m.words, m.count])] : [],
      payments: () => [['אמצעי תשלום', 'הזמנות', 'סכום'], ...d.payments.methods.map(m => [METHOD[m.method], m.orders, m.amount]), [], ['תאריך', 'הזמנה', 'מזהה', 'לקוח', 'איך', 'סכום'], ...d.payments.rows.map(r => [r.paidAt.slice(0, 10), r.number || '', r.orderId, r.customer, METHOD[r.method] || '', r.amount]), [], ['לא שולמו'], ['הזמנה', 'מזהה', 'לקוח', 'טלפון', 'מצב', 'מאז', 'סכום'], ...d.payments.unpaid.rows.map(o => [o.number || '', o.orderId, o.customer, o.phone, STATUS[o.status] || '', o.since.slice(0, 10), o.amount])],
      products: () => [['מוצר', 'קטגוריה', 'יחידות', 'הזמנות', 'הכנסות', 'אחוז מההכנסות'], ...d.products.rows.map(r => [r.name, categoryName(r.category), r.units, r.orders, r.revenue, r.share]), [], ['לא הוזמנו'], ...d.products.notOrdered.map(n => [n.name, categoryName(n.category)])],
      suppliers: () => [['ספק', 'עבודות', 'אחוז אישור', 'לא יכלו', 'לא ענו', 'באיחור', 'זמן תגובה בדקות', 'לתשלום', 'שולם', 'לא שולם'], ...d.suppliers.rows.map(r => [r.name, r.jobs, r.acceptRate ?? '', r.declined, r.timedOut, r.late, r.responseMinutes ?? '', r.amount, r.paid, r.unpaid])],
      profit: () => profitView === 'orders' ? [['הזמנה', 'מזהה', 'תאריך', 'לקוח', 'הכנסה בלי מע״מ', 'ספק', 'מקור', 'עלות', 'משלוח', 'רווח', 'אחוז'], ...d.profit.orders.map(o => [o.number || '', o.orderId, o.createdAt.slice(0, 10), o.customer, o.net, o.supplier, {job: 'עבודה', estimate: 'הערכה', none: 'אין ספק'}[o.source], o.cost ?? '', o.shipping ?? '', o.profit ?? '', o.margin ?? ''])]
        : [['מוצר', 'יחידות', 'הכנסה בלי מע״מ', 'עלות ספקים', 'רווח', 'אחוז'], ...d.profit.products.map(r => [r.name, r.units, r.net, r.cost ?? '', r.profit ?? '', r.margin ?? ''])],
      cities: () => [['עיר', 'הזמנות', 'אחוז', 'הכנסות'], ...d.cities.map(c => [c.city, c.orders, c.share, c.revenue])],
      gaps: () => [['מוצר', 'הזמנות', 'יחידות', 'ספקים'], ...d.gaps.ordered.map(r => [r.name, r.orders, r.units, r.suppliers]), [], ['הזמנה', 'לקוח', 'אין ספק ל', 'מכינים רק חלק'], ...d.gaps.orders.map(o => [o.orderId, o.customer, o.uncovered.join('; '), o.partial.join('; ')])],
    }[tab]();
    downloadCsv(name, rows);
  }
  root.addEventListener('click', event => {
    const t = event.target, p = t.closest('[data-preset]'), tb = t.closest('[data-tab]'), pv = t.closest('[data-pview]'), fv = t.closest('[data-fview]');
    if (p) { preset = p.dataset.preset; local.set('dr-report-range', preset); [from, to] = rangeOf(preset); load(); }
    else if (tb) { tab = tb.dataset.tab; history.replaceState(null, '', tab === 'sales' ? location.pathname : `#${tab}`); render(); }
    else if (pv) { productsView = pv.dataset.pview; render(); }
    else if (fv) { profitView = fv.dataset.fview; render(); }
    else if (t.closest('#rp-export')) exportTab();
    else if (t.closest('[data-retry]')) load();
  });
  root.addEventListener('change', event => {
    if (event.target.id !== 'rp-from' && event.target.id !== 'rp-to') return;
    const f = $('#rp-from').value, e = $('#rp-to').value;
    if (!f || !e || f > e) return;
    from = f; to = e; preset = 'custom'; load();
  });
  load();
})();
