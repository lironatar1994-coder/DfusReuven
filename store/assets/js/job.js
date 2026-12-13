/* /job/<link>: the page a supplier opens from the job email or WhatsApp message.
   It shows where the job stands (steps at the top), what to make, by when, where it goes and the agreed price, lets the
   supplier download every file (one by one with each one's pixel size, or all of them in one ZIP) and print a job sheet
   for the workshop, and takes the answer: "מאשר" (with the day it will be ready), a price of its own, or "לא יכול" (with
   a reason), then "נמסר לשליח" or "מוכן לאיסוף" (with the hours the courier may come, which it can still change), and the
   invoice (a photo or a file, with its amount). A job the shop updated shows what changed and asks for a new approval.
   Also: a shipping label and thank-you note in Dfus Reuven's name, a barcode scan for the tracking number, two minutes to
   take a mark back, photos of the finished work, the payment once made, a zoom on the print file with its edge marked,
   calendar entries, and a link to all the supplier's jobs. The page checks for news every 30 seconds.
   Suppliers are busy: each state shows what to make, by when, and one main button. Everything optional (a question,
   photos, the invoice and payment, the calendar) waits folded in one list, one tap away.
   No login: the link is the key. */
(() => {
  const token = location.pathname.split('/')[2] || '';
  const root = document.getElementById('job');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const bidi = value => escape(value).replace(/\d+(?:[.:]\d+)?(?:\s*[×–]\s*\d+(?:[.:]\d+)?)+/g, m => `<bdi dir="ltr">${m}</bdi>`);
  const money = value => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2}).format(value || 0);
  const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', {weekday: 'long', day: 'numeric', month: 'long'});
  const when = iso => new Date(iso).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'});
  const clock = iso => new Date(iso).toLocaleTimeString('he-IL', {timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit'});
  const icon = name => `<svg class="ic" aria-hidden="true"><use href="#a-${name}"/></svg>`;
  const digits = phone => String(phone || '').replace(/\D/g, '');
  const fileUrl = (id, download) => `/api/job/${token}/files/${id}${download ? '?download=1' : ''}`;
  // "2362×1063 פיקסלים", and for a print file the resolution at its print size (under 150 DPI is marked)
  const pixels = (f, print) => {
    if (!f.w || !f.h) return '';
    const dpi = print ? Math.round(Math.min(f.w / (print.w / 2.54), f.h / (print.h / 2.54))) : null;
    return `<span class="px${dpi !== null && dpi < 150 ? ' px--low' : ''}"><bdi dir="ltr">${f.w}×${f.h}</bdi> פיקסלים${dpi ? ` · <bdi dir="ltr">${dpi} DPI</bdi>${dpi < 150 ? ' (רזולוציה נמוכה)' : ''}` : ''}</span>`;
  };
  // days and hours in Israel, whatever the supplier's phone is set to
  const todayIL = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const nowHM = () => new Date().toLocaleTimeString('en-GB', {timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  const plusDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
  const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const dayWord = d => d === todayIL() ? 'היום' : d === plusDays(todayIL(), 1) ? 'מחר' : day(d);
  // the same, short, for a line that has buttons next to it ("יום ד׳, 21.10")
  const dayShort = d => d === todayIL() ? 'היום' : d === plusDays(todayIL(), 1) ? 'מחר' : new Date(d + 'T12:00:00').toLocaleDateString('he-IL', {weekday: 'short', day: 'numeric', month: 'numeric'});
  const span = w => `<bdi dir="ltr">${escape(w.from)}–${escape(w.to)}</bdi>`;
  // the first stretch of at least an hour in the supplier's working hours, from now on: when the courier may come
  function pickupDefault() {
    const hours = job.supplier.hours || {};
    for (let i = 0, d = todayIL(); i < 8; i++, d = plusDays(d, 1)) {
      const open = dow(d) === 6 ? null : hours[dow(d)];
      if (!open) continue;
      const from = Math.max(mins(open[0]), i ? 0 : Math.ceil((mins(nowHM()) + 1) / 30) * 30);
      if (mins(open[1]) - from >= 60) return {day: d, from: hm(from), to: open[1]};
    }
    return {day: plusDays(todayIL(), 1), from: '09:00', to: '17:00'};
  }
  // how long is left to answer: "שעתיים ו־15 דקות"; far away, the day and hour instead
  function timeLeft() {
    const left = Math.round((Date.parse(job.respondBy) - Date.now()) / 60000);
    if (left <= 0) return 'עבר הזמן לתשובה. עדיין אפשר לענות';
    if (left > 12 * 60) return `נשמח לתשובה עד ${new Date(job.respondBy).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', weekday: 'long', hour: '2-digit', minute: '2-digit'})}`;
    const h = Math.floor(left / 60), m = left % 60, hours = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`, minutes = m === 1 ? 'דקה' : `${m} דקות`;
    return `נשארו <strong>${h && m ? `${hours} ו־${minutes}` : h ? hours : minutes}</strong> לתשובה · עד ${clock(job.respondBy)}`;
  }
  const shortDay = d => new Date(d + 'T12:00:00').toLocaleDateString('he-IL', {day: 'numeric', month: 'numeric'});
  const PAY = {transfer: 'העברה בנקאית', bit: 'ביט', check: 'צ׳ק', cash: 'מזומן', other: 'אחר'};
  const store = {get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } }};
  const openRows = new Map();
  let job = null, mode = '', whatOpen = null, invoiceFile = null, invoicePreview = '', newFrom = Infinity, pending = null;
  // messages from the shop since the supplier's last visit are marked "חדש" (counted on this device)
  function arrived(data) {
    const shop = data.messages.filter(m => m.from === 'shop').length, seen = store.get(`dr-job-seen-${token}`);
    newFrom = seen === null ? shop : Number(seen);
    store.set(`dr-job-seen-${token}`, String(shop));
    job = data;
  }
  // a calendar entry: the ready day (all day) or the courier's hours
  function calendar({title, day: on, from, to}) {
    const d = on.replace(/-/g, ''), stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const when = from ? [`DTSTART;TZID=Asia/Jerusalem:${d}T${from.replace(':', '')}00`, `DTEND;TZID=Asia/Jerusalem:${d}T${to.replace(':', '')}00`] : [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${plusDays(on, 1).replace(/-/g, '')}`];
    const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dfus Reuven//Job//HE', 'BEGIN:VEVENT', `UID:job-${job.number}-${from ? 'pickup' : 'ready'}@dfusreuven`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${title}`, `URL:${location.href}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(new Blob([text], {type: 'text/calendar'})), download: `job-${job.number}.ics`});
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function toast(text, error = false) {
    const el = document.getElementById('toast');
    el.className = 'toast' + (error ? ' toast--error' : '');
    el.innerHTML = (error ? '' : icon('check')) + `<span>${escape(text)}</span>`;
    el.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { el.hidden = true; }, error ? 7000 : 3500);
  }
  const STATE = {
    sent: ['sent', 'clock', 'מחכים לתשובה שלך', null],
    offered: ['sent', 'clock', 'שלחת הצעת מחיר', 'דפוס ראובן יחזור אליך בהקדם.'],
    accepted: ['ok', 'check', 'אישרת את העבודה. תודה!', null],
    declined: ['off', 'x', 'סימנת שהעבודה לא אפשרית', 'דפוס ראובן קיבל את ההודעה. אין צורך לעשות דבר.'],
    shipped: ['ok', 'truck', 'סימנת שהעבודה נמסרה לשליח', 'תודה! דפוס ראובן עודכן.'],
    ready: ['ok', 'truck', 'סימנת שהעבודה מוכנה לאיסוף', 'שליח מטעם דפוס ראובן יגיע לאסוף. תודה!'],
    done: ['ok', 'check', 'העבודה הושלמה', 'תודה רבה!'],
    cancelled: ['off', 'x', 'העבודה בוטלה', 'אין צורך לייצר אותה. סליחה על הטרחה.'],
  };
  const finished = () => ['ready', 'shipped', 'done'].includes(job.status);

  /* ---------- where the job stands ---------- */
  function stepsHtml() {
    if (['declined', 'cancelled'].includes(job.status)) return '';
    const steps = ['נשלחה', 'אושרה', job.carrier === 'ours' ? 'מוכנה לאיסוף' : 'נמסרה לשליח', 'שולם'];
    const done = job.paid ? 4 : finished() ? 3 : job.status === 'accepted' ? 2 : 1;
    return `<ol class="job-steps" aria-label="מצב העבודה">${steps.map((s, i) => `<li class="${i < done ? 'is-done' : i === done ? 'is-now' : ''}"${i === done ? ' aria-current="step"' : ''}><span class="job-steps__dot">${i < done ? icon('check') : i + 1}</span><span>${s}</span></li>`).join('')}</ol>`;
  }
  function stateHtml() {
    const [tone, ic, base, baseText] = STATE[job.status] || STATE.sent;
    const updated = job.status === 'sent' && job.revision > 1;
    const title = updated ? 'העבודה עודכנה. נשמח לאישור מחדש' : job.status === 'offered' ? `שלחת הצעת מחיר: ${money(job.offer?.price)}` : base;
    const text = job.status === 'sent' ? (job.respondBy ? `<span data-countdown>${timeLeft()}</span>` : '')
      : job.status === 'declined' && job.declineReason ? escape(job.declineReason)
      : job.status === 'cancelled' && job.offer?.status === 'declined' ? 'המחיר לא התאים הפעם. תודה על התשובה!'
      : job.status === 'ready' && job.pickup ? `שליח מטעם דפוס ראובן יגיע ${escape(dayWord(job.pickup.day))} בין ${span(job.pickup)}. תודה!`
      : job.status === 'accepted' && job.offer?.status === 'accepted' ? `המחיר שלך אושר: ${money(job.supplierTotal)}. אפשר להתחיל.`
      : baseText || (job.carrier === 'supplier' ? 'כשהעבודה יוצאת, מסמנים למטה "נמסר לשליח".' : 'כשהעבודה מוכנה, מסמנים למטה "מוכן לאיסוף" ושליח יגיע.');
    const undo = job.undoUntil && Date.parse(job.undoUntil) > Date.now() ? `<button class="btn btn--sm job-undo" type="button" data-act="undo">סומן בטעות? ביטול <span data-undo-left>${undoLeft()}</span></button>` : '';
    return `<div class="job-state job-state--${tone}">${icon(ic)}<div><b>${title}</b>${text ? `<span>${text}</span>` : ''}${undo}</div></div>`;
  }
  const undoLeft = () => { const s = Math.max(0, Math.round((Date.parse(job.undoUntil) - Date.now()) / 1000)); return `(${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`; };
  // one folded row of the "more" list; it stays open or closed across redraws as the supplier left it
  const row = (key, id, ic, title, hint, body, fallback) => `<details class="job-more__row" data-row="${key}" id="${id}"${(openRows.has(key) ? openRows.get(key) : fallback) ? ' open' : ''}><summary>${icon(ic)}<span class="job-more__title">${title}</span>${hint ? `<span class="job-more__hint">${hint}</span>` : ''}${icon('chev-down')}</summary><div class="job-more__body">${body}</div></details>`;
  const working = () => ['accepted', 'shipped', 'ready', 'done'].includes(job.status);
  // photos of the finished work: the shop sees them before the work reaches the customer
  function photosRow() {
    const list = job.photos || [];
    return row('photos', 'jb-photos', 'camera', 'צילום העבודה', list.length ? `${list.length === 1 ? 'תמונה אחת' : `${list.length} תמונות`}` : 'לא חובה',
      `${list.length ? `<div class="job-photos">${list.map(p => `<figure><a href="/api/job/${token}/photos/${p.id}" target="_blank" rel="noopener"><img src="/api/job/${token}/photos/${p.id}" alt="צילום העבודה" loading="lazy"></a><button class="icon-btn" type="button" data-photo-delete="${escape(p.id)}" aria-label="מחיקת התמונה">${icon('x')}</button></figure>`).join('')}</div>` : ''}
      ${list.length < 6 ? `<input type="file" id="jb-photo" class="invoice-file" accept="image/jpeg,image/png,image/webp"><label class="btn" for="jb-photo">${icon('camera')}${list.length ? 'עוד תמונה' : 'צילום'}</label>` : ''}`, false);
  }
  // everything optional, in one list: the invoice and payment, photos, a question, the calendar
  function moreHtml() {
    const rows = [];
    if (working()) rows.push(invoiceRow(), photosRow());
    rows.push(askRow());
    const cal = job.status === 'accepted' && job.readyBy ? 'ready' : job.status === 'ready' && job.pickup ? 'pickup' : '';
    if (cal) rows.push(`<button class="job-more__row job-more__link" type="button" data-cal="${cal}">${icon('calendar')}<span class="job-more__title">הוספה ליומן</span><span class="job-more__hint">${cal === 'ready' ? `מוכן עד ${escape(dayShort(job.readyBy))}` : `איסוף ${escape(dayShort(job.pickup.day))}`}</span></button>`);
    return `<section class="card job-more">${rows.join('')}</section>`;
  }

  /* ---------- what to make ---------- */
  // what an update changed on this line: the texts before and after, and the new print file
  const changeOf = item => job.status === 'sent' && job.revision > 1 ? job.changes?.lines?.[item.line] || null : null;
  function changedHtml(change) {
    if (!change) return '';
    const row = (label, from, to) => `<p><span class="muted">${escape(label)}:</span> ${from ? `<s>${escape(from)}</s> ` : ''}<b>${escape(to) || '<span class="muted">(נמחק)</span>'}</b></p>`;
    return `<div class="job-changed"><span class="changed-tag">עודכן</span>${change.text ? row('טקסט', change.text.from, change.text.to) : ''}${(change.fields || []).map(f => row(f.label, f.from, f.to)).join('')}${change.file ? '<p><b>קובץ הדפסה חדש</b> (למטה)</p>' : ''}</div>`;
  }
  function itemHtml(item) {
    const print = item.files.filter(f => f.kind === 'print'), photos = item.files.filter(f => f.kind === 'photo');
    const facts = [item.sku ? `מק״ט ${escape(item.sku)}` : '', item.sizeLabel ? bidi(item.sizeLabel) : '', escape(item.color)].filter(Boolean).join(' · ');
    const change = changeOf(item);
    return `<li class="job-item${change ? ' job-item--changed' : ''}">
      ${item.image ? `<img src="/${escape(item.image)}" alt="" loading="lazy">` : '<span></span>'}
      <div><b>${escape(item.name)}</b><span class="sub">${facts}</span><span class="sub">${money(item.unitPrice)} ליחידה</span></div>
      <div class="job-item__qty"><b class="num">×${item.quantity}</b><span class="sub num">${money(item.total)}</span></div>
      ${changedHtml(change)}
      ${(item.fields || []).length ? `<div class="job-texts">${item.fields.map(f => `<p><span class="muted">${escape(f.label)}:</span> <bdi>${escape(f.value)}</bdi></p>`).join('')}</div>` : ''}
      ${!(item.fields || []).length && ((item.text && !change?.text) || item.texts.length) ? `<div class="job-texts">${item.text && !change?.text ? `<p><span class="muted">טקסט:</span> ${escape(item.text)}</p>` : ''}${item.texts.map(t => `<p><span class="muted">טקסט בעיצוב:</span> ${escape(t)}</p>`).join('')}</div>` : ''}
      ${print.length || photos.length ? `<div class="job-files">
        ${print.map(f => `<div class="job-file job-file--print${change?.file && /^updated-/.test(f.name || '') ? ' job-file--new' : ''}">${/\.pdf$/i.test(f.name || '') ? `<a href="${fileUrl(f.id)}" target="_blank" rel="noopener"><span class="job-file__pdf">PDF</span></a>` : `<button class="job-file__zoom" type="button" data-zoom="${escape(f.id)}" data-line="${item.line}" aria-label="הגדלה של קובץ ההדפסה"><img src="${fileUrl(f.id)}" alt="קובץ ההדפסה של ${escape(item.name)}" loading="lazy"></button>`}<div class="job-file__row"><span>קובץ להדפסה${item.print ? ` · <bdi dir="ltr">${Math.round(item.print.w * 10) / 10}×${Math.round(item.print.h * 10) / 10}</bdi> ס״מ` : ''}<br>${pixels(f, item.print)}</span><a class="btn btn--sm" href="${fileUrl(f.id, true)}">${icon('download')}הורדה</a></div></div>`).join('')}
        ${photos.map((f, k) => `<div class="job-file"><a href="${fileUrl(f.id)}" target="_blank" rel="noopener">${/\.pdf$/i.test(f.name || '') ? '<span class="job-file__pdf">PDF</span>' : `<img src="${fileUrl(f.id)}" alt="תמונה מקורית ${k + 1}" loading="lazy">`}</a>${pixels(f)}<a class="btn btn--sm" href="${fileUrl(f.id, true)}">${icon('download')}תמונה ${k + 1}</a></div>`).join('')}
      </div>${photos.length ? `<p class="hint muted" style="grid-column:1/-1">${print.length ? 'התמונות המקוריות של הלקוח, אם צריך להדפיס מחדש.' : 'התמונות של הלקוח להדפסה.'}</p>` : ''}` : ''}
    </li>`;
  }
  // once the work is out, "what to make" folds into one line and opens on a tap
  function whatHtml() {
    const vat = job.supplier.vat === 'included' ? 'כולל מע״מ' : job.supplier.vat === 'exempt' ? '' : 'לפני מע״מ';
    const files = job.items.reduce((n, item) => n + item.files.length, 0), open = whatOpen ?? !finished();
    const sum = `${job.items.map(i => `${escape(i.name)} ×${i.quantity}`).join(', ')} · ${money(job.supplierTotal)}`;
    return `<details class="card job-what" id="jb-what"${open ? ' open' : ''}><summary><h2>מה לייצר</h2><span class="job-what__sum">${sum}</span>${icon('chev-down')}</summary>
      ${files > 1 ? `<a class="btn btn--sm job-what__zip" href="/api/job/${token}/files.zip" download>${icon('download')}הורדת כל הקבצים (${files})</a>` : ''}
      <ul class="job-items">${job.items.map(itemHtml).join('')}</ul>
      <div class="job-total"><span>סה״כ לתשלום לך${vat ? ` <small class="muted">${vat}</small>` : ''}</span><span class="num">${money(job.supplierTotal)}</span></div></details>`;
  }

  /* ---------- delivery: what happens now, in the job's own state ---------- */
  const pickupFields = w => `<fieldset class="job-pickup"><legend>מתי השליח יכול לבוא?</legend>
      <label class="field">יום<input class="input" type="date" id="jb-pickup-day" min="${todayIL()}" max="${plusDays(todayIL(), 14)}" value="${escape(w.day)}"></label>
      <label class="field">משעה<input class="input" type="time" id="jb-pickup-from" step="1800" value="${escape(w.from)}"></label>
      <label class="field">עד<input class="input" type="time" id="jb-pickup-to" step="1800" value="${escape(w.to)}"></label></fieldset>`;
  function deliveryHtml() {
    // straight to the customer: it goes out as Dfus Reuven, and the customer never learns a supplier made it
    const neutral = `<ul class="job-rules"><li>השולח על המשלוח: <b>דפוס ראובן</b></li><li>באריזה אין שם, מדבקה, חשבונית, תעודת משלוח או כרטיס ביקור שלך</li><li>אין פנייה ישירה ללקוח. כל שאלה עוברת דרכנו</li></ul>`;
    const from = job.supplier.address ? `<p class="job-line">${icon('pin')}<span>איסוף מ: ${escape(job.supplier.address)}</span></p>` : '';
    if (job.carrier === 'ours') {
      if (job.status === 'ready' && mode === 'pickup') return `${pickupFields(job.pickup || pickupDefault())}<div class="job-inline-actions"><button class="btn btn--primary btn--sm" type="button" data-act="pickup">שמירת השעות</button><button class="btn btn--sm" type="button" data-mode="">חזרה</button></div>`;
      if (job.status === 'ready') return `<p class="job-line job-line--big">${icon('truck')}<span>${job.pickup ? `השליח יגיע <b>${escape(dayWord(job.pickup.day))}</b>, ${span(job.pickup)}` : 'השליח יגיע בקרוב'}</span></p>${from}
        <div class="job-inline-actions"><button class="btn btn--sm" type="button" data-mode="pickup">${icon('clock')}שינוי שעות</button></div>${job.destination === 'shop' ? '' : neutral}`;
      if (job.status === 'done') return `<p class="job-line">${icon('check')}<span>השליח של דפוס ראובן אסף את העבודה.</span></p>`;
      return `<p class="job-line">${icon('truck')}<span><b>שליח מטעם דפוס ראובן יאסוף ממך.</b></span></p>${from}${job.destination === 'shop' ? '' : neutral}`;
    }
    const to = job.shipTo || {};
    return `<p><b>${job.destination === 'shop' ? 'שליחה לדפוס ראובן' : 'שליחה ישר ללקוח'}, עם השליח שלך:</b></p>
      <p class="job-address">${escape(to.name)}<br>${escape(to.address)}<br><a href="tel:${escape(digits(to.phone))}"><bdi>${escape(to.phone)}</bdi></a></p>
      ${job.destination === 'shop' ? '<p class="muted">בלי מדבקה או מיתוג שלך.</p>' : `${neutral}
        ${['accepted', 'shipped'].includes(job.status) ? `<div class="job-inline-actions"><button class="btn btn--sm" type="button" data-print-label>${icon('printer')}מדבקת משלוח ופתק תודה</button></div>` : ''}`}
      ${job.tracking ? `<p class="job-line">${icon('truck')}<span>מספר משלוח: <bdi>${escape(job.tracking)}</bdi></span></p>` : ''}`;
  }

  // printed from "מדבקת משלוח ופתק תודה": the sender is Dfus Reuven, and the note in the package is from Dfus Reuven
  function labelHtml() {
    if (job.carrier !== 'supplier' || job.destination !== 'customer') return '';
    const to = job.shipTo || {};
    return `<section class="job-label-sheet" aria-hidden="true">
      <div class="ship-label"><div class="ship-label__from"><span>מאת</span><b>${escape(job.shop.name)}</b><span>${escape(job.shop.address)} · <bdi>${escape(job.shop.phone)}</bdi></span></div>
        <div class="ship-label__to"><span>אל</span><b>${escape(to.name)}</b><span>${escape(to.address)}</span><bdi>${escape(to.phone)}</bdi></div></div>
      <div class="thanks-card"><img src="/assets/brand/logo.svg" alt="" width="170" height="36"><b>תודה שבחרתם בדפוס ראובן!</b><span>נשמח לראות אתכם שוב</span><span>${escape(job.shop.site || '')}${job.shop.site ? ' · ' : ''}<bdi>${escape(job.shop.phone)}</bdi></span></div></section>`;
  }

  /* ---------- the invoice: a photo or a file, its amount, one button ---------- */
  const pickHtml = () => invoiceFile
    ? `<label class="invoice-pick invoice-pick--chosen" for="jb-invoice">${invoicePreview ? `<img src="${invoicePreview}" alt="">` : '<span class="job-file__pdf">PDF</span>'}<span><b>${escape(invoiceFile.name)}</b><span class="sub">${invoiceFile.size < 1048576 ? `${Math.max(1, Math.round(invoiceFile.size / 1024))}KB` : `${(invoiceFile.size / 1048576).toFixed(1)}MB`}</span></span><span class="btn btn--sm">החלפה</span></label>`
    : `<label class="invoice-pick" for="jb-invoice">${icon('camera')}<span><b>צילום או קובץ של החשבונית</b><span class="sub">תמונה או PDF</span></span></label>`;
  function invoiceRow() {
    const off = job.invoice?.amount && Math.abs(job.invoice.amount - job.due) > 1;
    const paid = job.paid ? `<p class="job-line job-line--paid">${icon('check')}<span>שולם לך ${shortDay(job.paid.at)} · <b>${money(job.paid.amount)}</b>${PAY[job.paid.method] ? ` · ${PAY[job.paid.method]}` : ''}${job.paid.ref ? ` · אסמכתא <bdi>${escape(job.paid.ref)}</bdi>` : ''}</span></p>` : '';
    const hint = job.paid ? `שולם ${shortDay(job.paid.at)}` : job.invoice ? (off ? 'הסכום שונה' : 'התקבלה') : `סוכם ${money(job.due)}`;
    const vat = job.supplier.vat === 'included' ? ' (כולל מע״מ)' : job.supplier.vat === 'exempt' ? '' : ' (לפני מע״מ)';
    const body = job.invoice && mode !== 'invoice'
      ? `${paid}<p class="job-line">${icon('file')}<span>החשבונית התקבלה: ${escape(job.invoice.name)}${job.invoice.amount ? ` · <b>${money(job.invoice.amount)}</b>` : ''}</span></p>
        ${off ? `<p class="job-state job-state--sent">${icon('clock')}<span>הסכום שונה ממה שסוכם (${money(job.due)}). נבדוק ונחזור אליך.</span></p>` : ''}
        <button class="btn btn--sm btn--quiet" type="button" data-mode="invoice">החלפת החשבונית</button>`
      : `${paid}<input type="file" id="jb-invoice" class="invoice-file" accept="application/pdf,image/jpeg,image/png,image/webp">
        <div id="jb-invoice-pick">${pickHtml()}</div>
        <div class="invoice-amount"><label class="field">הסכום בחשבונית${vat}<span class="money"><input class="input" id="jb-amount" type="number" min="0.01" step="0.01" inputmode="decimal" dir="ltr"><span class="money__sym">₪</span></span></label><span class="invoice-agreed">סוכם: <b class="num">${money(job.due)}</b></span></div>
        <div class="job-inline-actions"><button class="btn btn--primary" type="button" data-act="invoice">${icon('upload')}שליחת החשבונית</button>${job.invoice ? '<button class="btn" type="button" data-mode="">חזרה</button>' : ''}</div>`;
    // after the work is out, the invoice is what is left to do: open
    return row('invoice', 'jb-invoice-card', 'file', job.paid ? 'חשבונית ותשלום' : 'חשבונית', hint, body, mode === 'invoice' || (finished() && !job.invoice && !job.paid));
  }
  // a phone photo of an invoice is made smaller before it goes up (a long side of 2400 pixels is plenty to read)
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 3 * 1048576) return file;
    try {
      const image = await createImageBitmap(file), scale = Math.min(1, 2400 / Math.max(image.width, image.height));
      const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(image.width * scale), height: Math.round(image.height * scale)});
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85));
      return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', {type: 'image/jpeg'}) : file;
    } catch { return file; }
  }

  /* ---------- questions, phone and WhatsApp in one place ---------- */
  function askRow() {
    const contact = `<a class="btn btn--sm btn--quiet" href="tel:${escape(digits(job.shop.phone))}">${icon('phone')}<bdi>${escape(job.shop.phone)}</bdi></a>${job.shop.whatsapp ? `<a class="btn btn--sm btn--quiet" href="https://wa.me/${escape(digits(job.shop.whatsapp))}?text=${encodeURIComponent(`שלום, לגבי עבודה מס׳ ${job.number}: `)}" target="_blank" rel="noopener">${icon('chat')}וואטסאפ</a>` : ''}`;
    if (['cancelled', 'declined'].includes(job.status)) return row('ask', 'jb-thread', 'chat', 'שאלה לדפוס ראובן', '', `<div class="job-ask">${contact}</div>`, false);
    let k = 0;
    const thread = job.messages.map(m => { const fresh = m.from === 'shop' && k++ >= newFrom; return {m, fresh}; });
    const fresh = thread.some(t => t.fresh);
    // a new answer from the shop opens the row by itself
    return row('ask', 'jb-thread', 'chat', 'שאלה לדפוס ראובן', fresh ? '<span class="changed-tag">תשובה חדשה</span>' : job.messages.length ? `${job.messages.length} הודעות` : '',
      `${thread.length ? `<ul class="thread">${thread.map(({m, fresh: isNew}) => `<li class="thread__msg thread__msg--${m.from}${isNew ? ' thread__msg--new' : ''}">${isNew ? '<span class="changed-tag">חדש</span>' : ''}<p>${escape(m.text)}</p><span class="muted">${m.from === 'shop' ? 'דפוס ראובן' : 'אני'} · ${when(m.at)}</span></li>`).join('')}</ul>` : ''}
      <textarea class="input textarea" id="jb-question" rows="2" maxlength="1000" dir="rtl" aria-label="השאלה שלך" placeholder="למשל: הקובץ חתוך בצד, להמשיך?"></textarea>
      <div class="job-ask"><button class="btn" type="button" data-act="question">${icon('chat')}שליחה</button><span class="job-ask__or">${contact}</span></div>`, fresh);
  }

  /* ---------- the answer bar at the bottom ---------- */
  const vatWord = () => job.supplier.vat === 'included' ? ' (כולל מע״מ)' : job.supplier.vat === 'exempt' ? '' : ' (לפני מע״מ)';
  const dateBox = (value, label = 'מוכן עד') => `<label class="job-date"><span>${label}</span><input type="date" id="jb-ready" min="${todayIL()}" max="${plusDays(todayIL(), 90)}" value="${escape(value || '')}"></label>`;
  // the day it will be ready, and a way to move it while the job is in the works
  const readyRow = () => mode === 'date'
    ? `<div class="job-go">${dateBox(job.readyBy)}<button class="btn btn--primary" type="button" data-act="date">שמירת היום</button></div><div class="job-actions__alt job-actions__alt--one"><button class="btn btn--quiet" type="button" data-mode="">חזרה</button></div>`
    : job.readyBy ? `<p class="job-actions__ready">${icon('clock')}<span>מוכן עד <b>${escape(dayShort(job.readyBy))}</b></span><button class="btn btn--sm btn--quiet" type="button" data-mode="date">${icon('pen')}שינוי</button></p>` : '';
  // the courier's label is scanned with the camera where the browser can read barcodes (Chrome on Android); elsewhere it is typed
  const canScan = 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  function actionsHtml() {
    if (job.status === 'sent' && mode === 'decline') return `<label class="field">למה אי אפשר? <textarea class="input textarea" id="jb-reason" rows="2" maxlength="500" placeholder="למשל: אין לי את הצבע הזה, אני לא מספיק עד התאריך"></textarea></label>
         <div class="job-actions__row"><button class="btn btn--primary" type="button" data-act="decline">שליחת התשובה</button><button class="btn" type="button" data-mode="">חזרה</button></div>`;
    if (job.status === 'sent' && mode === 'offer') return `<label class="field">המחיר שלך לכל העבודה${vatWord()}<span class="money"><input class="input" id="jb-price" type="number" min="1" step="0.01" inputmode="decimal" dir="ltr"><span class="money__sym">₪</span></span></label>
         <label class="field">למה? (לא חובה)<textarea class="input textarea" id="jb-offer-note" rows="2" maxlength="500" dir="rtl" placeholder="למשל: הנייר הזה התייקר"></textarea></label>
         <div class="job-actions__row"><button class="btn btn--primary" type="button" data-act="offer">שליחת ההצעה</button><button class="btn" type="button" data-mode="">חזרה</button></div>`;
    if (job.status === 'sent') return `<div class="job-go">${dateBox(job.readyBy || plusDays(todayIL(), 2))}<button class="btn btn--primary" type="button" data-act="accept">${icon('check')}${job.revision > 1 ? 'מאשר את העדכון' : 'מאשר את העבודה'}</button></div>
      <div class="job-actions__alt"><button class="btn btn--quiet" type="button" data-mode="offer">מחיר אחר</button><button class="btn btn--quiet" type="button" data-mode="decline">לא יכול</button></div>`;
    if (job.status === 'offered') return `<div class="job-actions__row job-actions__row--one"><button class="btn" type="button" data-act="accept">${icon('check')}מאשר במחיר שסוכם (${money(job.supplierTotal)})</button></div>`;
    const back = '<button class="btn" type="button" data-mode="">חזרה</button>';
    if (job.status === 'accepted' && mode === 'date') return readyRow();
    if (job.status === 'accepted' && mode === 'ship') return `<div class="job-track"><label class="field">מספר משלוח (לא חובה)<input class="input" id="jb-tracking" maxlength="80" dir="ltr" autocomplete="off"></label>${canScan ? `<button class="btn" type="button" data-scan>${icon('scan')}סריקה</button>` : ''}</div>
      <div class="job-actions__row"><button class="btn btn--primary" type="button" data-act="shipped">${icon('check')}נמסר לשליח</button>${back}</div>`;
    if (job.status === 'accepted' && mode === 'ready') return `${pickupFields(pickupDefault())}<div class="job-actions__row"><button class="btn btn--primary" type="button" data-act="ready">${icon('check')}מוכן לאיסוף</button>${back}</div>`;
    if (job.status === 'accepted') return `${readyRow()}<button class="btn btn--primary" type="button" data-mode="${job.carrier === 'supplier' ? 'ship' : 'ready'}">${icon('truck')}${job.carrier === 'supplier' ? 'נמסר לשליח' : 'מוכן לאיסוף'}</button>`;
    return '';
  }

  function render() {
    const actions = actionsHtml();
    document.title = `עבודה מס׳ ${job.number} | דפוס ראובן`;
    const head = `<header class="jobpage__head"><img src="/assets/brand/logo.svg" alt="דפוס ראובן" width="150" height="32"><span class="jobpage__tools">${job.portal ? `<a class="btn btn--sm btn--quiet" href="${escape(job.portal)}">${icon('list')}העבודות שלי</a>` : ''}<button class="btn btn--sm btn--quiet" type="button" data-print aria-label="הדפסה" title="הדפסה">${icon('printer')}<span class="jobpage__wide">הדפסה</span></button></span></header>
      <div class="job-title"><h1>עבודה מס׳ <span class="num">${job.number}</span></h1><p class="muted">ל${escape(job.supplier.name)} · נשלחה <span class="num">${when(job.sentAt || job.createdAt)}</span>${job.repeatOf ? ` · <span class="repeat-tag">הזמנה חוזרת: כמו עבודה מס׳ <span class="num">${job.repeatOf.number}</span></span>` : ''}</p>${stepsHtml()}</div>`;
    // the day it was promised for, marked when the supplier's own day comes after it
    const needed = job.neededBy ? `<div class="needed${job.status === 'accepted' && job.expectedBy > job.neededBy ? ' needed--late' : job.status === 'sent' || job.status === 'accepted' ? ' needed--soon' : ''}">${icon('clock')}צריך להיות אצל ${job.destination === 'shop' ? 'דפוס ראובן' : 'הלקוח'} עד ${day(job.neededBy)}</div>` : '';
    // what changed, the shop's note and the standing notes: one card, read once
    const noteParts = [job.status === 'sent' && job.revision > 1 && job.changes?.note ? `<div class="job-note job-note--changed"><b>מה השתנה</b><p>${escape(job.changes.note)}</p></div>` : '',
      job.note ? `<div class="job-note"><b>הערה מדפוס ראובן</b><p>${escape(job.note)}</p></div>` : '',
      job.rules?.length ? `<div class="job-note"><b>קבוע אצלך</b><ul class="standing">${job.rules.map(r => `<li>${r.product ? `<b>${escape(r.product)}</b>: ` : ''}${escape(r.text)}</li>`).join('')}</ul></div>` : ''].filter(Boolean);
    const notes = noteParts.length ? `<section class="card job-notes">${noteParts.join('')}</section>` : '';
    const delivery = `<section class="card" id="jb-delivery"><h2>${job.carrier === 'ours' ? 'איסוף' : 'משלוח'}</h2>${deliveryHtml()}</section>`;
    // the printed sheet: the page itself, without the buttons, with a QR back to it
    const qr = `<div class="job-print-qr"><img src="/api/job/${token}/qr.svg" alt="" width="96" height="96"><span>סריקה פותחת את דף העבודה</span></div>`;
    // what matters first: before the work is out, what to make; after it, the invoice
    root.innerHTML = finished()
      ? `${head}${stateHtml()}${moreHtml()}${delivery}${whatHtml()}${notes}${qr}${labelHtml()}`
      : `${head}${stateHtml()}${needed}${notes}${whatHtml()}${delivery}${moreHtml()}${qr}${labelHtml()}${actions ? `<div class="job-actions" id="jb-actions">${actions}</div>` : ''}`;
    document.querySelector('.job-refresh')?.remove(); pending = null;
    if (mode === 'decline') document.getElementById('jb-reason')?.focus();
    if (mode === 'offer') document.getElementById('jb-price')?.focus();
  }
  // the countdown and the undo move without redrawing the page (a half-typed answer stays where it is)
  let ticks = 0;
  setInterval(() => {
    if (!job) return;
    const undo = document.querySelector('[data-undo-left]');
    if (undo) { if (Date.parse(job.undoUntil) > Date.now()) undo.textContent = undoLeft(); else undo.closest('.job-undo').remove(); }
    if (++ticks % 30 === 0) { const el = document.querySelector('[data-countdown]'); if (el && job.respondBy) el.innerHTML = timeLeft(); }
  }, 1000);
  // news from the shop (an answer, a price approved, a payment): shown at once, or behind a button while the supplier is typing
  const sig = j => JSON.stringify([j.status, j.revision, j.messages.length, j.offer?.status, j.paid?.at, j.pickup, j.readyBy, j.invoice?.at, (j.photos || []).length, j.supplierTotal, j.note]);
  const busy = () => !!mode || !!invoiceFile || !!document.querySelector('dialog[open]') || [...root.querySelectorAll('textarea, input:not([type=date]):not([type=time]):not([type=file])')].some(el => el.value.trim());
  async function checkNews() {
    if (!job || document.visibilityState !== 'visible') return;
    try {
      const response = await fetch(`/api/job/${token}`, {cache: 'no-store'});
      if (!response.ok) return;
      const fresh = await response.json();
      if (sig(fresh) === sig(job)) { job.undoUntil = fresh.undoUntil; return; }
      if (busy()) {
        pending = fresh;
        if (!document.querySelector('.job-refresh')) document.body.insertAdjacentHTML('beforeend', `<button class="job-refresh" type="button" data-refresh>${icon('note')}יש עדכון מדפוס ראובן · הצגה</button>`);
        return;
      }
      arrived(fresh); render(); toast('הדף עודכן');
    } catch { /* offline for a moment: the next check will do */ }
  }
  setInterval(checkNews, 30000);
  document.addEventListener('visibilitychange', checkNews);
  document.addEventListener('click', event => { if (event.target.closest('[data-refresh]') && pending) { arrived(pending); mode = ''; invoiceFile = null; render(); scrollTo({top: 0, behavior: 'smooth'}); } });
  // the print file, large, with the 3 mm from the edge marked when its print size is known
  function zoom(item, fileId) {
    let d = document.getElementById('jb-zoom');
    if (!d) { d = Object.assign(document.createElement('dialog'), {id: 'jb-zoom', className: 'zoom'}); document.body.append(d); d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-zoom-close]')) d.close(); if (e.target.closest('[data-zoom-size]')) d.classList.toggle('is-big'); }); }
    const p = item.print, edge = p ? {x: 0.3 / p.w * 100, y: 0.3 / p.h * 100} : null;
    d.classList.remove('is-big');
    d.innerHTML = `<div class="zoom__bar"><b>${escape(item.name)}</b>${p ? `<span class="muted"><bdi dir="ltr">${Math.round(p.w * 10) / 10}×${Math.round(p.h * 10) / 10}</bdi> ס״מ · קו מקווקו: 3 מ״מ מהקצה</span>` : ''}
      <span class="zoom__tools"><button class="btn btn--sm" type="button" data-zoom-size>הגדלה</button><a class="btn btn--sm" href="${fileUrl(fileId, true)}">${icon('download')}הורדה</a><button class="icon-btn" type="button" data-zoom-close aria-label="סגירה">${icon('x')}</button></span></div>
      <div class="zoom__stage"><div class="zoom__frame"><img src="${fileUrl(fileId)}" alt="קובץ ההדפסה של ${escape(item.name)}">${edge ? `<span class="zoom__safe" style="inset:${edge.y}% ${edge.x}%"></span>` : ''}</div></div>`;
    d.showModal();
  }
  // the camera reads the barcode on the courier's label into the tracking number
  async function scan() {
    let d = document.getElementById('jb-scan'), stream = null, done = false;
    if (!d) { d = Object.assign(document.createElement('dialog'), {id: 'jb-scan', className: 'zoom scan'}); document.body.append(d); }
    d.innerHTML = `<div class="zoom__bar"><b>מכוונים למדבקה של השליח</b><span class="zoom__tools"><button class="icon-btn" type="button" data-scan-close aria-label="סגירה">${icon('x')}</button></span></div><video playsinline muted></video>`;
    const stop = () => { done = true; stream?.getTracks().forEach(t => t.stop()); if (d.open) d.close(); };
    d.onclick = e => { if (e.target === d || e.target.closest('[data-scan-close]')) stop(); };
    d.onclose = () => { done = true; stream?.getTracks().forEach(t => t.stop()); };
    d.showModal();
    try {
      stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}});
      const video = d.querySelector('video'); video.srcObject = stream; await video.play();
      const wanted = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'qr_code', 'data_matrix'];
      const detector = new BarcodeDetector({formats: (await BarcodeDetector.getSupportedFormats()).filter(f => wanted.includes(f))});
      while (!done) {
        const codes = await detector.detect(video).catch(() => []);
        if (codes.length) { document.getElementById('jb-tracking').value = codes[0].rawValue.trim().slice(0, 80); stop(); toast('מספר המשלוח נסרק'); return; }
        await new Promise(r => setTimeout(r, 250));
      }
    } catch { stop(); toast('אין גישה למצלמה. אפשר להקליד את המספר', true); }
  }
  root.addEventListener('toggle', event => { if (event.target.id === 'jb-what') whatOpen = event.target.open; if (event.target.matches?.('.job-more__row')) openRows.set(event.target.dataset.row, event.target.open); }, true);
  // printing opens "what to make" for the sheet, then puts it back
  addEventListener('beforeprint', () => { const d = document.getElementById('jb-what'); if (d) { d.dataset.was = d.open ? '1' : ''; d.open = true; } });
  addEventListener('afterprint', () => { document.body.classList.remove('print-label'); const d = document.getElementById('jb-what'); if (d && !d.dataset.was) d.open = false; });

  root.addEventListener('change', async event => {
    if (event.target.id === 'jb-photo') {
      const picked = event.target.files[0];
      if (!picked) return;
      const label = root.querySelector('label[for="jb-photo"]'); if (label) label.textContent = 'מעלים…';
      try {
        const file = await shrink(picked);
        if (file.size > 10 * 1024 * 1024) throw Error('התמונה גדולה מ־10MB');
        const response = await fetch(`/api/job/${token}/photo`, {method: 'POST', headers: {'Content-Type': file.type}, body: file});
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.error || 'התמונה לא עלתה. נסו שוב');
        job = data; render(); document.getElementById('jb-photos')?.scrollIntoView({block: 'center'}); toast('התמונה נשלחה לדפוס ראובן');
      } catch (error) { toast(error.message, true); render(); }
      return;
    }
    if (event.target.id !== 'jb-invoice') return;
    const file = event.target.files[0];
    if (!file) return;
    if (invoicePreview) URL.revokeObjectURL(invoicePreview);
    invoiceFile = file; invoicePreview = file.type.startsWith('image/') ? URL.createObjectURL(file) : '';
    document.getElementById('jb-invoice-pick').innerHTML = pickHtml();
    document.getElementById('jb-amount')?.focus();
  });
  const post = async (body, fallback) => {
    const response = await fetch(`/api/job/${token}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || fallback);
    return data;
  };
  root.addEventListener('click', async event => {
    if (event.target.closest('[data-print]')) { print(); return; }
    if (event.target.closest('[data-print-label]')) { document.body.classList.add('print-label'); print(); return; }
    const cal = event.target.closest('[data-cal]');
    if (cal) { calendar(cal.dataset.cal === 'pickup' ? {title: `שליח של דפוס ראובן: איסוף עבודה מס׳ ${job.number}`, ...job.pickup} : {title: `עבודה מס׳ ${job.number} לדפוס ראובן: מוכן`, day: job.readyBy}); return; }
    if (event.target.closest('[data-scan]')) { scan(); return; }
    const zoomer = event.target.closest('[data-zoom]');
    if (zoomer) { zoom(job.items.find(i => i.line === Number(zoomer.dataset.line)), zoomer.dataset.zoom); return; }
    const photoDelete = event.target.closest('[data-photo-delete]');
    if (photoDelete) {
      photoDelete.disabled = true;
      try { job = await post({action: 'photo-delete', id: photoDelete.dataset.photoDelete}, 'לא נמחקה. נסו שוב'); render(); toast('התמונה נמחקה'); }
      catch (error) { toast(error.message, true); photoDelete.disabled = false; }
      return;
    }
    const switcher = event.target.closest('[data-mode]');
    if (switcher) { mode = switcher.dataset.mode; if (mode === 'invoice') openRows.set('invoice', true); render(); if (mode === 'pickup' || mode === 'invoice') document.getElementById(mode === 'pickup' ? 'jb-delivery' : 'jb-invoice-card')?.scrollIntoView({block: 'center'}); if (mode === 'ship') document.getElementById('jb-tracking')?.focus(); return; }
    const button = event.target.closest('[data-act]');
    if (!button) return;
    const action = button.dataset.act, body = {action};
    if (action === 'invoice') {
      if (!invoiceFile) { toast('מצלמים את החשבונית או בוחרים קובץ', true); return; }
      const amount = Number(document.getElementById('jb-amount').value);
      if (!(amount > 0)) { toast('כתבו את הסכום שבחשבונית', true); document.getElementById('jb-amount').focus(); return; }
      button.disabled = true;
      try {
        const file = await shrink(invoiceFile);
        if (file.size > 10 * 1024 * 1024) throw Error('הקובץ גדול מ־10MB');
        const response = await fetch(`/api/job/${token}/invoice`, {method: 'POST', headers: {'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name), 'X-Invoice-Amount': String(amount)}, body: file});
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.error || 'ההעלאה לא הצליחה. נסו שוב');
        if (invoicePreview) URL.revokeObjectURL(invoicePreview);
        job = data; mode = ''; invoiceFile = null; invoicePreview = '';
        render(); toast('החשבונית התקבלה. תודה!');
      } catch (error) { toast(error.message, true); button.disabled = false; }
      return;
    }
    if (action === 'question') {
      body.text = document.getElementById('jb-question').value.trim();
      if (body.text.length < 2) { toast('כתבו את השאלה', true); document.getElementById('jb-question').focus(); return; }
      button.disabled = true;
      try { job = await post(body, 'השאלה לא נשלחה. נסו שוב'); render(); document.getElementById('jb-thread')?.scrollIntoView({block: 'center'}); toast('השאלה נשלחה לדפוס ראובן'); }
      catch (error) { toast(error.message, true); button.disabled = false; }
      return;
    }
    if (action === 'decline') { body.reason = document.getElementById('jb-reason').value.trim(); if (body.reason.length < 2) { toast('כתבו בקצרה למה אי אפשר', true); document.getElementById('jb-reason').focus(); return; } }
    if (action === 'shipped') body.tracking = document.getElementById('jb-tracking')?.value.trim() || '';
    if (action === 'accept' || action === 'date') {
      const ready = document.getElementById('jb-ready');
      if (ready) { body.readyBy = ready.value; if (!body.readyBy) { toast('בחרו עד מתי העבודה מוכנה', true); ready.focus(); return; } }
    }
    if (action === 'offer') {
      body.price = Number(document.getElementById('jb-price').value); body.note = document.getElementById('jb-offer-note').value.trim();
      if (!(body.price > 0)) { toast('כתבו את המחיר שלך לכל העבודה', true); document.getElementById('jb-price').focus(); return; }
    }
    if (action === 'ready' || action === 'pickup') {
      body.pickup = {day: document.getElementById('jb-pickup-day').value, from: document.getElementById('jb-pickup-from').value, to: document.getElementById('jb-pickup-to').value};
      if (!body.pickup.day || !body.pickup.from || !body.pickup.to) { toast('בחרו יום ושעות לאיסוף', true); return; }
    }
    button.disabled = true;
    try {
      job = await post(body, 'לא הצלחנו לשמור. נסו שוב'); mode = '';
      render(); if (action !== 'pickup' && action !== 'date') scrollTo({top: 0, behavior: 'smooth'});
      toast({accept: 'תודה! העבודה אושרה', decline: 'התשובה נשלחה לדפוס ראובן', offer: 'ההצעה נשלחה לדפוס ראובן', date: 'היום עודכן', shipped: 'עודכן: נמסר לשליח', ready: 'עודכן: מוכן לאיסוף', pickup: 'שעות האיסוף עודכנו', undo: 'הסימון בוטל. העבודה עדיין בייצור'}[action]);
    } catch (error) { toast(error.message, true); button.disabled = false; }
  });
  fetch(`/api/job/${token}`).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'לא ניתן לטעון את העבודה');
    arrived(data); render();
  }).catch(error => { root.innerHTML = `<header class="jobpage__head"><img src="/assets/brand/logo.svg" alt="דפוס ראובן" width="150" height="32"></header><div class="empty"><b>${escape(error.message)}</b>אם קיבלתם את הקישור מדפוס ראובן, התקשרו אלינו ונשלח שוב.</div>`; });
})();
