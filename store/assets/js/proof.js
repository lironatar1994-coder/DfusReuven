/* The customer's design page (/proof/<link>, phase 4): the hours ahead to approve, then each sketch to approve or to
   send back with what to change. One page for every design; the link itself is the key. */
(() => {
  const token = location.pathname.split('/')[2] || '';
  const root = document.getElementById('proof');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const money = n => `${new Intl.NumberFormat('he-IL', {maximumFractionDigits: n % 1 ? 2 : 0}).format(n)} ₪`;
  const hoursText = h => h === .5 ? 'חצי שעה' : h === 1 ? 'שעה אחת' : h === 2 ? 'שעתיים' : `${h} שעות`;
  const day = iso => new Date(iso).toLocaleDateString('he-IL', {day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem'});
  const fileUrl = f => `/files/${encodeURIComponent(f.id)}?token=${encodeURIComponent(f.token)}`;
  const waLink = phone => { const d = String(phone || '').replace(/\D/g, ''); return d ? `https://wa.me/${d.startsWith('0') ? `972${d.slice(1)}` : d}` : ''; };
  let data = null, changing = false, confirming = false, busy = false, stampNow = false, seenRound = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function api(body) {
    const response = await fetch(`/api/proof/${encodeURIComponent(token)}`, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'לא ניתן להשלים כרגע. נסו שוב');
    return result;
  }
  // a sketch: an image shows itself, a PDF opens in a new tab
  const sketch = (f, fresh = false) => /^image\//.test(f.type || '') ? `<a class="proof-sketch${fresh ? ' is-fresh' : ''}" href="${fileUrl(f)}" target="_blank" rel="noopener"><img src="${fileUrl(f)}" alt="${esc(f.name)}"></a>`
    : `<a class="proof-sketch proof-sketch--file" href="${fileUrl(f)}" target="_blank" rel="noopener"><b>PDF</b><span>${esc(f.name)}</span></a>`;

  function render() {
    const d = data, last = d.rounds.at(-1), first = d.customer.split(/\s+/)[0] || '';
    const meta = [first, d.orderNumber ? `הזמנה ${d.orderNumber}` : '', ...d.options].filter(Boolean).join(' · ');
    const head = `<section class="proof-card proof-card--head"><h1>${esc(d.product)}</h1>${meta ? `<p class="proof-meta">${esc(meta)}</p>` : ''}<span class="proof-status proof-status--${esc(d.status)}">${esc(d.statusLabel)}</span></section>`;
    // a new sketch comes out like paper from a printer, once
    const fresh = d.status === 'proof' && last && last.n > seenRound && !still; if (last) seenRound = Math.max(seenRound, last.n);
    let main = '';
    if (d.status === 'estimate') {
      main = `<section class="proof-card proof-estimate"><h2>העבודה הגרפית</h2><p class="proof-big">${hoursText(d.hours)} <span>·</span> ${money(d.cost)}</p><p class="proof-soft">${money(d.hourly)} לשעה</p>
        <button class="btn btn--primary btn--lg btn--block" type="button" data-act="hours">מאשרים, אפשר להתחיל</button></section>`;
    } else if (d.status === 'proof' && last) {
      main = `<section class="proof-card"><h2>סקיצה ${last.n}</h2><div class="proof-sketches">${last.files.map(f => sketch(f, fresh)).join('')}</div>${last.note ? `<p class="proof-note">${esc(last.note)}</p>` : ''}
        ${changing ? `<label class="proof-field"><span>מה לשנות?</span><textarea class="input" rows="4" maxlength="1500" dir="auto" data-comment></textarea></label>
          <div class="proof-actions"><button class="btn btn--primary btn--lg" type="button" data-act="changes">שליחת התיקונים</button><button class="btn btn--ghost btn--lg" type="button" data-act="back">חזרה</button></div>`
        : confirming ? `<div class="proof-confirm" role="group" aria-label="אישור להדפסה"><p class="proof-confirm__title">לאשר את סקיצה ${last.n} להדפסה?</p>
          <label class="proof-check"><input type="checkbox" data-checked><span>בדקתי שמות, תאריכים, שעות ומקום</span></label>
          <div class="proof-actions"><button class="btn btn--primary btn--lg" type="button" data-act="approve" disabled>מאשרים להדפסה</button><button class="btn btn--ghost btn--lg" type="button" data-act="back">חזרה</button></div></div>`
        : `<div class="proof-actions"><button class="btn btn--primary btn--lg" type="button" data-act="confirm">מאשרים את הסקיצה</button><button class="btn btn--ghost btn--lg" type="button" data-act="change">צריך תיקון</button></div>`}</section>`;
    } else if (d.status === 'approved') {
      // the approved sketch carries the shop's stamp; it is pressed on at the moment of approval
      main = `<section class="proof-card proof-done"><h2>הסקיצה אושרה</h2>${last ? `<div class="proof-sketches proof-sketches--stamped${stampNow ? ' is-pressed' : ''}">${last.files.map(f => sketch(f)).join('')}<span class="proof-stamp${stampNow ? ' is-new' : ''}" aria-hidden="true">אושר</span></div>` : ''}<p>ממשיכים להדפסה. נעדכן כשההזמנה מוכנה.</p></section>`;
      stampNow = false;
    } else if (d.status === 'changes') {
      main = `<section class="proof-card"><h2>התיקונים אצלנו</h2>${last?.comment ? `<p class="proof-note">${esc(last.comment)}</p>` : ''}<p>הסקיצה הבאה תגיע לכאן ובוואטסאפ.</p></section>`;
    } else if (d.status === 'working') {
      main = `<section class="proof-card"><h2>העיצוב בעבודה</h2><p>${d.hours ? `אישרתם ${hoursText(d.hours)} עבודה. ` : ''}הסקיצה הראשונה תגיע לכאן ובוואטסאפ.</p></section>`;
    } else if (d.status === 'cancelled') {
      main = `<section class="proof-card"><h2>העיצוב בוטל</h2></section>`;
    } else {
      main = `<section class="proof-card"><h2>קיבלנו את הבקשה</h2><p>נחזור אליכם עם הערכת שעות לפני שמתחילים.</p></section>`;
    }
    const earlier = d.rounds.slice(0, d.status === 'proof' || d.status === 'approved' ? -1 : undefined).filter(r => r.answer);
    const history = earlier.length ? `<details class="proof-card proof-history"><summary>סקיצות קודמות (${earlier.length})</summary>${earlier.map(r => `<div class="proof-round"><p class="proof-soft">סקיצה ${r.n} · ${day(r.at)}</p><div class="proof-sketches proof-sketches--small">${r.files.map(sketch).join('')}</div>${r.comment ? `<p class="proof-note">${esc(r.comment)}</p>` : ''}</div>`).join('')}</details>` : '';
    const brief = d.brief || d.style ? `<details class="proof-card proof-brief"><summary>מה ביקשתם</summary>${d.style ? `<p><b>${esc(d.style)}</b></p>` : ''}${d.brief ? `<p class="proof-note">${esc(d.brief)}</p>` : ''}</details>` : '';
    const wa = waLink(d.shop.whatsapp || d.shop.phone);
    const foot = `<p class="proof-foot">${esc(d.shop.name)}${d.shop.phone ? ` · <a href="tel:${esc(String(d.shop.phone).replace(/[^\d+]/g, ''))}"><bdi>${esc(d.shop.phone)}</bdi></a>` : ''}${wa ? ` · <a href="${esc(wa)}" target="_blank" rel="noopener">וואטסאפ</a>` : ''}</p>`;
    root.innerHTML = head + main + history + brief + `<p class="store-error" role="alert" hidden data-error></p>` + foot;
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b || busy) return;
    const act = b.dataset.act;
    if (act === 'change' || act === 'back') { changing = act === 'change'; confirming = false; render(); if (changing) root.querySelector('[data-comment]')?.focus(); return; }
    if (act === 'confirm') { confirming = true; render(); root.querySelector('[data-checked]')?.focus(); return; }
    const error = root.querySelector('[data-error]');
    const body = act === 'changes' ? {action: 'changes', comment: root.querySelector('[data-comment]').value} : {action: act};
    busy = true; b.disabled = true;
    try { data = await api(body); changing = false; confirming = false; stampNow = act === 'approve' && !still; render(); window.scrollTo({top: 0, behavior: still ? 'auto' : 'smooth'}); }
    catch (err) { error.hidden = false; error.textContent = err.message; b.disabled = false; }
    finally { busy = false; }
  });
  root.addEventListener('change', e => { if (e.target.matches('[data-checked]')) { const b = root.querySelector('[data-act="approve"]'); if (b) b.disabled = !e.target.checked; } });
  api().then(result => { data = result; render(); })
    .catch(error => { root.innerHTML = `<section class="proof-card"><h2>${esc(error.message)}</h2></section>`; });
})();
