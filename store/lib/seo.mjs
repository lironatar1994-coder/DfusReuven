import fs from 'node:fs';
import vm from 'node:vm';
import {SHIPPING} from './store.mjs';

/* What a shared link shows (WhatsApp, Facebook, Google): a real title, description, product photo, price
   and schema.org data, written into the HTML by the server because link previews do not run JavaScript. */

// categories.js is a browser script; run it in a sandbox to read the same list the menus use.
export function loadBrowserList(file, key) {
  const sandbox = {window: {}};
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, {timeout: 1000});
  return sandbox.window[key] || [];
}
const attr = value => String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const DAYS = {'ראשון': 'Sunday', 'שני': 'Monday', 'שלישי': 'Tuesday', 'רביעי': 'Wednesday', 'חמישי': 'Thursday', 'שישי': 'Friday', 'שבת': 'Saturday'};
const WEEK = Object.keys(DAYS);

// "ראשון–חמישי 09:30–18:30 · שישי–שבת סגור" → opening hours for the business listing
function openingHours(hours = '') {
  const m = /([א-ת]+)[–-]([א-ת]+)\s+(\d\d:\d\d)[–-](\d\d:\d\d)/.exec(hours);
  if (!m || !(m[1] in DAYS) || !(m[2] in DAYS)) return undefined;
  const days = WEEK.slice(WEEK.indexOf(m[1]), WEEK.indexOf(m[2]) + 1).map(d => DAYS[d]);
  return [{'@type': 'OpeningHoursSpecification', dayOfWeek: days, opens: m[3], closes: m[4]}];
}

