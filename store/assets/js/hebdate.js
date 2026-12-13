/* The Hebrew date of a day, written the way invitations write it ("ז׳ באדר ב׳ תשפ״ז"), shared by the browser
   (print-templates.js, the invitation preview) and the server (lib/printshop.mjs, the order details). The calendar
   itself comes from Intl; only the numbers are turned into Hebrew letters. Dates are "YYYY-MM-DD" strings. */
(() => {
  const ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], TENS = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], HUNDREDS = ['', 'ק', 'ר', 'ש', 'ת'];
  // 787 -> "תשפ״ז", 15 -> "ט״ו", 7 -> "ז׳"
  function gematria(n) {
    n %= 1000;
    let s = '';
    for (let h = Math.floor(n / 100); h > 0; h -= Math.min(h, 4)) s += HUNDREDS[Math.min(h, 4)];
    const rest = n % 100;
    s += rest === 15 ? 'טו' : rest === 16 ? 'טז' : TENS[Math.floor(rest / 10)] + ONES[rest % 10];
    return s.length > 1 ? `${s.slice(0, -1)}״${s.slice(-1)}` : `${s}׳`;
  }
  const day = iso => { const d = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : null; return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? d : null; };
  // "ז׳ באדר ב׳ תשפ״ז"
  function hebrew(iso) {
    const d = day(iso);
    if (!d) return '';
    const parts = Object.fromEntries(new Intl.DateTimeFormat('he-u-ca-hebrew-nu-latn', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).formatToParts(d).map(p => [p.type, p.value]));
    return `${gematria(Number(parts.day))} ב${parts.month} ${gematria(Number(parts.year))}`;
  }
  // "יום שלישי"
  const weekday = iso => { const d = day(iso); return d ? new Intl.DateTimeFormat('he', {weekday: 'long', timeZone: 'UTC'}).format(d) : ''; };
  // "16.3.2027"
  const gregorian = iso => { const d = day(iso); return d ? `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}` : ''; };
  globalThis.DR_HEBDATE = {gematria, hebrew, weekday, gregorian, valid: iso => !!day(iso)};
})();
