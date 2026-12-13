import {SHIPPING} from './store.mjs';

/* Pages for searches like "דפוס בבני ברק" or "הזמנות לחתונה בבני ברק": written on the server from what the site already
   knows (the address and hours, the products and their catalog prices, the set discount, pickup and shipping) and
   nothing it does not (no preparation times, no promises). */

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// "09:30–18:30" would show reversed inside Hebrew text; keep each time range left to right
const hours = value => esc(value).replace(/\d\d:\d\d[–-]\d\d:\d\d/g, m => `<bdi dir="ltr">${m}</bdi>`);
const money = n => `${Number.isInteger(n) ? n : Number(n).toFixed(2)} ₪`;
const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const icon = (name, cls = 'i i--sm') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const PRINT_ORDER = ['wedding-invitations', 'simcha-invitations', 'cream-invitations', 'bentchers', 'souvenir-prayers', 'thank-you-cards', 'event-menus', 'seating-cards', 'table-numbers', 'welcome-sign', 'event-signs', 'greeting-cards', 'stickers', 'mazal-tov-notice', 'death-notice', 'business-cards', 'magnets', 'letterhead', 'business-envelopes', 'flyers', 'invoice-pads', 'logo-design'];
const printed = catalog => catalog.filter(p => p.kind === 'print').sort((a, b) => PRINT_ORDER.indexOf(a.id) - PRINT_ORDER.indexOf(b.id));
const forEvents = catalog => printed(catalog).filter(p => (p.audience || []).includes('לשמחות'));
const forBusiness = catalog => printed(catalog).filter(p => (p.audience || []).includes('לעסק'));
const forHolidays = catalog => printed(catalog).filter(p => (p.audience || []).includes('לחגים'));
const notices = catalog => printed(catalog).filter(p => (p.audience || []).includes('לקהילה'));
// each product in the group of its first audience
const firstIn = (catalog, audience) => printed(catalog).filter(p => (p.audience || [])[0] === audience);
const gifts = catalog => { const list = catalog.filter(p => p.kind !== 'print' && p.design !== false); return [...list.filter(p => p.featured), ...list.filter(p => !p.featured && p.badge === 'best'), ...list.filter(p => !p.featured && p.badge !== 'best')].slice(0, 12); };

// one product first, then the rest of its group
const lead = (id, list) => [...list.filter(p => p.id === id), ...list.filter(p => p.id !== id)];
const SIGNS = ['door-sign', 'car-sign', 'welcome-key', 'whiteboard', 'love-sign', 'plaque-shield', 'plaque-certificate', 'plaque-quality', 'plaque-desk', 'plaque-triple', 'basalt-plaque'];
const signs = catalog => SIGNS.map(id => catalog.find(p => p.id === id)).filter(Boolean);
// souvenirs for the guests, by simcha: the prayer card (with that simcha's picture) and the bentcher opened on that simcha,
// then what suits it: [id, link query, picture]
const SOUVENIRS = [
  ['brit', 'ברית וזבד הבת', 'לברית ולזבד הבת', [['souvenir-prayers', 'event=brit', 'assets/print/souvenir-prayers-2.webp'], ['bentchers', 'event=brit'], ['stickers', 'use=simcha'], 'kippah', 'keychain-wood', 'chaser', 'coaster-cork', 'bookmark']],
  ['chalaka', 'חלאקה', 'לחלאקה', [['souvenir-prayers', 'event=chalaka', 'assets/print/souvenir-prayers-chalaka.webp'], ['bentchers', 'event=chalaka'], ['stickers', 'use=simcha'], 'kippah', 'button-pin', 'kids-cup', 'keychain-wood', 'bookmark']],
  ['bar', 'בר מצווה', 'לבר מצווה', [['souvenir-prayers', 'event=bar'], ['bentchers', 'event=bar'], 'kippah', 'keychain-wood', 'bottle-opener', 'chaser', 'bookmark', ['stickers', 'use=simcha']]],
  ['bat', 'בת מצווה', 'לבת מצווה', [['souvenir-prayers', 'event=bat', 'assets/print/souvenir-prayers-bat.webp'], ['bentchers', 'event=bat'], 'compact-mirror', 'pendant-shapes', 'tin-heart', 'notebook', 'bookmark', ['stickers', 'use=simcha']]],
  ['wedding', 'חתונה', 'לחתונה ולשבע ברכות', [['souvenir-prayers', 'event=wedding', 'assets/print/souvenir-prayers-wedding.webp'], ['bentchers', 'event=wedding'], 'kippah', 'coaster-cork', 'bottle-opener', 'chaser', 'bookmark', ['stickers', 'use=thanks']]],
];
const souvenirs = catalog => SOUVENIRS.map(([id, pill, title, list]) => [title, list.map(x => { const [pid, q, image] = [].concat(x), p = catalog.find(c => c.id === pid); return p && (q ? {...p, link: `product.html?id=${encodeURIComponent(pid)}&${q}`, ...(image ? {image} : {})} : p); }).filter(Boolean), id, pill]);

