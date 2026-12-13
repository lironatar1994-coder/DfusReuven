import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {isPrintItem, printSpec, printFileKind, printFileName} from './jobs.mjs';

/* What the site emails the shop on its own: a new order (with the print files attached), a new quote request,
   a morning report Sunday–Friday at 08:00 Israel time, and a backup of the order data every night when it changed.
   And the customer, when they left an email: the order received, the order ready, and their design's hours and sketches. */

export const TZ = 'Asia/Jerusalem';
export const dayIL = (date = new Date()) => date.toLocaleDateString('en-CA', {timeZone: TZ});
export const hourIL = (date = new Date()) => Number(new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: 'numeric', hourCycle: 'h23'}).format(date));
export const weekdayIL = (date = new Date()) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', {timeZone: TZ, weekday: 'short'}).format(date));
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const money = value => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2}).format(value || 0);
const longDay = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('he-IL', {timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long'});
const shortDay = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('he-IL', {timeZone: TZ, day: 'numeric', month: 'numeric'});
const time = iso => new Date(iso).toLocaleString('he-IL', {timeZone: TZ, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'});
const DELIVERY = {pickup: 'איסוף מהדפוס', standard: 'משלוח רגיל', express: 'משלוח מהיר'};
const digits = phone => String(phone || '').replace(/\D/g, '');
const waLink = phone => { const d = digits(phone); return `https://wa.me/${d.startsWith('0') ? '972' + d.slice(1) : d}`; };
// a WhatsApp link only for mobile numbers (05…): a landline has no WhatsApp
const mobile = phone => /^(?:05|9725)/.test(digits(phone));
const phoneLinks = phone => `<a href="tel:${esc(digits(phone))}" style="color:#0072A8"><bdi>${esc(phone)}</bdi></a>${mobile(phone) ? ` &nbsp; <a href="${esc(waLink(phone))}" style="color:#0072A8">וואטסאפ</a>` : ''}`;
const adminLink = (publicUrl, id = '') => `${publicUrl}/admin${id ? `#${encodeURIComponent(id)}` : ''}`;
const asciiPart = value => String(value || '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const extension = type => ({'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf'}[type] || 'bin');
// the customer's own file name inside an attachment name: Hebrew kept, the extension and characters files cannot carry dropped
const fileLabel = name => String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);
// "9×5 ס״מ" would show reversed inside Hebrew text: each number group stays left to right
const bidiEsc = value => esc(value).replace(/\d+(?:[.:]\d+)?(?:\s*[×–]\s*\d+(?:[.:]\d+)?)+/g, m => `<bdi dir="ltr">${m}</bdi>`);
// the name a print line's file is attached under: front/back for a template, the customer's name for the rest
const printTail = (item, file, k) => item.print?.method === 'template' ? printFileName(item, k) : `${(item.files || []).length > 1 ? `${k + 1}-` : ''}${fileLabel(file.name) || `file${k + 1}`}`;

/* ---------- the email frame (inline styles: Gmail drops <style> in many apps) ---------- */
const C = {ink: '#1B2540', soft: '#5E6673', faint: '#8A929C', line: '#E6E8EC', page: '#F3F5F7', cyan: '#33C3F5', onCyan: '#05324A', link: '#0072A8', lemon: '#FFFADF', lemonLine: '#F0DC5A', pink: '#FFEAF5', magenta: '#CC0077'};
// footer: what the last line says; mail to a supplier carries the shop's phone instead of the alert settings
function frame({title, intro = '', body, button = null, publicUrl, footer = null, logo = false, preheader = ''}) {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.page};font-family:Arial,Helvetica,sans-serif;color:${C.ink};direction:rtl">${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid ${C.line};border-radius:14px;overflow:hidden">
${logo ? `<tr><td dir="rtl" style="padding:18px 22px 14px;border-bottom:4px solid ${C.cyan};text-align:right"><a href="${esc(publicUrl)}"><img src="${esc(publicUrl)}/assets/brand/logo.png?v=rainbow" width="164" height="31" alt="דפוס ראובן" style="display:block;border:0;width:164px;height:auto"></a></td></tr>` : `<tr><td dir="rtl" style="background:${C.cyan};padding:13px 22px;color:${C.onCyan};font-weight:bold;font-size:15px;text-align:right">דפוס ראובן</td></tr>`}
<tr><td dir="rtl" style="padding:22px;text-align:right;font-size:15px;line-height:1.55">
<h1 style="margin:0 0 6px;font-size:22px;line-height:1.3">${esc(title)}</h1>${intro ? `<p style="margin:0 0 18px;color:${C.soft};font-size:14px">${intro}</p>` : ''}
${body}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0"><tr><td style="background:${C.cyan};border-radius:999px"><a href="${esc(button.href)}" style="display:inline-block;padding:14px 30px;color:${C.onCyan};font-size:16px;font-weight:bold;text-decoration:none;border-radius:999px">${esc(button.label)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td dir="rtl" style="padding:12px 22px;border-top:1px solid ${C.line};color:${C.faint};font-size:12px;text-align:right">${footer ?? `נשלח אוטומטית מהאתר. לשינוי ההתראות: <a href="${esc(publicUrl)}/admin/settings" style="color:${C.link}">התראות במייל</a>`}</td></tr>
</table></td></tr></table></body></html>`;
}
const heading = text => `<h2 style="margin:22px 0 8px;font-size:16px;line-height:1.3">${text}</h2>`;
const box = (html, bg = C.lemon, border = C.lemonLine) => `<div style="margin:0 0 14px;padding:12px 14px;background:${bg};border:1px solid ${border};border-radius:10px">${html}</div>`;
const rowsTable = rows => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:${C.soft};width:96px;vertical-align:top">${k}</td><td style="padding:6px 0;vertical-align:top">${v}</td></tr>`).join('')}</table>`;
const listOf = items => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${items.map(html => `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.line}">${html}</td></tr>`).join('')}</table>`;

/* ---------- a new order ---------- */
// The print file the customer approved, or the original photos when the line has no design, named so they sort by order.
// A print line (business cards, flyers) sends its print files: front and back of a template, or the customer's own files;
// a brief sends what the customer attached for the design.
export function orderAttachments(order, uploads = {}) {
  const files = [];
  order.items.forEach((item, i) => {
    const base = `${order.id}-${i + 1}-${asciiPart(item.sku || item.productId)}-x${item.quantity}`;
    if (isPrintItem(item)) {
      (item.files || []).forEach((file, k) => {
        const upload = uploads[file.id], type = upload?.type || file.type || 'image/jpeg';
        files.push({line: i, kind: printFileKind(item), path: `uploads/${file.id}`, filename: `${base}-${printTail(item, file, k)}.${extension(type)}`, contentType: type, bytes: upload?.bytes || 0, file});
      });
    } else if (item.design?.preview) {
      const upload = uploads[item.design.preview.id];
      files.push({line: i, kind: 'print', path: `uploads/${item.design.preview.id}`, filename: `${base}.${extension(upload?.type || 'image/jpeg')}`, contentType: upload?.type || 'image/jpeg', bytes: upload?.bytes || 0, file: item.design.preview});
    } else {
      (item.files || []).forEach((file, k) => {
        const upload = uploads[file.id];
        files.push({line: i, kind: 'photo', path: `uploads/${file.id}`, filename: `${base}-photo${k + 1}.${extension(upload?.type || file.type)}`, contentType: upload?.type || file.type || 'image/jpeg', bytes: upload?.bytes || 0, file});
      });
    }
  });
  return files;
}

export function orderEmail(order, {uploads = {}, publicUrl}) {
  const c = order.customer;
  const files = orderAttachments(order, uploads);
  // attach while the total stays under Gmail's limit; past it, the shop gets private links instead
  let total = 0;
  const attached = [], linked = [];
  for (const f of files) { if (total + f.bytes <= 18 * 1024 * 1024) { total += f.bytes; attached.push(f); } else linked.push(f); }
  const fileUrl = f => `${publicUrl}/files/${encodeURIComponent(f.file.id)}?token=${encodeURIComponent(f.file.token)}`;
  const first = order.items[0];
  const more = order.items.length > 1 ? ` ועוד ${order.items.length - 1}` : '';
  const subject = `הזמנה חדשה ${order.number ? `#${order.number} ` : ''}${order.id}: ${first.name} ×${first.quantity}${more}, ${money(order.total)}${c.neededBy ? `, עד ${shortDay(c.neededBy)}` : ''}`;
  const lineFiles = i => {
    const own = files.filter(f => f.line === i);
    if (!own.length) return '';
    const names = own.map(f => attached.includes(f) ? `<span style="color:${C.soft}">${esc(f.filename)}</span>` : `<a href="${esc(fileUrl(f))}" style="color:${C.link}">${esc(f.filename)}</a>`);
    return `<div style="margin-top:4px;font-size:13px">${own[0].kind === 'print' ? (own.length > 1 ? 'קבצים להדפסה' : 'קובץ להדפסה') : own[0].kind === 'reference' ? 'קבצים שהלקוח צירף' : 'תמונות מקוריות'}: ${names.join(', ')}</div>`;
  };
  // a print line: the pack, its options, how it was designed (the template and its texts, the customer's file, or a brief)
  const printLine = (item, i) => {
    const s = printSpec(item);
    const how = s.method === 'template' ? `${esc(s.methodLabel)}: ${esc(s.template)}${s.color ? ` <span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${esc(s.color)};vertical-align:-1px"></span> <bdi dir="ltr" style="color:${C.soft};font-size:13px">${esc(s.color)}</bdi>` : ''}`
      : s.method === 'custom' ? `${esc(s.methodLabel)}${s.style ? `: ${esc(s.style)}` : ''}<div style="color:${C.link};font-size:13px">עבודה גרפית לפי ${s.hourly || 100} ₪ לשעה, לא כלולה בסכום</div>` : esc(s.methodLabel);
    return `<b>${esc(item.name)}</b> · ${esc(s.pack)}<span style="float:left;font-weight:bold">${money(item.total)}</span>
      <div style="color:${C.soft};font-size:13px">${[item.sku ? `מק״ט ${esc(item.sku)}` : '', ...s.options.map(bidiEsc), item.suiteDiscount ? `הנחת סט ${item.suiteDiscount}%` : ''].filter(Boolean).join(', ')}</div>
      ${how ? `<div style="margin-top:4px">${how}</div>` : ''}${s.fields.map(f => `<div style="margin-top:2px;font-size:13px;white-space:pre-wrap"><span style="color:${C.soft}">${esc(f.label)}:</span> <bdi>${esc(f.value)}</bdi></div>`).join('')}
      ${s.brief ? `<div style="margin-top:6px;padding:8px 10px;background:${C.page};border-radius:8px;white-space:pre-wrap;font-size:13px">${esc(s.brief)}</div>` : ''}${lineFiles(i)}`;
  };
  const items = order.items.map((item, i) => {
    if (isPrintItem(item)) return printLine(item, i);
    const options = [item.options?.color, item.options?.sizeLabel ? `<bdi dir="ltr">${esc(item.options.sizeLabel)}</bdi>` : ''].filter(Boolean);
    return `<b>${esc(item.name)}</b> ×${item.quantity}<span style="float:left;font-weight:bold">${money(item.total)}</span>
      <div style="color:${C.soft};font-size:13px">${[item.sku ? `מק״ט ${esc(item.sku)}` : '', ...options.map(o => o.startsWith('<bdi') ? o : esc(o)), item.quantityDiscount ? `הנחת כמות ${item.quantityDiscount}%` : ''].filter(Boolean).join(', ')}</div>
      ${item.text ? `<div style="margin-top:4px">טקסט: ${esc(item.text)}</div>` : ''}${(item.design?.texts || []).map(t => `<div style="margin-top:4px">טקסט בעיצוב: ${esc(t.text)}</div>`).join('')}${lineFiles(i)}`;
  });
  const body = `${c.neededBy ? box(`<b>הלקוח צריך את ההזמנה עד ${esc(longDay(c.neededBy))}</b>`) : ''}
    ${heading('לקוח')}${rowsTable([
      ['שם', `<b>${esc(c.name)}</b>`],
      ['טלפון', phoneLinks(c.phone)],
      ...(c.email ? [['אימייל', `<a href="mailto:${esc(c.email)}" style="color:${C.link}" dir="ltr">${esc(c.email)}</a>`]] : []),
      ['קבלה', esc(DELIVERY[order.delivery] || order.delivery)],
      ...(c.address ? [['כתובת', esc(c.address)]] : []),
      ...(c.notes ? [['הערות', esc(c.notes)]] : []),
    ])}
    ${heading(`פריטים (${order.items.length})`)}${listOf(items)}
    ${rowsTable([
      ['פריטים', money(order.subtotal)],
      ...(order.discount ? [[`קופון ${esc(order.coupon)}`, `−${money(order.discount)}`]] : []),
      [esc(DELIVERY[order.delivery] || 'משלוח'), order.shipping ? money(order.shipping) : 'ללא עלות'],
      ['<b>סה״כ</b>', `<b>${money(order.total)}</b>`],
    ])}
    ${attached.length ? `<p style="margin:16px 0 0;color:${C.soft};font-size:13px">${attached.length === 1 ? 'הקובץ מצורף למייל.' : `${attached.length} קבצים מצורפים למייל.`}${linked.length ? ' קבצים גדולים מדי לצירוף מופיעים כקישורים.' : ''}</p>` : ''}`;
  const text = [`הזמנה חדשה ${order.id}`, `${c.name}, ${c.phone}${c.email ? `, ${c.email}` : ''}`, `${DELIVERY[order.delivery] || ''}${c.address ? `: ${c.address}` : ''}`,
    ...(c.neededBy ? [`צריך עד ${longDay(c.neededBy)}`] : []), '', ...order.items.map(i => isPrintItem(i) ? (s => `${i.name}, ${s.pack} (${s.optionsText}), ${s.methodLabel}${s.template || s.style ? `: ${s.template || s.style}` : ''}: ${money(i.total)}`)(printSpec(i)) : `${i.name} ×${i.quantity}: ${money(i.total)}${i.text ? ` (${i.text})` : ''}`),
    '', `סה״כ ${money(order.total)}`, ...(c.notes ? ['', `הערות: ${c.notes}`] : []), '', adminLink(publicUrl, order.id)].join('\n');
  return {kind: 'order', subject, text,
    html: frame({title: `הזמנה חדשה ${order.number ? `#${order.number} ` : ''}${order.id}`, intro: `${esc(time(order.createdAt))}, ${esc(c.name)}, ${money(order.total)}`, body, button: {label: 'פתיחת ההזמנה באזור הניהול', href: adminLink(publicUrl, order.id)}, publicUrl}),
    attachments: attached.map(f => ({path: f.path, filename: f.filename, contentType: f.contentType}))};
}

/* ---------- jobs for suppliers (phase 2) ---------- */
export const jobLink = (publicUrl, job) => `${publicUrl}/job/${job.token}`;
const shopFooter = business => `${esc(business.name)} · <a href="tel:${esc(digits(business.phone))}" style="color:${C.link}"><bdi>${esc(business.phoneDisplay || business.phone)}</bdi></a> · ${esc(business.address)}`;
// a print line shows its pack and options (size, paper, sides, finish) and the texts filled into the template
const jobLines = job => listOf(job.items.map(item => item.kind === 'print' ? `<b>${esc(item.name)}</b> · ${esc(item.pack || item.quantity)}<span style="float:left;font-weight:bold">${money(item.total)}</span>
  <div style="color:${C.soft};font-size:13px">${[item.sku ? `מק״ט ${esc(item.sku)}` : '', ...(item.options || []).map(bidiEsc), `${money(item.unitPrice)} ליחידה`].filter(Boolean).join(', ')}</div>
  ${(item.fields || []).map(f => `<div style="margin-top:2px;font-size:13px;white-space:pre-wrap"><span style="color:${C.soft}">${esc(f.label)}:</span> <bdi>${esc(f.value)}</bdi></div>`).join('')}`
  : `<b>${esc(item.name)}</b> ×${item.quantity}<span style="float:left;font-weight:bold">${money(item.total)}</span>
  <div style="color:${C.soft};font-size:13px">${[item.sku ? `מק״ט ${esc(item.sku)}` : '', item.sizeLabel ? `<bdi dir="ltr">${esc(item.sizeLabel)}</bdi>` : '', esc(item.color), `${money(item.unitPrice)} ליחידה`].filter(Boolean).join(', ')}</div>
  ${item.text ? `<div style="margin-top:4px">טקסט: ${esc(item.text)}</div>` : ''}${item.texts.map(t => `<div style="margin-top:4px">טקסט בעיצוב: ${esc(t)}</div>`).join('')}`));
// where the finished work goes, in the supplier's words. The customer never learns a supplier made it
export const NEUTRAL = 'השולח על המשלוח: דפוס ראובן. באריזה אין שם, מדבקה, חשבונית, תעודת משלוח או כרטיס ביקור שלך, ואין פנייה ישירה ללקוח: כל שאלה עוברת דרכנו';
export function deliveryText(job) {
  if (job.carrier === 'ours') return `שליח מטעם דפוס ראובן יאסוף ממך. כשהעבודה מוכנה, מסמנים "מוכן לאיסוף" בדף העבודה.${job.destination === 'shop' ? '' : ' ' + NEUTRAL + '.'}`;
  const to = job.shipTo || {};
  return job.destination === 'shop' ? `שליחה לדפוס ראובן עם השליח שלך: ${to.name}, ${to.address}, טלפון ${to.phone}. בלי מדבקה או מיתוג שלך.`
    : `שליחה ישר ללקוח עם השליח שלך: ${to.name}, ${to.address}, טלפון ${to.phone}. ${NEUTRAL}. אם יש אצלך שקיות של דפוס ראובן, אורזים בהן.`;
}
// the hours the shop's courier may come ("יום שלישי, 20 באוקטובר, 14:00–17:00")
export const pickupText = pickup => pickup ? `${longDay(pickup.day)}, ${pickup.from}–${pickup.to}` : '';
// what goes with every job to this supplier, and the earlier job a reorder should match
const standingHtml = job => `${job.repeatOf ? box(`<b>הזמנה חוזרת</b>: כמו עבודה מס׳ ${job.repeatOf.number} מ־${esc(shortDay(job.repeatOf.at.slice(0, 10)))}. אותם קבצים, אותה תוצאה.`, '#EBF8FE', '#B9E6FA') : ''}
  ${job.rules?.length ? `${heading('קבוע אצלך')}<ul style="margin:0;padding-inline-start:18px">${job.rules.map(r => `<li style="margin:2px 0">${r.product ? `<b>${esc(r.product)}</b>: ` : ''}${esc(r.text)}</li>`).join('')}</ul>` : ''}`;
// The job, to the supplier: what to make, by when, where it goes and the agreed price, with the files attached.
// A print line's files are named front/back (a template) or after the customer's file, so two of them never share a name.
export function jobEmail(job, {to, contactName = '', business, uploads = {}, publicUrl}) {
  const tail = (item, f, k) => item.kind === 'print' ? `-${item.method === 'template' ? f.name : `${item.files.length > 1 ? `${k + 1}-` : ''}${fileLabel(f.name) || `file${k + 1}`}`}` : f.kind === 'print' ? '' : `-photo${item.files.filter(x => x.kind === 'photo').indexOf(f) + 1}`;
  const files = job.items.flatMap((item, i) => item.files.map((f, k) => ({...f, filename: `${job.number}-${i + 1}-${asciiPart(item.sku || item.productId || 'item')}-x${item.quantity}${tail(item, f, k)}.${extension(uploads[f.id]?.type || 'image/jpeg')}`, bytes: uploads[f.id]?.bytes || 0, type: uploads[f.id]?.type || 'image/jpeg'})));
  let total = 0;
  const attached = files.filter(f => (total + f.bytes <= 18 * 1024 * 1024) && (total += f.bytes, true));
  const link = jobLink(publicUrl, job);
  const body = `${job.neededBy ? box(`<b>צריך להיות אצל ${job.destination === 'shop' ? 'דפוס ראובן' : 'הלקוח'} עד ${esc(longDay(job.neededBy))}</b>`) : ''}
    ${standingHtml(job)}
    ${heading(`מה לייצר (${job.items.length})`)}${jobLines(job)}
    ${rowsTable([['<b>סה״כ</b>', `<b>${money(job.supplierTotal)}</b>`]])}
    ${heading('משלוח')}<p style="margin:0">${esc(deliveryText(job))}</p>
    ${job.note ? `${heading('הערה מדפוס ראובן')}<div style="white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(job.note)}</div>` : ''}
    <p style="margin:16px 0 0;color:${C.soft};font-size:13px">${attached.length ? `${attached.length > 1 ? `${attached.length} קבצים מצורפים` : attached[0].kind === 'print' ? 'קובץ ההדפסה מצורף' : 'התמונה מצורפת'} למייל. ` : ''}כל הקבצים, גם התמונות המקוריות, להורדה בדף העבודה. שם גם מאשרים בלחיצה, או מסמנים שלא אפשרי.</p>`;
  return {kind: 'job', to: [to], subject: `עבודה חדשה מדפוס ראובן, מס׳ ${job.number}: ${job.items[0].name} ×${job.items[0].quantity}${job.items.length > 1 ? ` ועוד ${job.items.length - 1}` : ''}${job.neededBy ? `, עד ${shortDay(job.neededBy)}` : ''}`,
    text: [`שלום${contactName ? ` ${contactName}` : ''},`, `עבודה חדשה מדפוס ראובן, מס׳ ${job.number}.`, ...(job.repeatOf ? [`הזמנה חוזרת: כמו עבודה מס׳ ${job.repeatOf.number}.`] : []), ...(job.rules || []).map(r => `קבוע אצלך: ${r.product ? `${r.product}: ` : ''}${r.text}`), ...job.items.map(i => `${i.name} ×${i.quantity}${i.sizeLabel ? ` (${i.sizeLabel})` : ''}${i.color ? `, ${i.color}` : ''}: ${money(i.total)}`), `סה״כ ${money(job.supplierTotal)}`, ...(job.neededBy ? [`עד ${longDay(job.neededBy)}`] : []), deliveryText(job), '', `לאישור ולקבצים: ${link}`].join('\n'),
    html: frame({title: `עבודה חדשה, מס׳ ${job.number}`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''}, יש לנו עבודה בשבילך. נשמח לאישור בהקדם.`, body, button: {label: 'לאישור העבודה ולקבצים', href: link}, publicUrl, footer: shopFooter(business)}),
    attachments: attached.map(f => ({path: `uploads/${f.id}`, filename: f.filename, contentType: f.type}))};
}
// To the shop: the supplier asked something on its job page.
export function jobQuestionEmail(job, {supplier, order, text, publicUrl}) {
  const link = adminLink(publicUrl, order.id), title = `שאלה מ${supplier.name} על עבודה מס׳ ${job.number}`;
  return {kind: 'jobUpdate', subject: `${title} (${order.id})`, text: `${title}\n\n${text}\n\n${link}`,
    html: frame({title, intro: `${esc(supplier.name)} · הזמנה ${esc(order.id)}, ${esc(order.customer.name)}`, body: `<div style="white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(text)}</div>`,
      button: {label: 'לתשובה בחלון ההזמנה', href: link}, publicUrl})};
}
// To the supplier: the shop answered its question.
export function jobAnswerEmail(job, {to, contactName = '', business, publicUrl, text}) {
  const link = jobLink(publicUrl, job);
  return {kind: 'job', to: [to], subject: `תשובה מדפוס ראובן על עבודה מס׳ ${job.number}`,
    text: `שלום${contactName ? ` ${contactName}` : ''},\n${text}\n\nדף העבודה: ${link}`,
    html: frame({title: `תשובה על עבודה מס׳ ${job.number}`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''},`, body: `<div style="white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(text)}</div>`,
      button: {label: 'לדף העבודה', href: link}, publicUrl, footer: shopFooter(business)})};
}
// To the shop: the supplier's invoice is not the agreed amount.
export function jobInvoiceEmail(job, {supplier, order, publicUrl, due}) {
  const link = adminLink(publicUrl, order.id), diff = Math.round((job.invoice.amount - due) * 100) / 100;
  const title = `החשבונית של ${supplier.name} לא תואמת (עבודה מס׳ ${job.number})`;
  return {kind: 'jobUpdate', subject: `${title}: ${diff > 0 ? 'יותר' : 'פחות'} ב־${money(Math.abs(diff))}`, text: `${title}\nבחשבונית: ${money(job.invoice.amount)}\nסוכם: ${money(due)}\n${link}`,
    html: frame({title, body: `${rowsTable([['בחשבונית', `<b>${money(job.invoice.amount)}</b>`], ['סוכם', money(due)], ['הפער', `<b style="color:${diff > 0 ? C.magenta : C.link}">${diff > 0 ? '+' : '−'}${money(Math.abs(diff))}</b>`], ['הזמנה', `<a href="${esc(link)}" style="color:${C.link}">${esc(order.id)}</a>, ${esc(order.customer.name)}`]])}`,
      button: {label: 'פתיחת ההזמנה', href: link}, publicUrl})};
}
// To the supplier: the shop took its price.
export function jobOfferEmail(job, {to, contactName = '', business, publicUrl}) {
  const link = jobLink(publicUrl, job);
  return {kind: 'job', to: [to], subject: `המחיר שלך אושר: עבודה מס׳ ${job.number}, ${money(job.supplierTotal)}`,
    text: `שלום${contactName ? ` ${contactName}` : ''},\nהמחיר שהצעת לעבודה מס׳ ${job.number} אושר: ${money(job.supplierTotal)}. אפשר להתחיל.\n${link}`,
    html: frame({title: `המחיר שלך אושר`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''}, עבודה מס׳ ${job.number} שלך ב־<b>${money(job.supplierTotal)}</b>. אפשר להתחיל.`,
      body: jobLines(job), button: {label: 'לדף העבודה', href: link}, publicUrl, footer: shopFooter(business)})};
}
// To the supplier: the shop changed a job it already has; what changed is marked, and it asks for a new approval.
export function jobChangeEmail(job, {to, contactName = '', business, publicUrl}) {
  const link = jobLink(publicUrl, job), ch = job.changes || {lines: {}};
  const lines = job.items.filter(i => ch.lines?.[i.line]).map(i => {
    const d = ch.lines[i.line];
    return `<b>${esc(i.name)}</b>${d.text ? `<div style="margin-top:4px">טקסט: <s style="color:${C.faint}">${esc(d.text.from)}</s> ← <b>${esc(d.text.to)}</b></div>` : ''}${(d.fields || []).map(f => `<div style="margin-top:4px">${esc(f.label)}: <s style="color:${C.faint}">${esc(f.from)}</s> ← <b>${esc(f.to)}</b></div>`).join('')}${d.file ? `<div style="margin-top:4px;color:${C.magenta}"><b>קובץ הדפסה חדש</b> בדף העבודה</div>` : ''}`;
  });
  return {kind: 'job', to: [to], subject: `עדכון לעבודה מס׳ ${job.number} מדפוס ראובן: נשמח לאישור מחדש`,
    text: `שלום${contactName ? ` ${contactName}` : ''},\nעדכון לעבודה מס׳ ${job.number}: ${ch.note || ''}\nהפרטים המעודכנים ואישור מחדש: ${link}`,
    html: frame({title: `עדכון לעבודה מס׳ ${job.number}`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''}, היה שינוי בעבודה. נשמח שתעבור על הפרטים ותאשר מחדש.`,
      body: `<div style="white-space:pre-wrap;padding:12px 14px;background:${C.lemon};border:1px solid ${C.lemonLine};border-radius:10px">${esc(ch.note || '')}</div>${lines.length ? `${heading('מה השתנה')}${listOf(lines)}` : ''}`,
      button: {label: 'לעבודה המעודכנת ולאישור', href: link}, publicUrl, footer: shopFooter(business)})};
}
// To the shop: a photo of the finished work, from the supplier's page (attached, so it opens on the phone)
export function jobPhotoEmail(job, {supplier, order, publicUrl, photo}) {
  const link = adminLink(publicUrl, order.id), title = `${supplier.name}: צילום של עבודה מס׳ ${job.number}`;
  return {kind: 'jobUpdate', subject: `${title} (${order.id})`, text: `${title}\nהזמנה ${order.id}, ${order.customer.name}\n${link}`,
    html: frame({title, intro: `הזמנה ${esc(order.id)}, ${esc(order.customer.name)} · ${esc(job.items.map(i => `${i.name} ×${i.quantity}`).join(', '))}`, body: '<p style="margin:0">התמונה מצורפת. היא גם בחלון ההזמנה.</p>',
      button: {label: 'פתיחת ההזמנה', href: link}, publicUrl}),
    attachments: [{path: `uploads/${photo.id}`, filename: `job-${job.number}-photo-${job.photos.length}.${extension(photo.type)}`, contentType: photo.type}]};
}
export function jobCancelEmail(job, {to, contactName = '', business, publicUrl, reason = ''}) {
  return {kind: 'job', to: [to], subject: `עבודה מס׳ ${job.number} מדפוס ראובן בוטלה`,
    text: `שלום${contactName ? ` ${contactName}` : ''},\nעבודה מס׳ ${job.number} בוטלה ואין צורך לייצר אותה.${reason ? `\n${reason}` : ''}\nתודה, דפוס ראובן`,
    html: frame({title: `עבודה מס׳ ${job.number} בוטלה`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''}, אין צורך לייצר את העבודה הזאת. סליחה על הטרחה.`, body: reason ? `<p style="margin:0">${esc(reason)}</p>` : '', publicUrl, footer: shopFooter(business)})};
}
// A reminder to the supplier when half the answer time has passed.
export function jobReminderEmail(job, {to, contactName = '', business, publicUrl}) {
  const link = jobLink(publicUrl, job), by = job.respondBy ? time(job.respondBy) : '';
  return {kind: 'job', to: [to], subject: `תזכורת: עבודה מס׳ ${job.number} מדפוס ראובן מחכה לתשובה`,
    text: `שלום${contactName ? ` ${contactName}` : ''},\nעבודה מס׳ ${job.number} עדיין מחכה לתשובה${by ? ` (עד ${by})` : ''}. מאשרים או מסמנים שלא אפשרי כאן: ${link}`,
    html: frame({title: `עבודה מס׳ ${job.number} מחכה לתשובה`, intro: `שלום${contactName ? ` ${esc(contactName)}` : ''}, נשמח לתשובה${by ? ` עד ${esc(by)}` : ''}. אם אי אפשר, גם זו תשובה טובה: כך נעביר את העבודה לספק אחר בזמן.`,
      body: jobLines(job), button: {label: 'לאישור או לסימון שלא אפשרי', href: link}, publicUrl, footer: shopFooter(business)})};
}
// To the shop: a supplier did not answer in time. With automatic mode the job already moved on.
export function jobTimeoutEmail(job, {supplier, order, publicUrl, backup = null, moved = null}) {
  const link = adminLink(publicUrl, order.id);
  const body = `${rowsTable([['עבודה', `מס׳ ${job.number}, נשלחה ${esc(time(job.sentAt))}`], ['הזמנה', `<a href="${esc(link)}" style="color:${C.link}">${esc(order.id)}</a>, ${esc(order.customer.name)}`], ['פריטים', esc(job.items.map(i => `${i.name} ×${i.quantity}`).join(', '))]])}
    ${moved ? box(`<b>העבודה עברה אוטומטית ל${esc(moved.supplierName)}</b> (עבודה מס׳ ${moved.number}). ${esc(supplier.name)} קיבל הודעה שהעבודה כבר לא רלוונטית.`, '#EBF8FE', '#B9E6FA')
      : backup ? box(`ספק הגיבוי הבא: <b>${esc(backup.name)}</b>, רווח ${money(backup.profit)}, מגיע ${esc(shortDay(backup.arrival))}. בחלון ההזמנה מאשרים את המעבר בלחיצה.`) : box('אין ספק גיבוי שמכין את כל ההזמנה. צריך להחליט בחלון ההזמנה.', C.pink, '#F5B8D8')}`;
  return {kind: 'jobUpdate', subject: `${supplier.name} לא ענה בזמן (מס׳ ${job.number}, ${order.id})${moved ? `: עבר ל${moved.supplierName}` : ''}`,
    text: `${supplier.name} לא ענה על עבודה ${job.number} בזמן.${moved ? ` העבודה עברה ל${moved.supplierName}.` : backup ? ` הגיבוי הבא: ${backup.name}.` : ''}\n${link}`,
    html: frame({title: `${supplier.name} לא ענה בזמן`, intro: moved ? 'העבודה עברה לספק הבא.' : 'צריך לאשר מעבר לספק אחר.', body, button: {label: 'פתיחת ההזמנה', href: link}, publicUrl})};
}
// To the shop: a supplier answered on its job page.
// offer: {price, profit, was, wasProfit} when the supplier answered with its own price; redated: it moved its ready day
export function jobUpdateEmail(job, {supplier, order, publicUrl, backup = null, moved = null, offer = null, redated = false, repicked = false, undone = ''}) {
  const who = esc(supplier.name), link = adminLink(publicUrl, order.id);
  const s = job.status, misses = !!job.neededBy && !!job.expectedBy && job.expectedBy > job.neededBy && ['accepted', 'offered'].includes(s);
  const title = undone ? `${supplier.name} ביטל את הסימון "${undone === 'shipped' ? 'נמסר לשליח' : 'מוכן לאיסוף'}": העבודה עדיין בייצור` : repicked ? `${supplier.name} שינה את שעות האיסוף: ${pickupText(job.pickup)}` : redated ? `${supplier.name} שינה את יום המסירה: ${shortDay(job.readyBy)}` : s === 'offered' ? `${supplier.name} מציע מחיר אחר: ${money(job.offer?.price)} במקום ${money(job.offer?.was)}`
    : s === 'accepted' ? `${supplier.name} אישר את העבודה` : s === 'declined' ? `${supplier.name} לא יכול לקחת את העבודה` : s === 'shipped' ? `${supplier.name}: העבודה נמסרה לשליח` : `להזמין שליח: העבודה מוכנה אצל ${supplier.name}`;
  const pickup = s === 'ready' ? box(`${job.pickup ? `<b>מתי</b>: ${esc(pickupText(job.pickup))}<br>` : ''}<b>לאסוף מ${who}</b>: ${esc([supplier.address, supplier.city].filter(Boolean).join(', ') || 'הכתובת לא רשומה בכרטיס הספק')}${supplier.contact?.phone ? `, ${phoneLinks(supplier.contact.phone)}` : ''}<br><b>לקחת</b> ${job.destination === 'shop' ? 'לדפוס' : `ללקוח: ${esc(order.customer.name)}, ${esc(order.customer.address)}, ${phoneLinks(order.customer.phone)}`}${job.neededBy ? `<br><b>עד</b> ${esc(longDay(job.neededBy))}` : ''}`) : '';
  const offerBox = s === 'offered' && offer ? box(`${rowsTable([['מציע', `<b>${money(offer.price)}</b>`], ['סוכם', money(offer.was)], ['הרווח', `<b style="color:${offer.profit < 0 ? C.magenta : C.ink}">${offer.profit < 0 ? `הפסד ${money(-offer.profit)}` : money(offer.profit)}</b> <span style="color:${C.soft}">(במחיר שסוכם: ${money(offer.wasProfit)})</span>`],
    ...(job.offer?.note ? [['למה', esc(job.offer.note)]] : [])])}`) : '';
  const lateBox = misses ? box(`<b style="color:${C.magenta}">יגיע ${esc(longDay(job.expectedBy))}, אחרי התאריך של הלקוח</b> (${esc(longDay(job.neededBy))}).`, C.pink, '#F5B8D8') : '';
  const body = `${offerBox}${lateBox}${pickup}${rowsTable([['עבודה', `מס׳ ${job.number}`], ['הזמנה', `<a href="${esc(link)}" style="color:${C.link}">${esc(order.id)}</a>, ${esc(order.customer.name)}`], ['פריטים', esc(job.items.map(i => `${i.name} ×${i.quantity}`).join(', '))],
      ...(['accepted', 'offered'].includes(s) && job.readyBy ? [['מוכן', esc(longDay(job.readyBy))]] : []),
      ...(s === 'declined' && job.declineReason ? [['הסיבה', esc(job.declineReason)]] : []), ...(job.tracking ? [['מספר משלוח', esc(job.tracking)]] : [])])}
    ${s === 'declined' && moved ? box(`<b>העבודה עברה אוטומטית ל${esc(moved.supplierName)}</b> (עבודה מס׳ ${moved.number}).`, '#EBF8FE', '#B9E6FA') : ''}
    ${s === 'declined' && !moved ? box(backup ? `ספק הגיבוי הבא: <b>${esc(backup.name)}</b>, רווח ${money(backup.profit)}, מגיע ${esc(shortDay(backup.arrival))}. שולחים אליו מחלון ההזמנה.` : 'אין ספק גיבוי שמכין את כל ההזמנה. צריך להחליט בחלון ההזמנה.', C.pink, '#F5B8D8') : ''}`;
  return {kind: 'jobUpdate', subject: `${title} (מס׳ ${job.number}, ${order.id})`, text: `${title}\nעבודה ${job.number}, הזמנה ${order.id}${job.declineReason ? `\nהסיבה: ${job.declineReason}` : ''}${job.pickup && s === 'ready' ? `\nלאסוף: ${pickupText(job.pickup)}` : ''}\n${link}`,
    html: frame({title, intro: `${who} · ${esc(time(new Date().toISOString()))}`, body, button: {label: s === 'offered' ? 'אישור או דחייה בחלון ההזמנה' : 'פתיחת ההזמנה', href: link}, publicUrl})};
}

/* ---------- a new quote request ---------- */
// The customer answered on the design page: approved the hours, approved a sketch, or asked for a change.
export function designEmail(order, design, {publicUrl}) {
  const item = order.items[design.line] || {}, who = String(order.customer?.name || 'הלקוח').trim(), last = design.rounds.at(-1);
  const what = design.status === 'working' ? `אישור ${design.hours} שעות עבודה` : design.status === 'approved' ? 'הסקיצה אושרה' : 'בקשת תיקון בסקיצה';
  const title = `${who}: ${what} · ${item.name || ''}`, link = `${publicUrl}/admin/designs#${design.id}`, change = design.status === 'changes' ? last?.comment || '' : '';
  return {kind: 'design', subject: `${title} (הזמנה ${order.number ? `#${order.number}` : order.id})`, text: [title, change && `מה לשנות: ${change}`, link].filter(Boolean).join('\n'),
    html: frame({title, body: change ? `<div style="white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(change)}</div>` : '', button: {label: 'לעיצוב בניהול', href: link}, publicUrl})};
}
/* ---------- to the customer (flag "customers"; only when the order has an email) ----------
   Only what the customer already sees on their order page: never who makes the order, the shop's notes or its history. */
const firstName = order => String(order.customer?.name || '').trim().split(/\s+/)[0] || '';
const orderName = order => order.number ? `#${order.number}` : order.id;
export const orderLink = (publicUrl, order) => `${publicUrl}/orders.html#${new URLSearchParams({id: order.id, key: order.token})}`;
export const proofLink = (publicUrl, design) => `${publicUrl}/proof/${design.token}`;
const hoursText = h => h === .5 ? 'חצי שעה' : h === 1 ? 'שעה אחת' : h === 2 ? 'שעתיים' : `${h} שעות`;
const customerMail = (order, {subject, title, intro, body = '', button, text, business, publicUrl, preheader = ''}) => ({kind: 'customer', to: [order.customer.email], subject: `${subject} | ${business.name}`,
  text: [`שלום ${firstName(order)},`, ...text, '', button.href, '', `${business.name} · ${business.phoneDisplay || business.phone} · ${business.address}`].join('\n'),
  html: frame({title, intro, body, button, publicUrl, footer: shopFooter(business), logo: true, preheader})});
// where the order is: the four steps the order page shows, the done ones filled
const stepsBar = (order, at) => { const steps = ['התקבלה', 'בטיפול', order.delivery === 'pickup' ? 'מוכנה לאיסוף' : 'מוכנה למשלוח', 'הושלמה'];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-collapse:separate;border-spacing:4px 0">${'<tr>' + steps.map((_, i) => `<td style="height:6px;line-height:6px;font-size:0;border-radius:99px;background:${i <= at ? C.cyan : C.line}">&nbsp;</td>`).join('') + '</tr><tr>' + steps.map((label, i) => `<td style="padding-top:6px;font-size:12px;text-align:center;color:${i === at ? C.ink : C.faint};${i === at ? 'font-weight:bold' : ''}">${label}</td>`).join('') + '</tr>'}</table>`; };
// a small picture of each product (JPEG: the print products' WebP pictures have JPEG copies for mail)
const SITE = fileURLToPath(new URL('..', import.meta.url)), pictures = new Map();
const mailImage = (item, publicUrl) => { const src = String(item.image || ''); const at = /^assets\/print\/[\w-]+\.(?:webp|svg)$/.test(src) ? src.replace(/\.(?:webp|svg)$/, '-mail.jpg') : /^assets\/products\/[\w.-]+\.(?:jpe?g|png)$/i.test(src) ? src.replace('assets/products/', 'assets/products/thumbs/') : '';
  if (at && !pictures.has(at)) pictures.set(at, fs.existsSync(path.join(SITE, at))); return at && pictures.get(at) ? `${publicUrl}/${at}` : ''; };
// the lines as the customer ordered them: the pack and options of a print line, the hourly design work apart
const customerLines = (order, publicUrl = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${order.items.map(item => {
  const s = isPrintItem(item) ? printSpec(item) : null, img = publicUrl ? mailImage(item, publicUrl) : '';
  const options = s ? [...s.options.map(bidiEsc), ...(item.print?.addressCount ? [`הדפסת כתובות על ${item.print.addressCount} מעטפות`] : []), ...(item.suiteDiscount ? [`הנחת סט ${item.suiteDiscount}%`] : [])] : [item.options?.color, item.options?.sizeLabel ? `<bdi dir="ltr">${esc(item.options.sizeLabel)}</bdi>` : ''].filter(Boolean).map(o => o.startsWith('<bdi') ? o : esc(o));
  return `<tr>${img ? `<td width="64" style="padding:10px 0 10px 12px;border-bottom:1px solid ${C.line};vertical-align:top"><img src="${esc(img)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border-radius:10px;border:1px solid ${C.line};object-fit:cover"></td>` : ''}<td style="padding:10px 0;border-bottom:1px solid ${C.line};vertical-align:top"><b>${esc(item.name)}</b> ${s ? `· ${esc(s.pack)}` : `×${item.quantity}`}
    ${options.length ? `<div style="color:${C.soft};font-size:13px">${options.join(', ')}</div>` : ''}${s?.method === 'custom' ? `<div style="color:${C.link};font-size:13px">עבודה גרפית לפי ${s.hourly || 100} ₪ לשעה, לפי השעות שתאשרו</div>` : ''}</td><td style="padding:10px 0;border-bottom:1px solid ${C.line};vertical-align:top;text-align:left;white-space:nowrap;font-weight:bold">${item.total ? money(item.total) : ''}</td></tr>`;
}).join('')}</table>`;
export function customerOrderEmail(order, {publicUrl, business}) {
  const designs = order.designs || [], pickup = order.delivery === 'pickup';
  const steps = [['קיבלנו את ההזמנה', 'עכשיו'], ...(designs.length ? [['העיצוב: הערכת שעות, ואחריה סקיצה לאישור', 'בדף העיצוב האישי']] : []),
    ['בודקים את הקבצים ומאשרים איתכם', 'בוואטסאפ או בטלפון'], ['מדפיסים ומכינים', order.customer.neededBy ? `ביקשתם עד ${longDay(order.customer.neededBy)}; נאשר איתכם שזה אפשרי` : 'את מועד המסירה נתאם איתכם'],
    [pickup ? 'איסוף מהדפוס' : 'משלוח עד הבית', pickup ? business.address : order.customer.address]];
  const body = `${stepsBar(order, 0)}${heading('הפריטים')}${customerLines(order, publicUrl)}
    ${rowsTable([...(order.discount ? [[`קופון ${esc(order.coupon)}`, `−${money(order.discount)}`]] : []), [esc(DELIVERY[order.delivery] || 'משלוח'), order.shipping ? money(order.shipping) : 'ללא עלות'], ['<b>סה״כ</b>', `<b>${money(order.total)}</b>`]])}
    ${designs.length ? `${heading('העיצוב')}${listOf(designs.map(d => `${esc(order.items[d.line]?.name || '')} · <a href="${esc(proofLink(publicUrl, d))}" style="color:${C.link}">לדף העיצוב</a>`))}` : ''}
    ${heading('מה עכשיו')}${listOf(steps.map(([what, when]) => `<b>${esc(what)}</b><div style="color:${C.soft};font-size:13px">${esc(when)}</div>`))}`;
  return customerMail(order, {subject: `ההזמנה ${orderName(order)} התקבלה`, title: `ההזמנה ${orderName(order)} התקבלה`, intro: `שלום ${esc(firstName(order))}, תודה! ההזמנה אצלנו. סה״כ ${money(order.total)}.`, body,
    button: {label: 'לצפייה בהזמנה', href: orderLink(publicUrl, order)}, business, publicUrl, preheader: `תודה! ההזמנה אצלנו · סה״כ ${money(order.total)}`,
    text: [`ההזמנה ${orderName(order)} התקבלה. תודה!`, ...order.items.map(i => `${i.name}${isPrintItem(i) ? `, ${printSpec(i).pack}` : ` ×${i.quantity}`}${i.total ? `: ${money(i.total)}` : ''}`), `סה״כ ${money(order.total)}`,
      ...designs.map(d => `לדף העיצוב של ${order.items[d.line]?.name || ''}: ${proofLink(publicUrl, d)}`), '', 'לצפייה בהזמנה:']});
}
// the order is ready: to pick up at the shop, or on its way. shipped: it has left, with its tracking number if there is one
// (sent as the shop's, whoever handed it to the courier)
export function customerReadyEmail(order, {publicUrl, business, shipped = false}) {
  const pickup = order.delivery === 'pickup' && !shipped, tracking = shipped ? order.tracking || '' : '';
  const title = pickup ? `ההזמנה ${orderName(order)} מוכנה לאיסוף` : shipped ? `ההזמנה ${orderName(order)} יצאה אליכם` : `ההזמנה ${orderName(order)} מוכנה ויוצאת למשלוח`;
  const nav = `<a href="https://waze.com/ul?q=${encodeURIComponent(business.address)}&navigate=yes" style="color:${C.link};font-weight:bold">Waze</a> &nbsp;·&nbsp; <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}" style="color:${C.link};font-weight:bold">Google Maps</a>`;
  const body = stepsBar(order, 2) + (pickup ? rowsTable([['כתובת', `${esc(business.address)}<div style="margin-top:4px;font-size:13px">${nav}</div>`], ['שעות', bidiEsc(business.hours || '')], ['טלפון', phoneLinks(business.phoneDisplay || business.phone)]].filter(([, v]) => v))
    : (tracking ? box(`<div style="color:${C.soft};font-size:13px">מספר משלוח</div><b style="font-size:20px;letter-spacing:.5px"><bdi dir="ltr">${esc(tracking)}</bdi></b>`) : '') + rowsTable([['לכתובת', esc(order.customer.address || '')]]))
    + heading('בהזמנה') + customerLines(order, publicUrl);
  return customerMail(order, {subject: title, title, intro: `שלום ${esc(firstName(order))}, ${pickup ? 'אפשר לבוא לאסוף.' : 'ההזמנה בדרך אליכם.'}`, body,
    button: {label: 'לצפייה בהזמנה', href: orderLink(publicUrl, order)}, business, publicUrl, preheader: pickup ? `${business.address} · ${business.hours || ''}` : tracking ? `מספר משלוח ${tracking}` : 'ההזמנה בדרך אליכם',
    text: [title, pickup ? `${business.address}, ${business.hours || ''}` : `לכתובת: ${order.customer.address || ''}`, ...(tracking ? [`מספר משלוח: ${tracking}`] : []), '', 'לצפייה בהזמנה:']});
}
// a ready order not collected after three days: one friendly reminder with the address and the hours
export function customerPickupReminderEmail(order, {publicUrl, business}) {
  const title = `ההזמנה ${orderName(order)} מחכה לך`;
  const nav = `<a href="https://waze.com/ul?q=${encodeURIComponent(business.address || '')}&navigate=yes" style="color:${C.link};font-weight:bold">Waze</a>`;
  const body = rowsTable([['כתובת', `${esc(business.address || '')}<div style="margin-top:4px;font-size:13px">${nav}</div>`], ['שעות', bidiEsc(business.hours || '')], ['טלפון', phoneLinks(business.phoneDisplay || business.phone || '', business.phone || '')]]) + heading('בהזמנה') + customerLines(order, publicUrl);
  return customerMail(order, {subject: title, title, intro: `שלום ${esc(firstName(order))}, ההזמנה מוכנה ומחכה לאיסוף.`, body,
    button: {label: 'לצפייה בהזמנה', href: orderLink(publicUrl, order)}, business, publicUrl, preheader: `${business.address || ''} · ${business.hours || ''}`,
    text: [title, `${business.address || ''}, ${business.hours || ''}`, '', 'לצפייה בהזמנה:']});
}
// the shop set the design hours, or sent a sketch: the customer answers on their design page
export function customerDesignEmail(order, design, {publicUrl, business}) {
  const item = order.items[design.line] || {}, last = design.rounds.at(-1), n = design.rounds.length;
  const estimate = design.status === 'estimate', cost = design.hours ? Math.round(design.hours * design.hourly * 100) / 100 : 0;
  const title = estimate ? `הערכת שעות לעיצוב: ${item.name || ''}` : `סקיצה ${n} מחכה לאישור שלכם`;
  const body = estimate ? box(`<b style="font-size:18px">${esc(hoursText(design.hours))} · ${money(cost)}</b><div style="color:${C.soft};font-size:13px">${money(design.hourly)} לשעה</div>`)
    : `<p style="margin:0">${esc(item.name || '')}</p>${last?.note ? `<div style="margin-top:10px;white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(last.note)}</div>` : ''}`;
  return customerMail(order, {subject: title, title, intro: `שלום ${esc(firstName(order))}, ${estimate ? 'לפני שמתחילים, כמה זמן ייקח העיצוב.' : 'הסקיצה מחכה לכם בדף העיצוב. מאשרים, או כותבים מה לשנות.'}`, body,
    button: {label: estimate ? 'לאישור השעות' : 'לצפייה בסקיצה', href: proofLink(publicUrl, design)}, business, publicUrl, preheader: estimate ? `${hoursText(design.hours)} · ${money(cost)}` : 'מאשרים, או כותבים מה לשנות',
    text: [title, estimate ? `${hoursText(design.hours)}, ${money(cost)} (${money(design.hourly)} לשעה)` : item.name || '', ...(last?.note && !estimate ? [last.note] : []), '', estimate ? 'לאישור:' : 'לסקיצה:']});
}
export function quoteEmail(contact, {publicUrl}) {
  const c = contact.customer;
  const body = `${rowsTable([
      ['שם', `<b>${esc(c.name)}</b>`],
      ['טלפון', phoneLinks(c.phone)],
      ...(c.email ? [['אימייל', `<a href="mailto:${esc(c.email)}" style="color:${C.link}" dir="ltr">${esc(c.email)}</a>`]] : []),
    ])}${heading('הבקשה')}<div style="white-space:pre-wrap;padding:12px 14px;background:${C.page};border-radius:10px">${esc(contact.message)}</div>${contact.files?.length ? `<p style="margin:12px 0 0">${contact.files.length === 1 ? 'צורף קובץ אחד' : `צורפו ${contact.files.length} קבצים`}. אפשר לראות ולהוריד אותם באזור הניהול.</p>` : ''}`;
  return {kind: 'quote', subject: `בקשת הצעת מחיר מ${c.name}`, text: `בקשת הצעת מחיר ${contact.id}\n${c.name}, ${c.phone}${c.email ? `, ${c.email}` : ''}\n\n${contact.message}${contact.files?.length ? `\n\nקבצים מצורפים: ${contact.files.length}` : ''}\n\n${adminLink(publicUrl, contact.id)}`,
    html: frame({title: 'בקשת הצעת מחיר חדשה', intro: `${esc(time(contact.createdAt))}, ${esc(contact.id)}`, body, button: {label: 'פתיחת הבקשה באזור הניהול', href: adminLink(publicUrl, contact.id)}, publicUrl})};
}

/* ---------- the morning report ---------- */
const ACTIVE = ['request_saved', 'in_review'];
const readyAt = o => (o.history || []).filter(h => h.to === 'ready').at(-1)?.at || o.updatedAt || o.createdAt;
const itemsLine = o => o.items.map(i => `${i.name} ×${i.quantity}`).join(', ');

export function reportData(state, {now = new Date(), since = null} = {}) {
  const today = dayIL(now), tomorrow = addDays(today, 1);
  const orders = Object.values(state.orders || {}).filter(o => !o.test), contacts = Object.values(state.contacts || {});
  const active = orders.filter(o => ACTIVE.includes(o.status));
  const byDue = (a, b) => (a.customer.neededBy || '9999').localeCompare(b.customer.neededBy || '9999') || a.createdAt.localeCompare(b.createdAt);
  const from = since ? new Date(since) : new Date(now - 864e5);
  // what the open orders need from the shelf or the supplier: same product, colour and size counted together
  // (print lines such as business cards are printed, not taken from stock)
  const materials = new Map();
  for (const o of active) for (const item of o.items) {
    if (isPrintItem(item)) continue;
    const detail = [item.options?.color, item.options?.sizeLabel].filter(Boolean).join(', ');
    const key = `${item.productId}|${detail}`;
    const row = materials.get(key) || {name: item.name, detail, quantity: 0, orders: 0};
    row.quantity += item.quantity; row.orders += 1;
    materials.set(key, row);
  }
  return {
    today, tomorrow,
    late: active.filter(o => o.customer.neededBy && o.customer.neededBy < today).sort(byDue),
    dueToday: active.filter(o => o.customer.neededBy === today),
    dueTomorrow: active.filter(o => o.customer.neededBy === tomorrow),
    waiting: orders.filter(o => o.status === 'request_saved').sort(byDue),
    inWork: orders.filter(o => o.status === 'in_review').length,
    notCollected: orders.filter(o => o.status === 'ready' && now - new Date(readyAt(o)) > 3 * 864e5),
    openQuotes: contacts.filter(c => (c.status || 'open') === 'open' && now - new Date(c.createdAt) > 864e5),
    newOrders: orders.filter(o => new Date(o.createdAt) > from),
    newQuotes: contacts.filter(c => new Date(c.createdAt) > from),
    newSubscribers: Object.values(state.subscriptions || {}).filter(s => new Date(s.createdAt) > from).length,
    openValue: orders.filter(o => [...ACTIVE, 'ready'].includes(o.status)).reduce((sum, o) => sum + (o.total || 0), 0),
    materials: [...materials.values()].sort((a, b) => b.quantity - a.quantity),
  };
}

// jobs: what the suppliers side adds (phase 3): waiting for an answer, no answer in time, late, to pick up, to pay
export function morningReport(state, {now = new Date(), since = null, publicUrl, jobs = null}) {
  const r = reportData(state, {now, since});
  const j = {waiting: [], overdue: [], late: [], pickups: [], unpaid: [], offers: [], ...(jobs || {})};
  const jobRow = job => `עבודה ${job.number} · <b>${esc(job.supplierName)}</b> · <a href="${esc(adminLink(publicUrl, job.orderId))}" style="color:${C.link}">${esc(job.orderId)}</a><span style="float:left">${money(job.status === 'offered' && job.offer ? job.offer.price : job.supplierTotal)}</span><div style="color:${C.soft};font-size:13px">${esc(job.items.map(i => `${i.name} ×${i.quantity}`).join(', '))}${job.status === 'ready' && job.pickup ? ` · לאסוף ${esc(pickupText(job.pickup))}` : ''}${job.status === 'offered' && job.offer ? ` · במקום ${money(job.offer.was)}` : ''}</div>`;
  const orderRow = o => `<a href="${esc(adminLink(publicUrl, o.id))}" style="color:${C.link};font-weight:bold">${o.number ? `#${o.number}` : esc(o.id)}</a> ${esc(o.customer.name)}<span style="float:left">${money(o.total)}</span><div style="color:${C.soft};font-size:13px">${esc(itemsLine(o))}${o.customer.neededBy ? `, עד ${esc(shortDay(o.customer.neededBy))}` : ''}, ${esc(DELIVERY[o.delivery] || '')}</div>`;
  const section = (title, list, row = orderRow) => list.length ? heading(`${title} (${list.length})`) + listOf(list.map(row)) : '';
  const summary = [r.late.length && `${r.late.length} באיחור`, r.dueToday.length && `${r.dueToday.length} להיום`, r.dueTomorrow.length && `${r.dueTomorrow.length} למחר`, r.waiting.length && (r.waiting.length === 1 ? 'אחת ממתינה לטיפול' : `${r.waiting.length} ממתינות לטיפול`),
    j.overdue.length && (j.overdue.length === 1 ? 'ספק אחד לא ענה' : `${j.overdue.length} ספקים לא ענו`), j.offers.length && (j.offers.length === 1 ? 'הצעת מחיר מספק' : `${j.offers.length} הצעות מחיר מספקים`), j.pickups.length && `${j.pickups.length} לאסוף מספקים`].filter(Boolean);
  const nothing = !r.late.length && !r.dueToday.length && !r.dueTomorrow.length && !r.waiting.length && !r.notCollected.length && !r.openQuotes.length && !j.overdue.length && !j.late.length && !j.pickups.length && !j.offers.length;
  const dayName = new Date(now).toLocaleDateString('he-IL', {timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric'});
  const sinceLabel = since ? 'מאז הדוח הקודם' : 'ב-24 השעות האחרונות';
  const body = `${r.late.length ? box(`<b style="color:${C.magenta}">${r.late.length === 1 ? 'הזמנה אחת באיחור' : `${r.late.length} הזמנות באיחור`}</b>: התאריך שהלקוח ביקש כבר עבר.`, C.pink, '#F5B8D8') : ''}
    ${nothing ? box('<b>אין משימות דחופות היום.</b> כל ההזמנות בזמן.', '#EBF8FE', '#B9E6FA') : ''}
    ${section('באיחור', r.late)}${section('צריך להיות מוכן היום', r.dueToday)}${section('צריך להיות מוכן מחר', r.dueTomorrow)}
    ${section('חדשות שעוד לא טופלו', r.waiting)}
    ${section('מוכנות ולא נאספו יותר מ-3 ימים', r.notCollected)}
    ${section('ספקים שלא ענו בזמן', j.overdue, jobRow)}${section('הצעות מחיר מספקים (לאשר או לדחות)', j.offers, jobRow)}${section('עבודות באיחור אצל ספקים', j.late, jobRow)}${section('לאסוף מספקים (להזמין שליח)', j.pickups, jobRow)}${section('מחכות לתשובה מספק', j.waiting, jobRow)}
    ${j.unpaid.length ? heading(`עוד לא שולם לספקים (${j.unpaid.length})`) + `<p style="margin:0">${money(j.unpaid.reduce((sum, x) => sum + (x.supplierTotal || 0), 0))} על עבודות שהספקים אישרו ועוד לא סומנו כשולמו.</p>` : ''}
    ${section('הצעות מחיר שמחכות יותר מיום', r.openQuotes, c => `<a href="${esc(adminLink(publicUrl, c.id))}" style="color:${C.link};font-weight:bold">${esc(c.customer.name)}</a> <bdi>${esc(c.customer.phone)}</bdi><div style="color:${C.soft};font-size:13px">${esc(String(c.message).slice(0, 120))}</div>`)}
    ${r.materials.length ? heading('מה צריך להוציא מהמלאי להזמנות הפתוחות') + listOf(r.materials.map(m => `<b>${m.quantity}</b> × ${esc(m.name)}${m.detail ? `<span style="color:${C.soft}">, ${esc(m.detail)}</span>` : ''}<span style="float:left;color:${C.soft};font-size:13px">${m.orders === 1 ? 'הזמנה אחת' : `${m.orders} הזמנות`}</span>`)) : ''}
    ${heading(sinceLabel)}${rowsTable([
      ['הזמנות', `${r.newOrders.length}${r.newOrders.length ? `, ${money(r.newOrders.reduce((s, o) => s + (o.total || 0), 0))}` : ''}`],
      ['הצעות מחיר', String(r.newQuotes.length)],
      ['נרשמו לניוזלטר', String(r.newSubscribers)],
      ['בעבודה עכשיו', `${r.inWork} הזמנות, ${money(r.openValue)} בהזמנות שלא נסגרו`],
    ])}`;
  const text = [`דוח בוקר, ${dayName}`, summary.join(', ') || 'אין משימות דחופות',
    ...[['באיחור', r.late], ['להיום', r.dueToday], ['למחר', r.dueTomorrow], ['ממתינות לטיפול', r.waiting], ['מוכנות ולא נאספו', r.notCollected]]
      .filter(([, list]) => list.length).map(([label, list]) => `\n${label}:\n` + list.map(o => `${o.id} ${o.customer.name}: ${itemsLine(o)}`).join('\n')),
    ...(r.materials.length ? ['\nמהמלאי:', ...r.materials.map(m => `${m.quantity} × ${m.name}${m.detail ? `, ${m.detail}` : ''}`)] : []),
    '', adminLink(publicUrl)].join('\n');
  return {kind: 'report', subject: `דוח בוקר ל${dayName}: ${summary.join(', ') || 'אין משימות דחופות'}`, text,
    html: frame({title: `דוח בוקר ל${dayName}`, intro: summary.length ? esc(summary.join(', ')) : 'סיכום קצר של מה שיש לעשות היום.', body, button: {label: 'לאזור הניהול', href: adminLink(publicUrl)}, publicUrl})};
}

/* ---------- the nightly backup ---------- */
// The order data and the shop's settings. Photos stay on the server (the print files already came with each order),
// and mail-settings.json is never included: it holds the Gmail app password.
export const BACKUP_FILES = ['store.json', 'prices.json', 'print-prices.json', 'price-history.jsonl', 'catalog-settings.json', 'catalog-history.jsonl', 'product-edits.json', 'coupons.json', 'site-content.json', 'customers.json', 'missing.json'];
// extra: more files as text, made by their owner (the supplier database exports itself as suppliers.json)
export function backupEmail(folder, {now = new Date(), state = {}, publicUrl, extra = {}}) {
  const files = {};
  for (const name of BACKUP_FILES) { const file = path.join(folder, name); if (fs.existsSync(file)) files[name] = fs.readFileSync(file, 'utf8'); }
  Object.assign(files, extra);
  const hash = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex');
  const gz = zlib.gzipSync(JSON.stringify({createdAt: new Date(now).toISOString(), files}));
  const day = dayIL(now);
  const counts = `${Object.keys(state.orders || {}).length} הזמנות, ${Object.keys(state.contacts || {}).length} בקשות הצעת מחיר, ${Object.keys(state.subscriptions || {}).length} נרשמים`;
  const tooBig = gz.length > 15 * 1024 * 1024;
  const body = `<p style="margin:0 0 10px">מצורף עותק של נתוני האתר: ${esc(counts)}, וגם המחירים, הגדרות המוצרים והספקים.</p>
    <p style="margin:0;color:${C.soft};font-size:13px">הקובץ נשלח רק בלילות שבהם משהו השתנה. אפשר ליצור ב-Gmail מסנן שמעביר את המיילים האלה לתווית "גיבוי". לשחזור, מעבירים את הקובץ למי שמתחזק את האתר.</p>
    ${tooBig ? box('<b>הגיבוי גדול מדי לצירוף למייל.</b> צריך לבדוק את הגיבוי בשרת.', C.pink, '#F5B8D8') : ''}`;
  return {hash, message: {kind: 'backup', subject: `גיבוי לילי של האתר, ${shortDay(day)}`, text: `גיבוי לילי ${day}: ${counts}`,
    html: frame({title: 'גיבוי לילי', intro: esc(longDay(day)), body, publicUrl}),
    attachments: tooBig ? [] : [{filename: `dfus-reuven-backup-${day}.json.gz`, contentType: 'application/gzip', content: gz.toString('base64')}]}};
}

/* ---------- the test email ---------- */
export function testEmail(flags, {publicUrl}) {
  const on = [['orders', 'מייל על כל הזמנה חדשה, עם קובצי ההדפסה'], ['quotes', 'מייל על כל בקשת הצעת מחיר'], ['jobs', 'מייל כשספק מאשר עבודה, דוחה אותה או מסמן שהיא מוכנה'], ['report', 'דוח בוקר בימים א׳ עד ו׳ ב-8:00'], ['backup', 'גיבוי של ההזמנות בכל לילה שבו משהו השתנה']];
  const list = on.map(([k, label]) => `<li style="margin:4px 0">${flags[k] ? '' : '<s>'}${label}${flags[k] ? '' : '</s> (כבוי)'}</li>`).join('');
  return {kind: 'test', subject: 'ההתראות במייל של האתר מחוברות', text: 'ההתראות במייל מחוברות.',
    html: frame({title: 'הכול מחובר', intro: 'זה מייל בדיקה מהאתר. מעכשיו יגיעו לכתובת הזאת:', body: `<ul style="margin:0;padding-inline-start:20px">${list}</ul>`, button: {label: 'לאזור הניהול', href: adminLink(publicUrl)}, publicUrl})};
}

/* ---------- the clock ---------- */
export function automationState(mailer) { try { return JSON.parse(fs.readFileSync(path.join(mailer.folder, 'automations.json'), 'utf8')); } catch { return {}; } }

// jobsTick: the suppliers' clock (reminders, answers that ran out), every minute; jobsReport: the jobs part of the morning report
export function startAutomations({storage, mailer, publicUrl, business = {}, backupExtra = () => ({}), jobsTick = async () => {}, jobsReport = () => null, morningPush = null, weeklyPush = null, intervalMs = 60000, now = () => new Date()}) {
  const stateFile = path.join(mailer.folder, 'automations.json');
  const write = value => fs.writeFileSync(stateFile, JSON.stringify(value), {mode: 0o600});
  async function tick() {
    try {
      const t = now(), day = dayIL(t), hour = hourIL(t);
      // the morning report: Sunday to Friday from 08:00 (later the same day if the site was down at 8)
      if (mailer.wants('report') && hour >= 8 && hour < 20 && weekdayIL(t) !== 6 && mailer.claimDaily(`report-${day}`)) {
        const s = automationState(mailer);
        mailer.enqueue(morningReport(storage.state, {now: t, since: s.lastReportAt, publicUrl, jobs: jobsReport(t)}));
        write({...automationState(mailer), lastReportAt: t.toISOString()});
      }
      // the same morning summary on the shop's phones (Web Push), whether or not the email is on
      if (morningPush && hour >= 8 && hour < 20 && weekdayIL(t) !== 6 && mailer.claimDaily(`push-report-${day}`)) {
        const s = automationState(mailer), m = morningReport(storage.state, {now: t, since: s.lastPushAt || s.lastReportAt, publicUrl, jobs: jobsReport(t)});
        write({...automationState(mailer), lastPushAt: t.toISOString()});
        try { await morningPush(m); } catch (error) { console.error('push:', error); }
      }
      // the week's summary on the phones, Saturday night after Shabbat
      if (weeklyPush && weekdayIL(t) === 6 && hour >= 21 && mailer.claimDaily(`push-week-${day}`)) { try { await weeklyPush(t); } catch (error) { console.error('push:', error); } }
      // a pickup reminder to the customer, once, when a ready order has waited three days (only to a given email,
      // Sunday to Friday 09:00–19:00)
      if (mailer.wants('customers') && weekdayIL(t) !== 6 && hour >= 9 && hour < 19) {
        let changed = false;
        for (const o of Object.values(storage.state.orders || {})) {
          if (o.test || o.status !== 'ready' || o.delivery !== 'pickup' || !o.customer?.email || o.pickupReminderAt) continue;
          const readyAt = [...(o.history || [])].reverse().find(h => h.to === 'ready')?.at || o.updatedAt || o.createdAt;
          if (t - Date.parse(readyAt) < 3 * 864e5) continue;
          if (mailer.enqueue(customerPickupReminderEmail(o, {publicUrl, business}))) { o.pickupReminderAt = t.toISOString(); changed = true; }
        }
        if (changed) storage.save?.();
      }
      // the backup: once a night from 02:00, and only when the data changed since the last one
      if (mailer.wants('backup') && hour >= 2 && mailer.claimDaily(`backup-${day}`)) {
        const backup = backupEmail(storage.folder, {now: t, state: storage.state, publicUrl, extra: backupExtra()});
        if (backup.hash !== automationState(mailer).lastBackupHash && mailer.enqueue(backup.message)) write({...automationState(mailer), lastBackupHash: backup.hash, lastBackupAt: t.toISOString()});
      }
      try { await jobsTick(t); } catch (error) { console.error('jobs:', error); }
      await mailer.flush();
      // daily locks older than 40 days are no longer needed
      const locks = path.join(mailer.folder, 'locks');
      for (const name of fs.readdirSync(locks)) if (Date.now() - fs.statSync(path.join(locks, name)).mtimeMs > 40 * 864e5) fs.unlinkSync(path.join(locks, name));
    } catch (error) { console.error('automations:', error); }
  }
  const first = setTimeout(tick, 15000);
  const timer = setInterval(tick, intervalMs);
  return {tick, stop: () => { clearTimeout(first); clearInterval(timer); }};
}
