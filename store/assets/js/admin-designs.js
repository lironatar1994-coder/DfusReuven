/* /admin/designs: every line Michal designs (phase 4, 16/10/2026): the "עיצוב אישי" way of a print product and the
   logo product. Per design: the customer's brief, the hours ahead (sent on WhatsApp with the customer's private link,
   approved there), the sketches and the customer's answers. Data from /api/admin/designs (lib/designs.mjs). */
(() => {
  const {$, escape, money, date, icon, api, toast, openDrawer, closeDrawer, copyText, emptyState} = window.DRA;
  const STATUS = {new: 'חדש', estimate: 'מחכה לאישור השעות', working: 'בעבודה', proof: 'סקיצה אצל הלקוח', changes: 'ביקשו תיקון', approved: 'אושר', cancelled: 'בוטל'};
  const OPEN = ['new', 'estimate', 'working', 'proof', 'changes'], SHOP_TURN = ['new', 'working', 'changes'];
  // the count beside "עיצובים" on every admin page: the designs that wait on the shop
  const setCount = list => {
    const n = list.filter(d => SHOP_TURN.includes(d.status)).length, badge = $('#count-designs'); if (!badge) return;
    const grew = n > Number(badge.textContent || 0) && !badge.hidden; badge.hidden = !n; badge.textContent = String(n);
    if (grew) { badge.classList.remove('is-bump'); void badge.offsetWidth; badge.classList.add('is-bump'); }
  };
  if (!location.pathname.startsWith('/admin/designs')) { api('/api/admin/designs').then(r => setCount(r.designs)).catch(() => {}); return; }

  const root = $('#view-designs');
  const fileUrl = f => `/files/${encodeURIComponent(f.id)}?token=${encodeURIComponent(f.token)}`;
  const waHref = (phone, text) => { const d = String(phone || '').replace(/\D/g, ''); return `https://wa.me/${d.startsWith('0') ? `972${d.slice(1)}` : d}?text=${encodeURIComponent(text)}`; };
  const hoursText = h => h === .5 ? 'חצי שעה' : h === 1 ? 'שעה אחת' : h === 2 ? 'שעתיים' : `${h} שעות`;
  const link = d => `${location.origin}/proof/${d.token}`;
  const orderNo = d => d.orderNumber ? `#${d.orderNumber}` : d.orderId;
  const optionsOf = d => Object.keys(d.item.options || {}).filter(k => k.endsWith('Label') && d.item.options[k]).map(k => d.item.options[k]);
  const greet = d => `שלום${d.customer.name ? ` ${String(d.customer.name).trim()}` : ''},`;
  const estimateText = d => `${greet(d)} לגבי העיצוב של ${d.item.name} (הזמנה ${orderNo(d)}): העבודה הגרפית צפויה לקחת ${hoursText(d.hours)}, ${money(d.cost)}. לאישור: ${link(d)}`;
  const proofText = d => `${greet(d)} ${d.rounds.length > 1 ? 'הסקיצה המתוקנת' : 'הסקיצה'} של ${d.item.name} מוכנה. אפשר לראות ולאשר כאן: ${link(d)}`;
  const tile = f => /^image\//.test(f.type || '') ? `<a href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${escape(f.name || '')}" loading="lazy"></a>` : `<a class="file-tile" href="${fileUrl(f)}" target="_blank" rel="noopener">${icon('file')}<b>PDF</b></a>`;
  const chip = s => `<span class="design-status design-status--${s}">${STATUS[s] || s}</span>`;
  const FILTERS = [['open', 'פתוחים', d => OPEN.includes(d.status)], ['mine', 'מחכים לי', d => SHOP_TURN.includes(d.status)], ['approved', 'אושרו', d => d.status === 'approved'], ['all', 'הכל', () => true]];
  let data = [], filter = 'open', openId = null;

  root.innerHTML = `<header class="page-head"><h1>עיצובים</h1></header><div class="segmented" role="group" aria-label="סינון" id="ds-filter"></div><div class="card" id="ds-list"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div>`;
  function render() {
    $('#ds-filter').innerHTML = FILTERS.map(([key, label, test]) => `<button type="button" data-filter="${key}" aria-pressed="${filter === key}">${label} <span class="num">${data.filter(test).length}</span></button>`).join('');
    const list = data.filter(FILTERS.find(([key]) => key === filter)[2]);
    $('#ds-list').innerHTML = !data.length ? emptyState('עוד אין עיצובים', '', `<a class="btn" href="/admin">${icon('inbox')}להזמנות</a>`)
      : !list.length ? emptyState('אין עיצובים בקבוצה הזו', '', '<button class="btn" type="button" data-filter="all">הכל</button>')
      : `<table class="table designs-table"><thead><tr><th>לקוח</th><th>מה מעצבים</th><th>מצב</th><th>שעות</th><th>עודכן</th></tr></thead><tbody>${list.map(d => `
        <tr class="ds-row${SHOP_TURN.includes(d.status) ? ' is-attention' : ''}" data-open="${escape(d.id)}" tabindex="0"><td><b>${escape(d.customer.name || 'ללא שם')}</b><span class="sub"><bdi dir="ltr">${escape(orderNo(d))}</bdi></span></td>
          <td>${escape(d.item.name)}<span class="sub">${escape([d.item.print?.style, ...optionsOf(d)].filter(Boolean).join(' · '))}</span></td>
          <td>${chip(d.status)}</td><td class="num">${d.hours ? `${hoursText(d.hours)}<span class="sub">${money(d.cost)}</span>` : '<span class="muted">—</span>'}</td>
          <td>${window.DRA.when(d.updatedAt)}</td></tr>`).join('')}</tbody></table>`;
    setCount(data);
  }

  function drawer(d) {
    openId = d.id;
    const closed = ['approved', 'cancelled'].includes(d.status), canHours = ['new', 'estimate'].includes(d.status);
    const hourly = d.hourly || 100, sketchNow = ['working', 'changes'].includes(d.status);
    const brief = `<section class="section"><h3>הבקשה</h3><p class="design-meta">${chip(d.status)}<a class="link" href="/admin#${encodeURIComponent(d.orderId)}">הזמנה <bdi dir="ltr">${escape(orderNo(d))}</bdi></a>${d.item.designOnly ? '' : `<span class="muted">${escape(String(d.item.quantity))} ${escape(optionsOf(d).join(' · '))}</span>`}</p>
      ${d.item.print?.style ? `<p><b>${escape(d.item.print.style)}</b></p>` : ''}${d.item.print?.brief ? `<p class="message print-brief">${escape(d.item.print.brief)}</p>` : ''}
      ${d.item.files.length ? `<div class="originals"><h4>קבצים שהלקוח צירף (${d.item.files.length})</h4><ul>${d.item.files.map(f => `<li>${tile(f)}</li>`).join('')}</ul></div>` : ''}</section>`;
    const hours = !canHours && !d.hours ? '' : `<section class="section"><h3>שעות העבודה</h3>
      ${d.hours ? `<p class="design-hours"><b>${hoursText(d.hours)} · ${money(d.cost)}</b>${d.hoursApprovedAt ? `<span class="pill pill--done">${icon('check')}הלקוח אישר</span>` : d.status === 'estimate' ? '<span class="pill pill--open">מחכה ללקוח</span>' : ''}</p>` : ''}
      ${canHours ? `<div class="inline-fields"><label class="field">שעות<input class="input input--qty" type="number" min="0.5" max="200" step="0.5" inputmode="decimal" id="ds-hours" value="${d.hours ?? ''}"></label>
        <output class="ds-cost num" id="ds-cost" for="ds-hours" data-hourly="${hourly}">${d.hours ? money(d.hours * hourly) : ''}</output>
        <button class="btn btn--primary" type="button" data-estimate${d.customer.phone ? '' : ' disabled'}>${icon('chat')}שליחת ההצעה בוואטסאפ</button></div>` : ''}</section>`;
    // a sketch: the main step once the hours are agreed; before that, or as a corrected one, behind its own heading
    const sketchBody = `<div class="ds-files"><input type="file" id="ds-files" multiple accept="image/jpeg,image/png,image/webp,application/pdf" hidden>
        <button class="btn" type="button" data-pick>${icon('upload')}בחירת קבצים</button><span class="muted" id="ds-chosen"></span></div>
      <label class="field">הערה ללקוח <small>(לא חובה)</small><textarea class="input textarea" id="ds-note" rows="2" maxlength="1000" dir="auto"></textarea></label>
      <button class="btn btn--primary" type="button" data-proof${d.customer.phone ? '' : ' disabled'}>${icon('chat')}שליחת הסקיצה בוואטסאפ</button>`;
    const sketch = closed ? '' : sketchNow ? `<section class="section"><h3>${d.rounds.length ? 'סקיצה חדשה' : 'סקיצה'}</h3>${sketchBody}</section>`
      : `<details class="section ds-later"><summary><h3>${d.status === 'proof' ? 'סקיצה מתוקנת' : 'סקיצה בלי הצעת שעות'}</h3></summary>${sketchBody}</details>`;
    const rounds = d.rounds.length ? `<section class="section"><h3>סקיצות (${d.rounds.length})</h3>${d.rounds.map((r, i) => `<div class="design-round"><p class="muted">סקיצה ${i + 1} · ${date(r.at, {day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'})}</p>
      <div class="originals"><ul>${r.files.map(f => `<li>${tile(f)}</li>`).join('')}</ul></div>${r.note ? `<p class="message">${escape(r.note)}</p>` : ''}
      ${r.answer === 'approved' ? `<p class="pill pill--done">${icon('check')}${r.by === 'shop' ? 'אושרה בטלפון' : 'הלקוח אישר'}</p>` : r.answer === 'changes' ? `<p class="design-change"><b>תיקון:</b> ${escape(r.comment)}</p>` : i === d.rounds.length - 1 && d.status === 'proof' ? '<p class="pill pill--open">מחכה ללקוח</p>' : ''}</div>`).reverse().join('')}</section>` : '';
    openDrawer({title: `${escape(d.item.name)} · ${escape(d.customer.name || '')}`, body: brief + hours + sketch + rounds,
      foot: `<button class="btn" type="button" data-copy>${icon('copy')}הקישור ללקוח</button>${!closed && d.rounds.length ? `<button class="btn" type="button" data-status="approved">${icon('check')}הלקוח אישר בטלפון</button>` : ''}${d.status === 'estimate' ? `<button class="btn" type="button" data-status="working">השעות אושרו בטלפון</button>` : ''}${closed ? '' : `<button class="btn btn--quiet" type="button" data-status="cancelled">ביטול העיצוב</button>`}`,
      onClose: () => { openId = null; if (location.hash) history.replaceState(null, '', location.pathname); }});
    history.replaceState(null, '', `#${d.id}`);
  }
  const replace = design => { data = data.map(x => x.id === design.id ? design : x); render(); if (openId === design.id) drawer(design); };
  const post = (d, body) => api(`/api/admin/designs/${encodeURIComponent(d.id)}`, body).then(r => { replace(r.design); return r.design; });
  const upload = file => fetch('/api/uploads', {method: 'POST', headers: {'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name)}, body: file}).then(r => r.ok ? r.json() : null).catch(() => null);

  root.addEventListener('click', e => {
    const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; render(); return; }
    const row = e.target.closest('[data-open]'); if (row) drawer(data.find(d => d.id === row.dataset.open));
  });
  $('#drawer').addEventListener('input', e => {
    if (e.target.id !== 'ds-hours') return;
    const out = $('#ds-cost'), h = Number(e.target.value);
    if (out) out.textContent = h > 0 ? `${hoursText(h)} · ${money(h * Number(out.dataset.hourly || 100))}` : '';
  });
  $('#drawer').addEventListener('change', e => {
    if (e.target.id !== 'ds-files') return;
    const names = [...e.target.files].map(f => f.name);
    $('#ds-chosen').textContent = names.length ? (names.length === 1 ? names[0] : `${names.length} קבצים`) : '';
  });
  root.addEventListener('keydown', e => { const row = e.target.closest('[data-open]'); if (row && e.key === 'Enter') drawer(data.find(d => d.id === row.dataset.open)); });
  // the drawer's buttons; WhatsApp opens first (inside the click), then gets its text when the server has saved
  $('#drawer').addEventListener('click', async e => {
    const d = data.find(x => x.id === openId); if (!d) return;
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    try {
      if (b.matches('[data-pick]')) { $('#ds-files').click(); return; }
      if (b.matches('[data-copy]')) { toast(await copyText(link(d)) ? 'הקישור הועתק' : link(d)); return; }
      if (b.dataset.status) { if (b.dataset.status === 'cancelled' && !confirm('לבטל את העיצוב?')) return; await post(d, {action: 'status', status: b.dataset.status}); toast(STATUS[b.dataset.status]); return; }
      if (b.matches('[data-estimate]')) {
        const hours = Number($('#ds-hours').value);
        const win = window.open('about:blank', '_blank'); b.disabled = true;
        try { const saved = await post(d, {action: 'estimate', hours}); if (win) win.location.href = waHref(saved.customer.phone, estimateText(saved)); }
        catch (error) { win?.close(); throw error; } finally { b.disabled = false; }
        return;
      }
      if (b.matches('[data-proof]')) {
        const chosen = [...$('#ds-files').files].slice(0, 6);
        if (!chosen.length) { toast('בחרו קובץ סקיצה', true); return; }
        const win = window.open('about:blank', '_blank'); b.disabled = true; b.textContent = 'מעלה…';
        try {
          const files = (await Promise.all(chosen.map(upload))).filter(Boolean);
          if (files.length !== chosen.length) throw new Error('חלק מהקבצים לא עלו. JPG, PNG, WebP או PDF עד 25MB');
          const saved = await post(d, {action: 'proof', files: files.map(f => ({id: f.id, token: f.token})), note: $('#ds-note').value});
          if (win) win.location.href = waHref(saved.customer.phone, proofText(saved));
        } catch (error) { win?.close(); throw error; }
      }
    } catch (error) { toast(error.message, true); const again = data.find(x => x.id === openId); if (again) drawer(again); }
  });
  addEventListener('hashchange', () => { const wanted = (data || []).find(d => d.id === location.hash.slice(1)); if (wanted) drawer(wanted); });
  api('/api/admin/designs').then(r => {
    data = r.designs; render();
    const wanted = data.find(d => d.id === location.hash.slice(1)); if (wanted) drawer(wanted);
  }).catch(error => { $('#ds-list').innerHTML = emptyState(escape(error.message)); });
})();