export const LANDINGS = {
  'dfus-bnei-brak': {
    name: 'דפוס בבני ברק', title: 'דפוס בבני ברק: הזמנות, ברכונים וכרטיסי ביקור',
    lead: b => `30 שנה של עיצוב גרפי ודפוס ב${b.address}: הזמנות לשמחות, ברכונים, כרטיסי ביקור, פליירים ופנקסים. מעצבים או מעלים קובץ באתר, ואוספים מהדפוס או מקבלים במשלוח.`,
    groups: c => [['לשמחות', firstIn(c, 'לשמחות')], ['לחגים', firstIn(c, 'לחגים')], ['מודעות', firstIn(c, 'לקהילה')], ['לעסק', firstIn(c, 'לעסק')]],
    cta: ['לכל מוצרי העיצוב והדפוס', 'category.html?category=print'], set: true,
  },
  'wedding-invitations-bnei-brak': {
    name: 'הזמנות לחתונה בבני ברק', title: 'הזמנות לחתונה בבני ברק, וכל הסט באותו עיצוב',
    lead: b => `הזמנות לחתונה, ברכונים, תפריטים, כרטיסי ישיבה וכרטיסי תודה באותו עיצוב, מ${b.address}. ממלאים את השמות והתאריך ורואים את ההזמנה משתנה, או מעלים עיצוב משלכם.`,
    groups: c => [['', forEvents(c)]],
    cta: ['להזמנות לחתונה', 'product.html?id=wedding-invitations'], set: true, addressing: true,
  },
  'business-cards-bnei-brak': {
    name: 'כרטיסי ביקור בבני ברק', title: 'כרטיסי ביקור ודפוס לעסקים בבני ברק',
    lead: b => `כרטיסי ביקור, מגנטים, נייר מכתבים ומעטפות עם לוגו, פליירים, פנקסי חשבוניות ועיצוב לוגו, מ${b.address}. בוחרים עיצוב מוכן, מעלים קובץ משלכם, או מזמינים עיצוב אישי.`,
    groups: c => [['', forBusiness(c)]],
    cta: ['לכרטיסי ביקור', 'product.html?id=business-cards'], set: 'biz',
  },
  'notices-bnei-brak': {
    name: 'מודעות אבל ומזל טוב בבני ברק', title: 'מודעות אבל ומודעות מזל טוב בבני ברק',
    lead: b => `מודעת אבל בנוסח המקובל ומודעת מזל טוב לבית הכנסת, מ${b.address}. ממלאים את הפרטים ורואים את המודעה לפני ההדפסה, ואוספים מהדפוס או מקבלים במשלוח.`,
    groups: c => [['', notices(c)]],
    cta: ['למודעת אבל', 'product.html?id=death-notice'],
  },
  'stickers-bnei-brak': {
    name: 'מדבקות אישיות בבני ברק', title: 'מדבקות אישיות בבני ברק: למשלוח מנות, לשמחות ולעסק',
    lead: b => `מדבקות עגולות ומלבניות עם שם, ברכה ולוגו, מ${b.address}. למשלוחי מנות, לשקיות של השמחה, למתנות לחג ולאריזות של העסק. רואים את המדבקה לפני ההזמנה.`,
    groups: c => [['', lead('stickers', [...forHolidays(c), ...forEvents(c).filter(p => !(p.audience || []).includes('לחגים'))])]],
    cta: ['למדבקות', 'product.html?id=stickers'],
  },
  'greeting-cards-bnei-brak': {
    name: 'כרטיסי ברכה לחג בבני ברק', title: 'כרטיסי ברכה לראש השנה, לחנוכה ולפסח בבני ברק',
    lead: b => `כרטיסי ברכה לחג עם תמונה של המשפחה או הלוגו של העסק, מ${b.address}. ללקוחות, לעובדים ולמשפחה, עם מעטפה ואפשר עם הדפסת הכתובות.`,
    groups: c => [['', lead('greeting-cards', forHolidays(c))], ['גם לעסק', forBusiness(c).filter(p => !(p.audience || []).includes('לחגים'))]],
    cta: ['לכרטיסי הברכה', 'product.html?id=greeting-cards'], addressing: true,
  },
  'personalized-gifts-bnei-brak': {
    name: 'מתנות בעיצוב אישי בבני ברק', title: 'מתנות בעיצוב אישי בבני ברק: ספלים, כריות, שעונים ועוד',
    lead: (b, c) => `${c.filter(p => p.kind !== 'print').length} מתנות בעיצוב אישי, מ${b.address}. מעלים תמונה, מוסיפים טקסט ורואים את המוצר לפני ההזמנה.`,
    groups: c => [['', gifts(c)]],
    cta: ['לכל המתנות', 'category.html'], categories: true,
  },
  'bar-mitzvah-invitations-bnei-brak': {
    name: 'הזמנות לבר מצווה ובריתות בבני ברק', title: 'הזמנות לבר מצווה, בת מצווה וברית בבני ברק',
    lead: b => `הזמנות לבר מצווה, לבת מצווה ולברית, וברכונים, תפריטים וכרטיסי תודה באותו עיצוב, מ${b.address}. ממלאים את השמות והתאריך ורואים את ההזמנה משתנה, או מעלים עיצוב משלכם.`,
    groups: c => [['', lead('simcha-invitations', forEvents(c))]],
    cta: ['להזמנות לבר מצווה ולברית', 'product.html?id=simcha-invitations'], set: true, addressing: true,
  },
  'bentchers-bnei-brak': {
    name: 'ברכונים לשמחות בבני ברק', title: 'ברכונים לשמחות בבני ברק, בעיצוב של ההזמנה',
    lead: b => `ברכונים לחתונה, לבר מצווה ולברית, באותו עיצוב כמו ההזמנות והתפריטים, מ${b.address}. בוחרים עיצוב, ממלאים את השמות ורואים את הברכון לפני ההזמנה.`,
    groups: c => [['', lead('bentchers', forEvents(c))]],
    cta: ['לברכונים', 'product.html?id=bentchers'], set: true,
  },
  'flyers-bnei-brak': {
    name: 'פליירים בבני ברק', title: 'פליירים ועלונים בבני ברק: עיצוב והדפסה',
    lead: b => `פליירים ועלונים לעסק, לאירוע או לפתיחה, מ${b.address}. בוחרים עיצוב מוכן, מעלים קובץ משלכם, או מזמינים עיצוב אישי. המחיר יורד לפי הכמות.`,
    groups: c => [['', lead('flyers', forBusiness(c))]],
    cta: ['לפליירים', 'product.html?id=flyers'],
  },
  'signs-bnei-brak': {
    name: 'שלטים בעיצוב אישי בבני ברק', title: 'שלטים בעיצוב אישי בבני ברק: לדלת, לרכב ולהוקרה',
    lead: b => `שלט עץ לדלת, שלט לרכב, מפתח ברכה, לוח מחיק עם תמונה ומגני הוקרה, מ${b.address}. מוסיפים שם, לוגו או תמונה ורואים את השלט לפני ההזמנה.`,
    groups: c => [['', signs(c)]],
    cta: ['לשלט לדלת', 'product.html?id=door-sign'],
  },
  'souvenirs-bnei-brak': {
    name: 'מזכרות לאירועים בבני ברק', title: 'מזכרות לאורחים בבני ברק: לברית, לבר מצווה ולחתונה',
    lead: b => `מזכרת לכל אורח עם השם והתאריך העברי: מגנטים וכרטיסים עם תפילה, ברכונים, כיפות, מחזיקי מפתחות ומדבקות לשקיות הממתקים, מ${b.address}. בוחרים את השמחה, ממלאים את השם ורואים את המזכרת לפני ההזמנה.`,
    groups: souvenirs, jump: true,
    cta: ['למגנטים ולכרטיסי התפילה', 'product.html?id=souvenir-prayers'], set: true,
    faq: c => {
      const from = id => c.find(p => p.id === id)?.minQty;
      return [
        ['מה כותבים על המזכרת?', 'את השמחה, השם והתאריך העברי, למשל ״מזכרת משמחת בר המצווה של משה״. אפשר להוסיף תפילה: מזמור לתודה לברית, שיר המעלות לזבד הבת, ברכת כהנים לחלאקה, תפילת הדרך לבר מצווה, ברכת הבית לחתונה, ועץ חיים היא להכנסת ספר תורה.'],
        ['ברית, ועוד לא יודעים את השם?', 'כותבים ״מזכרת משמחת ברית המילה״ עם שם המשפחה והתאריך, בלי שם התינוק.'],
        ...(from('souvenir-prayers') && from('bentchers') ? [['מאיזו כמות?', `מגנטים וכרטיסי תפילה מ־${from('souvenir-prayers')} יחידות, ברכונים מ־${from('bentchers')}, ומזכרות כמו כיפות, מחזיקי מפתחות ופותחנים מיחידה אחת. המחיר ליחידה יורד ככל שהכמות גדלה.`]] : []),
      ];
    },
  },
};

