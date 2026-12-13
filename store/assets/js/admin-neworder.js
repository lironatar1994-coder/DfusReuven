/* "הזמנה חדשה": an order the shop takes itself (on the phone, on WhatsApp, at the counter), from any admin screen.
   The customer is found by phone; products come from the catalog with their options (a print product with its pack
   and how it is designed), or a free line with a name and a price; the server prices it as it is filled in
   (/api/admin/orders/preview) and saves it as approved (/api/admin/orders/create). */
(() => {
  const {$, escape, money, icon, api, toast, openModal, closeModal} = window.DRA;
  const PAID = {cash: 'מזומן', bit: 'ביט', card: 'אשראי', transfer: 'העברה'};
  const digits = s => String(s || '').replace(/\D/g, '').replace(/^972/, '0');
  let catalog = null, customers = null, lines = [], previewTimer = null, last = null, seq = 0;

  const loadData = () => Promise.all([
    catalog ? null : api('/api/catalog').then(r => { catalog = r.products; }),
    api('/api/admin/requests').then(r => {
      customers = new Map();
      for (const o of [...r.orders].reverse()) { const k = digits(o.customer?.phone); if (k.length >= 9 && !o.test) customers.set(k, {...o.customer, orders: (customers.get(k)?.orders || 0) + 1}); }
    }),
  ]);
  const productOf = id => catalog.find(p => p.id === id);

  /* ---------- one line ---------- */
  function lineHtml(l) {
    const p = l.kind === 'custom' ? null : productOf(l.productId), computed = last?.items?.[lines.indexOf(l)]?.total;
    let opts = '';
    if (l.kind === 'custom') {
      opts = `<label class="field no-wide">שם הפריט<input class="input" data-k="name" maxlength="120" dir="auto" value="${escape(l.name)}" required></label>
        <label class="field no-qty">כמות<input class="input" data-k="quantity" type="number" min="1" step="1" dir="ltr" inputmode="numeric" value="${l.quantity}"></label>`;
    } else if (l.kind === 'print') {
      opts = p.print.groups.map(g => `<label class="field">${escape(g.label)}<select class="select" data-opt="${escape(g.id)}">${g.choices.map(c => `<option value="${escape(c.id)}"${l.options[g.id] === c.id ? ' selected' : ''}>${escape(c.text || c.label)}</option>`).join('')}</select></label>`).join('')
        + (p.print.designOnly ? '' : `<label class="field no-qty">כמות<select class="select" data-k="quantity">${p.print.quantities.map(q => `<option value="${q}"${q === l.quantity ? ' selected' : ''}>${q} ${escape(p.print.unit || '')}</option>`).join('')}</select></label>`)
        + `<label class="field">עיצוב<select class="select" data-k="method">${p.print.designOnly ? '' : `<option value="upload"${l.method === 'upload' ? ' selected' : ''}>קובץ מהלקוח</option>`}<option value="custom"${l.method === 'custom' ? ' selected' : ''}>עיצוב אישי שלנו</option></select></label>`;
    } else {
      opts = `<label class="field no-qty">כמות<input class="input" data-k="quantity" type="number" min="${p.minQty || 1}" max="999" step="1" dir="ltr" inputmode="numeric" value="${l.quantity}"></label>`
        + (p.colors.length > 1 ? `<label class="field">${escape(p.optionLabel || 'צבע')}<select class="select" data-opt="color">${p.colors.map(c => `<option${l.options.color === c ? ' selected' : ''}>${escape(c)}</option>`).join('')}</select></label>` : '')
        + (p.sizes?.length ? `<label class="field">${escape(p.sizeLabel || 'גודל')}<select class="select" data-opt="size">${p.sizes.map(s => `<option value="${escape(s.id)}"${l.options.size === s.id ? ' selected' : ''}>${escape(s.label)}</option>`).join('')}</select></label>` : '');
    }
    const name = l.kind === 'custom' ? 'פריט חופשי' : p.name;
    return `<li class="no-line" data-line="${l.id}">
      <div class="no-line__head">${p?.image ? `<img src="/${escape(p.image)}" alt="" loading="lazy">` : `<span class="no-line__ic">${icon(l.kind === 'custom' ? 'pen' : 'box')}</span>`}<b>${escape(name)}</b>
        <button class="icon-btn" type="button" data-remove aria-label="הסרת ${escape(name)}">${icon('x')}</button></div>
      <div class="no-line__opts">${opts}
        <label class="field no-price">מחיר לשורה<span class="money"><input class="input" data-k="total" type="number" min="0" step="0.5" dir="ltr" inputmode="decimal" value="${l.total ?? ''}" placeholder="${computed !== undefined ? computed : ''}" ${l.kind === 'custom' ? 'required' : ''}><span class="money__sym">₪</span></span></label></div></li>`;
  }
  const renderLines = () => { $('#no-lines').innerHTML = lines.map(lineHtml).join(''); $('#no-lines').hidden = !lines.length; };
  function addProduct(p) {
    const line = {id: ++seq, productId: p.id, total: '', options: {}};
    if (p.kind === 'print') Object.assign(line, {kind: 'print', quantity: p.print.defaults.quantity || p.print.quantities[0], method: p.print.designOnly ? 'custom' : 'upload', options: Object.fromEntries(p.print.groups.map(g => [g.id, p.print.defaults[g.id] ?? g.choices[0].id]))});
    else Object.assign(line, {kind: 'gift', quantity: p.minQty || 1, options: {color: p.colors[0] || '', size: p.sizes?.[0]?.id || ''}});
    lines.push(line); renderLines(); preview();
  }

  /* ---------- the price, from the server ---------- */
  const payload = () => ({
    items: lines.map(l => l.kind === 'custom' ? {custom: true, name: l.name, quantity: Number(l.quantity), total: l.total}
      : l.kind === 'print' ? {productId: l.productId, quantity: Number(l.quantity), options: l.options, print: {method: l.method}, total: l.total}
      : {productId: l.productId, quantity: Number(l.quantity), options: l.options, total: l.total}),
    delivery: $('#no-delivery').value, discount: $('#no-discount').value, shipping: $('#no-delivery').value === 'pickup' ? '' : $('#no-shipping').value,
  });
  function preview() {
    clearTimeout(previewTimer);
    if (!lines.length) { last = null; $('#no-totals').innerHTML = ''; return; }
    previewTimer = setTimeout(async () => {
      try {
        last = await api('/api/admin/orders/preview', payload());
        lines.forEach((l, i) => { const input = document.querySelector(`[data-line="${l.id}"] [data-k="total"]`); if (input) input.placeholder = last.items[i]?.total ?? ''; });
        const ship = $('#no-shipping'); if (ship && document.activeElement !== ship) ship.placeholder = last.shipping;
        $('#no-totals').innerHTML = `<div><span>פריטים</span><b class="num">${money(last.subtotal)}</b></div>${last.discount ? `<div><span>הנחה</span><b class="num">−${money(last.discount)}</b></div>` : ''}${last.delivery !== 'pickup' ? `<div><span>משלוח</span><b class="num">${money(last.shipping)}</b></div>` : ''}<div class="no-total"><span>סה״כ</span><b class="num">${money(last.total)}</b></div>`;
      } catch (error) { last = null; $('#no-totals').innerHTML = `<p class="no-error">${escape(error.message)}</p>`; }
    }, 250);
  }

  /* ---------- the window ---------- */
  let prefill = null;
  async function open(from = null) {
    lines = []; last = null; prefill = from;
    try { await loadData(); } catch (error) { toast(error.message, true); return; }
    $('#modal').classList.add('modal--wide');
    openModal({title: 'הזמנה חדשה',
      body: `<div class="no">
        <section class="no-sec"><h3>לקוח</h3><div class="form-grid">
          <label class="field">טלפון<input class="input" id="no-phone" type="tel" dir="ltr" inputmode="tel" autocomplete="off" maxlength="24" required></label>
          <label class="field">שם<input class="input" id="no-name" maxlength="100" dir="auto" autocomplete="off" required></label>
          <label class="field">אימייל (לא חובה)<input class="input" id="no-email" type="email" dir="ltr" maxlength="254" autocomplete="off"></label>
          <p class="no-known" id="no-known" hidden></p></div></section>
        <section class="no-sec"><h3>פריטים</h3>
          <ul class="no-lines" id="no-lines" hidden></ul>
          <div class="no-add"><label class="search">${icon('search')}<span class="sr-only">הוספת מוצר</span><input class="input" type="search" id="no-find" placeholder="הוספת מוצר: שם או מק״ט" dir="auto" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="no-results"></label>
            <button class="btn" type="button" data-custom>${icon('plus')}פריט חופשי</button></div>
          <ul class="no-results" id="no-results" role="listbox" hidden></ul></section>
        <section class="no-sec"><h3>קבלה ותשלום</h3><div class="form-grid">
          <label class="field">קבלה<select class="select" id="no-delivery"><option value="pickup">איסוף מהדפוס</option><option value="standard">משלוח רגיל</option><option value="express">משלוח מהיר</option></select></label>
          <label class="field">הלקוח צריך עד (לא חובה)<input class="input" id="no-needed" type="date" dir="ltr"></label>
          <label class="field no-ship" hidden>כתובת<input class="input" id="no-address" maxlength="250" dir="auto"></label>
          <label class="field no-ship" hidden>עיר<input class="input" id="no-city" maxlength="80" dir="auto"></label>
          <label class="field no-ship" hidden>משלוח<span class="money"><input class="input" id="no-shipping" type="number" min="0" step="1" dir="ltr" inputmode="decimal"><span class="money__sym">₪</span></span></label>
          <label class="field">הגיעה<select class="select" id="no-source"><option value="phone">בטלפון</option><option value="whatsapp">בוואטסאפ</option><option value="shop">בחנות</option></select></label>
          <label class="field">הנחה<span class="money"><input class="input" id="no-discount" type="number" min="0" step="1" dir="ltr" inputmode="decimal" placeholder="0"><span class="money__sym">₪</span></span></label>
          <label class="field">שולם<select class="select" id="no-paid"><option value="">עוד לא</option>${Object.entries(PAID).map(([k, v]) => `<option value="${k}">ב${v}</option>`).join('')}</select></label>
          <label class="field no-wide">הערות (לא חובה)<input class="input" id="no-notes" maxlength="1000" dir="auto"></label></div>
          <label class="switch no-mail"><input type="checkbox" id="no-mail" disabled><span class="switch__track"></span><span class="switch__label">לשלוח ללקוח אישור במייל</span></label></section>
        <div class="no-totals" id="no-totals" aria-live="polite"></div></div>`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="no-save">${icon('check')}יצירת ההזמנה</button>`,
      onClose: () => { $('#modal').classList.remove('modal--wide'); clearTimeout(previewTimer); },
      onSubmit: submit});
    const body = $('#modal-body');
    body.oninput = event => {
      const t = event.target;
      if (t.id === 'no-find') return results(t.value);
      if (t.id === 'no-phone') return knownCustomer();
      if (t.id === 'no-email') { $('#no-mail').disabled = !t.validity.valid || !t.value; if ($('#no-mail').disabled) $('#no-mail').checked = false; return; }
      const row = t.closest('[data-line]');
      if (row) { const l = lines.find(x => x.id === Number(row.dataset.line)); if (t.dataset.k) l[t.dataset.k] = t.value; if (t.dataset.opt) l.options[t.dataset.opt] = t.value; preview(); return; }
      if (['no-discount', 'no-shipping'].includes(t.id)) preview();
    };
    body.onchange = event => {
      const t = event.target;
      if (t.id === 'no-delivery') { body.querySelectorAll('.no-ship').forEach(el => { el.hidden = t.value === 'pickup'; }); $('#no-address').required = t.value !== 'pickup'; preview(); }
      else if (t.closest('[data-line]') && t.tagName === 'SELECT') body.oninput(event);
    };
    body.onclick = event => {
      const pick = event.target.closest('[data-pick]');
      if (pick) { addProduct(productOf(pick.dataset.pick)); $('#no-find').value = ''; results(''); $('#no-find').focus(); return; }
      if (event.target.closest('[data-custom]')) { lines.push({id: ++seq, kind: 'custom', name: '', quantity: 1, total: '', options: {}}); renderLines(); $(`[data-line="${seq}"] [data-k="name"]`)?.focus(); preview(); return; }
      const remove = event.target.closest('[data-remove]');
      if (remove) { const id = Number(remove.closest('[data-line]').dataset.line); lines = lines.filter(l => l.id !== id); renderLines(); preview(); }
    };
    $('#no-find').addEventListener('keydown', event => {
      const items = [...document.querySelectorAll('#no-results [data-pick]')];
      if (event.key === 'Enter') { event.preventDefault(); items[0]?.click(); }
      else if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); items[0].focus(); }
    });
    if (prefill) {
      const c = prefill.customer || {};
      $('#no-phone').value = c.phone || ''; $('#no-name').value = c.name || ''; $('#no-email').value = c.email || ''; $('#no-notes').value = prefill.notes || '';
      $('#no-mail').disabled = !c.email; knownCustomer();
      if (prefill.item) { lines.push({id: ++seq, kind: 'custom', name: prefill.item, quantity: 1, total: '', options: {}}); renderLines(); }
      $('#modal-title').textContent = 'הזמנה מבקשת הצעת מחיר';
      (lines.length ? $(`[data-line="${seq}"] [data-k="total"]`) : $('#no-find'))?.focus();
    } else $('#no-phone').focus();
  }
  window.DRA.newOrder = open;
  function results(q) {
    const t = q.trim().toLowerCase(), list = $('#no-results');
    const found = t ? catalog.filter(p => p.name.toLowerCase().includes(t) || String(p.sku || '').toLowerCase() === t).slice(0, 8) : [];
    list.innerHTML = found.map(p => `<li><button type="button" role="option" data-pick="${escape(p.id)}">${p.image ? `<img src="/${escape(p.image)}" alt="" loading="lazy">` : ''}<span><b>${escape(p.name)}</b><span class="sub">${p.sku ? `מק״ט ${escape(p.sku)} · ` : ''}מ־${money(p.price || 0)}</span></span></button></li>`).join('') || (t ? '<li class="no-none">לא נמצא</li>' : '');
    list.hidden = !t; $('#no-find').setAttribute('aria-expanded', String(!!t));
  }
  function knownCustomer() {
    const c = customers?.get(digits($('#no-phone').value)), note = $('#no-known');
    note.hidden = !c;
    if (!c) return;
    note.textContent = c.orders === 1 ? `${c.name} · הזמנה אחת קודמת` : `${c.name} · ${c.orders} הזמנות קודמות`;
    if (!$('#no-name').value) $('#no-name').value = c.name || '';
    if (!$('#no-email').value && c.email) { $('#no-email').value = c.email; $('#no-mail').disabled = false; }
    if (!$('#no-address').value && c.address) $('#no-address').value = c.address;
    if (!$('#no-city').value && c.city) $('#no-city').value = c.city;
  }
  async function submit() {
    if (!lines.length) { toast('הוסיפו לפחות פריט אחד', true); $('#no-find').focus(); return; }
    const button = $('#no-save'); button.disabled = true;
    try {
      const r = await api('/api/admin/orders/create', {...payload(), ...(prefill?.fromQuote ? {fromQuote: prefill.fromQuote} : {}), source: $('#no-source').value, paid: $('#no-paid').value, notifyCustomer: $('#no-mail').checked,
        customer: {name: $('#no-name').value, phone: $('#no-phone').value, email: $('#no-email').value, address: $('#no-address').value, city: $('#no-city').value, neededBy: $('#no-needed').value, notes: $('#no-notes').value}});
      closeModal();
      toast(r.job ? `הזמנה #${r.entry.number} נוצרה ונשלחה ל${r.job.supplierName}` : `הזמנה #${r.entry.number} נוצרה`);
      if (location.pathname === '/admin') document.dispatchEvent(new CustomEvent('dr-order-created', {detail: {id: r.entry.id}}));
      else location.href = `/admin#${encodeURIComponent(r.entry.id)}`;
    } catch (error) { toast(error.message, true); }
    finally { button.disabled = false; }
  }
  document.addEventListener('click', event => { if (event.target.closest('[data-new-order]')) open(); });
  // "N" for a new order on a computer (not while typing)
  document.addEventListener('keydown', event => {
    if (event.code === 'KeyN' && !event.ctrlKey && !event.metaKey && !event.altKey && !window.DRA.typing(event.target) && !document.querySelector('dialog[open]')) { event.preventDefault(); open(); }
  });
})();
