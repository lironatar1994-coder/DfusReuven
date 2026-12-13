/* /admin/site: words on the site the shop changes itself (the top bar's line, the holiday line on or off, the home
   page's first slide) and the coupon codes (percent or shekels off, a last day, a number of uses, used so far). */
(() => {
  if (!location.pathname.startsWith('/admin/site')) return;
  const {$, escape, money, date, icon, api, toast, openModal, closeModal, emptyState} = window.DRA;
  const root = $('#view-site');
  let data = null;
  root.innerHTML = `<header class="page-head"><div><h1>האתר וקופונים</h1></div><div class="actions"><a class="btn" href="/" target="_blank" rel="noopener">${icon('external')}צפייה באתר</a></div></header>
    <div class="site-grid"><section class="card site-card" id="st-content"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></section><section class="card site-card" id="st-coupons"></section><section class="card site-card site-card--wide" id="st-missing" hidden></section></div>
    <datalist id="st-targets"></datalist>`;

  function contentHtml(c) {
    return `<h2>מה כתוב באתר</h2>
      <form id="st-form" class="form-grid form-grid--one">
        <fieldset class="site-group"><legend>השורה העליונה</legend>
          <label class="field">הטקסט<input class="input" name="announce" maxlength="90" dir="auto" value="${escape(c.announce.text)}" placeholder="30 שנה של עיצוב ודפוס בבני ברק"></label>
          <label class="switch"><input type="checkbox" name="occasion" ${c.announce.occasion !== false ? 'checked' : ''}><span class="switch__track"></span><span class="switch__label">החג הקרוב מחליף את השורה</span></label>
        </fieldset>
        <fieldset class="site-group"><legend>הכותרת בדף הבית</legend>
          <label class="field">כותרת<input class="input" name="title" maxlength="40" dir="auto" value="${escape(c.slide.title)}" placeholder="עיצוב, דפוס ומתנות עם השם שלכם"></label>
          <label class="field">השורה הקטנה מעל הכותרת (מופרדים בפסיק)<input class="input" name="items" maxlength="160" dir="auto" value="${escape(c.slide.items.join(', '))}" placeholder="דפוס ראובן, בני ברק"></label>
        </fieldset>
        <div class="site-save"><button class="btn btn--primary" type="submit">${icon('check')}שמירה ועדכון האתר</button>${c.updatedAt ? `<span class="muted">עודכן ${window.DRA.when(c.updatedAt)}</span>` : ''}</div>
      </form>`;
  }
  const off = c => c.kind === 'fixed' ? `${money(c.value)} הנחה` : `${c.value}% הנחה`;
  const state = c => !c.active ? ['כבוי', 'cancelled'] : c.until && c.until < new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'}) ? ['פג תוקף', 'cancelled'] : c.limit && c.used >= c.limit ? ['נוצל', 'cancelled'] : ['פעיל', 'in'];
  function couponsHtml(list) {
    return `<div class="site-head"><h2>קופונים</h2><button class="btn btn--primary btn--sm" type="button" data-new-coupon>${icon('plus')}קופון חדש</button></div>
      ${list.length ? `<ul class="coupon-list">${list.map(c => { const [label, dot] = state(c); return `<li><button type="button" class="coupon" data-coupon="${escape(c.code)}">
        <span class="coupon__code" dir="ltr">${escape(c.code)}</span><span class="coupon__off">${off(c)}</span>
        <span class="coupon__meta">${c.used ? `נוצל ${c.used}${c.limit ? ` מתוך ${c.limit}` : ''}` : c.limit ? `עד ${c.limit} שימושים` : 'ללא הגבלה'}${c.until ? ` · עד ${date(c.until + 'T12:00:00', {day: 'numeric', month: 'numeric', year: '2-digit'})}` : ''}${c.note ? ` · ${escape(c.note)}` : ''}</span>
        <span class="pill pill--sm"><span class="dot dot--${dot}"></span>${label}</span></button></li>`; }).join('')}</ul>` : emptyState('אין קופונים', '', '')}`;
  }
  function render() {
    $('#st-content').innerHTML = contentHtml(data.content);
    $('#st-coupons').innerHTML = couponsHtml(data.coupons.list);
  }
  function couponModal(c) {
    const isNew = !c;
    c ||= {code: '', kind: 'pct', value: 10, until: '', limit: 0, active: true, note: ''};
    openModal({title: isNew ? 'קופון חדש' : `קופון ${c.code}`,
      body: `<div class="form-grid">
        <label class="field">קוד<input class="input" id="cp-code" dir="ltr" maxlength="20" value="${escape(c.code)}" ${isNew ? 'required autofocus' : 'readonly'} placeholder="SUMMER15" style="text-transform:uppercase"></label>
        <label class="field">סוג ההנחה<select class="select" id="cp-kind"><option value="pct" ${c.kind === 'pct' ? 'selected' : ''}>אחוזים</option><option value="fixed" ${c.kind === 'fixed' ? 'selected' : ''}>שקלים</option></select></label>
        <label class="field">כמה<input class="input" id="cp-value" type="number" min="1" step="0.5" dir="ltr" value="${c.value}" required></label>
        <label class="field">עד תאריך (לא חובה)<input class="input" id="cp-until" type="date" dir="ltr" value="${escape(c.until)}"></label>
        <label class="field">מספר שימושים (0 = ללא הגבלה)<input class="input" id="cp-limit" type="number" min="0" step="1" dir="ltr" value="${c.limit || 0}"></label>
        <label class="field">הערה לעצמכם (לא חובה)<input class="input" id="cp-note" maxlength="80" dir="auto" value="${escape(c.note || '')}"></label>
        <label class="switch"><input type="checkbox" id="cp-active" ${c.active ? 'checked' : ''}><span class="switch__track"></span><span class="switch__label">פעיל</span></label>
      </div>${!isNew && c.used ? `<p class="muted" style="margin-top:12px">נוצל ב־${c.used} הזמנות.</p>` : ''}`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit">${icon('check')}${isNew ? 'יצירת הקופון' : 'שמירה'}</button>`,
      onSubmit: async () => {
        const coupon = {create: isNew, code: $('#cp-code').value, kind: $('#cp-kind').value, value: Number($('#cp-value').value), until: $('#cp-until').value, limit: Number($('#cp-limit').value || 0), note: $('#cp-note').value, active: $('#cp-active').checked};
        try { data = await api('/api/admin/coupons', {revision: data.coupons.revision, coupon}); closeModal(); render(); toast(isNew ? `הקופון ${coupon.code.toUpperCase()} נוצר` : 'הקופון נשמר'); }
        catch (error) { toast(error.message, true); }
      }});
  }
  root.addEventListener('click', event => {
    if (event.target.closest('[data-new-coupon]')) return couponModal(null);
    const c = event.target.closest('[data-coupon]');
    if (c) couponModal(data.coupons.list.find(x => x.code === c.dataset.coupon));
  });
  root.addEventListener('submit', async event => {
    if (event.target.id !== 'st-form') return;
    event.preventDefault();
    const f = event.target.elements, button = event.target.querySelector('[type="submit"]');
    const content = {announce: {text: f.announce.value, occasion: f.occasion.checked}, slide: {title: f.title.value, items: f.items.value.split(/[,،]/).map(s => s.trim()).filter(Boolean), text: f.text?.value || ''}};
    button.disabled = true;
    try { data = await api('/api/admin/site', {revision: data.content.revision, content}); render(); toast('נשמר. האתר עודכן'); }
    catch (error) { toast(error.message, true); }
    finally { button.disabled = false; }
  });
  api('/api/admin/site').then(r => { data = r; render(); }).catch(error => { $('#st-content').innerHTML = emptyState('לא ניתן לטעון', escape(error.message)); });

  /* pages people asked for and did not find: each with the page it most likely meant (one tap to send them there), a
     search over every page of the site for another target, or "התעלמות"; the redirects already set, each removable */
  let missing = null;
  const shortDate = iso => date(iso, {day: 'numeric', month: 'numeric'});
  const labelOf = to => missing.targets.find(t => t.to === to)?.label || to;
  function missingHtml() {
    const rows = missing.paths, redirects = Object.entries(missing.redirects);
    $('#st-missing').hidden = !rows.length && !redirects.length;
    $('#st-targets').innerHTML = missing.targets.map(t => `<option value="${escape(t.label)}">${escape(t.to)}</option>`).join('');
    return `<h2>דפים שלא נמצאו</h2>
      ${rows.length ? `<ul class="miss-list">${rows.slice(0, 30).map(p => `<li data-miss="${escape(p.path)}">
        <div class="miss-path"><bdi dir="ltr">${escape(decodeURIComponentSafe(p.path))}</bdi><span class="muted">${p.count === 1 ? 'פעם אחת' : `${p.count} פעמים`} · ${shortDate(p.last)}${p.from ? ` · מ־${escape(p.from)}` : ''}</span></div>
        <div class="miss-act">${p.suggest ? `<button class="btn btn--sm btn--primary" type="button" data-miss-to="${escape(p.suggest.to)}">${icon('chev')}להפנות ל${escape(p.suggest.label)}</button>` : ''}
          <label class="sr-only" for="mt-${escape(p.path)}">הפניה לדף אחר</label><input class="input input--sm miss-other" id="mt-${escape(p.path)}" list="st-targets" placeholder="דף אחר…" dir="auto">
          <button class="btn btn--sm btn--quiet" type="button" data-miss-ignore>התעלמות</button></div></li>`).join('')}</ul>` : ''}
      ${redirects.length ? `<h3 class="miss-sub">הפניות</h3><ul class="redirect-list">${redirects.map(([from, to]) => `<li><bdi dir="ltr">${escape(decodeURIComponentSafe(from))}</bdi><span aria-hidden="true">←</span><span>${escape(labelOf(to))}</span><button class="icon-btn" type="button" data-unredirect="${escape(from)}" aria-label="ביטול ההפניה מ־${escape(from)}">${icon('x')}</button></li>`).join('')}</ul>` : ''}`;
  }
  const decodeURIComponentSafe = p => { try { return decodeURIComponent(p); } catch { return p; } };
  const saveMissing = async change => { try { missing = await api('/api/admin/missing', change); $('#st-missing').innerHTML = missingHtml(); return true; } catch (error) { toast(error.message, true); return false; } };
  $('#st-missing').addEventListener('click', async event => {
    const row = event.target.closest('[data-miss]'), to = event.target.closest('[data-miss-to]'), ignore = event.target.closest('[data-miss-ignore]'), un = event.target.closest('[data-unredirect]');
    if (to && row && await saveMissing({from: row.dataset.miss, to: to.dataset.missTo})) toast(`מעכשיו ${decodeURIComponentSafe(row.dataset.miss)} מוביל ל${labelOf(to.dataset.missTo)}`);
    else if (ignore && row) saveMissing({from: row.dataset.miss, ignore: true});
    else if (un) saveMissing({from: un.dataset.unredirect, to: null});
  });
  // picking a page by its name in the search field sets the redirect at once
  $('#st-missing').addEventListener('change', async event => {
    const input = event.target.closest('.miss-other'), row = input?.closest('[data-miss]'); if (!row) return;
    const target = missing.targets.find(t => t.label === input.value.trim() || t.to === input.value.trim());
    if (!target) { toast('בחרו דף מהרשימה', true); return; }
    if (await saveMissing({from: row.dataset.miss, to: target.to})) toast(`מעכשיו ${decodeURIComponentSafe(row.dataset.miss)} מוביל ל${target.label}`);
  });
  api('/api/admin/missing').then(r => { missing = r; $('#st-missing').innerHTML = missingHtml(); }).catch(() => {});
})();