const picture = p => /^assets\/print\/[\w-]+\.webp$/.test(p.image || '') ? p.image.replace(/\.webp$/, '-480.webp') : /^assets\/products\/[\w.-]+\.jpg$/.test(p.image || '') ? p.image.replace(/^assets\/products\/([\w.-]+)\.jpg$/, 'assets/products/card/$1-360.webp') : p.image;
const card = p => `<a class="lp-card" href="${esc(p.link || `product.html?id=${encodeURIComponent(p.id)}`)}"><span class="lp-card__media"><img src="${esc(picture(p))}" alt="" loading="lazy" width="360" height="360"></span><span class="lp-card__body"><b>${esc(p.name)}</b></span></a>`;

export function landingPage(slug, {catalog, categories, business, publicUrl, suite = null, suites = null, addressing = null}) {
  const page = Object.hasOwn(LANDINGS, slug) ? LANDINGS[slug] : null;
  if (!page) return null;
  const groups = page.groups(catalog).filter(([, list]) => list.length);
  const products = groups.flatMap(([, list]) => list).filter((p, i, all) => all.findIndex(q => q.id === p.id) === i);
  // the page's set (the simcha set, or the business set: set: 'biz'), when it has a discount and products on the page
  const pick = (suites || [suite].filter(Boolean)).find(s => (s.id || 'simcha') === (page.set === true ? 'simcha' : page.set));
  const set = page.set && pick?.pct && pick.ids?.some(id => products.some(p => p.id === id)) ? pick : null;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}`;
  const facts = [
    ['pin', `איסוף מהדפוס בלי עלות`, esc(business.address)],
    ['truck', `משלוח ${money(SHIPPING.standard)}`, `חינם בהזמנה מעל ${money(SHIPPING.freeFrom)}`],
    ['tag', 'המחירים כוללים מע״מ', 'בהרבה מוצרים המחיר יורד לפי הכמות'],
    ['clock', 'שעות פעילות', hours(business.hours)],
  ];
  const faq = [
    ...(page.faq ? page.faq(catalog).map(([q, a]) => [esc(q), esc(a)]) : []),
    ['איפה אוספים?', `ב${esc(business.address)}, ${hours(business.hours)}. האיסוף בלי עלות.`],
    ['כמה עולה משלוח?', `${money(SHIPPING.standard)}, וחינם בהזמנה מעל ${money(SHIPPING.freeFrom)}. שליח אקספרס: ${money(SHIPPING.express)}.`],
    ['כמה זמן זה לוקח?', 'זמן ההכנה תלוי במוצר ובכמות, ונאשר אותו איתכם לפני ההדפסה. צריכים את ההזמנה עד תאריך מסוים? מציינים אותו בהזמנה ונגיד לכם אם אפשר להספיק.'],
    ...(business.paymentConfigured ? [] : [['איך משלמים?', 'אין תשלום באתר. אחרי שליחת ההזמנה נאשר איתכם את הפרטים בוואטסאפ או בטלפון, ותשלמו באיסוף או לפני המשלוח.']]),
  ];
  const kinds = page.categories ? categories.filter(c => c.id !== 'print' && catalog.some(p => p.category === c.id)) : [];
  const body = `<header class="lp-head"><h1 class="h1">${esc(page.name)}</h1><p class="lead">${esc(page.lead(business, catalog))}</p>
      <div class="lp-head__actions"><a class="btn btn--primary btn--lg" href="${esc(page.cta[1])}">${esc(page.cta[0])}</a><a class="btn btn--ghost btn--lg" href="https://wa.me/${esc(business.whatsapp)}" target="_blank" rel="noopener">${icon('whatsapp')}וואטסאפ</a></div></header>
    <ul class="lp-facts">${facts.map(([ic, title, text]) => `<li>${icon(ic, 'i')}<span><b>${title}</b>${text}</span></li>`).join('')}</ul>
    ${set ? `<a class="lp-set" href="product.html?id=${set.id === 'biz' ? 'business-cards' : 'wedding-invitations'}"><b>${esc(set.label || 'סט לשמחה')}: ${set.pct}% הנחה</b><span>כשבהזמנה ${set.min} מוצרים שונים מהסט או יותר, כל אחד מהם בהנחה</span>${icon('chev-left')}</a>` : ''}
    ${page.jump ? `<nav class="plp-jump lp-jump" aria-label="לפי השמחה">${groups.map(([title, , id, pill]) => `<a class="pill" href="#s-${esc(id)}">${esc(pill || title)}</a>`).join('')}</nav>` : ''}
    ${groups.map(([title, list, id]) => `<section class="lp-group"${id ? ` id="s-${esc(id)}"` : ''}>${title ? `<h2>${esc(title)}</h2>` : ''}<div class="lp-grid">${list.map(card).join('')}</div></section>`).join('')}
    ${kinds.length ? `<nav class="lp-kinds" aria-label="קטגוריות">${kinds.map(c => `<a class="pill" href="category.html?category=${encodeURIComponent(c.id)}">${esc(c.name)}</a>`).join('')}</nav>` : ''}
    ${page.addressing && addressing?.price ? `<p class="lp-note">${icon('mail')}הדפסת כתובות על המעטפות: ${money(addressing.price)} למעטפה.</p>` : ''}
    <section class="lp-faq"><h2>שאלות</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}${icon('chev-down')}</summary><p>${a}</p></details>`).join('')}</section>
    <section class="lp-visit"><div><h2>${esc(business.name)}</h2><p>${icon('pin')}${esc(business.address)}</p><p>${icon('clock')}${hours(business.hours)}</p><p>${icon('phone')}<a href="tel:${esc(business.phone)}"><bdi dir="ltr">${esc(business.phoneDisplay)}</bdi></a></p></div>
      <div class="lp-visit__actions"><a class="btn btn--ghost" href="https://waze.com/ul?q=${encodeURIComponent(business.address)}&navigate=yes" target="_blank" rel="noopener">ניווט ב־Waze</a><a class="btn btn--ghost" href="${esc(maps)}" target="_blank" rel="noopener">Google Maps</a></div></section>
    <nav class="lp-more" aria-label="עוד">${Object.entries(LANDINGS).filter(([s]) => s !== slug).map(([s, p]) => `<a href="/${s}">${esc(p.name)}</a>`).join('')}</nav>`;
  const url = `${publicUrl}/${slug}`, [street, city] = String(business.address || '').split(',').map(s => s.trim());
  const tags = [
    jsonLd({'@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['דף הבית', `${publicUrl}/`], [page.name, url]].map(([name, item], i) => ({'@type': 'ListItem', position: i + 1, name, item}))}),
    jsonLd({'@context': 'https://schema.org', '@type': 'ItemList', name: page.name, itemListElement: products.map((p, i) => ({'@type': 'ListItem', position: i + 1, url: `${publicUrl}/product.html?id=${encodeURIComponent(p.id)}`, name: p.name}))}),
    jsonLd({'@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a.replace(/<[^>]+>/g, '')}}))}),
    jsonLd({'@context': 'https://schema.org', '@type': 'Store', name: business.name, url: `${publicUrl}/`, telephone: business.phone, address: {'@type': 'PostalAddress', streetAddress: street, addressLocality: city, addressCountry: 'IL'}}),
  ].join('');
  const description = `${page.lead(business, catalog)} איסוף בלי עלות, משלוח ${money(SHIPPING.standard)} וחינם מעל ${money(SHIPPING.freeFrom)}.`;
  return {title: `${page.title} | ${business.name}`, description, body, tags, trail: [['דף הבית', '/'], [page.name, `/${slug}`]], image: products[0] ? `${publicUrl}/${products[0].image}` : null};
}
