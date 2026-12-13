/* /admin/prices: the prices the site charges.
   Edits collect in a draft (highlighted rows) until "בדיקה ושמירה"; the server validates them again,
   saves them to the data folder and the store uses them at once.
   /admin/prices (first) and /admin/prices/print: the design-and-print products (business cards, flyers), a price per pack for every price row,
   saved per product to /api/admin/print-prices. */
(() => {
  if (!location.pathname.startsWith('/admin/prices')) return;
  const {$, escape, bidi, money, date, icon, api, toast, openDrawer, closeDrawer, openModal, closeModal, emptyState} = window.DRA;
  document.title = 'מחירים | דפוס ראובן';
  const P = window.DR_PRICING;
  const CATEGORIES = window.DR_CATEGORIES || [];
  const clone = value => JSON.parse(JSON.stringify(value));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Quantity-discount ladders (percent off the unit price) from the price research.
  const PRESETS = [
    ['none', 'ללא הנחה', '', []],
    ['gentle', 'עדינה', 'עד 15%', [{min: 5, off: 5}, {min: 10, off: 10}, {min: 25, off: 15}]],
    ['medium', 'רגילה', 'עד 25%', [{min: 5, off: 5}, {min: 10, off: 10}, {min: 25, off: 15}, {min: 50, off: 20}, {min: 100, off: 25}]],
    ['awards', 'גביעים ושלטים', 'עד 25%', [{min: 5, off: 5}, {min: 10, off: 10}, {min: 25, off: 20}, {min: 50, off: 25}]],
    ['steep', 'עמוקה', 'עד 50%', [{min: 5, off: 5}, {min: 10, off: 10}, {min: 25, off: 20}, {min: 50, off: 30}, {min: 100, off: 40}, {min: 250, off: 50}]],
    ['pennant', 'דגלונים', 'עד 50%', [{min: 10, off: 15}, {min: 25, off: 30}, {min: 50, off: 40}, {min: 100, off: 50}]],
    ['patch', 'פאצ׳ים', 'עד 52%', [{min: 10, off: 24}, {min: 25, off: 36}, {min: 50, off: 44}, {min: 100, off: 52}]],
    ['tag', 'תגי שם', 'עד 55%', [{min: 10, off: 15}, {min: 25, off: 30}, {min: 50, off: 45}, {min: 100, off: 55}]],
    ['pin', 'סיכות', 'עד 62.5%', [{min: 25, off: 25}, {min: 50, off: 37.5}, {min: 100, off: 50}, {min: 250, off: 58}, {min: 500, off: 62.5}]],
  ];
  const presetOf = tiers => PRESETS.find(p => same(p[3], tiers))?.[0] || 'custom';
  const presetName = tiers => PRESETS.find(p => same(p[3], tiers))?.[1] || 'מותאמת אישית';
  const presetOptions = tiers => PRESETS.map(([id, name, max]) => `<option value="${id}" ${id === presetOf(tiers) ? 'selected' : ''}>${name}${max ? ` · ${max}` : ''}</option>`).join('') + `<option value="custom" disabled ${presetOf(tiers) === 'custom' ? 'selected' : ''}>מותאמת אישית</option>`;

  let data, byId = {}, draft = {}, drawerId = null, suppliers = null;
  // the print view: its products, their unsaved edits ({productId: {rowKey: {qty: price}}}) and their pictures
  // design and print is the main business: its prices open first (/admin/prices); the gifts are at /admin/prices/gifts
  let kind = location.pathname.startsWith('/admin/prices/gifts') ? 'gifts' : 'print', printData = null, printDraft = {}, printImages = {};
  // ?q= (from the products view) opens the table already searched
  const filters = {query: new URLSearchParams(location.search).get('q') || '', category: '', market: '', extra: ''};
  const entryOf = id => draft[id] || byId[id].current;

  // Same rules as lib/prices.mjs, so a problem shows before saving.
  const isAmount = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 20000 && v * 2 === Math.round(v * 2);
  const priceError = (p, e) => (e.sizes ? p.sizes.some(s => !isAmount(e.sizes[s.id])) : !isAmount(e.price)) ? 'הזינו מחיר בשקלים שלמים או בחצאי שקל' : '';
  function tierError(e) {
    if (!Number.isInteger(e.minQty) || e.minQty < 1 || e.minQty > 500) return 'כמות מינימום בין 1 ל־500';
    for (const [i, t] of e.tiers.entries()) {
      if (!Number.isInteger(t.min) || t.min <= e.minQty || t.min > 999) return `כל מדרגה מתחילה מעל כמות המינימום (${e.minQty}) ועד 999`;
      if (!(t.off > 0 && t.off < 90) || t.off * 2 !== Math.round(t.off * 2)) return 'הנחה בין 0.5% ל־89.5%';
      if (i && (t.min <= e.tiers[i - 1].min || t.off <= e.tiers[i - 1].off)) return 'כל מדרגה צריכה כמות גדולה יותר והנחה גדולה יותר מהקודמת';
    }
    return '';
  }
  const errorOf = (p, e) => priceError(p, e) || tierError(e);
  const priced = (p, e) => ({...p, price: e.sizes ? Math.min(...p.sizes.map(s => e.sizes[s.id])) : e.price, sizes: p.sizes.map(s => ({...s, price: e.sizes?.[s.id]})), tiers: e.tiers, minQty: e.minQty});
  const firstPrice = (p, e) => e.sizes ? e.sizes[p.sizes[0].id] : e.price;
  function marketOf(p, e) {
    const r = p.research, price = firstPrice(p, e);
    if (!r || r.low == null || !isAmount(price)) return null;
    const status = price < r.low ? 'below' : price > r.high ? 'above' : 'in';
    const pct = Math.round((price - r.median) / r.median * 100);
    return {r, price, status, label: {below: 'מתחת לשוק', above: 'מעל השוק', in: 'בטווח השוק'}[status], vsMedian: pct === 0 ? 'בדיוק בחציון' : `${Math.abs(pct)}% ${pct < 0 ? 'מתחת' : 'מעל'} לחציון`};
  }
  const priceText = (p, e) => e.sizes ? p.sizes.map(s => money(e.sizes[s.id])).join(' / ') : money(e.price);
  const summary = (p, e) => [priceText(p, e), `הנחה ${presetName(e.tiers)}`, e.minQty > 1 ? `מינימום ${e.minQty}` : ''].filter(Boolean).join(' · ');
  const tiersText = e => e.tiers.length ? `${e.tiers.length} מדרגות · עד ${Math.max(...e.tiers.map(t => t.off))}%` : 'מחיר אחיד לכל כמות';
  function barHtml(m, large = false) {
    const values = [m.r.low, m.r.high, m.price];
    const lo = Math.min(...values), hi = Math.max(...values), pad = (hi - lo) * .06 || 1;
    const at = v => ((v - lo + pad) / (hi - lo + 2 * pad) * 100).toFixed(1);
    return `<div class="bar${large ? ' bar--lg' : ''}" dir="ltr" aria-hidden="true"><span class="bar__range" style="left:${at(m.r.low)}%;width:${(at(m.r.high) - at(m.r.low)).toFixed(1)}%"></span><span class="bar__median" style="left:${at(m.r.median)}%"></span><span class="bar__dot bar__dot--${m.status}" style="left:${at(m.price)}%"></span>${large ? `<span class="bar__tick bar__tick--you" style="left:${at(m.price)}%">${money(m.price)}</span><span class="bar__tick" style="left:${at(m.r.low)}%">${m.r.low}</span><span class="bar__tick" style="left:${at(m.r.high)}%">${m.r.high}</span>` : ''}</div>`;
  }

  /* ---------- page ---------- */
  const root = $('#view-prices');
  root.innerHTML = `
    <header class="page-head"><div class="pr-title"><h1>מחירים</h1><span class="segmented" role="group" aria-label="סוג המוצרים"><button type="button" data-kind="print" aria-pressed="${kind === 'print'}">מוצרי דפוס</button><button type="button" data-kind="gifts" aria-pressed="${kind === 'gifts'}">קטלוג</button></span></div>
      <div class="actions"><button class="btn" type="button" id="pr-history">${icon('history')}היסטוריה</button><button class="btn" type="button" id="pr-bulk"${kind === 'print' ? ' hidden' : ''}>${icon('sliders')}עדכון קבוצתי</button></div></header>
    <div id="pr-print"${kind === 'print' ? '' : ' hidden'}><div class="pp-list" id="pp-list"><div class="card"><p class="empty">טוען מחירים…</p></div></div>
      <div class="savebar" id="pp-savebar" hidden><p id="pp-savebar-text"></p><button class="btn btn--quiet" type="button" id="pp-discard">ביטול השינויים</button><button class="btn btn--primary" type="button" id="pp-review">בדיקה ושמירה</button></div></div>
    <div id="pr-gifts"${kind === 'gifts' ? '' : ' hidden'}>
    <div class="kpis" id="pr-kpis"></div>
    <div class="card">
      <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="pr-search" placeholder="חיפוש לפי שם או מק״ט" dir="auto" value="${escape(filters.query)}"></label>
        <select class="select" id="pr-category" aria-label="קטגוריה"><option value="">כל הקטגוריות</option>${CATEGORIES.map(c => `<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select>
        <select class="select" id="pr-extra" aria-label="סינון נוסף"><option value="">כל המוצרים</option><option value="sizes">מוצרים עם גדלים</option><option value="notiers">בלי הנחת כמות</option><option value="low">מחקר עם מעט מקורות</option><option value="edited">שינויים שלא נשמרו</option></select>
        <span class="toolbar__count" id="pr-count"></span></div>
      <div id="pr-table"><p class="empty">טוען מחירים…</p></div>
    </div>
    <div class="savebar" id="pr-savebar" hidden><p id="pr-savebar-text"></p><button class="btn btn--quiet" type="button" id="pr-discard">ביטול השינויים</button><button class="btn btn--primary" type="button" id="pr-review">בדיקה ושמירה</button></div>
    </div>`;

  function visible() {
    const q = filters.query.toLowerCase();
    return data.products.filter(p => {
      const e = entryOf(p.id);
      if (filters.category && p.category !== filters.category) return false;
      if (q && ![p.name, p.sku, p.id, p.subtype].some(v => String(v).toLowerCase().includes(q))) return false;
      if (filters.market === 'custom' ? same(e, p.recommended) : filters.market && marketOf(p, e)?.status !== filters.market) return false;
      return !filters.extra || (filters.extra === 'sizes' && p.sizes.length) || (filters.extra === 'notiers' && !e.tiers.length) || (filters.extra === 'low' && p.research && (p.research.confidence === 'low' || p.research.n < 3)) || (filters.extra === 'edited' && draft[p.id]);
    });
  }
  function rowHtml(p) {
    const e = entryOf(p.id);
    const price = p.sizes.length
      ? `<button class="size-range" type="button" data-action="open" data-cell="range"></button>`
      : `<div class="price-cell"><span class="money"><input class="input" type="number" min="0.5" step="0.5" inputmode="decimal" dir="ltr" data-field="price" value="${Number.isFinite(e.price) ? e.price : ''}" aria-label="מחיר: ${escape(p.name)}"><span class="money__sym">₪</span></span><span class="rec" data-cell="rec"></span></div>`;
    return `<tr data-id="${escape(p.id)}">
      <td class="c-product"><button class="product" type="button" data-action="open"><img src="/${escape(p.image)}" alt="" loading="lazy" width="42" height="42"><span><b>${escape(p.name)}</b><span class="sub">${escape(p.sku)} · ${escape(p.subtype)}${p.hidden ? ' · <span class="hidden-tag">מוסתר באתר</span>' : ''}</span></span></button></td>
      <td class="c-price">${price}</td>
      <td class="c-market" data-cell="market"></td>
      <td class="c-status" data-cell="status"></td>
      <td class="c-tiers tiers-cell"><select class="select" data-field="preset" aria-label="הנחת כמות: ${escape(p.name)}">${presetOptions(e.tiers)}</select><span class="sub" data-cell="tiers"></span></td>
      <td class="c-min"><input class="input input--qty" type="number" min="1" max="500" step="1" inputmode="numeric" dir="ltr" data-field="minQty" value="${e.minQty}" aria-label="כמות מינימום: ${escape(p.name)}"></td>
      <td class="c-actions"><button class="icon-btn" type="button" data-action="open" aria-label="עריכת ${escape(p.name)}">${icon('pen')}</button></td>
    </tr>`;
  }
  // Update what derives from the entry; inputs are only rewritten when they are not being typed in.
  function refreshRow(id) {
    const row = $(`#pr-table tr[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    const p = byId[id], e = entryOf(id), m = marketOf(p, e), invalidPrice = priceError(p, e), invalidTiers = tierError(e);
    row.classList.toggle('is-edited', !!draft[id]);
    const priceInput = row.querySelector('[data-field="price"]');
    if (priceInput) {
      if (document.activeElement !== priceInput) priceInput.value = Number.isFinite(e.price) ? e.price : '';
      priceInput.setAttribute('aria-invalid', String(!!invalidPrice));
      const rec = p.recommended.price;
      row.querySelector('[data-cell="rec"]').outerHTML = invalidPrice ? '<span class="err" data-cell="rec">מחיר לא תקין</span>' : `<span class="rec${e.price !== rec ? ' is-off' : ''}" data-cell="rec">${e.price === rec ? 'מומלץ' : `מומלץ ${money(rec)}`}</span>`;
    } else {
      const values = p.sizes.map(s => e.sizes[s.id]);
      row.querySelector('[data-cell="range"]').innerHTML = invalidPrice ? '<span class="err">מחיר לא תקין</span>' : `<span>${bidi(`${Math.min(...values)}–${Math.max(...values)}`)} ₪</span><small>${p.sizes.length} ${p.sizeLabel === 'צורה' ? 'צורות' : 'גדלים'}</small>`;
    }
    row.querySelector('[data-cell="market"]').innerHTML = m ? `<div class="market">${barHtml(m)}<span class="market__text">${bidi(`${m.r.low}–${m.r.high}`)} ₪ · חציון ${m.r.median}</span></div>` : '<span class="muted">אין נתוני שוק</span>';
    row.querySelector('[data-cell="status"]').innerHTML = m ? `<span class="badge badge--${m.status}">${m.label}</span><span class="sub">${m.vsMedian}</span>` : '';
    row.querySelector('[data-field="preset"]').value = presetOf(e.tiers);
    row.querySelector('[data-cell="tiers"]').innerHTML = invalidTiers ? `<span class="err">${escape(invalidTiers)}</span>` : tiersText(e);
    const minInput = row.querySelector('[data-field="minQty"]');
    if (document.activeElement !== minInput) minInput.value = Number.isFinite(e.minQty) ? e.minQty : '';
    minInput.setAttribute('aria-invalid', String(!Number.isInteger(e.minQty) || e.minQty < 1));
  }
  function render() {
    const list = visible();
    const groups = CATEGORIES.map(c => [c.name, list.filter(p => p.category === c.id)]).filter(([, items]) => items.length);
    const known = new Set(CATEGORIES.map(c => c.id)), other = list.filter(p => !known.has(p.category));
    if (other.length) groups.push(['אחר', other]);
    $('#pr-table').innerHTML = list.length ? `<table class="table prices"><thead><tr><th>מוצר</th><th>מחיר</th><th>מול השוק</th><th>מיקום</th><th class="c-tiers">הנחת כמות</th><th class="c-min">מינימום</th><th class="c-actions"><span class="sr-only">עריכה</span></th></tr></thead><tbody>${groups.map(([name, items]) => `<tr class="group"><td colspan="7">${escape(name)} <span>· ${items.length}</span></td></tr>${items.map(rowHtml).join('')}`).join('')}</tbody></table>`
      : emptyState('לא נמצאו מוצרים', '', '<button class="btn" type="button" data-clear-filters>ניקוי הסינון</button>');
    list.forEach(p => refreshRow(p.id));
    $('#pr-count').textContent = list.length === data.products.length ? `${list.length} מוצרים` : `${list.length} מתוך ${data.products.length}`;
    chrome();
  }
  // KPIs, the save bar and the sidebar count follow every edit.
  function chrome() {
    const counts = {in: 0, below: 0, above: 0}; let custom = 0;
    for (const p of data.products) { const e = entryOf(p.id); const m = marketOf(p, e); if (m) counts[m.status]++; if (!same(e, p.recommended)) custom++; }
    // on a phone the four market groups show; "כל המוצרים" (also the way back from a filter) only on a computer
    const kpi = (key, label, value, hint, dot) => `<button class="kpi${key ? '' : ' kpi--extra'}" type="button" data-market="${key}" aria-pressed="${filters.market === key}"><span class="kpi__label"><span class="dot dot--${dot}"></span>${label}</span><span class="kpi__value">${value}</span><span class="kpi__hint">${hint}</span></button>`;
    $('#pr-kpis').innerHTML = [
      kpi('', 'כל המוצרים', data.products.length, `עודכן ${window.DRA.when(data.updatedAt)}`, 'none'),
      kpi('in', 'בטווח השוק', counts.in, 'בין המחיר הנמוך לגבוה', 'in'),
      kpi('below', 'מתחת לשוק', counts.below, 'זול מכל המתחרים שנבדקו', 'below'),
      kpi('above', 'מעל השוק', counts.above, 'יקר מכל המתחרים שנבדקו', 'above'),
      kpi('custom', 'שונו מהמומלץ', custom, 'לעומת מחירי המחקר', 'custom'),
    ].join('');
    const edits = Object.keys(draft), invalid = edits.filter(id => errorOf(byId[id], draft[id])).length;
    $('#pr-savebar').hidden = !edits.length;
    $('#pr-savebar-text').innerHTML = `${edits.length === 1 ? 'מוצר אחד שונה ועדיין לא נשמר' : `${edits.length} מוצרים שונו ועדיין לא נשמרו`}${invalid ? ` <small>· ${invalid} עם שגיאה</small>` : ''}`;
    countEdits();
  }
  // the sidebar count: products with unsaved changes, in both views
  function countEdits() {
    const n = Object.keys(draft).length + Object.keys(printDraft).length;
    $('#count-prices').hidden = !n;
    $('#count-prices').textContent = n;
  }
  function setEntry(id, entry) { if (same(entry, byId[id].current)) delete draft[id]; else draft[id] = entry; }
  function edit(id, mutate) {
    const e = clone(entryOf(id)); mutate(e); setEntry(id, e);
    refreshRow(id);
    if (drawerId === id) refreshDrawer();
    chrome();
  }
  const num = value => value === '' ? NaN : Number(value);
  const presetTiers = (key, e) => clone(PRESETS.find(p => p[0] === key)[3]).filter(t => t.min > e.minQty);

  const table = $('#pr-table');
  table.addEventListener('input', event => {
    const input = event.target, row = input.closest('tr[data-id]');
    if (!row || input.tagName !== 'INPUT') return;
    if (input.dataset.field === 'price') edit(row.dataset.id, e => { e.price = num(input.value); });
    if (input.dataset.field === 'minQty') edit(row.dataset.id, e => { e.minQty = num(input.value); });
  });
  table.addEventListener('change', event => {
    const select = event.target.closest('[data-field="preset"]');
    if (select && select.value !== 'custom') edit(select.closest('tr').dataset.id, e => { e.tiers = presetTiers(select.value, e); });
  });
  table.addEventListener('click', event => {
    const button = event.target.closest('[data-action="open"]');
    if (button) openProduct(button.closest('tr').dataset.id);
    if (event.target.closest('[data-clear-filters]')) { filters.query = filters.category = filters.market = filters.extra = ''; $('#pr-search').value = ''; $('#pr-category').value = ''; $('#pr-extra').value = ''; render(); }
  });
  $('#pr-kpis').addEventListener('click', event => {
    const button = event.target.closest('[data-market]');
    if (button) { filters.market = button.dataset.market === filters.market ? '' : button.dataset.market; render(); }
  });
  let searchTimer;
  $('#pr-search').addEventListener('input', event => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { filters.query = event.target.value.trim(); render(); }, 120); });
  $('#pr-category').addEventListener('change', event => { filters.category = event.target.value; render(); });
  $('#pr-extra').addEventListener('change', event => { filters.extra = event.target.value; render(); });

  /* ---------- product drawer ---------- */
  function drawerBody(p) {
    const e = entryOf(p.id), r = p.research;
    const sizes = p.sizes.length ? p.sizes : [{id: '', label: 'מחיר ליחידה'}];
    const priceRows = sizes.map(s => {
      const value = s.id ? e.sizes[s.id] : e.price, rec = s.id ? p.recommended.sizes[s.id] : p.recommended.price;
      return `<tr><td>${bidi(s.label)}</td><td><span class="money"><input class="input" type="number" min="0.5" step="0.5" inputmode="decimal" dir="ltr" ${s.id ? `data-dsize="${s.id}"` : 'data-dfield="price"'} value="${Number.isFinite(value) ? value : ''}" aria-label="מחיר ${escape(s.label)}"><span class="money__sym">₪</span></span></td><td class="muted" data-drec="${s.id}" data-value="${rec}"></td></tr>`;
    }).join('');
    const tierRows = e.tiers.map((t, i) => `<tr><td><input class="input input--qty" type="number" min="2" max="999" step="1" inputmode="numeric" dir="ltr" data-tier="${i}" data-key="min" value="${Number.isFinite(t.min) ? t.min : ''}" aria-label="מדרגה ${i + 1}: מכמות"></td><td><span class="money money--pct"><input class="input input--qty" type="number" min="0.5" max="89.5" step="0.5" inputmode="decimal" dir="ltr" data-tier="${i}" data-key="off" value="${Number.isFinite(t.off) ? t.off : ''}" aria-label="מדרגה ${i + 1}: אחוז הנחה"><span class="money__sym">%</span></span></td>${sizes.map(s => `<td data-dprice="${i}:${s.id}"></td>`).join('')}<td><button class="icon-btn" type="button" data-daction="remove-tier" data-index="${i}" aria-label="הסרת מדרגה ${i + 1}">${icon('trash')}</button></td></tr>`).join('');
    const sources = r?.sources || [];
    return `
      <section class="section"><h3>מחיר <span class="muted" style="font-weight:400">כולל מע״מ</span></h3>
        <table class="mini"><thead><tr><th>${p.sizes.length ? escape(p.sizeLabel || 'גודל') : ''}</th><th>מחיר באתר</th><th>מחיר מומלץ</th></tr></thead><tbody>${priceRows}</tbody></table>
        <p class="err" data-derr="price"></p></section>
      <section class="section" data-dsuppliers hidden></section>
      <section class="section"><h3>כמות והנחות</h3>
        <div class="inline-fields"><label class="field">כמות מינימום<input class="input input--qty" type="number" min="1" max="500" step="1" inputmode="numeric" dir="ltr" data-dfield="minQty" value="${Number.isFinite(e.minQty) ? e.minQty : ''}"></label><label class="field">תבנית הנחה<select class="select" data-dfield="preset">${presetOptions(e.tiers)}</select></label></div>
        <div class="scroll-x" style="margin-top:14px"><table class="mini"><thead><tr><th>מכמות</th><th>הנחה</th>${sizes.map(s => `<th>${p.sizes.length ? bidi(s.label) : 'מחיר ליחידה'}</th>`).join('')}<th><span class="sr-only">הסרה</span></th></tr></thead>
          <tbody><tr class="is-base"><td class="num" data-dbase-min></td><td>—</td>${sizes.map(s => `<td data-dprice="base:${s.id}"></td>`).join('')}<td></td></tr>${tierRows}</tbody></table></div>
        <p class="err" data-derr="tiers"></p>
        <button class="btn btn--sm" type="button" data-daction="add-tier" style="margin-top:10px">${icon('plus')}הוספת מדרגה</button>
        <p class="muted" style="margin-top:10px;font-size:12.5px">ההנחה חלה על המחיר ליחידה מהכמות שבמדרגה ומעלה. המחיר מעוגל לשקל שלם (מתחת ל־20 ₪, לחצי שקל).</p></section>
      <section class="section"><h3>מול השוק</h3>${r && r.low != null ? `
        <div class="facts"><div class="fact"><span>הכי זול</span><b>${money(r.low)}</b></div><div class="fact"><span>חציון</span><b>${money(r.median)}</b></div><div class="fact"><span>הכי יקר</span><b>${money(r.high)}</b></div></div>
        <div data-dmarket></div>
        <p class="muted" style="font-size:12.5px">${sources.length} מקורות${r.confidence === 'low' ? ' · מעט נתונים, כדאי לבדוק שוב' : ''}${r.basis ? ` · ההשוואה לפי ${bidi(r.basis)}` : ''}</p>
        ${r.reasoning ? `<p class="reason" style="margin-top:12px"><b>למה המחיר המומלץ:</b> ${bidi(r.reasoning)}</p>` : ''}` : '<p>אין נתוני שוק למוצר הזה.</p>'}</section>
      ${sources.length ? `<section class="section"><h3>מחירים שנבדקו <span class="muted" style="font-weight:400">${sources.length}</span></h3><ul class="sources">${sources.map((s, i) => `<li${i >= 8 ? ' data-more hidden' : ''}><b>${money(s.price)}</b><span>${s.url ? `<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.store)}</a>` : `<b>${escape(s.store)}</b>`}<span class="sub">${bidi(s.product)}${s.variant ? ` · ${bidi(s.variant)}` : ''}${s.from ? ' · מחיר ״החל מ־״' : ''}${s.qty ? ` · ב־${s.qty} יח׳` : ''}</span></span></li>`).join('')}</ul>${sources.length > 8 ? `<button class="btn btn--sm" type="button" data-daction="more" style="margin-top:8px">הצגת כל ${sources.length} המקורות</button>` : ''}</section>` : ''}`;
  }
  const drawerTitle = p => `<div class="dhead"><img src="/${escape(p.image)}" alt=""><div><h2>${escape(p.name)}</h2><span class="sub">מק״ט ${escape(p.sku)} · ${escape(p.subtype)} · <a class="link" href="/product.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">לדף המוצר</a></span><span data-dflags style="display:flex;gap:6px;margin-top:6px"></span></div></div>`;
  const drawerFoot = `<button class="btn" type="button" data-daction="recommended">${icon('undo')}החזרה למחיר המומלץ</button><button class="btn btn--quiet" type="button" data-daction="undo">ביטול השינויים במוצר</button><span class="spacer"></span><button class="btn btn--primary" type="button" data-close>סיום</button>`;
  function openProduct(id) {
    drawerId = id;
    const p = byId[id];
    openDrawer({title: drawerTitle(p), body: drawerBody(p), foot: drawerFoot, onClose: () => { drawerId = null; }});
    refreshDrawer();
  }
  function renderDrawer() {
    const body = $('#drawer-body'), top = body.scrollTop;
    body.innerHTML = drawerBody(byId[drawerId]);
    body.scrollTop = top;
    refreshDrawer();
  }
  function refreshDrawer() {
    const p = byId[drawerId], e = entryOf(drawerId), body = $('#drawer-body');
    const pe = priceError(p, e), te = tierError(e), m = marketOf(p, e);
    body.querySelector('[data-derr="price"]').textContent = pe;
    body.querySelector('[data-derr="tiers"]').textContent = te;
    body.querySelectorAll('[data-drec]').forEach(cell => {
      const value = cell.dataset.drec ? e.sizes[cell.dataset.drec] : e.price, rec = Number(cell.dataset.value);
      cell.innerHTML = value === rec ? `${money(rec)} <span class="badge badge--in" style="height:20px">זהה</span>` : money(rec);
    });
    body.querySelectorAll('[data-dprice]').forEach(cell => {
      const [tier, size] = cell.dataset.dprice.split(':'), qty = tier === 'base' ? e.minQty : e.tiers[tier]?.min;
      cell.textContent = pe || te ? '—' : money(P.unitPrice(priced(p, e), {size: size || undefined}, qty));
      cell.classList.add('num');
    });
    body.querySelector('[data-dbase-min]').textContent = Number.isFinite(e.minQty) ? `${e.minQty} ומעלה` : '—';
    body.querySelector('[data-dfield="preset"]').value = presetOf(e.tiers);
    const market = body.querySelector('[data-dmarket]');
    if (market) market.innerHTML = m ? `${barHtml(m, true)}<p><span class="badge badge--${m.status}">${m.label}</span> <span class="muted">${m.vsMedian}${p.sizes.length ? ` (${bidi(p.sizes[0].label)})` : ''}</span></p>` : '';
    $('[data-dflags]').innerHTML = (draft[drawerId] ? '<span class="badge badge--edited">לא נשמר</span>' : '') + (!same(e, p.recommended) ? '<span class="badge badge--custom">שונה מהמומלץ</span>' : '');
    const supplierSection = body.querySelector('[data-dsuppliers]');
    if (supplierSection) { const html = suppliersHtml(p, e, pe || te); supplierSection.hidden = !html; supplierSection.innerHTML = html; }
    $('[data-daction="recommended"]').disabled = same(e, p.recommended);
    $('[data-daction="undo"]').hidden = !draft[drawerId];
  }
  const drawerBodyEl = $('#drawer-body');
  drawerBodyEl.addEventListener('input', event => {
    const input = event.target;
    if (!drawerId || input.tagName !== 'INPUT') return;
    if (input.dataset.dfield === 'price') edit(drawerId, e => { e.price = num(input.value); });
    else if (input.dataset.dsize) edit(drawerId, e => { e.sizes[input.dataset.dsize] = num(input.value); });
    else if (input.dataset.dfield === 'minQty') edit(drawerId, e => { e.minQty = num(input.value); });
    else if (input.dataset.tier) edit(drawerId, e => { e.tiers[input.dataset.tier][input.dataset.key] = num(input.value); });
  });
  drawerBodyEl.addEventListener('change', event => {
    const select = event.target.closest('[data-dfield="preset"]');
    if (!drawerId || !select || select.value === 'custom') return;
    edit(drawerId, e => { e.tiers = presetTiers(select.value, e); });
    renderDrawer();
  });
  $('#drawer').addEventListener('click', event => {
    const button = event.target.closest('[data-daction]');
    if (!drawerId || !button) return;
    const action = button.dataset.daction, p = byId[drawerId];
    if (action === 'more') { drawerBodyEl.querySelectorAll('[data-more]').forEach(li => { li.hidden = false; }); button.remove(); return; }
    if (action === 'recommended') setEntry(drawerId, clone(p.recommended));
    if (action === 'undo') delete draft[drawerId];
    if (action === 'remove-tier') { const e = clone(entryOf(drawerId)); e.tiers.splice(Number(button.dataset.index), 1); setEntry(drawerId, e); }
    if (action === 'add-tier') {
      const e = clone(entryOf(drawerId)), last = e.tiers.at(-1);
      e.tiers.push(last ? {min: Number.isFinite(last.min) ? last.min * 2 : 10, off: Number.isFinite(last.off) ? Math.min(89.5, last.off + 5) : 10} : {min: Math.max(5, (e.minQty || 1) + 1), off: 5});
      setEntry(drawerId, e);
    }
    renderDrawer();
    refreshRow(drawerId);
    chrome();
  });

  /* ---------- suppliers: what each one charges for this product, and the profit at the price being set ---------- */
  // Same calculation as /admin/suppliers: the site price without VAT, minus what the supplier charges for that quantity.
  function suppliersHtml(p, e, invalid) {
    if (!suppliers) return '';
    const rows = suppliers.prices.filter(r => r.productId === p.id && r.active);
    const link = `<a class="link" href="/admin/suppliers/matrix?q=${encodeURIComponent(p.sku || p.name)}">${rows.length ? 'למוצר מול ספק' : 'להוספת ספק'}</a>`;
    if (!rows.length) return `<h3>ספקים ${link}</h3><p>לאף ספק אין עדיין מחיר למוצר הזה.</p>`;
    const vat = 1 + (suppliers.vatRate ?? 18) / 100, product = priced(p, e), bulk = Math.max(50, e.minQty || 1);
    const at = (r, q) => { const t = (r.tiers || []).filter(t => q >= t.min).sort((a, b) => b.min - a.min)[0]; return t ? t.price : r.price; };
    const gain = (r, s, q) => { const site = P.unitPrice(product, {size: r.sizeId || undefined}, q), cost = at(r, q) / (s.vat === 'included' ? vat : 1), net = site / vat; return {value: net - cost, pct: Math.round((net - cost) / net * 100)}; };
    const show = (g, pct) => g.value < 0 ? `<span class="profit profit--loss">הפסד ${money(Math.round(-g.value * 100) / 100)}</span>` : `<span class="profit profit--${g.pct < 25 ? 'low' : 'ok'}">${money(Math.round(g.value * 100) / 100)}${pct ? ` <small>${g.pct}%</small>` : ''}</span>`;
    const lines = rows.map(r => ({r, s: suppliers.suppliers.find(x => x.id === r.supplierId)})).filter(x => x.s && x.s.status !== 'archived')
      .sort((a, b) => (a.s.status === 'active' ? 0 : 1) - (b.s.status === 'active' ? 0 : 1) || a.r.price - b.r.price);
    return `<h3>ספקים ${link}</h3><div class="scroll-x"><table class="mini"><thead><tr><th>ספק</th><th>מחיר אצלו</th><th>רווח במחיר הזה</th><th>ב־${bulk} יחידות</th></tr></thead><tbody>${lines.map(({r, s}) => `<tr${s.status !== 'active' ? ' class="is-base"' : ''}><td><a class="link" href="/admin/suppliers/${encodeURIComponent(s.id)}">${escape(s.name)}</a>${r.sizeId ? ` · ${bidi(p.sizes.find(x => x.id === r.sizeId)?.label || '')}` : ''}</td><td>${money(r.price)}</td>${s.status !== 'active' ? '<td class="muted" colspan="2">מושהה, לא נספר</td>' : invalid ? '<td>—</td><td>—</td>' : `<td>${show(gain(r, s, 1), true)}</td><td>${show(gain(r, s, bulk), false)}${at(r, bulk) !== r.price ? ` <span class="muted">(${money(at(r, bulk))} מ־${(r.tiers || []).filter(t => bulk >= t.min).sort((a, b) => b.min - a.min)[0].min})</span>` : ''}</td>`}</tr>`).join('')}</tbody></table></div>`;
  }

  /* ---------- bulk update ---------- */
  // Raising rounds up and lowering rounds down, to a price ending in 5 or 9 (half shekels under ₪20).
  function rounded(value, direction, mode) {
    if (value < 20) return Math.max(.5, (direction > 0 ? Math.ceil : Math.floor)(value * 2 - 1e-9 * direction) / 2);
    if (mode === 'whole') return Math.round(value);
    let n = direction > 0 ? Math.ceil(value - 1e-9) : Math.floor(value + 1e-9);
    while (n % 10 !== 5 && n % 10 !== 9) n += direction > 0 ? 1 : -1;
    return n;
  }
  function bulkEntry(p, o) {
    if (o.direction === 'reset') return clone(p.recommended);
    const e = clone(entryOf(p.id)), sign = o.direction === 'up' ? 1 : -1;
    const change = v => !isAmount(v) ? v : rounded(Math.max(.5, o.unit === 'pct' ? v * (1 + sign * o.amount / 100) : v + sign * o.amount), sign, o.round);
    if (o.direction !== 'none' && o.amount > 0) { if (e.sizes) for (const s of p.sizes) e.sizes[s.id] = change(e.sizes[s.id]); else e.price = change(e.price); }
    if (o.preset) e.tiers = presetTiers(o.preset, e);
    return e;
  }
  $('#pr-bulk').addEventListener('click', () => {
    const products = visible(), filtered = filters.query || filters.category || filters.market || filters.extra;
    const options = () => ({direction: $('#bk-direction').value, amount: Number($('#bk-amount').value), unit: $('#bk-unit').value, round: $('#bk-round').value, preset: $('#bk-preset').value});
    openModal({
      title: 'עדכון קבוצתי',
      body: `<p>השינוי חל על <b>${products.length}</b> המוצרים שמוצגים כרגע${filtered ? ' (לפי החיפוש והסינון)' : ''}. הוא יסומן בטבלה וייכנס לאתר רק אחרי שמירה.</p>
        <div class="form-grid">
          <label class="field">מחיר<select class="select" id="bk-direction"><option value="up">העלאה</option><option value="down">הורדה</option><option value="none">ללא שינוי במחיר</option><option value="reset">החזרה למחיר המומלץ</option></select></label>
          <div class="field">בכמה<div class="inline-fields"><input class="input input--qty" id="bk-amount" type="number" min="0" step="0.5" value="5" inputmode="decimal" dir="ltr" aria-label="בכמה"><select class="select" id="bk-unit" aria-label="יחידה"><option value="pct">אחוזים</option><option value="ils">שקלים</option></select></div></div>
          <label class="field">עיגול<select class="select" id="bk-round"><option value="nice">למחיר שמסתיים ב־5 או ב־9</option><option value="whole">לשקל שלם</option></select></label>
          <label class="field">הנחת כמות<select class="select" id="bk-preset"><option value="">ללא שינוי</option>${PRESETS.map(([id, name, max]) => `<option value="${id}">${name}${max ? ` · ${max}` : ''}</option>`).join('')}</select></label>
        </div>
        <div class="preview" id="bk-preview"></div>`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="bk-apply">החלה על הטבלה</button>`,
      onSubmit: () => {
        const o = options();
        let changed = 0;
        for (const p of products) { const next = bulkEntry(p, o); if (!same(next, entryOf(p.id))) changed++; setEntry(p.id, next); }
        closeModal(); render();
        toast(`${changed} מוצרים עודכנו בטבלה. בדקו ושמרו`);
      },
    });
    const preview = () => {
      const o = options(), changed = products.map(p => [p, entryOf(p.id), bulkEntry(p, o)]).filter(([, a, b]) => !same(a, b));
      $('#bk-amount').disabled = $('#bk-unit').disabled = $('#bk-round').disabled = o.direction === 'none' || o.direction === 'reset';
      $('#bk-preview').innerHTML = changed.length ? `<b>${changed.length === 1 ? 'מוצר אחד ישתנה' : `${changed.length} מוצרים ישתנו`}</b>, למשל:<ul>${changed.slice(0, 4).map(([p, a, b]) => `<li><span>${escape(p.name)}</span><span class="diff"><s>${priceText(p, a)}</s> ${icon('chev')} <b>${priceText(p, b)}</b></span></li>`).join('')}</ul>` : 'אין שינוי במוצרים שמוצגים.';
      $('#bk-apply').disabled = !changed.length;
    };
    $('#modal-body').oninput = $('#modal-body').onchange = preview;
    preview();
  });

  /* ---------- review & save ---------- */
  $('#pr-discard').addEventListener('click', () => {
    const n = Object.keys(draft).length;
    openModal({title: 'ביטול השינויים', body: `<p>${n === 1 ? 'השינוי שלא נשמר יימחק' : `${n} השינויים שלא נשמרו יימחקו`}. המחירים באתר לא ישתנו.</p>`, foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--primary" type="submit">ביטול השינויים</button>', onSubmit: () => { draft = {}; closeModal(); closeDrawer(); render(); }});
  });
  $('#pr-review').addEventListener('click', () => {
    const ids = Object.keys(draft), errors = ids.filter(id => errorOf(byId[id], draft[id]));
    openModal({
      title: errors.length ? 'יש שינויים עם שגיאה' : 'בדיקה לפני שמירה',
      body: errors.length
        ? `<p>תקנו את המוצרים האלה לפני השמירה:</p><ul class="history">${errors.map(id => `<li><b>${escape(byId[id].name)}</b><span class="err">${escape(errorOf(byId[id], draft[id]))}</span></li>`).join('')}</ul>`
        : `<p>${ids.length === 1 ? 'המחיר של מוצר אחד ישתנה' : `המחירים של ${ids.length} מוצרים ישתנו`} באתר מיד לאחר השמירה.</p><div class="scroll-x"><table class="mini"><thead><tr><th>מוצר</th><th>לפני</th><th>אחרי</th></tr></thead><tbody>${ids.map(id => `<tr><td>${escape(byId[id].name)}</td><td class="muted">${summary(byId[id], byId[id].current)}</td><td><b>${summary(byId[id], draft[id])}</b></td></tr>`).join('')}</tbody></table></div>`,
      foot: errors.length ? `<button class="btn btn--primary" type="button" data-close>חזרה לתיקון</button>` : `<button class="btn" type="button" data-close>חזרה לעריכה</button><button class="btn btn--primary" type="submit" id="pr-save">${icon('check')}שמירה ועדכון האתר</button>`,
      onSubmit: save,
    });
  });
  // "נשמר ✓" next to each price that was just saved, for a few seconds
  function markSaved(ids) {
    for (const id of ids) {
      const row = $(`#pr-table tr[data-id="${CSS.escape(id)}"]`);
      if (!row) continue;
      row.classList.add('is-saved');
      (row.querySelector('.price-cell') || row.querySelector('.c-price')).insertAdjacentHTML('beforeend', `<span class="saved-tag">${icon('check')}נשמר</span>`);
    }
    setTimeout(() => document.querySelectorAll('#pr-table tr.is-saved').forEach(row => { row.classList.remove('is-saved'); row.querySelector('.saved-tag')?.remove(); }), 6000);
  }
  async function save() {
    const button = $('#pr-save');
    button.disabled = true; button.textContent = 'שומר…';
    try {
      const saved = Object.keys(draft);
      const result = await api('/api/admin/pricing', {revision: data.revision, changes: draft});
      draft = {};
      closeModal();
      load(result);
      markSaved(saved);
      toast(result.changed === 1 ? 'נשמר. מוצר אחד עודכן באתר' : `נשמר. ${result.changed} מוצרים עודכנו באתר`);
    } catch (error) {
      closeModal();
      toast(error.message, true);
    }
  }

  /* ---------- history ---------- */
  $('#pr-history').addEventListener('click', () => {
    let day = '';
    const rows = data.history.map((h, i) => {
      const d = date(h.at, {dateStyle: 'full'}), heading = d !== day ? `<li class="history__day">${d}</li>` : '';
      day = d;
      const p = byId[h.productId], time = date(h.at, {timeStyle: 'short'});
      if (h.seed) return `${heading}<li><div class="history__top"><b>נטענו מחירי המחקר ל־${h.count} מוצרים</b><time>${time}</time></div></li>`;
      if (h.kind === 'print') return heading + printHistoryRow(h, i, time);
      if (h.kind === 'print-addressing') return `${heading}<li><div class="history__top"><b>הדפסת כתובות על מעטפות</b><time>${time}</time></div><span class="diff"><s>${money(h.before)}</s> ${icon('chev')} <b>${money(h.after)}</b></span></li>`;
      if (h.kind === 'print-extra') { const x = printData?.extras?.find(e => e.id === h.productId); return `${heading}<li><div class="history__top"><b>${escape(x?.label || h.productId)}</b><time>${time}</time></div><span class="diff"><s>${money(h.before)}</s> ${icon('chev')} <b>${money(h.after)}</b></span></li>`; }
      if (h.kind === 'print-suite') return `${heading}<li><div class="history__top"><b>הנחת ${escape(h.label || 'סט לשמחה')}</b><time>${time}</time></div><span class="diff"><s>${escape(h.before)}%</s> ${icon('chev')} <b>${escape(h.after)}%</b></span></li>`;
      return `${heading}<li><div class="history__top">${p ? `<button class="link" type="button" data-hopen="${escape(h.productId)}">${escape(p.name)}</button>` : `<b>${escape(h.productId)}</b>`}<time>${time}</time></div>${p ? `<span class="muted">לפני: ${summary(p, h.before)}</span><span>אחרי: ${summary(p, h.after)}</span><div><button class="btn btn--sm" type="button" data-hrestore="${i}">${icon('undo')}החזרת המחיר הקודם</button></div>` : ''}</li>`;
    }).join('');
    openDrawer({title: '<div class="dhead"><div><h2>היסטוריית שינויים</h2><span class="sub">כל שמירה נרשמת כאן. החזרה טוענת את הערכים הקודמים לטבלה, ואז שומרים כרגיל.</span></div></div>', body: `<ul class="history">${rows || '<li>עדיין אין שינויים.</li>'}</ul>`});
  });
  drawerBodyEl.addEventListener('click', event => {
    const open = event.target.closest('[data-hopen]'), restore = event.target.closest('[data-hrestore]');
    if (open) openProduct(open.dataset.hopen);
    if (!restore) return;
    const h = data.history[restore.dataset.hrestore], p = byId[h.productId];
    if (errorOf(p, h.before)) { toast('הערכים הקודמים כבר לא מתאימים למוצר', true); return; }
    setEntry(h.productId, clone(h.before));
    closeDrawer();
    filters.query = p.sku || p.name; filters.category = filters.market = filters.extra = '';
    $('#pr-search').value = filters.query; $('#pr-category').value = ''; $('#pr-extra').value = '';
    render();
    toast(`המחיר הקודם של ${p.name} נטען. בדקו ושמרו`);
  });

  /* ---------- print products: a price per pack for every price row ---------- */
  const unitMoney = value => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2}).format(value);
  const pById = id => printData?.products.find(p => p.id === id) || null;
  const pCurrent = p => Object.fromEntries(p.rows.map(r => [r.key, {...r.prices}]));
  const pRecommended = p => Object.fromEntries(p.rows.map(r => [r.key, {...r.recommended}]));
  const pEntry = p => printDraft[p.id] || pCurrent(p);
  // the same rule as lib/printshop.mjs: whole or half shekels
  const isPackPrice = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 50000 && v * 2 === Math.round(v * 2);
  const pCells = p => p.rows.flatMap(r => p.quantities.map(q => ({r, q: String(q)})));
  const pChanges = p => { const e = pEntry(p), cur = pCurrent(p); return pCells(p).filter(({r, q}) => e[r.key][q] !== cur[r.key][q]).map(({r, q}) => ({p, r, q, before: cur[r.key][q], after: e[r.key][q]})); };
  const pErrors = p => { const e = pEntry(p); return pCells(p).filter(({r, q}) => !isPackPrice(e[r.key][q])).map(({r, q}) => ({p, r, q})); };
  const packLabel = (p, q) => `${q} ${p.unit}`;
  function pWarnings(p) {
    const e = pEntry(p), out = [];
    for (const r of p.rows) {
      p.quantities.forEach((q, i) => {
        const v = e[r.key][String(q)], rec = r.recommended[String(q)];
        if (!isPackPrice(v)) return;
        if (i) {
          const pq = p.quantities[i - 1], pv = e[r.key][String(pq)];
          if (isPackPrice(pv) && v < pv) out.push({r, q: String(q), text: `זול מחבילה של ${pq}`});
          else if (isPackPrice(pv) && v / q > pv / pq) out.push({r, q: String(q), text: `יקר ליחידה מחבילה של ${pq}`});
        }
        if (rec && Math.abs(v - rec) / rec > .4) out.push({r, q: String(q), text: v > rec ? 'גבוה בהרבה מהמומלץ' : 'נמוך בהרבה מהמומלץ'});
      });
    }
    return out;
  }

  function setKind(next) {
    kind = next;
    root.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    $('#pr-gifts').hidden = kind !== 'gifts';
    $('#pr-print').hidden = kind !== 'print';
    $('#pr-bulk').hidden = kind !== 'gifts';
    history.replaceState(null, '', kind === 'print' ? '/admin/prices' : '/admin/prices/gifts');
    if (kind === 'print') renderPrint();
  }
  root.querySelector('.pr-title').addEventListener('click', event => { const b = event.target.closest('[data-kind]'); if (b && b.dataset.kind !== kind) setKind(b.dataset.kind); });

  function printCard(p) {
    return `<section class="card pp-card" data-pid="${escape(p.id)}">
      <header class="pp-head">${printImages[p.id] ? `<img src="/${escape(printImages[p.id])}" alt="" width="42" height="42">` : ''}<div><h2>${escape(p.name)}</h2><span class="sub">מחיר לחבילה, כולל מע״מ</span></div><span class="pp-flags" data-pflags></span>
        <button class="btn btn--sm btn--quiet" type="button" data-precommended>${icon('undo')}החזרה למומלץ</button></header>
      <div class="pp-scroll"><table class="pp-table"><thead><tr><th scope="col"><span class="sr-only">שילוב</span></th>${p.quantities.map(q => `<th scope="col"><b class="num">${q}</b> ${escape(p.unit)}</th>`).join('')}</tr></thead>
        <tbody>${p.rows.map(r => `<tr data-row="${escape(r.key)}"><th scope="row">${bidi(r.label)}</th>${p.quantities.map(q => `<td data-q="${q}" data-label="${escape(packLabel(p, q))}"><span class="money"><input class="input" type="number" min="0.5" step="0.5" inputmode="decimal" dir="ltr" data-pprice aria-label="${escape(`${p.name}, ${r.label}, ${packLabel(p, q)}`)}"><span class="money__sym">₪</span></span><span class="pp-unit" data-unit></span><span class="rec is-off" data-rec></span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  // a set (the simcha set, the business set): which products, and the discount each of their lines takes when the order holds two or more
  const suiteCard = s => !s ? '' : `<section class="card pp-card pp-suite" data-suite="${escape(s.id || 'simcha')}">
      <header class="pp-head"><div><h2>${escape(s.label)}</h2><span class="sub">${s.ids.map(id => escape(pById(id)?.name || id)).join(' · ')}</span></div>${s.pct !== s.recommended ? `<span class="badge badge--custom">מומלץ ${s.recommended}%</span>` : ''}</header>
      <form class="pp-suite__form" data-suite-form><label class="field"><span>הנחה לכל פריט, מ־${s.min} מוצרים בהזמנה</span><span class="money"><input class="input" type="number" min="0" max="40" step="1" inputmode="numeric" dir="ltr" name="pct" value="${s.pct}" required><span class="money__sym">%</span></span></label>
      <button class="btn btn--primary" type="submit" disabled>${icon('check')}שמירה</button></form></section>`;
  const addressCard = a => !a ? '' : `<section class="card pp-card pp-suite" data-addressing>
      <header class="pp-head"><div><h2>${escape(a.label)}</h2><span class="sub">${a.ids.map(id => escape(pById(id)?.name || id)).join(' · ')}</span></div>${a.price !== a.recommended ? `<span class="badge badge--custom">מומלץ ${money(a.recommended)}</span>` : ''}</header>
      <form class="pp-suite__form" data-addressing-form><label class="field"><span>מחיר למעטפה, כולל מע״מ</span><span class="money"><input class="input" type="number" min="0" max="20" step="0.1" inputmode="decimal" dir="ltr" name="price" value="${a.price}" required><span class="money__sym">₪</span></span></label>
      <button class="btn btn--primary" type="submit" disabled>${icon('check')}שמירה</button></form></section>`;
  // the extras: gold foil (per piece) and a printed sample (per line), each with its own price
  const extraCard = x => `<section class="card pp-card pp-suite" data-extra="${escape(x.id)}">
      <header class="pp-head"><div><h2>${escape(x.label)}</h2><span class="sub">${x.ids.map(id => escape(pById(id)?.name || id)).join(' · ')}</span></div>${x.price !== x.recommended ? `<span class="badge badge--custom">מומלץ ${money(x.recommended)}</span>` : ''}</header>
      <form class="pp-suite__form" data-extra-form><label class="field"><span>${x.per === 'unit' ? 'מחיר ליחידה, כולל מע״מ' : 'מחיר, כולל מע״מ'}</span><span class="money"><input class="input" type="number" min="0" max="500" step="0.1" inputmode="decimal" dir="ltr" name="price" value="${x.price}" required><span class="money__sym">₪</span></span></label>
      <button class="btn btn--primary" type="submit" disabled>${icon('check')}שמירה</button></form></section>`;
  function renderPrint() {
    if (!printData) return;
    $('#pp-list').innerHTML = printData.products.length ? (printData.suites || [printData.suite]).map(suiteCard).join('') + addressCard(printData.addressing) + (printData.extras || []).map(extraCard).join('') + printData.products.map(printCard).join('') : `<div class="card">${emptyState('אין מוצרי דפוס')}</div>`;
    printData.products.forEach(p => refreshPrint(p.id));
    printChrome();
  }
  // what follows a price: its cell's colour, the unit price, the recommended one when it differs
  function refreshPrint(id) {
    const p = pById(id), card = $(`#pp-list [data-pid="${CSS.escape(id)}"]`);
    if (!p || !card) return;
    const e = pEntry(p), cur = pCurrent(p), rec = pRecommended(p);
    for (const {r, q} of pCells(p)) {
      const cell = card.querySelector(`tr[data-row="${CSS.escape(r.key)}"] td[data-q="${q}"]`), input = cell.querySelector('input'), value = e[r.key][q], ok = isPackPrice(value);
      if (document.activeElement !== input) input.value = Number.isFinite(value) ? value : '';
      input.setAttribute('aria-invalid', String(!ok));
      cell.classList.toggle('is-edited', value !== cur[r.key][q]);
      cell.querySelector('[data-unit]').innerHTML = ok ? `${unitMoney(value / Number(q))} ליח׳` : '<span class="err">מחיר לא תקין</span>';
      cell.querySelector('[data-rec]').textContent = ok && value !== rec[r.key][q] ? `מומלץ ${money(rec[r.key][q])}` : '';
    }
    const warns = pWarnings(p);
    card.querySelectorAll('td[data-q]').forEach(td => { td.classList.remove('is-warn'); td.querySelector('[data-warn]')?.remove(); });
    for (const w of warns) {
      const cell = card.querySelector(`tr[data-row="${CSS.escape(w.r.key)}"] td[data-q="${w.q}"]`);
      if (!cell || cell.querySelector('[data-warn]')) continue;
      cell.classList.add('is-warn'); cell.insertAdjacentHTML('beforeend', `<span class="pp-warn" data-warn>${escape(w.text)}</span>`);
    }
    card.querySelector('[data-pflags]').innerHTML = (printDraft[id] ? '<span class="badge badge--edited">לא נשמר</span>' : '') + (!same(e, rec) ? '<span class="badge badge--custom">שונה מהמומלץ</span>' : '');
    card.querySelector('[data-precommended]').hidden = same(e, rec);
  }
  function printChrome() {
    const changes = Object.keys(printDraft).flatMap(id => pChanges(pById(id))), invalid = Object.keys(printDraft).flatMap(id => pErrors(pById(id))).length;
    $('#pp-savebar').hidden = !changes.length;
    $('#pp-savebar-text').innerHTML = `${changes.length === 1 ? 'מחיר אחד שונה ועדיין לא נשמר' : `${changes.length} מחירים שונו ועדיין לא נשמרו`}${invalid ? ` <small>· ${invalid} עם שגיאה</small>` : ''}`;
    countEdits();
  }
  function setPrintEntry(id, entry) { if (same(entry, pCurrent(pById(id)))) delete printDraft[id]; else printDraft[id] = entry; refreshPrint(id); printChrome(); }
  $('#pp-list').addEventListener('input', event => {
    const input = event.target.closest('[data-pprice]');
    if (!input) return;
    const id = input.closest('[data-pid]').dataset.pid, key = input.closest('tr').dataset.row, q = input.closest('td').dataset.q;
    const e = clone(pEntry(pById(id)));
    e[key][q] = input.value === '' ? NaN : Number(input.value);
    setPrintEntry(id, e);
  });
  $('#pp-list').addEventListener('input', event => {
    const form = event.target.closest('[data-suite-form], [data-addressing-form], [data-extra-form]'); if (!form) return;
    const input = form.querySelector('input'), changed = input.value !== input.defaultValue;
    form.querySelector('button').disabled = !changed;
    const head = form.closest('.pp-card').querySelector('.pp-head');
    head.querySelector('[data-unsaved]')?.remove();
    if (changed) head.insertAdjacentHTML('beforeend', '<span class="badge badge--edited" data-unsaved>לא נשמר</span>');
  });
  $('#pp-list').addEventListener('submit', async event => {
    const extra = event.target.closest('[data-extra-form]');
    if (extra) {
      event.preventDefault();
      const id = extra.closest('[data-extra]').dataset.extra, button = extra.querySelector('button'); button.disabled = true;
      try { const {extras} = await api('/api/admin/print-extra', {id, price: Number(extra.elements.price.value)}); printData.extras = extras; renderPrint(); const x = extras.find(e => e.id === id); toast(`נשמר. ${x.label}: ${money(x.price)}`); api('/api/admin/pricing').then(load).catch(() => {}); }
      catch (error) { toast(error.message, true); button.disabled = false; }
      return;
    }
    const addr = event.target.closest('[data-addressing-form]');
    if (addr) {
      event.preventDefault();
      const button = addr.querySelector('button'); button.disabled = true;
      try { const {addressing} = await api('/api/admin/print-addressing', {price: Number(addr.elements.price.value)}); printData.addressing = addressing; renderPrint(); toast(`נשמר. הדפסת כתובות: ${money(addressing.price)} למעטפה`); api('/api/admin/pricing').then(load).catch(() => {}); }
      catch (error) { toast(error.message, true); button.disabled = false; }
      return;
    }
    const form = event.target.closest('[data-suite-form]');
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button'); button.disabled = true;
    const id = form.closest('[data-suite]').dataset.suite;
    try { const {suite} = await api('/api/admin/print-suite', {id, pct: Number(form.elements.pct.value)}); if (printData.suites) printData.suites = printData.suites.map(s => s.id === suite.id ? suite : s); if (suite.id === 'simcha') printData.suite = suite; renderPrint(); toast(`נשמר. ${suite.label}: ${suite.pct}% הנחה`); api('/api/admin/pricing').then(load).catch(() => {}); }
    catch (error) { toast(error.message, true); button.disabled = false; }
  });
  $('#pp-list').addEventListener('click', event => {
    const button = event.target.closest('[data-precommended]');
    if (button) setPrintEntry(button.closest('[data-pid]').dataset.pid, pRecommended(pById(button.closest('[data-pid]').dataset.pid)));
  });
  $('#pp-discard').addEventListener('click', () => {
    const n = Object.keys(printDraft).flatMap(id => pChanges(pById(id))).length;
    openModal({title: 'ביטול השינויים', body: `<p>${n === 1 ? 'השינוי שלא נשמר יימחק' : `${n} השינויים שלא נשמרו יימחקו`}. המחירים באתר לא ישתנו.</p>`, foot: '<button class="btn" type="button" data-close>חזרה</button><button class="btn btn--primary" type="submit">ביטול השינויים</button>', onSubmit: () => { printDraft = {}; closeModal(); renderPrint(); }});
  });
  $('#pp-review').addEventListener('click', () => {
    const ids = Object.keys(printDraft), errors = ids.flatMap(id => pErrors(pById(id))), changes = ids.flatMap(id => pChanges(pById(id)));
    const where = c => `${escape(c.p.name)} · ${bidi(c.r.label)} · ${escape(packLabel(c.p, c.q))}`;
    openModal({
      title: errors.length ? 'יש מחירים עם שגיאה' : 'בדיקה לפני שמירה',
      body: errors.length
        ? `<p>תקנו את המחירים האלה לפני השמירה (שקלים שלמים או חצאי שקל):</p><ul class="history">${errors.map(c => `<li><b>${where(c)}</b></li>`).join('')}</ul>`
        : `${(() => { const w = ids.flatMap(id => pWarnings(pById(id)).map(x => ({...x, p: pById(id)}))); return w.length ? `<div class="pp-review-warn"><b>לבדוק לפני השמירה</b><ul>${w.map(x => `<li>${escape(x.p.name)} · ${bidi(x.r.label)} · ${escape(packLabel(x.p, x.q))}: ${escape(x.text)}</li>`).join('')}</ul></div>` : ''; })()}<p>${changes.length === 1 ? 'מחיר אחד ישתנה' : `${changes.length} מחירים ישתנו`} באתר מיד לאחר השמירה.</p><div class="scroll-x"><table class="mini"><thead><tr><th>מוצר</th><th>שילוב</th><th>חבילה</th><th>לפני</th><th>אחרי</th></tr></thead><tbody>${changes.map(c => `<tr><td>${escape(c.p.name)}</td><td>${bidi(c.r.label)}</td><td>${escape(packLabel(c.p, c.q))}</td><td class="muted">${money(c.before)}</td><td><b>${money(c.after)}</b> <span class="muted">${unitMoney(c.after / Number(c.q))} ליח׳</span></td></tr>`).join('')}</tbody></table></div>`,
      foot: errors.length ? '<button class="btn btn--primary" type="button" data-close>חזרה לתיקון</button>' : `<button class="btn" type="button" data-close>חזרה לעריכה</button><button class="btn btn--primary" type="submit" id="pp-save">${icon('check')}שמירה ועדכון האתר</button>`,
      onSubmit: savePrint,
    });
  });
  // one product at a time (the server takes a product's whole table); a failure keeps that product's draft
  async function savePrint() {
    const button = $('#pp-save');
    button.disabled = true; button.textContent = 'שומר…';
    let saved = [], failed = null;
    for (const id of Object.keys(printDraft)) {
      const changed = pChanges(pById(id));
      try {
        const {product} = await api('/api/admin/print-prices', {productId: id, prices: printDraft[id]});
        printData.products = printData.products.map(p => p.id === id ? product : p);
        delete printDraft[id];
        saved = saved.concat(changed);
      } catch (error) { failed = error; break; }
    }
    closeModal();
    renderPrint();
    for (const c of saved) $(`#pp-list [data-pid="${CSS.escape(c.p.id)}"] tr[data-row="${CSS.escape(c.r.key)}"] td[data-q="${c.q}"]`)?.classList.add('is-saved');
    setTimeout(() => document.querySelectorAll('#pp-list td.is-saved').forEach(td => td.classList.remove('is-saved')), 6000);
    if (failed) toast(saved.length ? `${saved.length} מחירים נשמרו. ${failed.message}` : failed.message, true);
    else toast(saved.length === 1 ? 'נשמר. מחיר אחד עודכן באתר' : `נשמר. ${saved.length} מחירים עודכנו באתר`);
    if (saved.length) api('/api/admin/pricing').then(load).catch(() => {});   // the history now holds the change
  }
  // a print change in the history: the cells that changed, a way to the product and back to the earlier prices
  function printHistoryRow(h, i, time) {
    const p = pById(h.productId), label = key => p?.rows.find(r => r.key === key)?.label || key;
    const cells = Object.keys(h.after || {}).flatMap(key => Object.keys(h.after[key]).filter(q => h.before?.[key]?.[q] !== h.after[key][q]).map(q => ({key, q, before: h.before?.[key]?.[q], after: h.after[key][q]})));
    return `<li><div class="history__top">${p ? `<button class="link" type="button" data-popen="${escape(p.id)}">${escape(p.name)}</button>` : `<b>${escape(h.productId)}</b>`}<time>${time}</time></div>
      ${cells.slice(0, 6).map(c => `<span class="muted">${bidi(label(c.key))} · ${escape(p ? packLabel(p, c.q) : c.q)}: <span class="diff"><s>${Number.isFinite(c.before) ? money(c.before) : '—'}</s> ${icon('chev')} <b>${money(c.after)}</b></span></span>`).join('')}${cells.length > 6 ? `<span class="muted">ועוד ${cells.length - 6}</span>` : ''}
      ${p ? `<div><button class="btn btn--sm" type="button" data-prestore="${i}">${icon('undo')}החזרת המחירים הקודמים</button></div>` : ''}</li>`;
  }
  const showPrintProduct = id => { closeDrawer(); setKind('print'); $(`#pp-list [data-pid="${CSS.escape(id)}"]`)?.scrollIntoView({block: 'start'}); };
  drawerBodyEl.addEventListener('click', event => {
    const open = event.target.closest('[data-popen]'), restore = event.target.closest('[data-prestore]');
    if (open) showPrintProduct(open.dataset.popen);
    if (!restore) return;
    const h = data.history[restore.dataset.prestore], p = pById(h.productId);
    const fits = p && pCells(p).every(({r, q}) => isPackPrice(h.before?.[r.key]?.[q]));
    if (!fits) { toast('המחירים הקודמים כבר לא מתאימים למוצר', true); return; }
    setPrintEntry(p.id, Object.fromEntries(p.rows.map(r => [r.key, Object.fromEntries(p.quantities.map(q => [String(q), h.before[r.key][String(q)]]))])));
    showPrintProduct(p.id);
    toast(`המחירים הקודמים של ${p.name} נטענו. בדקו ושמרו`);
  });
  window.addEventListener('beforeunload', event => { if (Object.keys(printDraft).length || document.querySelector('#pp-list [data-unsaved]')) { event.preventDefault(); event.returnValue = ''; } });
  api('/api/admin/print-prices').then(result => { printData = result; renderPrint(); }).catch(error => { $('#pp-list').innerHTML = `<div class="card">${emptyState('לא ניתן לטעון את מחירי הדפוס', escape(error.message))}</div>`; });
  // the products' pictures come with the site catalog
  api('/api/catalog').then(result => { for (const p of result.products) if (p.kind === 'print') printImages[p.id] = p.image; if (printData && !document.activeElement?.closest('#pp-list')) renderPrint(); }).catch(() => {});

  function load(payload) {
    data = payload;
    data.products.forEach(p => { p.sizes = p.sizes || []; });
    byId = Object.fromEntries(data.products.map(p => [p.id, p]));
    for (const id of Object.keys(draft)) if (!byId[id]) delete draft[id];
    render();
    if (data.stale.length) toast(`${data.stale.length} מחירים שמורים לא תאמו לגדלים בקטלוג והוחזרו למומלץ`, true);
  }
  window.addEventListener('beforeunload', event => { if (Object.keys(draft).length) { event.preventDefault(); event.returnValue = ''; } });
  // suppliers are optional here: without them the drawer simply has no suppliers section
  api('/api/admin/suppliers').then(result => { suppliers = result; if (drawerId) refreshDrawer(); }).catch(() => {});
  api('/api/admin/pricing').then(load).catch(error => { $('#pr-table').innerHTML = `<div class="empty"><b>לא ניתן לטעון מחירים</b>${escape(error.message)}</div>`; });
})();
