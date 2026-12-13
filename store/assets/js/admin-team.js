/* /admin/team (the owner only): the people who work in the admin, what each may do, and who did what.
   A new person gets an invite link (WhatsApp or copy) and chooses their own password; the owner never sees it.
   Roles fill the areas in one tap; changing an area makes it "מותאם אישית". Taking someone off signs out their devices. */
(() => {
  if (!location.pathname.startsWith('/admin/team')) return;
  const {$, escape, when, icon, api, toast, openModal, closeModal, emptyState, copyText} = window.DRA;
  const root = $('#view-team');
  let data = null, person = '';
  root.innerHTML = `<header class="page-head"><div><h1>צוות</h1></div><div class="actions"><button class="btn btn--primary" type="button" data-add>${icon('plus')}הוספה לצוות</button></div></header>
    <section class="card team-card" id="tm-users"><div class="skeleton" role="status" aria-label="טוען"><i></i><i></i><i></i><i></i></div></section>
    <section class="card team-card" id="tm-activity"></section>`;
  const state = u => !u.active ? ['כניסה חסומה', 'off'] : !u.hasPassword ? ['עוד לא נבחרה סיסמה', 'wait'] : ['כניסה פתוחה', 'on'];

  function usersHtml() {
    const rows = data.users;
    return `<h2>מי עובד בניהול</h2><ul class="team-list">
      <li class="team-row team-row--owner"><span class="team-who"><b>${escape(data.ownerName)}</b><span class="muted">בעלים · הכול${data.ownerName !== data.owner ? ` · <bdi dir="ltr">${escape(data.owner)}</bdi>` : ''}</span></span><span class="team-act"><button class="btn btn--sm" type="button" data-owner-name>${icon('pen')}השם שלי</button></span></li>
      ${rows.map(u => { const [label, kind] = state(u); return `<li class="team-row${u.active ? '' : ' is-off'}" data-user="${escape(u.id)}">
        <span class="team-who"><b>${escape(u.name)}</b><bdi class="muted" dir="ltr">${escape(u.username)}</bdi></span>
        <span class="team-caps">${u.caps.map(c => `<span class="ctag">${escape(data.caps[c])}</span>`).join('')}</span>
        <span class="team-state team-state--${kind}">${label}${u.devices ? ` · ${u.devices === 1 ? 'מכשיר אחד' : `${u.devices} מכשירים`}` : ''}${u.lastLoginAt ? ` · כניסה אחרונה ${when(u.lastLoginAt)}` : ''}</span>
        <span class="team-act"><button class="btn btn--sm" type="button" data-edit>${icon('pen')}עריכה</button>${u.active ? `<button class="btn btn--sm" type="button" data-invite>${icon('chat')}${u.hasPassword ? 'קישור לסיסמה חדשה' : 'קישור הזמנה'}</button><button class="btn btn--sm btn--quiet" type="button" data-off>השבתה</button>` : `<button class="btn btn--sm" type="button" data-on>הפעלה מחדש</button>`}</span></li>`; }).join('')}</ul>
      ${rows.length ? '' : emptyState('עוד אין עובדים', '', `<button class="btn btn--primary" type="button" data-add>${icon('plus')}הוספה לצוות</button>`)}`;
  }
  function activityHtml() {
    const people = [...new Set(data.activity.map(a => a.user))], list = data.activity.filter(a => !person || a.user === person);
    return `<div class="site-head"><h2>מי עשה מה</h2>${people.length > 1 ? `<label class="sr-only" for="tm-person">אדם</label><select class="select select--sm" id="tm-person"><option value="">כולם</option>${people.map(p => `<option${p === person ? ' selected' : ''}>${escape(p)}</option>`).join('')}</select>` : ''}</div>
      ${list.length ? `<ol class="act-list">${list.slice(0, 150).map(a => `<li><span class="act-when">${when(a.at)}</span><b>${escape(a.user)}</b><span>${escape(a.what)}${a.ref ? ` <bdi class="muted">${escape(a.ref)}</bdi>` : ''}</span></li>`).join('')}</ol>` : '<p class="muted">עוד אין פעולות</p>'}`;
  }
  function render() { $('#tm-users').innerHTML = usersHtml(); $('#tm-activity').innerHTML = activityHtml(); }
  async function save(change, done) {
    try { data = await api('/api/admin/team', change); render(); done?.(data); return true; }
    catch (error) { toast(error.message, true); return false; }
  }

  // the invite: a WhatsApp message ready to send, or copy; the link works once, for 7 days
  function inviteModal(name, link) {
    const text = `שלום ${name}, זה הקישור לבחירת סיסמה לניהול של דפוס ראובן (בתוקף 7 ימים): ${link}`;
    openModal({title: `קישור ל${name}`, body: `<p>קישור לבחירת סיסמה · פעם אחת · 7 ימים</p><p class="invite-link"><bdi dir="ltr">${escape(link)}</bdi></p>`,
      foot: `<button class="btn" type="button" data-copy-invite>${icon('copy')}העתקה</button><a class="btn btn--primary btn--wa" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${icon('chat')}שליחה בוואטסאפ</a>`, onSubmit: () => {}});
    $('#modal-body').onclick = null;
    $('#modal').querySelector('[data-copy-invite]').onclick = async () => { const ok = await copyText(link); toast(ok ? 'הקישור הועתק' : 'לא ניתן להעתיק. סמנו את הקישור והעתיקו', !ok); };
  }
  // add or edit: a role fills the areas; touching an area makes the role "מותאם אישית"
  function personModal(u = null) {
    const isNew = !u, roles = data.roles, caps = data.caps, mine = u ? u.caps : roles.counter.caps, role = u?.role || 'counter';
    openModal({title: isNew ? 'הוספה לצוות' : `עריכה: ${u.name}`,
      body: `<div class="form-grid">
        <label class="field">שם<input class="input" id="tm-name" maxlength="40" dir="auto" value="${escape(u?.name || '')}" required></label>
        <label class="field">שם משתמש (באנגלית)<input class="input" id="tm-username" maxlength="30" dir="ltr" autocapitalize="none" spellcheck="false" value="${escape(u?.username || '')}" ${isNew ? 'required' : 'readonly'}></label>
        <label class="field">תפקיד<select class="select" id="tm-role">${Object.entries(roles).map(([k, r]) => `<option value="${k}"${k === role ? ' selected' : ''}>${escape(r.name)}</option>`).join('')}</select></label></div>
        <fieldset class="cap-picks"><legend>מה מותר</legend>${Object.entries(caps).map(([k, label]) => `<label class="cap-pick"><input type="checkbox" value="${k}"${mine.includes(k) ? ' checked' : ''}><span>${escape(label)}</span></label>`).join('')}</fieldset>`,
      foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit">${icon('check')}${isNew ? 'יצירה וקישור הזמנה' : 'שמירה'}</button>`,
      onSubmit: async () => {
        const picked = [...document.querySelectorAll('.cap-pick input:checked')].map(i => i.value), r = $('#tm-role').value;
        const change = isNew ? {action: 'add', name: $('#tm-name').value, username: $('#tm-username').value, role: r, caps: picked} : {action: 'update', id: u.id, name: $('#tm-name').value, role: r, caps: picked};
        await save(change, d => { closeModal(); if (d.invite) inviteModal(d.inviteFor, d.invite); else toast('נשמר'); });
      }});
    const body = $('#modal-body');
    body.onchange = event => {
      if (event.target.id === 'tm-role' && event.target.value !== 'custom') { const want = roles[event.target.value].caps; body.querySelectorAll('.cap-pick input').forEach(i => { i.checked = want.includes(i.value); }); }
      if (event.target.closest('.cap-pick')) $('#tm-role').value = Object.entries(roles).find(([k, r]) => k !== 'custom' && r.caps.length === body.querySelectorAll('.cap-pick input:checked').length && r.caps.every(c => body.querySelector(`.cap-pick input[value="${c}"]`).checked))?.[0] || 'custom';
    };
  }

  root.addEventListener('click', event => {
    if (event.target.closest('[data-add]')) return personModal();
    if (event.target.closest('[data-owner-name]')) return openModal({title: 'השם שלך בניהול', body: `<label class="field">שם<input class="input" id="tm-owner" maxlength="40" dir="auto" value="${escape(data.ownerName)}" required></label>`, foot: `<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--primary" type="submit">${icon('check')}שמירה</button>`, onSubmit: () => save({action: 'owner', name: $('#tm-owner').value}, () => { closeModal(); toast('נשמר'); })});
    const row = event.target.closest('[data-user]'); if (!row) return;
    const u = data.users.find(x => x.id === row.dataset.user);
    if (event.target.closest('[data-edit]')) personModal(u);
    else if (event.target.closest('[data-invite]')) save({action: 'invite', id: u.id}, d => inviteModal(d.inviteFor, d.invite));
    else if (event.target.closest('[data-off]')) openModal({title: `להשבית את ${u.name}?`, body: `<p>הכניסה של ${escape(u.name)} נחסמת וכל המכשירים יוצאים מהניהול. אפשר לפתוח אותה שוב אחר כך.</p>`, foot: '<button class="btn" type="button" data-close>ביטול</button><button class="btn btn--danger" type="submit">השבתה</button>', onSubmit: () => save({action: 'deactivate', id: u.id}, () => { closeModal(); toast(`הכניסה של ${u.name} נחסמה`); })});
    else if (event.target.closest('[data-on]')) save({action: 'activate', id: u.id}, () => toast(`הכניסה של ${u.name} פתוחה שוב`));
  });
  root.addEventListener('change', event => { if (event.target.id === 'tm-person') { person = event.target.value; $('#tm-activity').innerHTML = activityHtml(); } });
  api('/api/admin/team').then(d => { data = d; render(); }).catch(error => { $('#tm-users').innerHTML = emptyState('לא ניתן לטעון', escape(error.message)); });
})();
