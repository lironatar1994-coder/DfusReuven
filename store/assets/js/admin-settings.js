/* /admin/settings: the email the site sends the shop. The shop connects its own Gmail with an app password
   (typed here and never shown again), picks what to receive, sends a test, and sees what went out. */
(() => {
  if (!location.pathname.startsWith('/admin/settings')) return;
  // a staff member: this device's alerts and signing out only (the email account and the logs are the owner's)
  window.DRA.me.then(who => { if (who.owner) return; const root = document.querySelector('#view-settings'); const {icon: ic, askAlerts: ask, alertsLabel: label, chime: ring, logout: out} = window.DRA;
    root.innerHTML = `<header class="page-head"><div><h1>ההגדרות שלי</h1></div></header><div class="settings__side"><section class="card settings__card"><h2>התראות במכשיר הזה</h2><div class="inline-fields"><button class="btn" type="button" id="ms-alerts">${ic('bell')}${label()}</button><button class="btn btn--quiet" type="button" id="ms-chime">השמעת הצליל</button></div><div class="alert-prefs" id="ms-prefs" hidden></div></section>
      <section class="card settings__card"><h2>מראה</h2><div data-theme-pick></div></section>
      <section class="card settings__card"><h2>${who.name}</h2><div class="inline-fields"><button class="btn" type="button" data-logout>${ic('logout')}יציאה מהמכשיר הזה</button></div></section></div>`;
    window.DRA.drawThemePickers(); root.querySelector('#ms-alerts').onclick = ask; root.querySelector('#ms-chime').onclick = ring; window.DRA.alertPrefs(root.querySelector('#ms-prefs')); document.addEventListener('dr-alerts', () => window.DRA.alertPrefs(root.querySelector('#ms-prefs'))); document.addEventListener('dr-alerts', () => { const b = root.querySelector('#ms-alerts'); if (b) b.innerHTML = `${ic('bell')}${label()}`; });
  });
  const {$, escape, date, icon, api, toast, mailFlag, askAlerts, alertsLabel, chime, canInstall, install, logout, me} = window.DRA;
  const root = $('#view-settings');
  const KIND = {order: 'הזמנה', quote: 'הצעת מחיר', job: 'עבודה לספק', jobUpdate: 'תשובה מספק', customer: 'ללקוח', report: 'דוח בוקר', backup: 'גיבוי', test: 'בדיקה'};
  const FLAGS = [
    ['orders', 'הזמנה חדשה', 'מייל על כל הזמנה מהאתר, עם קובצי ההדפסה מצורפים.'],
    ['quotes', 'בקשת הצעת מחיר', 'מייל על כל פנייה מטופס הצעת המחיר.'],
    ['customers', 'מיילים ללקוחות', 'ללקוח שהשאיר מייל: ההזמנה התקבלה, ההזמנה מוכנה, הערכת שעות וסקיצה לעיצוב.'],
    ['jobs', 'תשובות מספקים', 'מייל כשספק מאשר עבודה, לא יכול לקחת אותה, או מסמן שהיא מוכנה לאיסוף (ואז צריך להזמין שליח).'],
    ['report', 'דוח בוקר', 'בימים א׳ עד ו׳ ב-8:00: מה באיחור, מה צריך להיות מוכן היום ומחר, מה מחכה לטיפול ומה להוציא מהמלאי.'],
    ['backup', 'גיבוי לילי', 'עותק של ההזמנות, המחירים והגדרות המוצרים, בכל לילה שבו משהו השתנה.'],
  ];
  let data = null;

  root.innerHTML = `
    <header class="page-head"><div><h1>התראות במייל</h1></div>
      <div class="actions"><button class="btn" type="button" id="ml-test">${icon('mail')}שליחת מייל בדיקה</button></div></header>
    <div id="ml-status" role="status"></div>
    <div class="settings">
      <form class="card settings__card" id="ml-form" novalidate>
        <h2>חשבון Gmail לשליחה</h2>
        <label class="field">כתובת ה-Gmail ששולחת<input class="input" type="email" id="ml-user" dir="ltr" autocomplete="username" placeholder="name@gmail.com" maxlength="254"></label>
        <label class="field">סיסמת אפליקציה<input class="input" type="password" id="ml-pass" dir="ltr" autocomplete="new-password" maxlength="80" spellcheck="false"></label>
        <span class="hint muted" id="ml-pass-hint"></span>
        <label class="field">לאן לשלוח את ההתראות<input class="input" type="text" id="ml-to" dir="ltr" maxlength="600"></label>
        <a class="link" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">יצירת סיסמת אפליקציה ב-Google</a>
        <div class="settings__foot"><button class="btn btn--quiet" type="button" id="ml-disconnect" hidden>ניתוק החשבון</button><span class="spacer"></span><button class="btn btn--primary" type="submit" id="ml-save">${icon('check')}שמירה</button></div>
      </form>
      <div class="settings__side"><section class="card settings__card"><h2>מה לשלוח</h2><div id="ml-flags"></div></section>
      <section class="card settings__card"><h2>התראות במכשיר הזה</h2>
        <div class="inline-fields"><button class="btn" type="button" id="ml-alerts"></button><button class="btn btn--quiet" type="button" id="ml-chime">השמעת הצליל</button><button class="btn" type="button" id="ml-install" hidden>${icon('download')}התקנה כאפליקציה</button></div><p class="muted" id="ml-devices" hidden></p><div class="alert-prefs" id="ml-prefs" hidden></div></section>
      <section class="card settings__card"><div class="site-head"><h2>תקלות באתר</h2><button class="btn btn--quiet btn--sm" type="button" id="ml-errors-clear" hidden>ניקוי</button></div><div id="ml-errors"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div></section>
      <section class="card settings__card"><h2>מראה</h2><p class="muted">בהיר הוא ברירת המחדל. הבחירה נשמרת במכשיר הזה.</p><div data-theme-pick></div></section>
      <section class="card settings__card"><h2>כניסה לניהול</h2><p class="muted" id="ml-signed"></p>
        <div class="inline-fields"><button class="btn" type="button" data-logout>${icon('logout')}יציאה מהמכשיר הזה</button><button class="btn btn--quiet" type="button" id="ml-logout-all">יציאה מכל המכשירים</button></div></section></div>
      <section class="card settings__card settings__log"><h2>נשלחו לאחרונה</h2><div id="ml-log"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></div></section>
    </div>`;

  window.DRA.drawThemePickers();
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const dayOf = iso => new Date(iso).toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
  const {when} = window.DRA;
  const renderAlerts = () => {
    $('#ml-alerts').innerHTML = `${icon('bell')}${alertsLabel()}`; $('#ml-install').hidden = !canInstall();
    api('/api/admin/push').then(r => { $('#ml-signed').textContent = r.signedIn === 1 ? 'מחובר מכשיר אחד' : `מחוברים ${r.signedIn || 0} מכשירים`; $('#ml-devices').hidden = !r.devices; $('#ml-devices').textContent = r.devices === 1 ? 'מכשיר אחד מקבל התראות' : `${r.devices} מכשירים מקבלים התראות`; }).catch(() => {});
  };
  // one line that says whether mail works, instead of five figures
  function statusLine() {
    const sentToday = data.log.filter(e => e.ok && dayOf(e.at) === today).length, failedToday = data.log.filter(e => !e.ok && dayOf(e.at) === today).length;
    const sep = '<span class="sep" aria-hidden="true">·</span>';
    if (!data.configured) return `<div class="status-line status-line--off"><b>${icon('x')}המייל לא מחובר</b></div>`;
    // each fact is its own element, so on a phone they stack instead of running together
    const facts = [`נשלח אל <bdi>${escape(data.to.join(', '))}</bdi>`, sentToday ? `היום יצאו ${sentToday === 1 ? 'מייל אחד' : `${sentToday} מיילים`}` : 'היום עוד לא יצאו מיילים',
      `דוח בוקר אחרון: ${data.lastReportAt ? when(data.lastReportAt) : 'עוד לא נשלח'}`, `גיבוי אחרון: ${data.lastBackupAt ? when(data.lastBackupAt) : 'עוד לא נשלח'}`].map(f => `<span>${f}</span>`);
    const problem = data.failed ? `${data.failed === 1 ? 'מייל אחד לא נשלח' : `${data.failed} מיילים לא נשלחו`} במשך יומיים` : data.pending ? `${data.pending === 1 ? 'מייל אחד ממתין' : `${data.pending} מיילים ממתינים`} לשליחה חוזרת` : failedToday ? `${failedToday === 1 ? 'ניסיון שליחה אחד נכשל' : `${failedToday} ניסיונות שליחה נכשלו`} היום` : '';
    return problem ? `<div class="status-line status-line--warn"><b>${icon('history')}מחובר, אבל ${problem}</b>${sep}${facts.slice(1).join(sep)}</div>`
      : `<div class="status-line status-line--ok"><b>${icon('check')}מחובר ועובד</b>${sep}${facts.join(sep)}</div>`;
  }

  // clearPassword: after a save; the minute refresh never wipes what the shop is typing
  function render(clearPassword = false) {
    const fromServer = data.source === 'env';
    $('#ml-status').innerHTML = statusLine();
    mailFlag(data.configured);
    const user = $('#ml-user'), pass = $('#ml-pass'), to = $('#ml-to');
    if (document.activeElement !== user) user.value = data.user || '';
    if (document.activeElement !== to) to.value = data.to.join(', ');
    to.placeholder = data.defaultTo || '';
    if (clearPassword && document.activeElement !== pass) pass.value = '';
    pass.placeholder = data.hasPassword ? '•••••••••••••••• (שמורה)' : 'abcd efgh ijkl mnop';
    $('#ml-pass-hint').textContent = fromServer ? 'מוגדר בשרת' : data.hasPassword ? 'שמורה' : '';
    for (const el of [user, pass, to, $('#ml-save')]) el.disabled = fromServer;
    $('#ml-disconnect').hidden = fromServer || !data.hasPassword;
    $('#ml-test').disabled = !data.configured;
    $('#ml-flags').innerHTML = FLAGS.map(([key, label, text]) => `<div class="toggle-row"><div><b>${label}</b>${key === 'report' || key === 'backup' ? `<button class="btn btn--sm btn--quiet" type="button" data-send="${key}"${data.configured ? '' : ' disabled'}>${icon('mail')}${key === 'report' ? 'לשלוח את הדוח עכשיו' : 'לשלוח גיבוי עכשיו'}</button>` : ''}</div>
      <label class="switch"><input type="checkbox" data-flag="${key}" ${data.flags[key] ? 'checked' : ''}><span class="switch__track"></span><span class="switch__label">${data.flags[key] ? 'פעיל' : 'כבוי'}</span></label></div>`).join('');
    $('#ml-log').innerHTML = data.log.length
      ? `<div class="scroll-x"><table class="mini"><thead><tr><th>מתי</th><th>סוג</th><th>נושא</th><th>מצב</th></tr></thead><tbody>${data.log.map(e => `<tr><td class="num">${when(e.at)}</td><td>${KIND[e.kind] || escape(e.kind || '')}</td><td>${escape(e.subject || '')}</td><td>${e.ok ? `<span class="pill pill--done">${icon('check')}נשלח</span>` : `<span class="err">${escape(e.error || 'נכשל')}</span>`}</td></tr>`).join('')}</tbody></table></div>`
      : window.DRA.emptyState('עדיין לא נשלחו מיילים');
  }

  async function load() {
    try { data = await api('/api/admin/mail'); render(); }
    catch (error) { $('#ml-log').innerHTML = window.DRA.emptyState('לא ניתן לטעון את ההגדרות', escape(error.message)); }
  }

  $('#ml-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#ml-save');
    const body = {user: $('#ml-user').value.trim(), to: $('#ml-to').value.trim()};
    if ($('#ml-pass').value.trim()) body.pass = $('#ml-pass').value;
    if (!body.user) { toast('צריך להזין את כתובת ה-Gmail ששולחת', true); $('#ml-user').focus(); return; }
    button.disabled = true;
    try {
      data = await api('/api/admin/mail', body);
      render(true);
      toast(data.configured ? 'נשמר. עכשיו כדאי לשלוח מייל בדיקה' : 'נשמר. חסרה עדיין סיסמת אפליקציה');
    } catch (error) { toast(error.message, true); }
    finally { button.disabled = data?.source === 'env'; }
  });
  $('#ml-disconnect').addEventListener('click', async () => {
    if (!confirm('לנתק את חשבון ה-Gmail? האתר יפסיק לשלוח מיילים עד שתחברו אותו שוב.')) return;
    try { data = await api('/api/admin/mail', {clearPass: true}); render(true); toast('החשבון נותק'); } catch (error) { toast(error.message, true); }
  });

  async function send(what, button) {
    button.disabled = true;
    const label = button.innerHTML;
    button.textContent = 'שולח…';
    try {
      data = await api('/api/admin/mail/send', {what});
      render();
      toast({test: 'מייל הבדיקה נשלח. בדקו את תיבת הדואר', report: 'דוח הבוקר נשלח', backup: 'הגיבוי נשלח'}[what]);
    } catch (error) { toast(error.message, true); await load(); }
    finally { button.innerHTML = label; button.disabled = !data?.configured; }
  }
  $('#ml-test').addEventListener('click', event => send('test', event.currentTarget));
  $('#ml-alerts').addEventListener('click', askAlerts);
  $('#ml-chime').addEventListener('click', chime);
  $('#ml-install').addEventListener('click', install);
  // script errors visitors hit (lib/errors.mjs): the newest first, with how many times and on which pages
  const errorsHtml = list => list.length ? `<ul class="err-list">${list.slice(0, 12).map(e => `<li><b dir="auto">${escape(e.message)}</b><span class="muted"><bdi dir="ltr">${escape(e.source || '')}${e.line ? `:${e.line}` : ''}</bdi> · ${escape(e.pages.join(', '))}</span><span class="err-meta"><b class="num">${e.count}</b> · ${when(e.last)}</span></li>`).join('')}</ul>` : '<p class="muted">אין תקלות</p>';
  const loadErrors = () => api('/api/admin/errors').then(r => { $('#ml-errors').innerHTML = errorsHtml(r.errors); $('#ml-errors-clear').hidden = !r.errors.length; }).catch(() => { $('#ml-errors').innerHTML = ''; });
  $('#ml-errors-clear').addEventListener('click', () => api('/api/admin/errors/clear', {}).then(loadErrors).catch(error => toast(error.message, true)));
  me.then(who => { if (who.owner) loadErrors(); });
  $('#ml-logout-all').addEventListener('click', () => window.DRA.openModal({title: 'יציאה מכל המכשירים', body: '<p>בכל מכשיר, גם בזה, צריך יהיה להיכנס שוב.</p>', foot: '<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--danger" type="submit">יציאה מכולם</button>', onSubmit: () => logout(true)}));
  document.addEventListener('dr-alerts', renderAlerts);
  window.DRA.alertPrefs($('#ml-prefs')); document.addEventListener('dr-alerts', () => window.DRA.alertPrefs($('#ml-prefs')));
  renderAlerts();
  root.addEventListener('click', event => { const b = event.target.closest('[data-send]'); if (b) send(b.dataset.send, b); });
  root.addEventListener('change', async event => {
    const toggle = event.target.closest('[data-flag]');
    if (!toggle) return;
    toggle.disabled = true;
    try {
      data = await api('/api/admin/mail', {flags: {[toggle.dataset.flag]: toggle.checked}});
      render();
      toast(`${FLAGS.find(f => f[0] === toggle.dataset.flag)[1]}: ${toggle.checked ? 'פעיל' : 'כבוי'}`);
    } catch (error) { toast(error.message, true); toggle.checked = !toggle.checked; toggle.disabled = false; }
  });

  load();
  setInterval(() => { if (!document.hidden) load(); }, 60000);
})();