export function headFor({pathname, params, catalog, categories, business, publicUrl, occasions = null}) {
  const site = business.name;
  const crumbs = items => jsonLd({'@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, href], i) => ({'@type': 'ListItem', position: i + 1, name, item: `${publicUrl}${href}`}))});
  let title = null, description = null, image = `${publicUrl}/assets/brand/logo-on-paper.png`, imageMeta = null, type = 'website', extra = [], photo = null, trail = null, h1 = null;
  const store = () => { const [street, city] = String(business.address || '').split(',').map(s => s.trim());
    return jsonLd({'@context': 'https://schema.org', '@type': 'Store', '@id': `${publicUrl}/#business`, name: site, alternateName: business.alternateName, url: `${publicUrl}/`, image, logo: `${publicUrl}/assets/brand/logo.png`,
      hasMap: business.mapsUrl, sameAs: [business.mapsUrl, ...(business.sameAs || [])].filter(Boolean),
      description: '30 שנה של עיצוב ודפוס בבני ברק: הזמנות לשמחות, ברכונים, כרטיסי ביקור ומתנות בעיצוב אישי. איסוף מהמשרד או משלוח.',
      telephone: business.phone, email: business.email, priceRange: '₪₪',
      address: {'@type': 'PostalAddress', streetAddress: street, addressLocality: city, addressCountry: 'IL'},
      openingHoursSpecification: openingHours(business.hours)}); };
  if (pathname === '/product.html' && params.has('id')) {
    // an unknown product id is a real 404; product.html without an id shows the default product
    const p = catalog.find(x => x.id === params.get('id'));
    if (!p) return {notFound: true};
    const prices = p.sizes?.length ? p.sizes.map(s => s.price) : [p.price];
    const low = Math.min(...prices), high = Math.max(...prices), url = `${publicUrl}/product.html?id=${encodeURIComponent(p.id)}`;
    const category = categories.find(c => c.id === p.category);
    // a notice (a death notice above all) is not "בעיצוב אישי": it is named with the town
    title = `${p.name} ${(p.audience || []).includes('לקהילה') ? 'בבני ברק' : 'בעיצוב אישי'} | ${site}`; h1 = p.name;
    description = `${p.description} ${prices.length > 1 ? `החל מ־${low} ₪` : `${low} ₪`} כולל מע״מ. מעצבים באתר, ואוספים מבני ברק או מקבלים במשלוח.`;
    image = `${publicUrl}/${p.image}`; type = 'product'; photo = {src: p.image, alt: p.name};
    extra.push(`<meta property="product:price:amount" content="${low}"><meta property="product:price:currency" content="ILS">`);
    // Google's merchant listings: delivery in Israel at the site's shipping price (free from the free-shipping sum), and
    // the return terms of the site's terms of use: an item made for the customer is not returned; the few items that are
    // not personalised (a gift box, a pillow insert) within 14 days at the shop. No category: Google reads it as its own
    // product taxonomy, which ours is not.
    const shippingDetails = {'@type': 'OfferShippingDetails', shippingRate: {'@type': 'MonetaryAmount', value: low >= SHIPPING.freeFrom ? 0 : SHIPPING.standard, currency: 'ILS'},
      shippingDestination: {'@type': 'DefinedRegion', addressCountry: 'IL'}};
    const hasMerchantReturnPolicy = p.kind === 'print' || p.design !== false
      ? {'@type': 'MerchantReturnPolicy', applicableCountry: 'IL', returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted', merchantReturnLink: `${publicUrl}/terms.html`}
      : {'@type': 'MerchantReturnPolicy', applicableCountry: 'IL', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 14, returnMethod: 'https://schema.org/ReturnInStore', merchantReturnLink: `${publicUrl}/terms.html`};
    extra.push(jsonLd({'@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description, sku: p.sku || p.id, image: [image], brand: {'@type': 'Brand', name: site},
      offers: prices.length > 1 || p.kind === 'print'
        ? {'@type': 'AggregateOffer', priceCurrency: 'ILS', lowPrice: low, highPrice: high, offerCount: prices.length, availability: 'https://schema.org/InStock', url, shippingDetails, hasMerchantReturnPolicy}
        : {'@type': 'Offer', priceCurrency: 'ILS', price: low, availability: 'https://schema.org/InStock', url, seller: {'@type': 'Organization', name: site}, shippingDetails, hasMerchantReturnPolicy}}));
    // a design-and-print product sits under "עיצוב ודפוס", like its page shows
    const parent = category ? [category.name, `/category.html?category=${category.id}`] : p.kind === 'print' ? ['עיצוב ודפוס', '/category.html?category=print'] : null;
    trail = [['דף הבית', '/'], ...(parent ? [parent] : []), [p.name, `/product.html?id=${encodeURIComponent(p.id)}`]];
    extra.push(crumbs(trail));
  } else if (pathname === '/category.html') {
    title = `קטלוג מוצרי דפוס ומתנות בעיצוב אישי | ${site}`;
    description = 'הקטלוג של דפוס ראובן בבני ברק: הזמנות, ברכונים, כרטיסי ביקור, ספלים ומתנות עם תמונה או הקדשה. בוחרים מוצר, מעצבים ושולחים בקשה להזמנה.';
    const c = categories.find(x => x.id === params.get('category'));
    const occ = !c && params.has('occasion') ? (occasions?.list || []).find(o => o.id === params.get('occasion')) : null;
    // a search is not a page of its own
    if (params.has('q')) extra.push('<meta name="robots" content="noindex, follow">');
    if (occ) {
      const n = occ.ids.filter(id => catalog.some(p => p.id === id)).length;
      title = `מתנות ל${occ.name} בעיצוב אישי | ${site}`; h1 = `מתנות ל${occ.name}`;
      description = `${occ.lead}. ${n} מתנות ומוצרים ל${occ.name}, בעיצוב אישי עם תמונה, שם או ברכה. המחירים כוללים מע״מ, איסוף מבני ברק או משלוח.`;
      trail = [['דף הבית', '/'], [h1, `/category.html?occasion=${occ.id}`]];
      extra.push(crumbs(trail));
    }
    if (c) {
      title = c.id === 'print' ? `עיצוב ודפוס: הזמנות לשמחות, ברכונים וכרטיסי ביקור | ${site}` : `${c.name} בעיצוב אישי | ${site}`; h1 = c.name;
      description = `${c.description}. ${catalog.filter(p => p.category === c.id).length} מוצרים בעיצוב אישי, המחירים כוללים מע״מ.`;
      image = `${publicUrl}/${c.image}`;
      extra.push(crumbs([['דף הבית', '/'], [c.name, `/category.html?category=${c.id}`]]));
    }
  } else if (pathname === '/' || pathname === '/contact.html') {
    if (pathname === '/') {
      extra.push(jsonLd({'@context': 'https://schema.org', '@type': 'WebSite', '@id': `${publicUrl}/#website`, name: site,
        alternateName: [business.alternateName, new URL(publicUrl).hostname.replace(/^www\./, '')].filter(Boolean),
        url: `${publicUrl}/`, inLanguage: 'he-IL', publisher: {'@id': `${publicUrl}/#business`}}));
      image = `${publicUrl}/assets/brand/share-home-20261027.jpg`;
      imageMeta = {width: 1200, height: 630, type: 'image/jpeg', alt: 'דפוס ראובן — מוצרי דפוס ומתנות בעיצוב אישי: ספל, זכוכית עם תמונה, כרטיסי ביקור והזמנה. הדמיה להמחשה.'};
    }
    extra.push(store());
  }
  return {title, description, photo, trail, h1, tags: [
    `<meta property="og:site_name" content="${attr(site)}"><meta property="og:locale" content="he_IL"><meta property="og:type" content="${type}">`,
    `<meta property="og:image" content="${attr(image)}">${imageMeta ? `<meta property="og:image:secure_url" content="${attr(image)}"><meta property="og:image:type" content="${imageMeta.type}"><meta property="og:image:width" content="${imageMeta.width}"><meta property="og:image:height" content="${imageMeta.height}"><meta property="og:image:alt" content="${attr(imageMeta.alt)}"><meta name="twitter:image" content="${attr(image)}"><meta name="twitter:image:alt" content="${attr(imageMeta.alt)}">` : ''}<meta name="twitter:card" content="summary_large_image">`,
    ...extra,
  ].join('')};
}

// Fill the page head: title, description, Open Graph tags and the canonical address.
export function applyHead(html, head, canonical) {
  if (head.title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${attr(head.title)}</title>`);
  if (head.description) html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attr(head.description)}">`);
  // the page's own heading from the first frame (the shells carry a sample one)
  if (head.h1) html = html.replace(/(<h1\b[^>]*>)[^<]*(<\/h1>)/, (m, open, close) => `${open}${attr(head.h1)}${close}`);
  // the product's own photo from the first frame, so the photo flying in from its card lands on the right picture
  // the visible breadcrumb, from the first frame (the page's own default is the mug's)
  if (head.trail) html = html.replace(/(<nav class="crumbs"[^>]*>)[\s\S]*?(<\/nav>)/, (m, open, close) => `${open}
      ${head.trail.map(([name, href], i) => i === head.trail.length - 1 ? `<span aria-current="page">${attr(name)}</span>` : `<a href="${attr(href === '/' ? 'index.html' : href.slice(1))}">${attr(name)}</a><svg class="i"><use href="#i-chev-left"/></svg>`).join('')}
    ${close}`);
  if (head.photo) html = html.replace(/(<img id="product-photo" data-gallery-main) src="[^"]*" alt="[^"]*"/, (m, start) => `${start} src="${attr(head.photo.src)}" alt="${attr(head.photo.alt)}"`);
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] || '';
  const description = /<meta name="description" content="([^"]*)">/.exec(html)?.[1] || '';
  return html.replace('</head>', `<link rel="canonical" href="${attr(canonical)}"><meta property="og:url" content="${attr(canonical)}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">${head.tags}</head>`);
}
