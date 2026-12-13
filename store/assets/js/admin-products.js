/* /admin/products: which products show on the site and their badges.
   A product that ran out is hidden (not deleted) and comes back with one click. Changes collect in a draft
   until "שמירה", like the prices view; the server checks them again and the site updates at once. */
(() => {
  if (!location.pathname.startsWith('/admin/products')) return;
  const {$, escape, money, date, icon, api, toast, openDrawer, closeDrawer, openModal, closeModal, downloadCsv, emptyState} = window.DRA;
  const CATEGORIES = window.DR_CATEGORIES || [];
  const BADGES = {new: 'חדש', best: 'רב מכר', none: 'ללא תווית'};
  const catName = id => CATEGORIES.find(c => c.id === id)?.name || 'אחר';

  let data, byId = {}, draft = {}, drawerId = null;
  const filters = {query: '', category: '', show: '', sort: 'catalog'};
  const stateOf = id => ({hidden: byId[id].hidden, badge: byId[id].badge || 'none', ...draft[id]});
  const baseOf = id => ({hidden: byId[id].hidden, badge: byId[id].badge || 'none'});
  const same = (a, b) => a.hidden === b.hidden && a.badge === b.badge;
  function setState(id, next) { if (same(next, baseOf(id))) delete draft[id]; else draft[id] = next; }

  const root = $('#view-products');
  root.innerHTML = `
    <header class="page-head"><div><h1>מוצרים</h1></div>
      <div class="actions"><button class="btn btn--primary" type="button" id="pd-new" data-keep>${icon('plus')}מוצר חדש</button><button class="btn" type="button" id="pd-export">${icon('download')}ייצוא לאקסל</button><button class="btn" type="button" id="pd-history">${icon('history')}היסטוריה</button><button class="btn" type="button" id="pd-bulk">${icon('sliders')}עדכון קבוצתי</button></div></header>
    <div class="kpis" id="pd-kpis"></div>
    <div class="card">
      <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">חיפוש</span><input class="input" type="search" id="pd-search" placeholder="חיפוש לפי שם, מק״ט או סוג" dir="auto"></label>
        <select class="select" id="pd-category" aria-label="קטגוריה"><option value="">כל הקטגוריות</option>${CATEGORIES.map(c => `<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select>
        <select class="select" id="pd-sort" aria-label="מיון"><option value="catalog">לפי הקטלוג</option><option value="ordered">הכי מוזמנים</option><option value="price">מחיר: מהזול</option><option value="name">לפי שם</option></select>
        <span class="toolbar__count" id="pd-count"></span></div>
      <div id="pd-table"><p class="empty">טוען מוצרים…</p></div>
    </div>
    <div class="savebar" id="pd-savebar" hidden><p id="pd-savebar-text"></p><button class="btn btn--quiet" type="button" id="pd-discard">ביטול השינויים</button><button class="btn btn--primary" type="button" id="pd-review">בדיקה ושמירה</button></div>`;

  const SHOW = {
    '': ['כל המוצרים', () => true],
    visible: ['מוצגים באתר', s => !s.hidden],
    hidden: ['מוסתרים', s => s.hidden],
    new: ['תווית ״חדש״', s => s.badge === 'new'],
    best: ['תווית ״רב מכר״', s => s.badge === 'best'],
    ordered: ['הוזמנו מהאתר', (s, p) => p.ordered.units > 0],
  };
  function visible() {
    const q = filters.query.toLowerCase();
    const list = data.products.filter(p => {
      const s = stateOf(p.id);
      if (filters.category && p.category !== filters.category) return false;
      if (q && ![p.name, p.sku, p.id, p.subtype].some(v => String(v).toLowerCase().includes(q))) return false;
      return SHOW[filters.show][1](s, p);
    });
    if (filters.sort === 'ordered') return list.sort((a, b) => b.ordered.units - a.ordered.units || b.ordered.orders - a.ordered.orders);
    if (filters.sort === 'price') return list.sort((a, b) => a.price - b.price);
    if (filters.sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name, 'he'));
    return list;
  }
  const badgeSelect = (p, s) => `<select class="select select--sm badge-select badge-select--${s.badge}" data-field="badge" aria-label="תווית: ${escape(p.name)}">${Object.entries(BADGES).map(([k, v]) => `<option value="${k}" ${k === s.badge ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  const toggle = (p, s) => `<label class="switch" title="${s.hidden ? 'מוסתר באתר' : 'מוצג באתר'}"><input type="checkbox" data-field="visible" ${s.hidden ? '' : 'checked'} aria-label="מוצג באתר: ${escape(p.name)}"><span class="switch__track"></span><span class="switch__label">${s.hidden ? 'מוסתר' : 'מוצג'}</span></label>`;
  function rowHtml(p) {
    const s = stateOf(p.id);
    return `<tr data-id="${escape(p.id)}" class="${draft[p.id] ? 'is-edited' : ''}${s.hidden ? ' is-hidden' : ''}">
      <td class="c-product"><button class="product" type="button" data-action="open"><img src="/${escape(p.image)}" alt="" loading="lazy" width="42" height="42"><span><b>${escape(p.name)}</b><span class="sub">${p.copiedFrom ? 'מוצר שהוספתם' : escape(p.sku)} · ${escape(p.subtype)}${p.edited?.length ? ' · <span class="edited-tag">נערך</span>' : ''}</span></span></button></td>
      <td class="c-price num">${p.sizes ? '<small class="muted">החל מ־</small>' : ''}${money(p.price)}${p.kind === 'print' && !p.sizes ? '<small class="muted"> לשעה</small>' : ''}</td>
      <td class="c-orders">${p.ordered.units ? `<b class="num">${p.ordered.units}</b> <span class="muted">יח׳ · ${p.ordered.orders === 1 ? 'בקשה אחת' : `${p.ordered.orders} בקשות`}</span>` : '<span class="muted">—</span>'}</td>
      <td class="c-badge">${badgeSelect(p, s)}</td>
      <td class="c-visible">${toggle(p, s)}</td>
      <td class="c-actions"><a class="icon-btn" href="/product.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" aria-label="לדף המוצר באתר">${icon('external')}</a></td>
    </tr>`;
  }
  function render() {
    const list = visible();
    const head = '<thead><tr><th>מוצר</th><th>מחיר</th><th>הוזמן מהאתר</th><th>תווית</th><th>באתר</th><th class="c-actions"><span class="sr-only">קישור</span></th></tr></thead>';
    let body;
    if (filters.sort === 'catalog') {
      const groups = CATEGORIES.map(c => [c.name, list.filter(p => p.category === c.id)]).filter(([, items]) => items.length);
      const known = new Set(CATEGORIES.map(c => c.id)), other = list.filter(p => !known.has(p.category));
      if (other.length) groups.push(['אחר', other]);
      body = groups.map(([name, items]) => `<tr class="group"><td colspan="6">${escape(name)} <span>· ${items.length}${items.some(p => stateOf(p.id).hidden) ? ` · ${items.filter(p => stateOf(p.id).hidden).length} מוסתרים` : ''}</span></td></tr>${items.map(rowHtml).join('')}`).join('');
    } else body = list.map(rowHtml).join('');
    $('#pd-table').innerHTML = list.length ? `<table class="table products-table">${head}<tbody>${body}</tbody></table>` : emptyState('לא נמצאו מוצרים', '', '<button class="btn" type="button" data-clear-filters>ניקוי הסינון</button>');
    $('#pd-count').textContent = list.length === data.products.length ? `${list.length} מוצרים` : `${list.length} מתוך ${data.products.length}`;
    chrome();
  }
  function chrome() {
    const states = data.products.map(p => [p, stateOf(p.id)]);
    const count = key => states.filter(([p, s]) => SHOW[key][1](s, p)).length;
    // on a phone the four that matter show; "הוזמנו מהאתר" only on a computer
    const kpi = (key, value, hint, dot) => `<button class="kpi${key === 'ordered' ? ' kpi--extra' : ''}" type="button" data-show="${key}" aria-pressed="${filters.show === key && key !== ''}"><span class="kpi__label"><span class="dot dot--${dot}"></span>${SHOW[key][0]}</span><span class="kpi__value">${value}</span><span class="kpi__hint">${hint}</span></button>`;
    $('#pd-kpis').innerHTML = [
      kpi('visible', count('visible'), `מתוך ${data.products.length} בקטלוג`, 'in'),
      kpi('hidden', count('hidden'), 'לא מופיעים באתר', 'cancelled'),
      kpi('new', count('new'), 'מסומנים ״חדש בקטלוג״', 'custom'),
      kpi('best', count('best'), 'מסומנים ״רב מכר״', 'in_review'),
      kpi('ordered', count('ordered'), data.updatedAt ? `שינוי אחרון ${window.DRA.when(data.updatedAt)}` : 'מוצרים שהוזמנו', 'none'),
    ].join('');
    const edits = Object.keys(draft).length;
    $('#pd-savebar').hidden = !edits;
    $('#pd-savebar-text').textContent = edits === 1 ? 'מוצר אחד שונה ועדיין לא נשמר' : `${edits} מוצרים שונו ועדיין לא נשמרו`;
  }
  function edit(id, change) {
    setState(id, {...stateOf(id), ...change});
    const row = $(`#pd-table tr[data-id="${CSS.escape(id)}"]`);
    if (row) row.outerHTML = rowHtml(byId[id]);
    if (drawerId === id) openProduct(id);
    chrome();
  }

  const table = $('#pd-table');
  table.addEventListener('change', event => {
    const row = event.target.closest('tr[data-id]'); if (!row) return;
    if (event.target.dataset.field === 'visible') edit(row.dataset.id, {hidden: !event.target.checked});
    if (event.target.dataset.field === 'badge') edit(row.dataset.id, {badge: event.target.value});
  });
  table.addEventListener('click', event => {
    const button = event.target.closest('[data-action="open"]');
    if (button) openProduct(button.closest('tr').dataset.id);
    if (event.target.closest('[data-clear-filters]')) { filters.query = filters.category = filters.show = ''; $('#pd-search').value = ''; $('#pd-category').value = ''; render(); }
  });
  $('#pd-kpis').addEventListener('click', event => { const button = event.target.closest('[data-show]'); if (button) { filters.show = button.dataset.show === filters.show ? '' : button.dataset.show; render(); } });
  let searchTimer;
  $('#pd-search').addEventListener('input', event => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { filters.query = event.target.value.trim(); render(); }, 120); });
  $('#pd-category').addEventListener('change', event => { filters.category = event.target.value; render(); });
  $('#pd-sort').addEventListener('change', event => { filters.sort = event.target.value; render(); });

  /* ---------- product drawer ---------- */
  function openProduct(id) {
    drawerId = id;
    const p = byId[id], s = stateOf(id), top = $('#drawer-body').scrollTop;
    openDrawer({
      title: `<div class="dhead"><img src="/${escape(p.image)}" alt=""><div><h2>${escape(p.name)}</h2><span class="sub">מק״ט ${escape(p.sku)} · ${escape(catName(p.category))} · ${escape(p.subtype)}</span>${draft[id] ? '<span class="badge badge--edited" style="margin-top:6px">לא נשמר</span>' : ''}</div></div>`,
      body: `<section class="section"><h3>באתר</h3>
          <div class="choice-row">${toggle(p, s)}<p class="muted">${s.hidden ? 'המוצר לא מופיע באתר ואי אפשר להזמין אותו. המחיר וההגדרות נשמרים.' : 'המוצר מופיע בקטלוג, בחיפוש ובדף הבית.'}</p></div></section>
        <section class="section"><h3>תווית על המוצר</h3><div class="segmented segmented--wide" role="group" aria-label="תווית">${Object.entries(BADGES).map(([k, v]) => `<button type="button" data-dbadge="${k}" aria-pressed="${k === s.badge}">${v}</button>`).join('')}</div>
          <p class="muted hint">בקטלוג המקורי: ${BADGES[p.catalogBadge || 'none']}. ״חדש״ מופיע בסינון ״חדש בקטלוג״ ובשורת החדשים בדף הבית.</p></section>
        <section class="section"><h3>פרטים</h3>
          <form class="form-grid form-grid--one" id="pd-details">
            <div class="photo-edit"><img src="/${escape(p.image)}" alt="" id="pd-photo"><div><label class="btn btn--sm">${icon('upload')}החלפת תמונה<input type="file" accept="image/jpeg,image/png,image/webp" id="pd-photo-file" hidden></label>${p.edited?.includes('image') ? '<button class="link" type="button" data-photo-reset>חזרה לתמונה המקורית</button>' : ''}</div></div>
            <label class="field">שם המוצר<input class="input" name="name" maxlength="80" dir="auto" value="${escape(p.name)}" required></label>
            <label class="field">תיאור<textarea class="input textarea" name="description" maxlength="600" rows="4" dir="auto">${escape(p.description)}</textarea></label>
            <div><button class="btn btn--primary btn--sm" type="submit">${icon('check')}שמירת הפרטים</button></div>
          </form>
          <div class="facts" style="margin-top:12px"><div class="fact"><span>מחיר${p.sizes ? ' (החל מ־)' : ''}</span><b>${money(p.price)}</b></div><div class="fact"><span>הוזמן מהאתר</span><b>${p.ordered.units} יח׳</b></div></div></section>`,
      foot: `${p.kind !== 'print' ? `<button class="btn" type="button" data-copy-product>${icon('copy')}<span class="btn__label">שכפול למוצר חדש</span></button>` : ''}<a class="btn" href="/product.html?id=${encodeURIComponent(id)}" target="_blank" rel="noopener">${icon('external')}<span class="btn__label">לדף המוצר</span></a><a class="btn" href="/admin/prices?q=${encodeURIComponent(p.sku || p.name)}">${icon('tag')}למחיר</a><span class="spacer"></span>${draft[id] ? `<button class="btn btn--quiet" type="button" data-dundo>ביטול השינוי</button>` : ''}<button class="btn btn--primary" type="button" data-close>סיום</button>`,
      onClose: () => { drawerId = null; },
    });
    $('#drawer-body').scrollTop = top;
  }
  $('#drawer').addEventListener('change', event => { if (drawerId && event.target.dataset.field === 'visible') edit(drawerId, {hidden: !event.target.checked}); });
  /* ---------- editing a product's details, its photo, and new products ---------- */
  const saveDetails = async (id, changes, done) => {
    try { const result = await api('/api/admin/products/edit', {id, changes}); load(result); openProduct(id); toast(done); }
    catch (error) { toast(error.message, true); }
  };
  $('#drawer').addEventListener('submit', event => {
    if (event.target.id !== 'pd-details' || !drawerId) return;
    event.preventDefault();
    const f = event.target.elements;
    saveDetails(drawerId, {name: f.name.value, description: f.description.value}, 'הפרטים נשמרו ועודכנו באתר');
  });
  async function uploadPhoto(file) {
    if (!file) return null;
    if (file.size > 8 * 1024 * 1024) { toast('תמונה עד 8MB', true); return null; }
    const response = await fetch(location.origin + '/api/admin/products/photo', {method: 'POST', headers: {'Content-Type': file.type}, body: file});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { toast(result.error || 'ההעלאה נכשלה', true); return null; }
    return result.image;
  }
  $('#drawer').addEventListener('change', async event => {
    if (event.target.id !== 'pd-photo-file' || !drawerId) return;
    const id = drawerId, image = await uploadPhoto(event.target.files[0]);
    if (image) saveDetails(id, {image}, 'התמונה הוחלפה באתר');
  });
  $('#drawer').addEventListener('click', event => {
    if (!drawerId) return;
    if (event.target.closest('[data-photo-reset]')) saveDetails(drawerId, {image: ''}, 'חזרה לתמונה המקורית');
    if (event.target.closest('[data-copy-product]')) newProduct(drawerId);
  });
  function newProduct(fromId = '') {
    const gifts = data.products.filter(p => p.kind !== 'print'), from = byId[fromId];
    openModal({title: from ? `מוצר חדש בדמות ${from.name}` : 'מוצר חדש',
      body: `<div class="form-grid form-grid--one">
        ${from ? '' : `<label class="field">מעתיקים מוצר קיים (גדלים, צבעים, שטח הדפסה ומחירים)<select class="select" id="np-from" required><option value="">בחירת מוצר…</option>${CATEGORIES.filter(c => c.id !== 'print').map(c => `<optgroup label="${escape(c.name)}">${gifts.filter(p => p.category === c.id).map(p => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>`}
        <label class="field">שם המוצר החדש<input class="input" id="np-name" maxlength="80" dir="auto" required value="${from ? escape(from.name) + ' ' : ''}"></label>
        <label class="field">תיאור<textarea class="input textarea" id="np-description" maxlength="600" rows="3" dir="auto">${from ? escape(from.description) : ''}</textarea></label>
        <div class="field">תמונה (לא חובה)<div class="photo-pick"><label class="btn btn--sm">${icon('upload')}בחירת תמונה<input type="file" id="np-photo" accept="image/jpeg,image/png,image/webp" hidden></label><span class="muted" id="np-photo-name"></span></div></div>
      </div>`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="np-save">${icon('plus')}הוספה לאתר</button>`,
      onSubmit: async () => {
        const source = from ? fromId : $('#np-from').value;
        if (!source) { toast('בחרו מוצר להעתקה', true); return; }
        $('#np-save').disabled = true;
        try {
          const image = await uploadPhoto($('#np-photo').files[0]);
          const result = await api('/api/admin/products/add', {from: source, name: $('#np-name').value, description: $('#np-description').value, ...(image ? {image} : {})});
          closeModal(); load(result); openProduct(result.id); toast('המוצר נוסף לאתר עם תווית ״חדש״. את המחיר משנים במחירים');
        } catch (error) { toast(error.message, true); $('#np-save').disabled = false; }
      }});
    $('#np-photo').addEventListener('change', e => { $('#np-photo-name').textContent = e.target.files[0]?.name || ''; });
    if (!from) $('#np-from').addEventListener('change', e => { const p = byId[e.target.value]; if (p) { $('#np-name').value = p.name + ' '; $('#np-description').value = p.description; $('#np-name').focus(); } });
  }
  $('#pd-new').addEventListener('click', () => newProduct());
  $('#drawer').addEventListener('click', event => {
    if (!drawerId) return;
    const badge = event.target.closest('[data-dbadge]');
    if (badge) edit(drawerId, {badge: badge.dataset.dbadge});
    if (event.target.closest('[data-dundo]')) { delete draft[drawerId]; render(); openProduct(drawerId); }
  });

  /* ---------- bulk, review & save, history ---------- */
  $('#pd-bulk').addEventListener('click', () => {
    const list = visible(), filtered = filters.query || filters.category || filters.show;
    openModal({
      title: 'עדכון קבוצתי',
      body: `<p>השינוי חל על <b>${list.length}</b> המוצרים שמוצגים כרגע${filtered ? ' (לפי החיפוש והסינון)' : ''}. הוא יסומן בטבלה וייכנס לאתר רק אחרי שמירה.</p>
        <div class="form-grid"><label class="field">באתר<select class="select" id="bk-visible"><option value="">ללא שינוי</option><option value="show">הצגה באתר</option><option value="hide">הסתרה מהאתר</option></select></label>
        <label class="field">תווית<select class="select" id="bk-badge"><option value="">ללא שינוי</option>${Object.entries(BADGES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div><div class="preview" id="bk-preview"></div>`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit" id="bk-apply">החלה על הטבלה</button>`,
      onSubmit: () => {
        const v = $('#bk-visible').value, b = $('#bk-badge').value;
        for (const p of list) setState(p.id, {...stateOf(p.id), ...(v ? {hidden: v === 'hide'} : {}), ...(b ? {badge: b} : {})});
        closeModal(); render(); toast('המוצרים עודכנו בטבלה. בדקו ושמרו');
      },
    });
    const preview = () => {
      const v = $('#bk-visible').value, b = $('#bk-badge').value;
      const changed = list.filter(p => { const s = stateOf(p.id); return (v && s.hidden !== (v === 'hide')) || (b && s.badge !== b); }).length;
      $('#bk-preview').innerHTML = changed ? `<b>${changed === 1 ? 'מוצר אחד ישתנה' : `${changed} מוצרים ישתנו`}</b>` : 'אין שינוי במוצרים שמוצגים.';
      $('#bk-apply').disabled = !changed;
    };
    $('#modal-body').oninput = $('#modal-body').onchange = preview;
    preview();
  });
  const describe = s => `${s.hidden ? 'מוסתר' : 'מוצג'} · ${BADGES[s.badge || 'none']}`;
  $('#pd-discard').addEventListener('click', () => { draft = {}; closeDrawer(); render(); toast('השינויים בוטלו'); });
  $('#pd-review').addEventListener('click', () => {
    const ids = Object.keys(draft), hiding = ids.filter(id => draft[id].hidden && !byId[id].hidden).length;
    openModal({
      title: 'בדיקה לפני שמירה',
      body: `<p>${ids.length === 1 ? 'מוצר אחד ישתנה' : `${ids.length} מוצרים ישתנו`} באתר מיד לאחר השמירה.${hiding ? ` <b>${hiding === 1 ? 'מוצר אחד יוסתר' : `${hiding} מוצרים יוסתרו`}</b> ולא יהיה אפשר להזמין ${hiding === 1 ? 'אותו' : 'אותם'}.` : ''}</p><div class="scroll-x"><table class="mini"><thead><tr><th>מוצר</th><th>לפני</th><th>אחרי</th></tr></thead><tbody>${ids.map(id => `<tr><td>${escape(byId[id].name)}</td><td class="muted">${describe(baseOf(id))}</td><td><b>${describe(draft[id])}</b></td></tr>`).join('')}</tbody></table></div>`,
      foot: `<button class="btn" type="button" data-close>חזרה לעריכה</button><button class="btn btn--primary" type="submit" id="pd-save">${icon('check')}שמירה ועדכון האתר</button>`,
      onSubmit: async () => {
        const button = $('#pd-save'); button.disabled = true; button.textContent = 'שומר…';
        try {
          const changes = Object.fromEntries(Object.entries(draft).map(([id, s]) => [id, {hidden: s.hidden, badge: s.badge}]));
          const result = await api('/api/admin/products', {revision: data.revision, changes});
          draft = {}; closeModal(); load(result);
          toast(result.changed === 1 ? 'נשמר. מוצר אחד עודכן באתר' : `נשמר. ${result.changed} מוצרים עודכנו באתר`);
        } catch (error) { closeModal(); toast(error.message, true); }
      },
    });
  });
  $('#pd-history').addEventListener('click', () => {
    let day = '';
    const rows = data.history.map(h => {
      const d = date(h.at, {dateStyle: 'full'}), heading = d !== day ? `<li class="history__day">${d}</li>` : ''; day = d;
      const p = byId[h.productId];
      return `${heading}<li><div class="history__top"><b>${escape(p?.name || h.productId)}</b><time>${date(h.at, {timeStyle: 'short'})}</time></div><span class="muted">לפני: ${describe({...h.before, badge: h.before.badge || 'none'})}</span><span>אחרי: ${describe({...h.after, badge: h.after.badge || 'none'})}</span></li>`;
    }).join('');
    drawerId = null;
    openDrawer({title: '<div class="dhead"><div><h2>היסטוריית מוצרים</h2><span class="sub">כל הצגה, הסתרה ושינוי תווית נרשמים כאן.</span></div></div>', body: `<ul class="history">${rows || '<li>עדיין אין שינויים.</li>'}</ul>`});
  });
  $('#pd-export').addEventListener('click', () => {
    const list = visible();
    downloadCsv(`products-${new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'})}.csv`, [['מק״ט', 'מוצר', 'קטגוריה', 'סוג', 'מחיר (החל מ־)', 'באתר', 'תווית', 'יחידות שהוזמנו', 'בקשות'],
      ...list.map(p => { const s = stateOf(p.id); return [p.sku, p.name, catName(p.category), p.subtype, p.price, s.hidden ? 'מוסתר' : 'מוצג', BADGES[s.badge], p.ordered.units, p.ordered.orders]; })]);
    toast(`${list.length} מוצרים יוצאו לקובץ`);
  });

  function load(payload) {
    data = payload;
    data.products.forEach(p => { p.badge = p.badge || 'none'; });
    byId = Object.fromEntries(data.products.map(p => [p.id, p]));
    for (const id of Object.keys(draft)) if (!byId[id] || same(draft[id], baseOf(id))) delete draft[id];
    render();
  }
  window.addEventListener('beforeunload', event => { if (Object.keys(draft).length) { event.preventDefault(); event.returnValue = ''; } });
  api('/api/admin/products').then(payload => { load(payload); const wanted = new URLSearchParams(location.search).get('id'); if (wanted && byId[wanted]) { history.replaceState(null, '', location.pathname); openProduct(wanted); } }).catch(error => { $('#pd-table').innerHTML = `<div class="empty"><b>לא ניתן לטעון מוצרים</b>${escape(error.message)}</div>`; });
})();
