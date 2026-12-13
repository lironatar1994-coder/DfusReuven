/* /supplier/<link>: one permanent page per supplier with all its jobs from Dfus Reuven, open first: what waits for its
   answer, what is in the works, what went out, and what was paid. Each row opens the job's own page. No login: the link
   is the key, and Michal can replace it from the supplier's card. It shows only what the job pages show. */
(() => {
  const token = location.pathname.split('/')[2] || '';
  const root = document.getElementById('portal');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const money = value => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2}).format(value || 0);
  const shortDay = d => new Date(d + 'T12:00:00').toLocaleDateString('he-IL', {weekday: 'short', day: 'numeric', month: 'numeric'});
  const when = iso => new Date(iso).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit'});
  const icon = name => `<svg class="ic" aria-hidden="true"><use href="#a-${name}"/></svg>`;
  const digits = phone => String(phone || '').replace(/\D/g, '');
  const STATUS = {sent: 'מחכה לתשובה שלך', offered: 'הצעת מחיר', accepted: 'בעבודה', shipped: 'נמסרה לשליח', ready: 'מוכנה לאיסוף', done: 'הושלמה', declined: 'לא אפשרית', cancelled: 'בוטלה'};
  const TONE = {sent: 'offered', offered: 'offered', accepted: 'accepted', shipped: 'accepted', ready: 'accepted', done: 'done', declined: 'declined', cancelled: 'cancelled'};
  const GROUPS = [['wait', 'מחכות לתשובה שלך', j => j.status === 'sent'], ['offer', 'הצעות מחיר ששלחת', j => j.status === 'offered'], ['work', 'בעבודה', j => j.status === 'accepted'],
    ['out', 'יצאו', j => ['shipped', 'ready'].includes(j.status)], ['closed', 'הושלמו ובוטלו', j => ['done', 'declined', 'cancelled'].includes(j.status)]];
  // what each row says next to its status: the answer deadline, the ready day, the pickup hours, the payment
  function detail(j) {
    if (j.status === 'sent') return j.respondBy ? `${j.revision > 1 ? 'עודכנה · ' : ''}תשובה עד ${when(j.respondBy)}` : '';
    if (j.status === 'offered') return `הצעת ${money(j.offer)} במקום ${money(j.total)}`;
    if (j.status === 'accepted') return j.readyBy ? `מוכן עד ${shortDay(j.readyBy)}` : j.neededBy ? `צריך עד ${shortDay(j.neededBy)}` : '';
    if (j.status === 'ready') return j.pickup ? `שליח ${shortDay(j.pickup.day)}, <bdi dir="ltr">${escape(j.pickup.from)}–${escape(j.pickup.to)}</bdi>` : 'שליח בדרך';
    if (['shipped', 'done'].includes(j.status)) return j.paid ? `שולם ${shortDay(j.paid.at)}` : j.invoice ? 'החשבונית התקבלה' : 'עוד לא שולם';
    return '';
  }
  // the group's title already says the status; the chip shows only where a group mixes them
  const row = (j, chip) => `<li><a class="portal-job" href="${escape(j.link)}">
      <span class="portal-job__no num">${j.number}</span>
      <span class="portal-job__main"><b>${escape(j.items.map(i => `${i.name} ${i.pack || `×${i.quantity}`}`).join(', '))}</b><span class="sub">${detail(j)}</span></span>
      <span class="portal-job__side">${chip ? `<span class="job-status job-status--${TONE[j.status]}">${STATUS[j.status]}</span>` : ''}<span class="sub num">${money(j.total)}</span></span>${icon('chev')}</a></li>`;
  function render(data) {
    const jobs = data.jobs, owed = jobs.filter(j => ['accepted', 'shipped', 'ready', 'done'].includes(j.status) && !j.paid);
    document.title = `העבודות של ${data.supplier.name} | דפוס ראובן`;
    root.innerHTML = `<header class="jobpage__head"><img src="/assets/brand/logo.svg" alt="דפוס ראובן" width="150" height="32"></header>
      <div class="job-title"><h1>העבודות שלך</h1><p class="muted">${escape(data.supplier.name)}</p></div>
      <div class="portal-kpis"><span><b class="num">${jobs.filter(j => j.status === 'sent').length}</b>מחכות לתשובה</span><span><b class="num">${jobs.filter(j => j.status === 'accepted').length}</b>בעבודה</span><span><b class="num">${money(owed.reduce((s, j) => s + j.due, 0))}</b>לתשלום לך</span></div>
      ${jobs.length ? GROUPS.map(([key, title, test]) => { const list = jobs.filter(test); if (!list.length) return '';
        const body = `<ul class="portal-list">${list.map(j => row(j, ['out', 'closed'].includes(key))).join('')}</ul>`;
        return key === 'closed' ? `<details class="card portal-group"><summary><h2>${title} <span class="muted">(${list.length})</span></h2></summary>${body}</details>` : `<section class="card portal-group portal-group--${key}"><h2>${title} <span class="muted">(${list.length})</span></h2>${body}</section>`; }).join('')
        : '<div class="empty"><b>אין עבודות כרגע</b></div>'}
      <section class="card"><h2>שאלה לדפוס ראובן</h2><div class="job-ask"><a class="btn btn--sm btn--quiet" href="tel:${escape(digits(data.shop.phone))}">${icon('phone')}<bdi>${escape(data.shop.phone)}</bdi></a>${data.shop.whatsapp ? `<a class="btn btn--sm btn--quiet" href="https://wa.me/${escape(digits(data.shop.whatsapp))}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}</div></section>`;
  }
  const load = () => fetch(`/api/supplier/${token}`, {cache: 'no-store'}).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'לא ניתן לטעון את העבודות');
    render(data);
  });
  load().catch(error => { root.innerHTML = `<header class="jobpage__head"><img src="/assets/brand/logo.svg" alt="דפוס ראובן" width="150" height="32"></header><div class="empty"><b>${escape(error.message)}</b>אם קיבלתם את הקישור מדפוס ראובן, התקשרו אלינו ונשלח שוב.</div>`; });
  // fresh when the supplier comes back to the tab
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load().catch(() => {}); });
})();
