/* Catalog, personalization and locally persisted order requests. No payment is taken. */
(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // "20×30" or "09:30–18:30" would show reversed inside Hebrew text; keep each number group left to right.
  const bidi = value => escape(value).replace(/\d+(?:[.:]\d+)?(?:\s*[×–]\s*\d+(?:[.:]\d+)?)+/g, m => `<bdi dir="ltr">${m}</bdi>`);
  // the price with a smaller shekel sign, for the large prices (product page, cards)
  const priceHtml = value => escape(currency(value)).replace('₪', '<span class="cur">₪</span>');
  const currency = value => new Intl.NumberFormat('he-IL', {style:'currency',currency:'ILS',minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2}).format(value);
  const read = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(`dr-${key}`)); return value ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { localStorage.setItem(`dr-${key}`, JSON.stringify(value)); };
  let cart = read('cart', []); if (!Array.isArray(cart)) cart = [];
  let favorites = read('favorites', []); if (!Array.isArray(favorites)) favorites = [];
  let catalog = [], business;
  let siteFlags = {}, together = {};
  let delivery = read('delivery','pickup'), coupon = read('coupon','');
  // what the coupon takes off ({kind: 'pct'|'fixed', value}), as the server confirmed it
  let couponOff = read('coupon-off', coupon==='WELCOME10' ? {kind:'pct',value:10} : null);
  const params = new URLSearchParams(location.search);
  // index-v2.html is a local preview of the home page (never deployed)
  const page = (location.pathname.split('/').pop() || 'index.html').replace(/^(?:index-v2|v[123])\.html$/, 'index.html');
  // script errors reach the shop (lib/errors.mjs): the message, file, line and page path; nothing about the visitor
  (() => {
    let sent = 0;
    const quiet = /Failed to fetch|Load failed|NetworkError|AbortError|aborted|cancelled|Network request failed/i;
    const report = (message, source = '', line = 0) => {
      if (sent >= 5 || !message || quiet.test(String(message))) return; sent++;
      try { const body = JSON.stringify({message: String(message).slice(0, 300), source: String(source || '').slice(0, 200), line: Number(line) || 0, page: location.pathname}); if (!navigator.sendBeacon?.('/api/err', new Blob([body], {type: 'application/json'}))) fetch('/api/err', {method: 'POST', body, keepalive: true, headers: {'Content-Type': 'application/json'}}).catch(() => {}); } catch { /* not reported */ }
    };
    addEventListener('error', e => { if (e.filename && !e.filename.startsWith(location.origin)) return; report(e.message, e.filename, e.lineno); });
    addEventListener('unhandledrejection', e => report(e.reason?.message || String(e.reason || '')));
  })();
  // the shop's own visit counts (lib/stats.mjs): a random id for this tab only, no cookie, nothing about the visitor
  function track(step, product = '', q = '') {
    try {
      let sid = sessionStorage.getItem('dr-sid');
      if (!sid) { sid = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem('dr-sid', sid); }
      const ref = step === 'visit' && document.referrer ? new URL(document.referrer) : null, q = new URLSearchParams(location.search);
      const body = JSON.stringify({step, sid, product: String(product || '').slice(0, 60), ...(q ? {q: String(q).slice(0, 40)} : {}), ...(step === 'visit' ? {host: ref && ref.host !== location.host ? ref.host : '', campaign: q.has('gclid') || q.has('utm_source') || q.has('fbclid') && q.has('utm_campaign') ? '1' : ''} : {})});
      if (!navigator.sendBeacon?.('/api/t', new Blob([body], {type: 'application/json'}))) fetch('/api/t', {method: 'POST', body, keepalive: true, headers: {'Content-Type': 'application/json'}}).catch(() => {});
    } catch { /* not counted */ }
  }
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let toastTimer;
  // A short message at the bottom. An action (undo) keeps it up longer; pointing at it or focusing it holds it open.
  function toast(message, action) {
    let el = $('.store-toast');
    if (!el) {
      el = document.createElement('div'); el.className='store-toast'; el.setAttribute('role','status'); document.body.append(el);
      const hold=()=>clearTimeout(toastTimer), resume=()=>{clearTimeout(toastTimer);if(!el.contains(document.activeElement))toastTimer=setTimeout(()=>el.classList.remove('is-on'),3000);};
      el.addEventListener('mouseenter',hold);el.addEventListener('focusin',hold);el.addEventListener('mouseleave',resume);el.addEventListener('focusout',()=>setTimeout(resume));
    }
    el.replaceChildren(message);
    if (action) { const b=document.createElement('button'); b.type='button'; b.textContent=action.label; b.onclick=()=>{el.classList.remove('is-on');action.run();}; el.append(b); }
    el.classList.add('is-on'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('is-on'),action?8000:4500);
    return el;
  }
  // A changed price rolls in from the side it moved to: from above when it drops, from below when it rises.
  const amount = text => Number(String(text).replace(/[^\d.]/g,''))||0;
  function roll(el, before) { if(!el||reduceMotion||!before||before===el.textContent)return; el.classList.remove('roll-up','roll-down'); void el.offsetWidth; el.classList.add(amount(el.textContent)<amount(before)?'roll-down':'roll-up'); }
  // Cards that stay on screen glide to their new place (View Transitions); other browsers just update.
  function morph(root, update) {
    if(page==='category.html'||reduceMotion||!document.startViewTransition||!root) return update();
    const tag=()=>$$('.pcard',root).forEach(c=>{const r=c.getBoundingClientRect();c.style.viewTransitionName=r.bottom>-100&&r.top<innerHeight+100?`card-${c.dataset.product.replace(/[^\w-]/g,'_')}`:'';});
    tag();
    // only the cards move: the page around them (header, title, bar) stays still instead of cross-fading as a whole
    document.documentElement.classList.add('vt-cards');
    const t=document.startViewTransition(()=>{update();tag();});t.ready.catch(()=>{});t.finished.catch(()=>{}).finally(()=>{$$('.pcard',root).forEach(c=>c.style.viewTransitionName='');document.documentElement.classList.remove('vt-cards');});
  }
  async function api(url, payload, options={}) {
    const controller = new AbortController(); const timer=setTimeout(()=>controller.abort(),30000);
    try {
      const response = await fetch(url,{signal:controller.signal,...(payload === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),...options});
      const data = await response.json().catch(()=>({})); if (!response.ok) throw new Error(data.error || 'לא ניתן להשלים את הבקשה'); return data;
    } catch (error) {
      if (error instanceof TypeError || error.name==='AbortError') throw new Error('אין חיבור למערכת. הפרטים נשמרו בעמוד; נסו שוב');
      // only our own Hebrew messages reach the customer; anything technical becomes a plain next step
      throw /[\u0590-\u05FF]/.test(error.message) ? error : new Error('משהו השתבש בדרך. נסו שוב, או כתבו לנו בוואטסאפ');
    }
    finally { clearTimeout(timer); }
  }
  const productUrl = id => `product.html?id=${encodeURIComponent(id)}`;
  // 200px copies of the catalog photos for lists, circles and the cart (assets/products/thumbs).
  // the cards' WebP copies (scripts/build-thumbs.py); the server falls back to the photo when one is missing
  const cardImage = (p, w) => String(p?.image||'').replace(/^assets\/products\/([\w.-]+)\.jpg$/, `assets/products/card/$1-${w}.webp`);
  const thumb = p => String(p?.image||'').replace('assets/products/','assets/products/thumbs/').replace(/^(assets\/print\/[\w-]+)\.webp$/,'$1-480.webp');
  const plural = (n, one, many) => n===1 ? one : `${n} ${many}`;
  // a file seen through a share link opens through the link (/v/<link>/file/<id>), never with its own token
  const fileUrl = file => /^\/v\/[0-9a-f]{48}\/file\/[0-9a-f]{48}$/.test(file.url || '') ? file.url : `/files/${encodeURIComponent(file.id)}?token=${encodeURIComponent(file.token)}`;
  const currentProduct = id => catalog.find(p=>p.id===id);
  const CATEGORIES = window.DR_CATEGORIES || [];
  const categoryName = id => CATEGORIES.find(c=>c.id===id)?.name || '';
  const sizeOf = (p, options) => p?.sizes?.find(s=>s.id===(options?.size||p.sizes[0].id)) || null;
  const PRICING = window.DR_PRICING;
  // a print pack in words: "50 הזמנות", and a pack of one in its own words ("מודעה אחת"); packText for HTML
  const packWords = (print, q) => q === 1 && print?.one ? print.one : `${q} ${print?.unit || ''}`;
  const packText = (print, q) => q === 1 && print?.one ? escape(print.one) : `${bidi(String(q))} ${escape(print?.unit || '')}`;
  // the sets (print: the simcha set, the business set): two or more products of one set in the cart take its discount on
  // each of their lines
  const allSuites = () => [...new Map(catalog.filter(p => p.print?.suite).map(p => [p.print.suite.id || 'simcha', p.print.suite])).values()];
  const suiteInfo = (id = 'simcha') => allSuites().find(s => (s.id || 'simcha') === id) || allSuites()[0] || null;
  const suiteOfLine = line => currentProduct(line.productId)?.print?.suite || null;
  const suitesInCart = (lines = cart) => [...new Map(lines.map(suiteOfLine).filter(Boolean).map(s => [s.id || 'simcha', s])).values()];
  const suitePct = (s = suiteInfo(), lines = cart) => { if (!s?.pct) return 0; return new Set(lines.filter(l => s.ids.includes(l.productId) && !l.sample).map(l => l.productId)).size >= s.min ? s.pct : 0; };
  const addressList = text => String(text||'').split('\n').map(l=>l.trim()).filter(Boolean);
  const addressCost = (p, spec) => p?.print?.addressing && spec?.addresses ? Math.round(addressList(spec.addresses).length*p.print.addressing.price*100)/100 : 0;
  // a print line's whole price: the pack (or a printed sample's own price), the addressed envelopes, gold foil per piece
  const foilEach = (p, all) => (p?.print?.extras?.foil?.price || 0) + (all ? p?.print?.extras?.foilFrame?.price || 0 : 0);
  const foilCost = (p, spec, q) => spec?.foil && p?.print?.extras?.foil ? Math.round(foilEach(p, spec.foil === 'all' || spec.foilFrame) * q * 100) / 100 : 0;
  const printLineTotal = (p, line) => { if (line.sample) return p.print.extras?.sample ? p.print.extras.sample.price + foilCost(p, line.print, 1) : 0; const t0 = printTotal(p, printOptions(p, line.options), line.quantity); return t0 ? t0 + addressCost(p, line.print) + foilCost(p, line.print, line.quantity) : 0; };
  const linePrice = line => {const p=currentProduct(line.productId); if(p?.kind==='print'){const t=printLineTotal(p,line);if(!t)return 0;const pct=p.print.suite&&!line.sample?suitePct(p.print.suite):0;return (pct?Math.round(t*(100-pct)/100):t)/line.quantity;} return p ? PRICING.unitPrice(p,line.options,line.quantity) ?? 0 : 0;};
  const listPrice = line => {const p=currentProduct(line.productId); if(p?.kind==='print'){const t=printLineTotal(p,line);return t?t/line.quantity:0;} return p ? PRICING.basePrice(p,line.options) ?? 0 : 0;};
  // what a print line adds on top of its options: gold foil, addressed envelopes
  const addrNote = line => { const n = addressList(line?.print?.addresses).length; return [line?.print?.foil ? 'הטבעת זהב בשמות' : '', n ? `הדפסת כתובות על ${n} מעטפות` : ''].filter(Boolean).join(' · '); };
  const inSet = line => !line.sample && !!suiteOfLine(line) && suitePct(suiteOfLine(line)) > 0;
  // the set's products, the ones in the cart ticked, and its discount (on a set product's page and in the cart)
  function setStrip(current = '', s = currentProduct(current)?.print?.suite || suiteInfo()) {
    if (!s) return '';
    const have = new Set(cart.map(l => l.productId)), on = suitePct(s) > 0;
    return `<section class="set-strip${on ? ' is-on' : ''}"><h2><span>${escape(s.label)}</span><b>${on ? `${s.pct}% הנחה על הסט` : `${s.pct}% הנחה מ־${s.min} מוצרים`}</b></h2>
      <ul>${s.ids.map(currentProduct).filter(Boolean).map(p => `<li><a class="set-chip${have.has(p.id) ? ' is-in' : ''}${p.id === current ? ' is-here' : ''}" href="${productUrl(p.id)}"${p.id === current ? ' aria-current="page"' : ''}><span class="set-chip__pic"><img src="${escape(thumb(p))}" alt="" loading="lazy" width="96" height="96">${have.has(p.id) ? '<svg class="i i--xs" aria-label="בסל"><use href="#i-check"/></svg>' : ''}</span><span class="set-chip__name">${escape(p.name)}</span></a></li>`).join('')}</ul></section>`;
  }
  // Next quantity step that lowers the unit price, for 'buy 3 more' hints.
  const nextTier = (p, quantity) => (p.tiers||[]).filter(t=>t.min>quantity).sort((a,b)=>a.min-b.min)[0] || null;
  const unitsLabel = n => n===1 ? 'ליחידה אחת' : `ל־${n} יחידות`;
  // "צבע: כחול · 30×40 ס״מ" for cart lines; orders saved before sizes existed may still carry a volume.
  const optionText = (p, o={}) => p?.kind==='print' ? printLabels(p,o).join(' · ') : o.paperLabel ? [o.sizeLabel,o.sidesLabel,o.paperLabel,o.finishLabel].filter(Boolean).join(' · ') : [p&&p.colors.length>1?`${p.optionLabel||'צבע'}: ${o.color||p.colors[0]}`:(!p&&o.color?o.color:''), o.sizeLabel||(p?sizeOf(p,o)?.label:'')||'', o.volume?`${o.volume} מ״ל`:''].filter(Boolean).join(' · ');
  const PLURAL = {'צבע':'צבעים','צורה':'צורות','דגם':'דגמים','כיתוב':'כיתובים','אות':'אותיות','ספרה':'ספרות'};
  const SWATCH = {'לבן':'#ffffff','שחור':'#23262f','שחור מבריק':'#111111','שחור סאטן':'#2b2b2b','כחול':'#1367cb','תכלת':'#8fd5f4','אדום':'#db393c','ורוד':'#f59ebb','כתום':'#f7931e','ירוק':'#3cb44b','ירוק כהה':'#1b5e20','ירוק בהיר':'#9ccc65','צהוב':'#ffd400','בורדו':'#7b1e3a','סגול':'#7e57c2','כסף':'#c4c7cc','זהב':'#d4af37','ברונזה':'#9c6b30','חום':'#7b4a2a','טבעי':'#d8b98a','ג׳ינס':'#3b5b8c','שמפניה':'#e8d3b0','ורוד עתיק':'#d9a3a3','טורקיז':'#2bb3b1','חום כהה':'#5b3a24','חום בהיר':'#b9875a','אפור':'#9aa0a6','בז׳':'#e3d3b5','כחול רויאל':'#2747b8','ורוד בייבי':'#f9c6d3','ורוד פוקסיה':'#e0368c','סגול לילך':'#c8a2c8','אופוויט':'#f4efe4','אופווייט':'#f4efe4','שמנת':'#f3ead3','קינמון':'#b5703f','יוטה':'#c9a66b','אפור מלאנז׳':'#a5a8ad'};
  // A catalog colour name as a CSS background, so every colour shows as a colour: two-tone names (לבן־כחול) become
  // a top-to-bottom blend, glitter and pearl get a sparkle, frames a ring, checks and marble a pattern, matte and
  // neon finishes their base colour. Unknown names return null and show as text only.
  const SWATCH_EXTRA = {'אפרסק':'#ffb38a','ירוק זית':'#708238','אלון מבוקע':'#b48c5c','אלון מולבן':'#e4d9c6','אפור עשן':'#7d8288','פנינה':'#efe9df','שחור פלא':'#1c1c1c'};
  const NEON = {'אדום':'#ff2d55','ירוק':'#3be33b','כתום':'#ff7a1a','צהוב':'#e8f53a'};
  const FEMININE = {'שחורה':'שחור','לבנה':'לבן','אדומה':'אדום','כחולה':'כחול','ירוקה':'ירוק','ורודה':'ורוד','צהובה':'צהוב','סגולה':'סגול','חומה':'חום','אפורה':'אפור','כתומה':'כתום'};
  const SPARKLE = 'radial-gradient(circle at 30% 32%, #fff 0 9%, transparent 11%), radial-gradient(circle at 68% 62%, rgba(255,255,255,.9) 0 7%, transparent 9%), radial-gradient(circle at 42% 78%, rgba(255,255,255,.75) 0 5%, transparent 7%)';
  function baseColor(name) {
    const n = String(name || '').trim();
    if (SWATCH[n] || SWATCH_EXTRA[n]) return SWATCH[n] || SWATCH_EXTRA[n];
    if (FEMININE[n]) return SWATCH[FEMININE[n]];
    const [first, ...rest] = n.split(' ');
    if (rest.join(' ') === 'ניאון' && NEON[first]) return NEON[first];
    if (/^(מט|מבריק|סאטן|פלא)$/.test(rest.join(' '))) return baseColor(first);
    return SWATCH[first] || SWATCH_EXTRA[first] || (FEMININE[first] && SWATCH[FEMININE[first]]) || null;
  }
  function swatchFor(name) {
    const n = String(name || '').trim();
    if (SWATCH[n]) return SWATCH[n];
    if (n === 'שקוף') return 'repeating-conic-gradient(#dfe3e8 0 25%, #fff 0 50%) 50% / 8px 8px';
    const parts = n.split('־');
    if (parts.length === 2) { const top = baseColor(parts[0]), bottom = baseColor(parts[1]); if (top && bottom) return `linear-gradient(180deg, ${top} 0 40%, ${bottom} 100%)`; }
    let m;
    if ((m = n.match(/^(.+?) (נוצץ|נוצצת)$/))) { const c = baseColor(m[1]); return c ? `${SPARKLE}, ${c}` : null; }
    if ((m = n.match(/^מסגרת (.+)$/))) { const c = baseColor(m[1]); return c ? `radial-gradient(circle, #fff 0 42%, ${c} 44%)` : null; }
    if ((m = n.match(/^פנים וידית (.+)$/))) { const c = baseColor(m[1]); return c ? `linear-gradient(90deg, #fff 0 50%, ${c} 50%)` : null; }
    if ((m = n.match(/^תחתית (.+)$/))) { const c = baseColor(m[1]); return c ? `linear-gradient(180deg, #fff 0 58%, ${c} 58%)` : null; }
    if ((m = n.match(/^משבצות (.+)$/))) { const c = baseColor(m[1]); return c ? `repeating-conic-gradient(${c} 0 25%, #fff 0 50%) 50% / 8px 8px` : null; }
    if ((m = n.match(/^שיש (.+)$/))) { const c = baseColor(m[1]); return c ? `linear-gradient(125deg, ${c} 0 22%, #f4f4f4 38%, ${c} 52%, #e9e9e9 70%, ${c})` : null; }
    return baseColor(n);
  }
  window.DR_SWATCH = swatchFor;
  function totals() {
    const subtotal = Math.round(cart.reduce((sum,line)=>sum+linePrice(line)*line.quantity,0)*100)/100;
    const discount = !coupon||!couponOff ? 0 : couponOff.kind==='fixed' ? Math.min(couponOff.value,subtotal) : Math.round(subtotal*couponOff.value)/100;
    const shipping = !cart.length || delivery==='pickup' ? 0 : delivery==='express' ? 49 : subtotal-discount>=199 ? 0 : 29;
    return {subtotal,discount,shipping,total:Math.round((subtotal-discount+shipping)*100)/100};
  }
  // a pack of 500 business cards is one item in the cart, not 500
  // lines Michal designs: graphic work by the hour, approved ahead, on top of the print price
  const designed = line => line.print?.method==='custom';
  const designRow = (lines, cls='') => lines.some(designed) ? `<div class="${cls}"><span>עבודה גרפית</span><span>${currency(DESIGN_HOUR)} לשעה, לפי הצעה</span></div>` : '';
  const DESIGN_HOUR = 100;
  const cartUnits = line => currentProduct(line.productId)?.kind==='print' ? 1 : line.quantity;
  function updateBadge() {
    const count=cart.reduce((sum,item)=>sum+cartUnits(item),0);
    $$('.cartbtn__count').forEach(el=>{const before=el.textContent;el.textContent=count;el.hidden=!count;el.closest('a').setAttribute('aria-label',count?`סל הקניות, ${plural(count,'פריט אחד','פריטים')}`:'סל הקניות ריק');if(count&&before&&before!==String(count)){el.classList.remove('is-bump');void el.offsetWidth;el.classList.add('is-bump');}});
  }
  function saveCart(next) { const added=next.filter(l=>!cart.some(c=>c.id===l.id)); write('cart',next); cart=next; added.forEach(l=>track('cart',l.productId)); updateBadge(); try{const later=read('later',[]),all=read('thumbs',{}),keep=Object.fromEntries(Object.entries(all).filter(([id])=>next.some(l=>l.id===id)||later.some(l=>l.id===id)));if(Object.keys(keep).length!==Object.keys(all).length)write('thumbs',keep);}catch{} }
  // a real wait (loading the catalog, a shared cart or draft) shows the R drawing its rainbow, only past 300ms so a
  // fast connection never sees it; returns the function that ends it
  // assets/brand/loader.svg, carried in the script so it shows even before anything else has downloaded
  const LOADER = 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 164 179\" width=\"164\" height=\"179\" role=\"img\" aria-label=\"טוען\"><defs><radialGradient id=\"r\" gradientUnits=\"userSpaceOnUse\" cx=\"213.9\" cy=\"-31.3\" r=\"240.5\"><stop offset=\"0.818\" stop-color=\"#1E9BF0\"/><stop offset=\"0.854\" stop-color=\"#33C3F5\"/><stop offset=\"0.887\" stop-color=\"#2FD6A0\"/><stop offset=\"0.920\" stop-color=\"#FFE04A\"/><stop offset=\"0.953\" stop-color=\"#FF8A3D\"/><stop offset=\"0.982\" stop-color=\"#FF3DA8\"/><stop offset=\"1.000\" stop-color=\"#E0306A\"/></radialGradient><clipPath id=\"s\"><rect x=\"-2\" y=\"-2\" width=\"0\" height=\"183\"><animate attributeName=\"width\" values=\"0;168;168\" keyTimes=\"0;.6;1\" dur=\"1.5s\" repeatCount=\"indefinite\" calcMode=\"spline\" keySplines=\".45 0 .2 1;0 0 1 1\"/></rect></clipPath></defs><path fill=\"#1B2540\" fill-rule=\"evenodd\" d=\"M109.38 127.76L105.62 125.30L91.25 113.55L78.49 102.50L77.92 101.38L78.75 100.71L85.75 100.42L90.62 99.26L95.91 97.38L101.38 94.39L109.93 87.12L116.02 78.62L118.94 71.62L119.92 67.38L120.44 61.38L120.18 56.12L117.88 47.62L113.05 39.75L109.38 35.95L103.50 31.97L98.88 29.98L90.75 28.21L36.88 27.95L36.44 29.00L36.25 70.75L25.20 58.38L15.95 46.75L9.84 36.38L4.86 24.88L1.95 15.75L0.76 8.75L-0.02 8.25L-0.06 1.00L0.38 0.09L92.25 -0.06L103.00 0.71L112.62 2.81L122.12 6.79L132.25 13.83L139.05 20.75L144.14 28.12L147.28 34.25L151.29 46.62L152.56 54.88L152.56 66.62L150.14 80.50L145.25 93.12L142.26 98.25L136.17 106.38L131.38 111.56L123.12 118.67L109.38 127.76ZM35.88 178.79L1.00 178.81L-0.13 178.00L0.12 75.62L6.04 91.62L12.94 103.75L20.62 114.05L36.87 130.62L36.35 131.50L36.56 177.88L35.88 178.79ZM111.50 156.63L96.62 145.92L95.58 144.50L96.25 144.48L109.88 154.45L111.68 156.00L111.50 156.63ZM123.75 165.66L122.25 164.81L120.31 162.38L106.69 149.50L106.45 148.62L107.00 148.57L111.30 152.38L123.62 164.07L124.14 165.12L123.75 165.66Z\"/><g clip-path=\"url(#s)\"><path fill=\"url(#r)\" d=\"M100.50 178.64L98.73 178.38L68.60 156.38L55.50 146.42L36.45 130.62L20.58 114.62L13.61 105.50L8.61 97.62L3.48 86.88L0.07 75.62L0.38 7.87L1.26 8.75L2.45 15.75L6.48 27.88L13.44 42.00L15.15 44.00L16.38 46.65L24.58 57.00L43.44 78.88L55.00 90.43L65.50 99.51L162.96 177.38L161.88 178.44L156.75 178.56L100.50 178.64Z\"><animate attributeName=\"opacity\" values=\"1;1;0\" keyTimes=\"0;.8;1\" dur=\"1.5s\" repeatCount=\"indefinite\"/></path></g></svg>");
  function waitR(host = document.body, label = '') {
    let el = null;
    const timer = setTimeout(() => { el = document.createElement('div'); el.className = `r-wait${host === document.body ? ' r-wait--page' : ''}`; el.setAttribute('role', 'status');
      el.innerHTML = `<img src="${LOADER}" alt="" width="44" height="48">${label ? `<span>${escape(label)}</span>` : '<span class="sr-only">טוען…</span>'}`; host.append(el); }, 300);
    return () => { clearTimeout(timer); el?.remove(); };
  }
  // the menu, from the live catalog: each category's count, each print product's starting price, and the occasions
  // with the next one first
  function menuDetails() {
    $$('[data-cat]').forEach(a=>{const small=$('small',a);if(small)small.textContent=catalog.filter(p=>p.category===a.dataset.cat).length;});
    // the menu's occasions panel lists them (the next one a row of its own, with its countdown); the phone drawer has pills
    const O=window.DR_OCCASIONS;if(O)$$('[data-occasions]').forEach(box=>{const cls=box.classList.contains('mega__occasions')?'mega__occ':'pill pill--sm';box.innerHTML=O.ordered().map((o,i)=>`<a class="${cls}${i===0?' is-next':''}" href="category.html?occasion=${o.id}">${escape(o.name)}${i===0&&O.countdown(o)?`<small>${escape(O.countdown(o))}</small>`:''}</a>`).join('');});
  }
  function stickyBuy() {
    const bar=$('.sticky-buy');if(!bar)return;let frame=0;
    const check=()=>{frame=0;const buy=$('[data-buy]');let show=false;
      if(buy){const r=buy.getBoundingClientRect(),inView=r.bottom>0&&r.top<innerHeight,mode=buy.dataset.buy;show=!inView&&(mode==='away'||(mode==='before'?r.top>0:r.top<0));}
      bar.classList.toggle('is-visible',show);document.body.classList.toggle('has-sticky',show&&innerWidth<1000);};
    const soon=()=>{if(!frame)frame=requestAnimationFrame(check);};
    addEventListener('scroll',soon,{passive:true});addEventListener('resize',soon);new MutationObserver(soon).observe(document.body,{childList:true,subtree:true});check();
  }

  // Product photos: the catalogue photo (the product itself) first, then AI scenes of it in use; all of them are marked as illustrations.
  function showGallery(product) {
    const box=$('.gallery__main'),main=$('img',box),thumbs=$('.gallery__thumbs');
    const shots=[{src:product.image,small:product.image.replace('assets/products/','assets/products/thumbs/'),alt:product.name},...(product.scenes||[]).map(s=>({src:s.src,small:s.small||s.src,focus:s.focus,alt:`${product.name} בבית, הדמיה להמחשה`,scene:true}))];
    let note=$('.gallery__note',box);if(!note){note=document.createElement('span');note.className='gallery__note';note.textContent='הדמיה להמחשה';box.append(note);}
    const show=i=>{const s=shots[i];main.src=s.src;main.alt=s.alt;main.style.objectPosition=s.focus||'';box.classList.toggle('is-scene',!!s.scene);thumbs.querySelectorAll('[data-shot]').forEach((t,j)=>{t.classList.toggle('is-active',j===i);t.setAttribute('aria-pressed',String(j===i));});};
    thumbs.hidden=shots.length<2;
    thumbs.innerHTML=shots.length<2?'':shots.map((s,i)=>`<button type="button" class="gallery__thumb" data-shot="${i}" aria-pressed="false" aria-label="${s.scene?'הדמיה להמחשה':'תמונת המוצר'}"><img src="${escape(s.small)}" alt="" loading="lazy"${s.focus?` style="object-position:${escape(s.focus)}"`:''}></button>`).join('');
    thumbs.onclick=e=>{const t=e.target.closest('[data-shot]');if(t){at=Number(t.dataset.shot);show(at);}};
    let at=0;const step=n=>{at=(at+n+shots.length)%shots.length;show(at);};box._step=shots.length>1?step:null;
    if(!box.dataset.swipe){box.dataset.swipe='1';let x0=null,y0=0;
      box.addEventListener('touchstart',e=>{x0=e.touches.length===1?e.touches[0].clientX:null;y0=e.touches[0]?.clientY||0;},{passive:true});
      box.addEventListener('touchend',e=>{if(x0===null||!box._step)return;const dx=e.changedTouches[0].clientX-x0,dy=e.changedTouches[0].clientY-y0;x0=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)box._step(dx>0?1:-1);},{passive:true});}
    show(0);
  }
  function card(product) {
    const scene = product.scenes?.[0];
    const badge = product.badge==='new' ? '<span class="badge badge--new">חדש</span>' : product.badge==='best' ? '<span class="badge">רב מכר</span>' : '';
    const swatches = product.optionLabel==='צבע' && product.colors.length>1 && product.colors.every(c=>swatchFor(c)) ? `<span class="pcard__swatches" aria-hidden="true">${product.colors.slice(0,7).map(c=>`<span style="--c:${swatchFor(c)}"></span>`).join('')}</span>` : '';
    const variety = product.colors.length>1 ? `<p class="pcard__meta">${swatches}${product.colors.length} ${PLURAL[product.optionLabel]||'אפשרויות'}</p>` : product.sizes ? `<p class="pcard__meta">${product.sizes.length} ${product.sizeLabel==='גודל'?'גדלים':'אפשרויות'}</p>` : '';
    return `<article class="pcard" data-product="${product.id}"><a class="pcard__media" href="${productUrl(product.id)}" tabindex="-1" aria-hidden="true"><img src="${escape(product.image)}"${/^assets\/print\/[\w-]+\.webp$/.test(product.image)?` srcset="${escape(thumb(product))} 480w, ${escape(product.image)} 960w" sizes="(min-width: 1100px) 300px, 46vw"`:/^assets\/products\/[\w.-]+\.jpg$/.test(product.image)?` srcset="${escape(cardImage(product,360))} 360w, ${escape(cardImage(product,640))} 640w" sizes="(min-width: 1100px) 300px, 46vw"`:''} alt="" loading="lazy" width="640" height="640">${scene?`<img class="pcard__scene" src="${escape(scene.small||scene.src)}" alt="" loading="lazy" width="480" height="480"${scene.focus?` style="object-position:${escape(scene.focus)}"`:''}><span class="pcard__note">להמחשה</span>`:''}</a>${badge}<button class="wish" data-toggle aria-pressed="${favorites.includes(product.id)}" aria-label="הוספה למועדפים"><svg class="i"><use href="#i-heart"/></svg></button><div class="pcard__body"><h3 class="pcard__title"><a href="${productUrl(product.id)}">${escape(product.name)}</a></h3><p class="pcard__desc">${bidi(product.description)}</p>${variety}<div class="pcard__foot"><a class="btn btn--primary btn--sm pcard__cta" href="${productUrl(product.id)}${product.design!==false&&product.kind!=='print'?'&design=1':''}"><span>${product.design===false?'לפרטים':(product.audience||[]).includes('לקהילה')?'למילוי':'לעצב'}</span><svg class="i i--sm"><use href="#i-pen"/></svg></a></div></div></article>`;
  }
  // an empty cart or favourites page still shows a way in: the shop's featured products
  const picksHtml = () => { const list=[...catalog.filter(p=>p.kind==='print'&&!p.print?.designOnly).slice(0,2),...catalog.filter(p=>p.featured&&p.design!==false&&p.kind!=='print').slice(0,2)]; return list.length?`<section class="empty-picks"><h2 class="h3">אולי יתאים לכם</h2><div class="grid">${list.map(card).join('')}</div></section>`:''; };
  const empty = title => `<div class="store-empty"><h2>${escape(title)}</h2><a class="btn btn--primary" href="category.html">לבחירת מוצרים</a></div>`;
  function wishlist() {
    $$('[data-toggle]').forEach(btn=>{const id=btn.closest('[data-product]')?.dataset.product; if(id) btn.setAttribute('aria-pressed',String(favorites.includes(id)));});
    if(page==='favorites.html') $('#page-content').innerHTML=favorites.length ? `<div class="grid">${catalog.filter(p=>favorites.includes(p.id)).map(card).join('')}</div>` : empty('עדיין אין מועדפים')+picksHtml();
  }
  document.addEventListener('click', event=>{
    const btn=event.target.closest('[data-toggle]'); if(!btn) return; event.preventDefault();
    const id=btn.closest('[data-product]')?.dataset.product; if(!id) return;
    const adding=!favorites.includes(id); const next=adding ? [...favorites,id] : favorites.filter(value=>value!==id);
    try {write('favorites',next); favorites=next;} catch {return toast('לא ניתן לשמור מועדפים בדפדפן הזה');}
    if(adding&&!reduceMotion){btn.classList.remove('is-pop');void btn.offsetWidth;btn.classList.add('is-pop');}
    // on the favorites page the remaining cards close the gap rather than jump
    if(page==='favorites.html'&&!adding) morph($('#page-content'),wishlist); else wishlist();
  });
  // Search ignores final letters, punctuation, word order and simple plurals, and knows everyday synonyms and occasions.
  const FINALS = {'ך':'כ','ם':'מ','ן':'נ','ף':'פ','ץ':'צ'};
  const norm = s => String(s??'').toLowerCase().replace(/[ךםןףץ]/g,c=>FINALS[c]).replace(/[״׳"'`.,!?()\-–:;/]/g,' ').replace(/\s+/g,' ').trim();
  const SYNONYMS = [['מדבק','סטיקר','תווית','תוויות'],['אבל','נפטר','פטירה','לוויה','הלוויה','פשקוויל','פשקווילים','שבעה'],['מודע','מודעה','מודעות','לוח מודעות'],['ברכ','שנה טובה','ראש השנה','חנוכה','פורים','פסח','סוכות','כרטיס ברכה'],['מגנט','מגנטים','מקרר'],['מכתב','מכתבים','נייר מכתבים','לוגו'],['מעטפ','מעטפה','מעטפות'],['שבע ברכות','ברכון','ברכונים','חוברת'],['קינוח','מתוקים','ממתקים','שלט','שבת חתן'],['משלוח מנות','משלוחי מנות','מדבקה'],['ספל','כוס','מאג'],['תמונה','צילומ','תמונות'],['דובי','בובה','בובות'],['בקבוק','תרמוס'],['לב','אהבה'],['מגנ','תעודה','הוקרה'],['שלט','לוח'],['תיק','נרתיק'],['ילד','ילדימ','תינוק'],['שעונ','שעון'],['חולצ','חולצה','טישרט'],['כרית','ציפה','כריות'],['פאזל','פזל'],['מחברת','פנקס','מחברות'],['חלה','שבת'],['הזמנה','הזמנות','הזמנ'],['חתונה','חתנ','כלה'],['ביקור','כרטיס ביקור'],['פלייר','פליירימ','עלונ'],['מגנט','מגנטימ'],['כובע','כובעימ'],['מאג','mug'],['לוגו','logo']].map(g=>g.map(norm));
  const haystacks = new Map();
  const hay = p => { if(!haystacks.has(p.id)) haystacks.set(p.id, norm(`${p.name} ${p.description} ${p.subtype} ${categoryName(p.category)} ${p.sku} ${(p.audience||[]).join(' ')} ${(window.DR_OCCASIONS?.forProduct(p.id)||[]).map(o=>o.name).join(' ')}`)); return haystacks.get(p.id); };
  const matches = (p, q) => {
    const terms = norm(q).split(' ').filter(Boolean); if(!terms.length) return true;
    const h = hay(p);
    return terms.every(t => { const stem = t.length>3 ? t.replace(/(ימ|ות)$/,'') : t; const group = SYNONYMS.find(g=>g.includes(t)||g.includes(stem))||[]; return [t,stem,...group].some(a=>h.includes(a)) || fuzzy(p,t); });
  };
  const near = (a, b) => {
    if (a === b) return true; if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length && a.length < 5) return false;   // a 4-letter word with one letter changed is another word (כרית/ברית)
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (a.length < b.length) j++;
      else if (a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; } else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  };
  const tokensOf = new Map();
  const tokens = p => { if (!tokensOf.has(p.id)) tokensOf.set(p.id, [...new Set(hay(p).split(' ').filter(w => w.length >= 3))]); return tokensOf.get(p.id); };
  const fuzzy = (p, t) => t.length >= 4 && tokens(p).some(w => near(w, t) || near(bare(w), t));
  // a word typed with the keyboard on English by mistake ("xpk") is read as the Hebrew it was meant to be ("ספל")
  const LAYOUT = {q:'/',w:"'",e:'ק',r:'ר',t:'א',y:'ט',u:'ו',i:'ן',o:'ם',p:'פ',a:'ש',s:'ד',d:'ג',f:'כ',g:'ע',h:'י',j:'ח',k:'ל',l:'ך',';':'ף',z:'ז',x:'ס',c:'ב',v:'ה',b:'נ',n:'מ',m:'צ',',':'ת','.':'ץ'};
  const meant = q => { q = String(q || '').trim(); if (!/[a-z]/i.test(q) || !/^[a-z;,.'\s]+$/i.test(q) || catalog.some(p => matches(p, q))) return q; const he = q.toLowerCase().replace(/[a-z;,.']/g, c => LAYOUT[c] || c); return catalog.some(p => matches(p, he)) ? he : q; };
  // Hebrew glues ל/ב/ה/ו/מ/ש/כ to the front of a word: "לכרית" is still the word "כרית".
  const bare = w => w.length>3&&'לבהוכמש'.includes(w[0]) ? w.slice(1) : w;
  const relevance = (p, q) => {
    const words=norm(p.name).split(' '), name=words.join(' '), type=norm(`${p.subtype} ${categoryName(p.category)}`), h=hay(p);
    let score=p.design===false?-6:0;
    for(const t of norm(q).split(' ').filter(Boolean)){
      const stem=t.length>3?t.replace(/(ימ|ות)$/,''):t, group=(SYNONYMS.find(g=>g.includes(t)||g.includes(stem))||[]).filter(a=>a!==t&&a!==stem);
      const exact=w=>w===t||w===stem||bare(w)===t||bare(w)===stem, starts=w=>w.startsWith(stem)||bare(w).startsWith(stem);
      score+=exact(words[0])?20:words.some(exact)?15:starts(words[0])?14:words.some(starts)?11:name.includes(stem)?8:t.length>=4&&words.some(w=>near(w,t)||near(bare(w),t))?7:group.some(a=>words.some(w=>w.startsWith(a)||bare(w).startsWith(a)))?6:type.includes(stem)?4:h.includes(stem)?2:1;
    }
    return score;
  };
  // keeps the catalog order among equally good matches
  const ranked = (list, q) => !norm(q) ? list : list.map((p,i)=>[p,relevance(p,q),i]).sort((a,b)=>b[1]-a[1]||a[2]-b[2]).map(x=>x[0]);
  const POPULAR = ['הזמנות לחתונה','כרטיסי ביקור','ספל','תרמוס','דובי','בלוק','מחזיק מפתחות','שעון'];
  const remember = q => { q = String(q || '').trim(); if (q.length < 2) return; try { write('searches', [q, ...read('searches', []).filter(x => x !== q)].slice(0, 5)); } catch {} };
  const flat = t => String(t).toLowerCase().replace(/[ךםןףץ]/g, c => FINALS[c]);
  const markMatch = (text, q) => {
    const f = flat(text); let best = null;
    for (const t of norm(q).split(' ').filter(w => w.length > 1)) { const stem = t.length > 3 ? t.replace(/(ימ|ות)$/, '') : t; const at = f.indexOf(stem); if (at >= 0 && (!best || stem.length > best[1])) best = [at, stem.length]; }
    return best ? `${escape(text.slice(0, best[0]))}<mark>${escape(text.slice(best[0], best[0] + best[1]))}</mark>${escape(text.slice(best[0] + best[1]))}` : escape(text);
  };
  const priceText = p => p.print?.designOnly ? `${currency(p.price)} לשעה` : p.kind==='print'||p.sizes||p.minQty>1 ? `החל מ־${currency(p.price)}` : currency(p.price);
  const pills = (title, list) => list.length ? `<div class="search__popular"><span>${title}</span>${list.map(q=>`<a class="pill pill--sm" href="category.html?q=${encodeURIComponent(q)}" data-q="${escape(q)}">${escape(q)}</a>`).join('')}</div>` : '';
  // a search with the picture of what it finds first
  const picChips = (title, list) => { const chips = list.map(q => { const p = ranked(catalog.filter(x => matches(x, q)), q)[0]; return p ? `<a class="search-chip" href="category.html?q=${encodeURIComponent(q)}" data-q="${escape(q)}"><img src="${escape(thumb(p))}" alt="" width="36" height="36" loading="lazy">${escape(q)}</a>` : ''; }).join(''); return chips ? `<section class="search-idle"><h3>${title}</h3><div class="search-chips">${chips}</div></section>` : ''; };
  const catStrip = () => `<section class="search-idle"><h3>קטגוריות</h3><div class="search-catstrip">${CATEGORIES.map(c => `<a href="category.html?category=${c.id}"><img src="${escape(c.image.replace('assets/products/', 'assets/products/thumbs/').replace(/^(assets\/print\/[\w-]+)\.webp$/, '$1-480.webp'))}" alt="" width="64" height="64" loading="lazy"><span>${escape(c.name)}</span></a>`).join('')}</div></section>`;
  function liveSearch(form, input, results, {idle = true, onTyping} = {}) {
    let missTimer;
    const update = () => {
      const typed = input.value.trim(), q = meant(typed); onTyping?.(Boolean(typed)); clearTimeout(missTimer);
      if (!typed) { const recent = read('searches', []); results.innerHTML = idle ? (recent.length ? `<section class="search-idle"><h3>חיפשתם לאחרונה</h3><div class="search-recent">${recent.map(x => `<a class="pill pill--sm" href="category.html?q=${encodeURIComponent(x)}" data-q="${escape(x)}">${escape(x)}</a>`).join('')}</div></section>` : '') + picChips('חיפושים נפוצים', POPULAR) + catStrip() : ''; return; }
      const all = ranked(catalog.filter(p => matches(p, q)), q), list = all.slice(0, 8);
      // a search that finds nothing, once the typing stops, goes to the shop's "searched and not found" list
      if (!all.length && typed.length >= 2) missTimer = setTimeout(() => { if (input.value.trim() === typed) track('search', '', typed); }, 1500);
      const terms = norm(q).split(' ').filter(Boolean), cats = CATEGORIES.filter(c => terms.every(t => norm(c.name).includes(t.length > 3 ? t.replace(/(ימ|ות)$/, '') : t))).slice(0, 4);
      results.innerHTML = (q !== typed ? `<p class="search-meant">${escape(q)}</p>` : '')
        + (cats.length ? `<div class="search-cats">${cats.map(c => `<a class="pill pill--sm" href="category.html?category=${c.id}">${escape(c.name)}</a>`).join('')}</div>` : '')
        + (list.length ? `<div class="search-list">${list.map(p => `<a class="search-result" href="${productUrl(p.id)}"><img src="${escape(thumb(p))}" alt="" loading="lazy"><span><b>${markMatch(p.name, q)}</b>${priceText(p)}</span></a>`).join('')}</div>${all.length > list.length ? `<a class="search-all" href="category.html?q=${encodeURIComponent(q)}">לכל ${all.length} התוצאות</a>` : ''}`
          : `<p class="search-none">לא מצאנו את ״${escape(typed)}״. <a href="https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`שלום, אפשר להדפיס אצלכם ${typed}?`)}" target="_blank" rel="noopener">שאלו אותנו בוואטסאפ</a></p>${pills('חיפושים נפוצים', POPULAR)}`);
    };
    input.addEventListener('input', update); input.addEventListener('focus', update);
    form.addEventListener('submit', e => { const q = meant(input.value); if (!q) { e.preventDefault(); return; } remember(q); if (q !== input.value.trim()) input.value = q; });
    results.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; remember(a.dataset.q || meant(input.value)); });
    // arrow keys: from the field into the results and back
    const links = () => $$('a', results);
    input.addEventListener('keydown', e => { if (e.key === 'ArrowDown' && links().length) { e.preventDefault(); links()[0].focus(); } });
    results.addEventListener('keydown', e => { if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return; const list = links(), at = list.indexOf(document.activeElement); if (at < 0) return; e.preventDefault(); const next = at + (e.key === 'ArrowDown' ? 1 : -1); (next < 0 ? input : list[Math.min(next, list.length - 1)]).focus(); });
    update();
  }
  // A compact, keyboard-operated suggestion list shared by the homepage and catalog fields.
  // Portal to body: the homepage clips its main and the catalog toolbar is sticky.
  function inlineSearch(input, {form = null, onSubmit, onClear} = {}) {
    const popup = document.createElement('div'); popup.className = 'inline-search'; popup.id = `inline-search-${$$('.inline-search').length + 1}`;
    popup.hidden = true; popup.setAttribute('role', 'listbox'); popup.setAttribute('aria-label', 'הצעות חיפוש'); document.body.append(popup);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-haspopup', 'listbox');
    input.setAttribute('aria-controls', popup.id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off'; input.maxLength = 80;
    input.setAttribute('enterkeyhint', 'search');
    let active = -1;
    const options = () => $$('[role="option"]', popup);
    const close = () => { popup.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const position = () => {
      if (popup.hidden) return;
      const r = (form || input).getBoundingClientRect(), vp = window.visualViewport;
      const top = vp?.offsetTop || 0, bottom = top + (vp?.height || innerHeight), width = Math.min(r.width, innerWidth - 24);
      if (!r.width || r.bottom < top || r.top > bottom) return close();
      const below = bottom - r.bottom - 14, above = r.top - top - 14, up = below < 180 && above > below;
      popup.style.width = `${width}px`; popup.style.left = `${Math.max(12, Math.min(r.left, innerWidth - width - 12))}px`;
      popup.style.maxHeight = `${Math.max(80, Math.min(480, up ? above : below))}px`;
      popup.style.top = `${up ? Math.max(top + 8, r.top - popup.offsetHeight - 6) : r.bottom + 6}px`;
    };
    const update = () => {
      const typed = input.value.trim(), q = meant(typed);
      if (norm(q).length < 2) return close();
      const all = ranked(catalog.filter(p => matches(p, q)), q), list = all.slice(0, 4);
      const terms = norm(q).split(' ').filter(Boolean);
      const cats = CATEGORIES.filter(c => terms.every(t => norm(c.name).includes(t.length > 3 ? t.replace(/(ימ|ות)$/, '') : t))).slice(0, 2);
      const option = (href, content, cls) => `<a class="${cls}" role="option" aria-selected="false" tabindex="-1" href="${href}">${content}</a>`;
      popup.innerHTML = (q !== typed ? `<p class="inline-search__label">תוצאות עבור ${escape(q)}</p>` : '')
        + (list.length ? `<p class="inline-search__label" aria-hidden="true">מוצרים</p>${list.map(p => option(productUrl(p.id), `<img src="${escape(thumb(p))}" alt="" width="44" height="44"><span>${markMatch(p.name, q)}</span><small>${escape(priceText(p))}</small>`, 'inline-search__product')).join('')}` : '<p class="inline-search__empty">לא נמצאו מוצרים מתאימים. נסו שם אחר או מספר קטלוגי.</p>')
        + (cats.length ? `<p class="inline-search__label inline-search__divider" aria-hidden="true">קטגוריות</p>${cats.map(c => option(`category.html?category=${encodeURIComponent(c.id)}`, `<span>${escape(c.name)}</span><svg class="i" aria-hidden="true"><use href="#i-chev-left"/></svg>`, 'inline-search__category')).join('')}` : '')
        + option(`category.html?q=${encodeURIComponent(q)}`, `<span>${all.length ? `לכל ${all.length} התוצאות` : 'לכל תוצאות החיפוש'}</span><svg class="i" aria-hidden="true"><use href="#i-chev-left"/></svg>`, 'inline-search__all');
      options().forEach((a, i) => { a.id = `${popup.id}-${i}`; }); active = -1;
      input.removeAttribute('aria-activedescendant'); popup.hidden = false; input.setAttribute('aria-expanded', 'true'); position();
    };
    const submit = () => { const q = meant(input.value.trim()); close(); if (!q) return; remember(q); if (onSubmit) onSubmit(q); else location.href = `category.html?q=${encodeURIComponent(q)}`; };
    input.addEventListener('input', e => { if (e.isComposing) return; update(); if (!input.value.trim()) onClear?.(); });
    input.addEventListener('compositionend', update); input.addEventListener('focus', update);
    input.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Enter') { e.preventDefault(); if (!popup.hidden && active >= 0) options()[active]?.click(); else submit(); return; }
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      if (popup.hidden) update(); const list = options(); if (popup.hidden || !list.length) return;
      e.preventDefault(); active = e.key === 'ArrowDown' ? (active + 1) % list.length : (active < 0 ? list.length - 1 : (active - 1 + list.length) % list.length);
      list.forEach((a, i) => a.setAttribute('aria-selected', String(i === active)));
      input.setAttribute('aria-activedescendant', list[active].id); list[active].scrollIntoView({block: 'nearest'});
    });
    form?.addEventListener('submit', e => { e.preventDefault(); submit(); });
    popup.addEventListener('click', e => { if (e.target.closest('a')) { remember(meant(input.value)); close(); } });
    const blur = () => setTimeout(() => { if (document.activeElement !== input && !popup.contains(document.activeElement)) close(); }, 0);
    input.addEventListener('blur', blur); popup.addEventListener('focusout', blur);
    document.addEventListener('pointerdown', e => { if (e.target !== input && !popup.contains(e.target)) close(); });
    addEventListener('resize', position); addEventListener('scroll', position, true);
    window.visualViewport?.addEventListener('resize', position); window.visualViewport?.addEventListener('scroll', position);
  }
  function search() {
    const form=$('.search__form'); if(!form) return;
    const input=$('input',form); const results=document.createElement('div'); results.className='search-results'; results.setAttribute('aria-live','polite'); form.after(results);
    input.name='q'; form.action='category.html'; input.placeholder='מה תרצו להדפיס?'; input.setAttribute('enterkeyhint','search');
    const submit=document.createElement('button');submit.type='submit';submit.className='search-submit';submit.textContent='חיפוש'; $('button',form).before(submit);
    $('.search__popular', form.parentElement)?.remove();
    liveSearch(form, input, results);
    const drawerForm = $('.drawer__search'), nav = $('.drawer__nav');
    if (drawerForm) { const box = document.createElement('div'); box.className = 'search-results search-results--drawer'; box.setAttribute('aria-live','polite'); drawerForm.after(box); liveSearch(drawerForm, $('input', drawerForm), box, {idle: false, onTyping: typing => { if (nav) nav.hidden = typing; }}); }
    $$('.hv-search').forEach(form => inlineSearch($('input', form), {form}));
  }
  // All products, recommended order: the featured products of every category first, then one product from each
  // category in turn, so the first screen shows the whole range rather than 12 mugs; add-ons go last.
  function mixed(list) {
    const rank=p=>p.design===false?3:p.featured?0:p.badge==='best'?1:2;
    const groups=CATEGORIES.map(c=>list.filter(p=>p.category===c.id).sort((a,b)=>rank(a)-rank(b))).filter(g=>g.length);
    const known=new Set(CATEGORIES.map(c=>c.id)),other=list.filter(p=>!known.has(p.category)),out=[];
    for(let i=0;out.length<list.length-other.length;i++)for(const g of groups)if(g[i])out.push(g[i]);
    const addons=out.filter(p=>p.design===false),lead=out.filter(p=>p.category==='print').slice(0,4);
    return [...lead,...out.filter(p=>p.design!==false&&!lead.includes(p)),...other,...addons];
  }
  function categoryPage() {
    const names=Object.fromEntries(CATEGORIES.map(c=>[c.id,c.name]));
    let category=names[params.get('category')]?params.get('category'):'';markNav(category==='print'?'print':'gifts'); let query=params.get('q')||''; let shown=12; if(query)remember(query);
    const O=window.DR_OCCASIONS; const startOccasion=O?.byId(params.get('occasion'))?.id||'';
    const grid=$('.plp__main .grid'); const subcats=$('.subcats'); const crumb=$('.crumbs [aria-current]');
    let titled=false;
    const heading=()=>{const c=CATEGORIES.find(x=>x.id===category);const occ=!c&&O?.byId(($$('[data-occasion]:checked')[0]||{}).value||startOccasion);const title=query&&!c?`חיפוש: ״${meant(query)}״`:occ?`מתנות ל${occ.name}`:c?.name||'כל המוצרים';$('.plp-head h1').textContent=params.has('favorites')?'מועדפים':title;$('.plp-head .lead').textContent=query&&!c?'':occ?O.countdown(occ)||'':'';if(crumb)crumb.textContent=c?.name||(query?'חיפוש':occ?occ.name:'כל המוצרים');const allLink=$('.crumbs a[href="category.html"]');if(allLink){const hide=!c&&!query&&!occ;allLink.hidden=hide;if(allLink.nextElementSibling?.tagName==='svg')allLink.nextElementSibling.style.display=hide?'none':'';}if(titled)document.title=`${title} | דפוס ראובן`;titled=true;
      const strip=$('.plp-head__strip');if(strip){const pool=occ&&!c?occ.ids.map(currentProduct).filter(Boolean):catalog.filter(p=>(!category||p.category===category)&&(p.featured||p.badge));const pics=category?pool.slice(0,3):pool.filter((p,i,a)=>a.findIndex(q=>q.category===p.category)===i).slice(0,3);const fallback=catalog.filter(p=>!category||p.category===category);$$('img',strip).forEach((img,i)=>{const p=pics[i]||fallback[i];if(p){img.src=cardImage(p,360)||p.image;img.hidden=false;}else img.hidden=true;});}};
    subcats.removeAttribute('data-choice-group');subcats.innerHTML=[['','הכל'],...Object.entries(names)].map(([id,name])=>`<button class="pill" data-category="${id}" aria-pressed="${id===category}">${name}<small>${catalog.filter(p=>!id||p.category===id).length}</small></button>`).join('');
    const bar=$('.plp-bar')||document.createElement('div');bar.className='plp-bar';const filterBtn=$('.toolbar__filter');[...filterBtn.childNodes].find(n=>n.nodeType===3&&n.textContent.trim()==='סינון')?.replaceWith(Object.assign(document.createElement('span'),{innerHTML:'סינון<span class="and-sort"> ומיון</span>'}));bar.append(filterBtn,subcats);if(!bar.isConnected)$('.plp__main').prepend(bar);
    if(query)document.body.classList.add('plp--query');
    const stuck=()=>bar.classList.toggle('is-stuck',bar.getBoundingClientRect().top<=parseFloat(getComputedStyle(bar).top)+1&&scrollY>0);addEventListener('scroll',stuck,{passive:true});
    const searchInput=document.createElement('input'); searchInput.type='search';searchInput.className='input catalog-search';searchInput.placeholder='חיפוש לפי שם מוצר או מספר קטלוגי';searchInput.setAttribute('aria-label','חיפוש במוצרים');searchInput.value=query;$('.toolbar__end').prepend(searchInput);
    const filterBody=$('.filters__body');
    const occasionsIn=list=>(O?O.ordered():[]).map(o=>[o,list.filter(p=>o.ids.includes(p.id)).length]).filter(([,n])=>n);
    function buildFilters(){
      const inCategory=catalog.filter(p=>!category||p.category===category);
      const types=category?[...new Set(inCategory.map(p=>p.subtype))]:[];
      const audiences=[...new Set(inCategory.flatMap(p=>p.audience))].map(a=>[a,inCategory.filter(p=>p.audience.includes(a)).length]);
      const fresh=inCategory.filter(p=>p.badge==='new').length,prices=inCategory.map(p=>p.price),low=Math.floor(Math.min(...prices)),high=Math.ceil(Math.max(...prices));
      filterBody.innerHTML=`<details class="fgroup fgroup--sort" open><summary>מיון<svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="fgroup__body sort-picks">${[...sort.options].map(o=>`<button type="button" class="pill pill--sm" data-sort-pick="${o.value}" aria-pressed="${o.value===sort.value}">${o.textContent}</button>`).join('')}</div></details>${types.length>1?`<details class="fgroup" open><summary>סוג המוצר<svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="fgroup__body checks">${types.map(t=>`<label class="check"><input type="checkbox" value="${escape(t)}" data-type><span>${escape(t)}</span><small>${inCategory.filter(p=>p.subtype===t).length}</small></label>`).join('')}</div></details>`:''}${occasionsIn(inCategory).length?`<details class="fgroup" open><summary>לאיזה אירוע<svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="fgroup__body checks">${occasionsIn(inCategory).map(([o,n])=>`<label class="check"><input type="checkbox" value="${o.id}" data-occasion ${o.id===startOccasion?'checked':''}><span>${escape(o.name)}</span><small>${n}</small></label>`).join('')}</div></details>`:''}${audiences.length?`<details class="fgroup"><summary>מתאים ל<svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="fgroup__body checks">${audiences.map(([a,n])=>`<label class="check"><input type="checkbox" value="${escape(a)}" data-audience><span>${escape(a)}</span><small>${n}</small></label>`).join('')}</div></details>`:''}<details class="fgroup" open><summary>טווח מחיר<svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="fgroup__body price-inputs"><label>מ־<input type="number" inputmode="numeric" min="0" max="9999" placeholder="${low}" id="price-min" aria-label="מחיר מינימום בשקלים"></label><label>עד<input type="number" inputmode="numeric" min="0" max="9999" placeholder="${high}" id="price-max" aria-label="מחיר מקסימום בשקלים"></label></div></details><label class="toggle"${fresh?'':' hidden'}><span>רק חדשים בקטלוג<small>${fresh} מוצרים</small></span><input type="checkbox" id="only-new"><span class="toggle__ui"></span></label>`;
    }
    // the print groups' switch scrolls to its group (below the sticky header)
    grid.addEventListener('click',e=>{const a=e.target.closest('.plp-jump a');if(!a)return;e.preventDefault();$(a.getAttribute('href'))?.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'start'});});
    const applied=$('.applied'); const sort=$('#sort');sort.innerHTML='<option value="recommended">מומלצים</option><option value="new">חדשים קודם</option><option value="low">מחיר: מהנמוך לגבוה</option><option value="high">מחיר: מהגבוה לנמוך</option><option value="name">שם המוצר</option>';
    const clear=()=>{$$('[data-type],[data-audience],[data-occasion]').forEach(c=>c.checked=false);$('#price-min').value='';$('#price-max').value='';$('#only-new').checked=false;shown=12;render();};
    function render() {
      const types=$$('[data-type]:checked').map(el=>el.value); const groups=$$('[data-audience]:checked').map(el=>el.value); const onlyNew=$('#only-new').checked; const occasions=$$('[data-occasion]:checked').map(el=>O.byId(el.value)).filter(Boolean);
      const min=Number($('#price-min').value||0),max=Number($('#price-max').value||9999)||9999;
      const q=meant(query);let products=catalog.filter(p=>(!category||p.category===category)&&matches(p,q)&&(!types.length||types.includes(p.subtype))&&(!groups.length||groups.some(g=>p.audience.includes(g)))&&(!occasions.length||occasions.some(o=>o.ids.includes(p.id)))&&(!onlyNew||p.badge==='new')&&p.price>=min&&p.price<=max);
      if(query&&sort.value==='recommended')products=ranked(products,q);
      else if(!category&&sort.value==='recommended')products=mixed(products);
      if(sort.value==='new')products=[...products.filter(p=>p.badge==='new'),...products.filter(p=>p.badge!=='new')];if(sort.value==='low')products.sort((a,b)=>a.price-b.price);if(sort.value==='high')products.sort((a,b)=>b.price-a.price);if(sort.value==='name')products.sort((a,b)=>a.name.localeCompare(b.name,'he'));
      // design and print: the products in four groups (a simcha, the holidays, notices, a business), each product in the
      // group of its first audience, with a switch at the top; search, filters and paging are left out until the visitor
      // searches or filters
      const printView=category==='print'&&!query&&sort.value==='recommended'&&!(types.length+groups.length+occasions.length+Number(onlyNew)+Number(min>0||max<9999));
      document.body.classList.toggle('plp--print',printView);
      const PRINT_ORDER=['wedding-invitations','simcha-invitations','bentchers','souvenir-prayers','thank-you-cards','event-menus','seating-cards','cream-invitations','table-numbers','welcome-sign','event-signs','greeting-cards','stickers','mazal-tov-notice','death-notice','business-cards','magnets','letterhead','business-envelopes','flyers','invoice-pads','logo-design'],at=p=>{const i=PRINT_ORDER.indexOf(p.id);return i<0?99:i;};
      if(printView){const sets=[['simcha','לשמחות','לשמחות'],['holidays','לחגים','לחגים'],['notices','מודעות','לקהילה'],['biz','לעסק','לעסק']].map(([id,title,aud])=>[id,title,products.filter(p=>(p.audience[0]||'לעסק')===aud).sort((a,b)=>at(a)-at(b))]).filter(([,,list])=>list.length);
        const soon=O&&O.ordered().find(o=>['hanukkah','purim','pesach','rosh-hashana'].includes(o.id)&&O.countdown(o));
        grid.innerHTML=`<nav class="plp-jump" aria-label="מוצרי הדפוס">${sets.map(([id,title,list])=>`<a class="pill" href="#g-${id}">${title}<small>${list.length}</small></a>`).join('')}</nav>${sets.map(([id,title,list])=>`<h2 class="plp-group" id="g-${id}">${title}${id==='holidays'&&soon?`<a class="plp-group__soon" href="category.html?occasion=${soon.id}">${escape(soon.name)} ${escape(O.countdown(soon))}</a>`:''}</h2>${list.map(card).join('')}`).join('')}`;}
      else grid.innerHTML=products.length ? products.slice(0,shown).map(card).join('') : `<div class="store-empty store-empty--wide"><h2>${query?`לא מצאנו את ״${escape(query)}״`:'אין מוצרים שמתאימים לסינון'}</h2><p>${query?'נסו מילה אחרת או בדקו את האיות. אם אתם צריכים משהו שלא מופיע כאן, כתבו לנו ונבדוק אם אפשר להדפיס אותו.':'נסו להסיר חלק מהסינון.'}</p>${query?`<div class="store-empty__try">${POPULAR.slice(0,6).map(x=>`<a class="pill pill--sm" href="category.html?q=${encodeURIComponent(x)}">${escape(x)}</a>`).join('')}</div>`:''}<div class="store-empty__actions">${query?`<a class="btn btn--primary" href="https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`שלום, אפשר להדפיס אצלכם ${query}?`)}" target="_blank" rel="noopener"><svg class="i i--sm"><use href="#i-whatsapp"/></svg>שאלו אותנו בוואטסאפ</a>`:''}<button class="btn btn--ghost" type="button" data-clear-all>ניקוי החיפוש והסינון</button></div></div>`;
      if(!products.length)$('[data-clear-all]',grid).onclick=()=>{query='';searchInput.value='';clear();heading();};
      $('.toolbar__count').innerHTML=`<b>${products.length}</b> מוצרים`;
      const count=types.length+groups.length+occasions.length+Number(onlyNew)+Number(min>0||max<9999);$('.toolbar__badge').textContent=count;$('.toolbar__badge').hidden=!count;
      $('.filters__foot [data-close]').textContent=`להציג ${products.length} מוצרים`;
      $$('[data-sort-pick]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sortPick===sort.value)));
      applied.innerHTML=[...occasions.map(o=>`<button class="pill pill--sm" data-remove="${o.id}">${escape(o.name)} ×</button>`),...types.map(t=>`<button class="pill pill--sm" data-remove="${escape(t)}">${escape(t)} ×</button>`),...groups.map(g=>`<button class="pill pill--sm" data-remove="${escape(g)}">${escape(g)} ×</button>`),onlyNew?'<button class="pill pill--sm" data-remove-new>חדשים ×</button>':''].join('')+(count?'<button class="applied__clear">ניקוי הסינון</button>':'');
      $('.applied__clear')?.addEventListener('click',()=>morph(grid,clear));$$('[data-remove]',applied).forEach(b=>b.onclick=()=>{$$('[data-type],[data-audience],[data-occasion]').filter(c=>c.value===b.dataset.remove).forEach(c=>c.checked=false);morph(grid,()=>{heading();render();});});$('[data-remove-new]',applied)?.addEventListener('click',()=>{$('#only-new').checked=false;morph(grid,render);});
      $('.loadmore').hidden=!products.length;$('.loadmore p').textContent=`מוצגים ${Math.min(shown,products.length)} מתוך ${products.length} מוצרים`;
      $('.loadmore__bar span').style.width=`${products.length?Math.min(shown/products.length,1)*100:0}%`;$('.loadmore button').hidden=shown>=products.length;
      $$('[data-category]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.category===category));b.classList.toggle('is-active',b.dataset.category===category);});
      // a search: each category pill counts what matches, and the empty ones step aside
      const hits=q?catalog.filter(p=>matches(p,q)):null;$$('.subcats [data-category]').forEach(b=>{const n=hits?hits.filter(p=>!b.dataset.category||p.category===b.dataset.category).length:catalog.filter(p=>!b.dataset.category||p.category===b.dataset.category).length;const small=$('small',b);if(small)small.textContent=n;b.hidden=!!hits&&!n&&b.dataset.category!==category;});
      const url=new URL(location.href);if(category)url.searchParams.set('category',category);else url.searchParams.delete('category');if(query)url.searchParams.set('q',query);else url.searchParams.delete('q');if(occasions.length===1)url.searchParams.set('occasion',occasions[0].id);else url.searchParams.delete('occasion');history.replaceState(null,'',url);
      document.body.classList.toggle('plp--query', Boolean(query));
      wishlist();
    }
    // Category switches paint the new cards immediately, without a blank/fading entrance.
    subcats.addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(!b||b.dataset.category===category)return;category=b.dataset.category;shown=12;heading();buildFilters();render();
      const top=grid.getBoundingClientRect().top+scrollY-bar.offsetHeight-(parseFloat(getComputedStyle(bar).top)||0)-18;if(scrollY>top)scrollTo({top,behavior:'instant'});
      b.scrollIntoView({block:'nearest',inline:'center'});});
    // Ticking a box animates the grid; typing (prices, search) and the phone filter sheet, which covers the grid, update at once.
    filterBody.addEventListener('input',e=>{shown=12;const update=()=>{if(e.target.matches('[data-occasion]'))heading();render();};e.target.matches('[type="checkbox"]')&&!$('.filters.is-open')?morph(grid,update):update();});sort.addEventListener('change',()=>morph(grid,render));filterBody.addEventListener('click',e=>{const b=e.target.closest('[data-sort-pick]');if(!b)return;sort.value=b.dataset.sortPick;shown=12;render();});$('.filters__foot .btn--ghost').onclick=clear;
    inlineSearch(searchInput, {onSubmit: q => { query=q;category='';shown=12;heading();buildFilters();render(); }, onClear: () => { query='';shown=12;heading();render(); }});
    $('.loadmore button').onclick=()=>{const from=$$('.pcard',grid).length;shown+=12;render();if(!reduceMotion)$$('.pcard',grid).slice(from).forEach((c,i)=>{c.style.setProperty('--i',Math.min(i,8));c.classList.add('is-arriving');});};
    heading();buildFilters();if(['new','low','high','name'].includes(params.get('sort')))sort.value=params.get('sort');if(params.get('sort')==='new'){$('#only-new').checked=true;$('.plp-head h1').textContent='חדש בקטלוג';}render();$('.subcats [aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'center'});
  }
  // Clothing sizes (2–18, S–3XL, baby months) show as small buttons in groups, with the price once per group
  // when it is the same; other sizes keep the full rows with a price on each.
  function sizePicker(product, options) {
    const label=`<p class="opt__label">בחרו ${escape(product.sizeLabel||'גודל')}</p>`;
    if(product.sizeLabel!=='מידה') return `<div class="opt">${label}<div class="choices choices--sizes" id="product-sizes">${product.sizes.map(z=>`<button class="choice" type="button" data-size="${z.id}" aria-pressed="${z.id===options.size}"><span>${bidi(z.label)}</span><small>${currency(z.price)}</small></button>`).join('')}</div></div>`;
    const prefix=product.sizes.every(z=>z.label.startsWith('מידה '))?'מידה ':'';
    const groupOf=z=>{const v=z.label.slice(prefix.length);return /^\d+$/.test(v)?'ילדים ונוער':/^(\d?X*[SML])$/i.test(v)?'מבוגרים':'';};
    const groups=[];for(const z of product.sizes){const g=groupOf(z),last=groups.at(-1);if(last&&last.name===g)last.items.push(z);else groups.push({name:g,items:[z]});}
    return `<div class="opt">${label}<div class="size-groups" id="product-sizes">${groups.map(g=>{const same=g.items.every(z=>z.price===g.items[0].price);return `<div class="size-group">${g.name||same?`<p class="size-group__head">${g.name?`<span>${g.name}</span>`:''}${same?`<b>${currency(g.items[0].price)}</b>`:''}</p>`:''}<div class="size-chips">${g.items.map(z=>`<button class="size-chip" type="button" data-size="${z.id}" aria-pressed="${z.id===options.size}" aria-label="${escape(z.label)}${same?'':`, ${currency(z.price)}`}">${bidi(z.label.slice(prefix.length))}${same?'':`<small>${currency(z.price)}</small>`}</button>`).join('')}</div></div>`;}).join('')}</div></div>`;
  }
  /* ---------- design-and-print products (business cards, flyers, invitations, thank-you cards): options, packs, three ways to design ----------
     Priced per pack like lib/printshop.mjs on the server. The ready templates are drawn by print-templates.js: the
     same drawing is the live preview and, when added to the cart, the 300 dpi print files that go with the order. */
  const PRINT_METHOD = {template: 'עיצוב מוכן', upload: 'הקובץ שלכם', custom: 'עיצוב אישי'};
  const PRINT_STYLES = ['נקי ומודרני', 'אלגנטי', 'צבעוני', 'קלאסי'];
  // a saved choice that is no longer offered (a draft from before a catalog change) falls back to the default
  const printOptions = (p, o = {}) => Object.fromEntries(p.print.groups.map(g => [g.id, g.choices.some(c => c.id === o?.[g.id]) ? o[g.id] : p.print.defaults[g.id]]));
  const printKey = (p, o) => p.print.priceBy.map(g => { const c = p.print.groups.find(x => x.id === g).choices.find(x => x.id === o[g]); return c ? c.price || c.id : ''; }).join('|');
  const printTotal = (p, o, q) => p.print.prices[printKey(p, o)]?.[String(q)] ?? null;
  const printLabels = (p, o = {}) => p.print.groups.map(g => { const c = g.choices.find(x => x.id === (o[g.id] ?? p.print.defaults[g.id])); return c?.text || c?.label; }).filter(Boolean);
  const cm = n => String(Math.round(n * 10) / 10);
  // what a customer's own file looks like: page size against the product (with or without 3 mm bleed), quality, sides
  async function inspectPrintFile(file, size, bleed, sides) {
    const checks = [], near = (a, b, tol) => Math.abs(a - b) <= tol;
    const fits = (w, h, tol) => [[size.w, size.h, 'trim'], [size.w + 2 * bleed, size.h + 2 * bleed, 'bleed']].find(([a, b]) => (near(w, a, tol) && near(h, b, tol)) || (near(w, b, tol) && near(h, a, tol)))?.[2];
    let pages = 1, image = null;
    if (file.type === 'application/pdf') {
      const text = new TextDecoder('latin1').decode(await file.slice(0, Math.min(file.size, 6e6)).arrayBuffer());
      const box = /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/.exec(text);
      pages = Math.max(1, (text.match(/\/Type\s*\/Page(?!s)/g) || []).length);
      if (box) {
        const w = (box[3] - box[1]) / 72 * 2.54, h = (box[4] - box[2]) / 72 * 2.54, fit = fits(w, h, .15);
        checks.push(fit ? [true, `${cm(w)}×${cm(h)} ס״מ${fit === 'bleed' ? ', כולל שוליים לחיתוך' : ''}`] : [false, `${cm(w)}×${cm(h)} ס״מ, לא בגודל של המוצר`]);
        if (fit === 'trim') checks.push([false, 'בלי שוליים לחיתוך']);
      }
    } else {
      image = await new Promise(res => { const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); img.src = URL.createObjectURL(file); });
      if (!image) throw new Error(`${file.name}: לא ניתן לקרוא את הקובץ`);
      const w = image.naturalWidth, h = image.naturalHeight, ratio = w / h;
      const trim = size.w / size.h, full = (size.w + 2 * bleed) / (size.h + 2 * bleed);
      const fit = [trim, 1 / trim].some(r => near(ratio, r, r * .03)) ? 'trim' : [full, 1 / full].some(r => near(ratio, r, r * .03)) ? 'bleed' : null;
      checks.push(fit ? [true, fit === 'bleed' ? 'הפרופורציה מתאימה, כולל שוליים לחיתוך' : 'הפרופורציה מתאימה'] : [false, 'הפרופורציה שונה מהמוצר']);
      const dpi = Math.min(Math.max(w, h) / (Math.max(size.w, size.h) / 2.54), Math.min(w, h) / (Math.min(size.w, size.h) / 2.54));
      checks.push(dpi >= 280 ? [true, 'איכות מצוינת להדפסה'] : dpi >= 200 ? [true, 'איכות טובה להדפסה'] : [false, 'איכות נמוכה לגודל הזה']);
    }
    return {pages, image, checks};
  }
  // the print palettes' colours by name (a swatch says what it is to a screen reader and beside the swatches)
  const COLOR_NAMES = {'#A8844F': 'זהב', '#9C1C5B': 'בורדו', '#5E7F64': 'ירוק זית', '#1F3A5F': 'כחול כהה', '#1F2A37': 'שחור', '#0072A8': 'כחול', '#CC0077': 'מגנטה',
    '#0B3954': 'כחול לילה', '#1E7F4E': 'ירוק', '#E3A400': 'חרדל', '#7A1F3D': 'יין', '#8C6A3F': 'חום', '#2F5D50': 'ירוק בקבוק', '#6E1E2E': 'בורדו כהה', '#B0243A': 'אדום רימון', '#1F4E8C': 'כחול עמוק', '#000000': 'שחור'};
  const colorName = (hex, i) => COLOR_NAMES[String(hex || '').toUpperCase()] || `צבע ${i + 1}`;
  // the menu marks "עיצוב ודפוס" on its category and its product pages
  // the menu's own section lights up: design and print, or the gifts
  const markNav = id => { $$('.nav__link.is-current').forEach(a=>{a.classList.remove('is-current');a.removeAttribute('aria-current');}); const link=$(`.nav__link[data-nav="${id}"]`); if(link)link.classList.add('is-current'); };
  const markPrintNav = () => markNav('print');
  function printPage(product, editing) {
    markPrintNav();
    const P = product.print, R = window.DR_PRINT, pdp = $('.pdp');
    // the logo is graphic work only: no print preview, no packs, priced by the hour
    const only = !!P.designOnly;
    const draftKey = `print-draft-${product.id}`, saved = editing?.printState || (editing ? null : read(draftKey, null));
    const state = {method: only ? 'custom' : 'template', template: P.templates[0]?.id, color: P.palette[0], fields: {}, touched: false, logo: null, uploads: [], style: '', brief: '', files: [], side: 'front',
      options: printOptions(product), quantity: P.defaults.quantity, ...(saved || {})};
    if (editing) { state.options = printOptions(product, editing.options); state.quantity = editing.quantity; }
    state.options = printOptions(product, state.options); if (P.quantities && !P.quantities.includes(state.quantity)) state.quantity = P.defaults.quantity;
    const ahead = (f, o = state.options) => (f.valueBy ? f.values?.[o[f.valueBy]] : f.value) || '';
    if (!saved && !editing && window.DR_OCCASIONS) for (const g of P.groups) {
      const dated = g.choices.filter(c => c.heb).map(c => [c.id, window.DR_OCCASIONS.nextDate({heb: c.heb})]).filter(([, d]) => d).sort((a, b) => a[1] - b[1]);
      if (dated.length) state.options[g.id] = dated[0][0];
    }
    // a field that belongs to some of a group's choices only (the groom and bride apart in a haredi wording)
    const visible = (f, o = state.options) => !f.showIf || (f.showIf.in ? f.showIf.in.includes(o[f.showIf.group]) : !f.showIf.not.includes(o[f.showIf.group]));
    if (!saved?.fields) state.fields = Object.fromEntries(P.fields.map(f => [f.id, ahead(f)]).filter(([, v]) => v));
    // a choice may bring another group's choice with it (a brit brings מזמור לתודה) unless that one was changed by hand;
    // the texts that follow a changed group follow it, unless the customer wrote their own
    const pick = (group, choice) => {
      const before = {...state.options}, of = (g, c) => P.groups.find(x => x.id === g)?.choices.find(x => x.id === c);
      state.options[group] = choice;
      const was = of(group, before[group])?.also || {};
      for (const [g, c] of Object.entries(of(group, choice)?.also || {})) if (before[g] === was[g] && of(g, c)) state.options[g] = c;
      for (const f of P.fields) if (f.valueBy && state.options[f.valueBy] !== before[f.valueBy] && (!state.fields[f.id] || state.fields[f.id] === ahead(f, before))) state.fields[f.id] = ahead(f);
      return before;
    };
    // a link may choose for the customer (the souvenirs page opens the brit's: ?event=brit)
    if (!editing) for (const g of P.groups) { const v = params.get(g.id); if (v && v !== state.options[g.id] && g.choices.some(c => c.id === v)) pick(g.id, v); }
    if (!P.templates.some(t => t.id === state.template)) state.template = P.templates[0]?.id;
    if (only) state.method = 'custom';
    if (!P.palette.includes(state.color)) state.color = P.palette[0];
    // a holiday card opens in its holiday's colour (Hanukkah blue)
    if (!saved && !editing) { const tone = P.groups.map(g => g.choices.find(c => c.id === state.options[g.id])?.color).find(Boolean); if (tone && P.palette.includes(tone)) state.color = tone; }
    if (P.suite && !saved && !editing) {
      const others = P.suite.ids.filter(id => id !== product.id);
      const src = cart.filter(l => others.includes(l.productId) && l.printState?.method === 'template').map(l => l.printState).at(-1)
        || others.map(id => read(`print-draft-${id}`, null)).find(d => d?.touched && d.method === 'template');
      if (src) {
        const f = src.fields || {}, set = {};
        const from = {names: f.names || f.name, name: f.name || f.names, signature: f.names || f.name, event: f.names || f.name, date: f.date};
        for (const field of P.fields) { if (field.type === 'check' || field.type === 'pick' || field.perUnit || field.valueBy) continue; const v = f[field.id] || from[field.id]; if (v) set[field.id] = v; }
        Object.assign(state.fields, set); state.set = Object.keys(set);
        if (P.imageLabel && src.logo?.ref && !state.logo) state.logo = {ref: src.logo.ref, name: src.logo.name};
        if (P.palette.includes(src.color)) state.color = src.color;
        if (P.templates.some(t => t.id === src.template)) state.template = src.template;
        if ((P.fonts || []).some(x => x.id === src.font)) state.font = src.font;
      }
    }
    // a name typed on the home page arrives in the product's own name field (over a set's carried names)
    const sentName = !editing && new URLSearchParams(location.search).get('name')?.trim().slice(0, 40);
    if (sentName) { const f = P.fields.find(x => ['names', 'name', 'signature'].includes(x.id) && visible(x)); if (f) { state.fields[f.id] = sentName; state.touched = true; } }
    const images = new Map();
    const imageOf = (ref, local) => { const key = ref.id; if (!images.has(key)) { const img = new Image(); img.onload = () => { paint(); if (big?.open) paintBigCanvas(); }; img.src = local || fileUrl(ref); images.set(key, img); } return images.get(key); };
    const sizeChoice = () => P.groups.find(g => g.id === 'size').choices.find(c => c.id === state.options.size);
    const size = () => { const c = sizeChoice(); return {w: c.w, h: c.h}; };
    const templateOk = () => !P.templateSizes || P.templateSizes.includes(state.options.size);
    const twoSided = () => state.options.sides ? state.options.sides === '2' : P.sides === 2;
    const H = () => window.DR_HEBDATE;
    const choiceOf = id => P.groups.find(g => g.id === id)?.choices.find(c => c.id === state.options[id]);
    // coloured copies of a pad (white original, pink and yellow copies) lie behind the page
    const stack = () => P.groups.map(g => choiceOf(g.id)?.stack).find(Boolean) || null;
    const fontOf = () => (P.fonts || []).find(x => x.id === state.font) || null;
    // gold foil on the names: the metallic gold on screen, with a band of light passing over it now and then
    let shine = .35;
    const foilOn = () => !!state.foil && !!P.extras?.foil && state.method === 'template';
    // a design under the mouse is tried on the paper until the mouse leaves it
    let previewT = '';
    const draw = extra => ({product: P.renderer, variant: product.id, size: size(), template: previewT || state.template, color: state.color, logo: logoImg(), font: fontOf(), foil: foilOn() ? {shine, all: state.foil === 'all'} : null, body: state.body || '',
      tone: P.paperTone || (extra.side === 'back' ? stack()?.[0] : null), options: state.options, shape: sizeChoice()?.shape || '',
      labels: Object.fromEntries(P.groups.map(g => [g.id, choiceOf(g.id)?.text || choiceOf(g.id)?.label || ''])), ...extra});
    const logoImg = () => state.logo ? imageOf(state.logo.ref, state.logo.local) : null;
    // what the preview draws: the customer's own text, and in every field still empty its sample, faded
    // (print-templates.js draws a marked text at a third of its ink; the print file only ever gets clean())
    const GHOST = '\u2063';
    const listField = P.fields.find(f => f.perUnit);
    const listLines = () => String(state.fields[listField?.id] || '').split('\n').map(l => l.trim()).filter(Boolean);
    let spot = '';
    const fieldDef = id => P.fields.find(f => f.id === id);
    const shown = (useSpot = true) => Object.fromEntries(P.fields.map(f => {
      const v = state.fields[f.id], has = String(v ?? '').trim() !== '';
      if (!visible(f)) return [f.id, ''];
      if (f.type === 'check' || f.type === 'pick') return [f.id, v || ''];
      // the field being typed in stands out: every other filled line is drawn faded while it has the focus (layout unchanged)
      if (useSpot && spot && f.id !== spot && has && !f.perUnit) return [f.id, (R.DIM || GHOST) + v];
      if (f.perUnit && has) { const lines = listLines(); return [f.id, lines[Math.min(state.guest || 0, lines.length - 1)] || '']; }
      const sample = f.samples?.[state.options[f.sampleBy]] || f.sample;
      return [f.id, has ? v : sample ? GHOST + sample : ''];
    }));
    const clean = () => Object.fromEntries(Object.entries(state.fields).filter(([k]) => { const f = P.fields.find(x => x.id === k); return !f || visible(f); }).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
    const snapshot = () => ({method: state.method, template: state.template, color: state.color, font: state.font || '', foil: state.foil || false, body: state.body || '', addressing: !!state.addressing, addresses: state.addresses || '', fields: state.fields, touched: state.touched, ...(state.set ? {set: state.set} : {}), ...(state.colorPicked ? {colorPicked: true} : {}), logo: state.logo && {ref: state.logo.ref, name: state.logo.name},
      uploads: state.uploads.map(({ref, name, type, checks, pages}) => ({ref, name, type, checks, pages})), style: state.style, brief: state.brief, files: state.files.map(({ref, name, type}) => ({ref, name, type})), options: state.options, quantity: state.quantity});
    const keep = () => { remember(); if (!editing) try { write(draftKey, snapshot()); } catch {} };
    const undoStack = [], redoStack = [];
    let undoTimer = 0, restoring = false;
    const look = () => JSON.stringify({template: state.template, color: state.color, font: state.font || '', foil: state.foil || false, body: state.body || '', fields: state.fields, options: state.options});
    let lastLook = look();
    function remember() {
      if (restoring) return;
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { const now = look(); if (now === lastLook) return; undoStack.push(lastLook); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; lastLook = now; syncUndo(); }, 450);
    }
    function stepBack(from, to) {
      clearTimeout(undoTimer); if (look() !== lastLook) { undoStack.push(lastLook); lastLook = look(); redoStack.length = 0; }
      if (!from.length) return;
      to.push(lastLook); lastLook = from.pop();
      const o = JSON.parse(lastLook);
      Object.assign(state, {template: o.template, color: o.color, font: o.font, foil: o.foil, body: o.body, fields: {...o.fields}, options: {...o.options}});
      restoring = true; keep(); restoring = false; all(); syncUndo(); settle();
    }
    const syncUndo = () => { const u = $('[data-pp-undo]', pdp), r = $('[data-pp-redo]', pdp); if (u) u.disabled = !undoStack.length && look() === lastLook; if (r) r.disabled = !redoStack.length; };
    document.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.target.matches?.('input, textarea, select, [contenteditable]') || $('.pp-big[open]')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); stepBack(undoStack, redoStack); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); stepBack(redoStack, undoStack); }
    });
    if (!templateOk() && state.method === 'template') state.method = 'upload';

    pdp.classList.remove('is-loading'); pdp.classList.add('pdp--print');
    pdp.innerHTML = `<div class="pp-top"><p class="info__cat"><a href="category.html?category=print">עיצוב ודפוס</a></p>
        <h1 class="info__title">${escape(product.name)}</h1>
        ${only ? '' : '<div class="pp-tabs" role="group" aria-label="תצוגה"><button type="button" data-pp-view="design" aria-pressed="true">העיצוב שלכם</button><button type="button" data-pp-view="photo" aria-pressed="false">בתמונה</button></div>'}</div>
      <div class="pp-stage-col"><div class="pp-stage${only ? ' pp-stage--art' : ''}" data-pp-stage>${only ? `<img class="pp-stage__art${/[.]webp$/.test(product.image) ? ' pp-stage__art--photo' : ''}" src="${escape(product.image)}" alt="">` : `
        <div class="pp-view" role="group" aria-label="תצוגה"><button type="button" data-pp-view="design" aria-pressed="true">העיצוב שלכם</button><button type="button" data-pp-view="photo" aria-pressed="false">בתמונה</button></div>
        <canvas class="pp-scene" data-pp-scene role="img" aria-label="העיצוב שלכם בתמונה" hidden></canvas>
        ${/[.]webp$/.test(product.image) ? `<img class="pp-photo" data-pp-photo src="${escape(thumb(product))}" srcset="${escape(thumb(product))} 480w, ${escape(product.image)} 960w" sizes="(min-width: 1000px) 560px, 100vw" alt="${escape(product.name)}" loading="lazy" hidden><div class="pp-photo-dots" data-pp-dots hidden><button type="button" data-pp-photo-i="scene" aria-label="העיצוב שלכם" aria-pressed="true"></button>${P.suite && P.renderer !== 'welcome' ? '<button type="button" data-pp-photo-i="suite" aria-label="הסט שלכם" aria-pressed="false"></button>' : ''}${(product.photos || []).map((src, i) => `<button type="button" data-pp-photo-i="${i}" aria-label="תמונה ${i + 1}" aria-pressed="false"></button>`).join('')}</div>` : ''}
        <div class="pp-flip" role="group" aria-label="צד" data-pp-flip hidden><button type="button" data-side="front">${escape(P.sideLabels[0])}</button><button type="button" data-side="back">${escape(P.sideLabels[1])}</button></div>
        <div class="pp-env" data-pp-env hidden aria-hidden="true"></div><div class="pp-sheets" data-pp-sheets aria-hidden="true"></div>
        <div class="pp-paper" data-pp-paper><canvas data-pp-canvas aria-label="תצוגה של ${escape(product.name)}" aria-describedby="pp-sr"></canvas></div>
        <span class="pp-scale" data-pp-scale></span>
        <p class="sr-only" id="pp-sr" data-pp-sr></p>
        <div class="pp-pager" data-pp-pager hidden><button type="button" data-guest="-1" aria-label="הכרטיס הקודם"><svg class="i i--sm"><use href="#i-chev-right"/></svg></button><span data-pp-guest aria-live="polite"></span><button type="button" data-guest="1" aria-label="הכרטיס הבא"><svg class="i i--sm"><use href="#i-chev-left"/></svg></button></div>
        <button type="button" class="pp-full" data-pp-full><svg class="i i--sm"><use href="#i-pen"/></svg><span data-pp-full-text>עריכה במסך מלא</span></button>`}</div>${only ? '' : '<aside class="pp-summary" data-pp-summary aria-label="ההזמנה שלכם"></aside>'}</div>
      <div class="pp-info">
        ${only ? `<section class="pp-step"><h2><span aria-hidden="true">1</span>מה מעצבים</h2><div class="pp-groups" data-pp-options></div></section>
        <section class="pp-step" data-pp-design></section>` : `<section class="pp-step"><h2><span aria-hidden="true">1</span>איך תרצו לעצב?</h2><div class="pp-ways" role="group" aria-label="איך תרצו לעצב" data-pp-ways></div></section>
        <section class="pp-step" data-pp-design></section>
        <section class="pp-step pp-step--fold" data-pp-fold><h2><span aria-hidden="true">3</span>אפשרויות</h2><button type="button" class="pp-fold" data-pp-fold-btn aria-expanded="false" aria-controls="pp-options-${escape(product.id)}"><span data-pp-sum></span><b>שינוי</b></button><div class="pp-groups" id="pp-options-${escape(product.id)}" data-pp-options></div></section>
        <section class="pp-step"><h2><span aria-hidden="true">4</span>כמות</h2><div class="pp-ladder" data-pp-ladder></div><p class="pp-break" data-pp-break hidden></p></section>
        ${P.addressing ? '<section class="pp-step pp-env-step" data-pp-addr></section>' : ''}`}
        <div class="pp-buy" data-buy="away"><button class="btn btn--primary btn--lg" type="button" data-pp-add>${editing ? 'עדכון בסל' : 'הוספה לסל'}</button>
          ${P.extras?.sample && !editing ? `<button class="btn btn--ghost pp-sample" type="button" data-pp-sample><svg class="i i--sm"><use href="#i-printer"/></svg><span>${escape(P.extras.sample.label)}</span><b>${bidi(currency(P.extras.sample.price))}</b></button>` : ''}
          <button class="btn btn--ghost pp-share" type="button" data-pp-share><svg class="i i--sm"><use href="#i-whatsapp"/></svg><span>שליחת הטיוטה בוואטסאפ</span></button></div>
        <p class="store-error" role="alert" hidden data-pp-error></p>${P.suite ? setStrip(product.id) : ''}
        <div class="acc pp-faq"><details><summary>שאלות נפוצות <svg class="i"><use href="#i-chev-down"/></svg></summary><div class="acc__body">${printFaq(P).filter(([id]) => !only || ['print-proof'].includes(id)).map(([id, q, a]) => `<h3>${escape(q)}</h3>${a}`).join('')}<a class="textlink" href="help.html#print-file">לכל השאלות</a></div></details></div>
      </div>`;
    const canvas = $('[data-pp-canvas]', pdp), stage = $('[data-pp-stage]', pdp);
    const phone = matchMedia('(max-width: 999px)'), stageCol = $('.pp-stage-col', pdp);
    let compact = false;
    // the column keeps its height (nothing below it moves); only the paper in it gets smaller and the rest turns see-through
    const setCompact = on => { if (only || on === compact) return; compact = on; stageCol.classList.toggle('is-compact', on); setTimeout(paint, 230); };
    const checkCompact = () => {
      if (!phone.matches) return setCompact(false);
      // typing on a phone: the keyboard takes half the screen, so the paper always floats small above the field
      if (document.body.classList.contains('is-typing')) return setCompact(true);
      const mark = $('.pp-substep', pdp) || $('[data-pp-fold]', pdp);
      setCompact(!!mark && mark.getBoundingClientRect().top < innerHeight * .55);
    };
    stage.addEventListener('transitionend', e => { if (e.target === stage && e.propertyName === 'height') paint(); });
    let compactQueued = false;
    addEventListener('scroll', () => { if (!compactQueued) { compactQueued = true; requestAnimationFrame(() => { compactQueued = false; checkCompact(); }); } }, {passive: true});
    addEventListener('resize', () => { checkCompact(); paint(); if (scene && !scene.hidden) paintScene(); if (big?.open) { setBigBase(); paintBigCanvas(); layoutBig(false); } });
    // typing on a phone: the bottom bar and the floating buttons step aside for the keyboard
    const typingField = el => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select');
    const fieldOf = el => el?.dataset?.ppField || el?.closest?.('[data-pp-date]')?.dataset.ppDate || '';
    // the keyboard: the floating paper gets smaller still, and the field being typed in stays between it and the keys
    const vv = window.visualViewport;
    const keepInSight = () => setTimeout(() => {
      const el = document.activeElement; if (!compact || !pdp.contains(el) || !typingField(el)) return;
      const top = stage.getBoundingClientRect().bottom + 12, bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - 12, r = el.getBoundingClientRect();
      const by = r.top < top ? r.top - top : r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0;
      if (Math.abs(by) > 2) scrollBy({top: by, behavior: reduceMotion ? 'auto' : 'smooth'});
    }, 260);
    vv?.addEventListener('resize', () => { document.body.classList.toggle('kb-open', phone.matches && innerHeight - vv.height > 140); keepInSight(); });
    pdp.addEventListener('focusin', e => {
      if (phone.matches && typingField(e.target)) { document.body.classList.add('is-typing'); checkCompact(); keepInSight(); }
      const id = fieldOf(e.target);
      if (id && state.method === 'template' && P.fields.some(f => f.id === id && f.type !== 'check')) {
        spot = id;
        // a field printed on the other side turns the paper over to it
        const side = twoSided() ? state.side : 'front', other = side === 'back' ? 'front' : 'back';
        if (twoSided() && !spotBox(side) && spotBox(other)) turnTo(other); else paint();
      }
    });
    pdp.addEventListener('focusout', () => setTimeout(() => {
      const el = document.activeElement;
      if (!typingField(el)) document.body.classList.remove('is-typing', 'kb-open');
      if (spot && !(pdp.contains(el) && fieldOf(el))) { spot = ''; paint(); }
      checkCompact();
    }, 60));
    // where on the paper each field is printed: the paper drawn small, off screen, as it is and again with that one field
    // changed (faded, or its faded sample in full ink, so the layout never moves); the pixels that differ are its box
    function boxesOf(side, base, ids) {
      const s = size(), off = document.createElement('canvas'), out = {};
      off.width = 240; off.height = Math.max(40, Math.min(720, Math.round(240 * s.h / s.w)));
      const ctx = off.getContext('2d', {willReadFrequently: true});
      const read = fields => { R.render(off, draw({fields, side})); return ctx.getImageData(0, 0, off.width, off.height).data; };
      const a = read(base);
      for (const id of ids) {
        const v = base[id] || '', f = fieldDef(id); if (!v || !f) continue;
        const box = alt => {
          const b = read({...base, [id]: alt});
          let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
          for (let i = 0; i < a.length; i += 4) {
            if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) < 40) continue;
            const x = (i / 4) % off.width, y = (i / 4 - x) / off.width;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          return x1 < 0 ? null : {x0: x0 / off.width, y0: y0 / off.height, x1: (x1 + 1) / off.width, y1: (y1 + 1) / off.height};
        };
        // a field that shares its line with another (the hours of an invitation) fades with the whole line: it is found by
        // leaving it out instead
        const found = box(f.type === 'check' ? '' : v.startsWith(GHOST) ? v.slice(1) : GHOST + v) || (f.type !== 'check' && box(''));
        if (found) out[id] = found;
      }
      // fields found on one and the same line share it, each its own part, in reading order from the right
      const same = (p, q) => Math.abs(p.x0 - q.x0) < .02 && Math.abs(p.x1 - q.x1) < .02 && Math.abs(p.y0 - q.y0) < .01 && Math.abs(p.y1 - q.y1) < .01;
      const seen = new Set();
      for (const id of Object.keys(out)) {
        if (seen.has(id)) continue;
        const group = Object.keys(out).filter(o => same(out[o], out[id])); group.forEach(o => seen.add(o));
        if (group.length < 2) continue;
        const {x0, x1, y0, y1} = out[id], part = (x1 - x0) / group.length;
        group.forEach((o, i) => { out[o] = {x0: x1 - part * (i + 1), x1: x1 - part * i, y0, y1}; });
      }
      // a line found whole for one field that holds another field at one end keeps only its own end
      for (const a of Object.keys(out)) for (const b of Object.keys(out)) {
        const A = out[a], B = out[b];
        if (a === b || B.x1 - B.x0 >= A.x1 - A.x0 || Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) < .8 * Math.min(A.y1 - A.y0, B.y1 - B.y0)) continue;
        if (Math.abs(A.x0 - B.x0) < .02 && B.x1 < A.x1) out[a] = {...A, x0: B.x1};
        else if (Math.abs(A.x1 - B.x1) < .02 && B.x0 > A.x0) out[a] = {...A, x1: B.x0};
      }
      return out;
    }
    const spotBox = side => spot && state.method === 'template' ? boxesOf(side, shown(), [spot])[spot] || null : null;
    // the small floating paper, while a field is typed in: close up on the part that field prints
    function zoomView(s, side, aw, ah, k) {
      const b = spotBox(side); if (!b) return null;
      const rw = Math.min(1, b.x1 - b.x0 + .1), rh = Math.min(1, b.y1 - b.y0 + .1);
      const z = Math.min(aw / (rw * s.w), ah / (rh * s.h), k * 5);
      if (z < k * 1.15) return null; // the field fills the paper anyway
      const vw = Math.min(aw, s.w * z), vh = Math.min(ah, s.h * z), cx = (b.x0 + b.x1) / 2 * s.w * z, cy = (b.y0 + b.y1) / 2 * s.h * z;
      return {z, vw, vh, ox: Math.max(0, Math.min(s.w * z - vw, cx - vw / 2)), oy: Math.max(0, Math.min(s.h * z - vh, cy - vh / 2))};
    }
    // a tap on a line of the paper opens the field that writes it: each filled line is faded in turn, off screen, and the
    // one that changes under the finger is the one (the layout never moves when a line is faded)
    function fieldAt(x, y) {
      const off = document.createElement('canvas'); off.width = canvas.width; off.height = canvas.height;
      const side = twoSided() ? state.side : 'front', base = shown(false), cx = Math.max(0, Math.round(x) - 8), cy = Math.max(0, Math.round(y) - 6);
      const sample = () => off.getContext('2d').getImageData(cx, cy, 17, 13).data;
      R.render(off, draw({fields: base, side})); const ref = sample();
      for (const f of P.fields) {
        const v = base[f.id]; if (!v || f.type === 'check' || f.perUnit) continue;
        R.render(off, draw({fields: {...base, [f.id]: v.startsWith(GHOST) ? v.slice(1) : GHOST + v}, side}));
        const d = sample(); for (let i = 0; i < d.length; i++) if (Math.abs(d[i] - ref[i]) > 24) return f.id;
      }
      return '';
    }
    function openField(id) {
      const el = $(`[data-pp-field="${id}"]`, pdp) || $(`[data-pp-date="${id}"] select`, pdp); if (!el) return;
      const fold = el.closest('details'); if (fold) { fold.open = true; moreOpen = true; }
      const holder = el.closest('.pp-field, label'); holder?.classList.add('is-flash'); setTimeout(() => holder?.classList.remove('is-flash'), 1300);
      el.scrollIntoView({block: 'center', behavior: reduceMotion ? 'auto' : 'smooth'}); el.focus({preventScroll: true});
    }
    let tapSpot = '';
    canvas?.addEventListener('pointerdown', () => { tapSpot = spot; });
    canvas?.addEventListener('click', e => {
      // phones: a tap opens the paper large, on the line tapped (on the small floating paper: the field being typed in)
      if (compact) return openBig(tapSpot);
      const r = canvas.getBoundingClientRect(), id = state.method === 'template' ? fieldAt((e.clientX - r.left) / r.width * canvas.width, (e.clientY - r.top) / r.height * canvas.height) : '';
      if (phone.matches) return openBig(id);
      if (id) openField(id);
    });

    function paint() {
      if (only) return;
      const s = size(), box = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), bh = box.height - (parseFloat(getComputedStyle(stage).paddingBottom) || 0);
      const envChoice = P.groups.find(g => g.id === 'envelope')?.choices.find(c => c.id === state.options.envelope), env = envChoice?.swatch && sizeChoice().env;
      const maxW = box.width * .84, maxH = bh * (bh < box.height ? .88 : .74), k = Math.min(maxW / s.w, maxH / s.h, env ? box.width * .86 / env[0] : Infinity);
      const side = twoSided() ? state.side : 'front';
      const zoom = compact && spot && state.method === 'template' ? zoomView(s, side, box.width * .92, bh * .84, k) : null;
      const w = zoom ? zoom.vw : Math.max(40, s.w * k), h = zoom ? zoom.vh : Math.max(30, s.h * k);
      stage.classList.toggle('is-zoomed', !!zoom);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      // the envelope lies behind the card, a little lower and to the left, in the chosen colour
      const envEl = $('[data-pp-env]', pdp); envEl.hidden = !env || !!zoom;
      if (env) { const ew = env[0] * k, eh = env[1] * k; Object.assign(envEl.style, {width: `${ew}px`, height: `${eh}px`, left: `${box.width / 2 - ew / 2 - w * .2}px`, top: `${bh / 2 - eh / 2 + h * .24}px`}); envEl.style.setProperty('--env', envChoice.swatch); }
      // the envelope slides in from under the card when one is chosen
      if (env && !envShown && !reduceMotion) envEl.animate([{transform: 'translate(-30px, 70px) rotate(16deg)', opacity: 0}, {transform: 'rotate(6deg)', opacity: 1}], {duration: 520, easing: 'cubic-bezier(.16,1,.3,1)'});
      envShown = !!env;
      $('[data-pp-paper]', pdp).classList.toggle('is-pearl', state.options.paper === 'pearl');
      $('[data-pp-paper]', pdp).classList.toggle('is-round', sizeChoice()?.shape === 'circle' && state.method === 'template' && !zoom);
      const sheets = zoom ? [] : stack() || [], grew = sheets.length > sheetCount; sheetCount = sheets.length;
      $('[data-pp-sheets]', pdp).innerHTML = sheets.map((c, i) => `<i data-n="${i + 1}" style="background:${c};width:${w}px;height:${h}px;left:${box.width / 2 - w / 2 + (i + 1) * 10}px;top:${bh / 2 - h / 2 - (i + 1) * 8}px;transform:rotate(${(i + 1) * 1.8}deg)"></i>`).reverse().join('');
      // a pad's coloured copies fan out from under the page
      if (grew && !reduceMotion) $$('[data-pp-sheets] i', pdp).forEach(el => { const n = Number(el.dataset.n); el.animate([{transform: `translate(${-n * 10}px, ${n * 8}px) rotate(0deg)`}, {transform: `rotate(${n * 1.8}deg)`}], {duration: 380 + n * 90, easing: 'cubic-bezier(.16,1,.3,1)'}); });
      const full = $('[data-pp-full-text]', pdp); if (full) { full.textContent = state.method === 'template' ? 'עריכה במסך מלא' : 'מסך מלא'; $('[data-pp-full] use', pdp).setAttribute('href', state.method === 'template' ? '#i-pen' : '#i-zoom-in'); }
      $('[data-pp-scale]', pdp).innerHTML = bidi(`${cm(s.w)}×${cm(s.h)} ס״מ`);
      const flip = $('[data-pp-flip]', pdp), backable = twoSided() && (state.method === 'template' || state.uploads.length > 1 || state.uploads[0]?.pages > 1);
      flip.hidden = !backable; $$('[data-side]', flip).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
      const pager = $('[data-pp-pager]', pdp), many = state.method === 'template' && listLines().length > 1;
      if (pager) { pager.hidden = !many; if (many) { state.guest = Math.min(state.guest || 0, listLines().length - 1); $('[data-pp-guest]', pdp).textContent = `${state.guest + 1} / ${listLines().length}`; } }
      if (zoom) {
        const off = document.createElement('canvas'); off.width = Math.round(s.w * zoom.z * dpr); off.height = Math.round(s.h * zoom.z * dpr);
        R.render(off, draw({fields: shown(), side}));
        const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height);
        return ctx.drawImage(off, Math.round(zoom.ox * dpr), Math.round(zoom.oy * dpr), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      }
      drawPaper(canvas, side, shown());
    }
    function drawPaper(canvas, side, fields) {
      if (state.method === 'template') return R.render(canvas, draw({fields, side}));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      const file = state.method === 'upload' ? state.uploads[side === 'back' && state.uploads.length > 1 ? 1 : 0] : null;
      if (file?.type?.startsWith('image/')) {
        const img = imageOf(file.ref, file.local);
        if (img.complete && img.naturalWidth) { const r = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight); ctx.drawImage(img, (canvas.width - img.naturalWidth * r) / 2, (canvas.height - img.naturalHeight * r) / 2, img.naturalWidth * r, img.naturalHeight * r); }
        return;
      }
      ctx.fillStyle = '#F3F5F7'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#5E6673'; ctx.textAlign = 'center'; ctx.direction = 'rtl';
      ctx.font = `600 ${Math.round(canvas.height * .13)}px Rubik, sans-serif`;
      ctx.fillText(file ? 'PDF' : state.method === 'custom' ? PRINT_METHOD.custom : '', canvas.width / 2, canvas.height * .5);
      if (file) { ctx.font = `400 ${Math.round(canvas.height * .07)}px Rubik, sans-serif`; ctx.fillText(file.name.slice(0, 40), canvas.width / 2, canvas.height * .66); }
    }
    // Motion on the paper (the page's one authored moment): turning it over spins it on its vertical axis and draws the
    // other side at the half-turn; a new design or colour settles like fresh ink. Reduced motion: the change just happens.
    const paperEl = () => $('[data-pp-paper]', pdp);
    let turning = null;
    function turnTo(side) {
      state.side = side;
      $$('[data-side]', pdp).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
      const paper = paperEl();
      if (reduceMotion || !paper?.animate) return paint();
      turning?.cancel();
      const dir = side === 'back' ? 1 : -1;
      turning = paper.animate([{transform: 'perspective(1000px) rotateY(0deg)'}, {transform: `perspective(1000px) rotateY(${90 * dir}deg)`}], {duration: 170, easing: 'cubic-bezier(.5,0,1,1)'});
      turning.onfinish = () => { paint(); turning = paper.animate([{transform: `perspective(1000px) rotateY(${-90 * dir}deg)`}, {transform: 'perspective(1000px) rotateY(0deg)'}], {duration: 300, easing: 'cubic-bezier(.16,1,.3,1)'}); };
    }
    // The large view (phones): the paper alone on the screen, every line on it a dashed box. A tap on a line opens its
    // field in a bar above the keyboard and the paper zooms in on that line, which changes as it is typed; the arrows (or
    // the keyboard's "next") walk through the fields, turning the paper over when one is on the back. The form stays the
    // one source: the bar only writes into the form's own field.
    let big = null, onField = '', bigBase = null, bigBoxes = {}, bigQueued = false, boxesTimer = 0;
    const editable = () => [...new Set($$('[data-pp-field], [data-pp-date]', pdp).map(fieldOf))].filter(fieldDef);
    const steps = () => editable().filter(id => fieldDef(id).type !== 'check');
    const bigSide = () => twoSided() ? state.side : 'front';
    // the side a field is printed on; the side in view when it is on both (the couple's initials on the back)
    const sideOf = id => bigBoxes[bigSide()]?.[id] ? bigSide() : (twoSided() ? ['front', 'back'] : ['front']).find(sd => bigBoxes[sd]?.[id]) || '';
    const pct = n => `${(n * 100).toFixed(2)}%`;
    function measureBig(all) {
      if (all) bigBoxes = {};
      if (state.method !== 'template') return;
      const base = shown(false), ids = editable();
      for (const sd of all && twoSided() ? ['front', 'back'] : [bigSide()]) bigBoxes[sd] = boxesOf(sd, base, ids);
    }
    function openBig(id = '') {
      if (!big) {
        big = Object.assign(document.createElement('dialog'), {className: 'pp-big'}); big.setAttribute('aria-label', product.name); document.body.append(big);
        big.addEventListener('click', bigClick);
        big.addEventListener('input', bigInput);
        big.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[data-big-input]')) { e.preventDefault(); stepField(1); } });
        // a tap on the paper or on the arrows leaves the focus in the field, so the keyboard stays up until the next one takes it
        big.addEventListener('mousedown', e => { if (onField && e.target.closest('[data-big-stage], [data-big-step]')) e.preventDefault(); });
        big.addEventListener('cancel', e => { if (onField) { e.preventDefault(); editOff(); } });
        big.addEventListener('close', () => { onField = ''; big.style.height = big.style.top = ''; });
        window.DRswipeAway?.(big, {axis: 'y', sign: 1, close: () => big.close(), when: () => !onField});
      }
      big.innerHTML = `<div class="pp-big__bar"><b>${escape(product.name)}</b><button class="iconbtn" type="button" data-big-close aria-label="סגירה"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="pp-big__stage" data-big-stage><div class="pp-big__paper${sizeChoice()?.shape === 'circle' ? ' is-round' : ''}" data-big-paper><canvas role="img" aria-label="תצוגה של ${escape(product.name)}"></canvas><div class="pp-big__spots" data-big-spots></div></div></div>
        <div class="pp-big__foot" data-big-foot></div>`;
      onField = '';
      big.showModal(); fitBig();
      setBigBase(); measureBig(true); paintBigCanvas(); renderSpots(true);
      if (id && fieldDef(id)) editOn(id); else { renderFoot(); layoutBig(false); }
    }
    // the dialog follows the visible part of the screen, so the bar sits right on the keyboard
    const fitBig = () => { if (!big?.open || !vv) return; big.style.height = `${vv.height}px`; big.style.top = `${vv.offsetTop}px`; };
    vv?.addEventListener('resize', () => { if (big?.open) { fitBig(); layoutBig(); } });
    vv?.addEventListener('scroll', fitBig);
    // the paper is drawn once, sharp enough for the closest zoom; zooming only moves and scales it
    function setBigBase() {
      const s = size(), st = $('[data-big-stage]', big).getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      const k = Math.min((st.width - 32) / s.w, (innerHeight - 190) / s.h), Wp = s.w * k, Hp = s.h * k;
      const most = Math.max(1, Math.min(3.2, Math.sqrt(8e6 / (Wp * Hp * dpr * dpr))));
      bigBase = {Wp, Hp, most, px: dpr * most};
      Object.assign($('[data-big-paper]', big).style, {width: `${Wp}px`, height: `${Hp}px`});
    }
    function paintBigCanvas() {
      const cv = $('[data-big-paper] canvas', big), w = Math.round(bigBase.Wp * bigBase.px), h = Math.round(bigBase.Hp * bigBase.px);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      drawPaper(cv, bigSide(), shown(false));
    }
    function renderSpots(intro = false) {
      const boxes = bigBoxes[bigSide()] || {}, {Wp, Hp} = bigBase, list = Object.values(boxes);
      // on close lines a box only reaches half way to its neighbour, so the dashed boxes never overlap
      const room = b => {
        let gx = Infinity, gy = Infinity;
        for (const o of list) {
          if (o === b) continue;
          const dx = Math.max(o.x0 - b.x1, b.x0 - o.x1) * Wp, dy = Math.max(o.y0 - b.y1, b.y0 - o.y1) * Hp;
          if (dx < 0 && dy < gy) gy = Math.max(0, dy); else if (dy < 0 && dx < gx) gx = Math.max(0, dx);
        }
        return `--gx:${Math.min(40, gx / 2).toFixed(1)}px;--gy:${Math.min(40, gy / 2).toFixed(1)}px`;
      };
      $('[data-big-spots]', big).innerHTML = editable().filter(id => boxes[id]).map((id, i) => {
        const b = boxes[id], f = fieldDef(id), v = ['check', 'date'].includes(f.type) ? '' : String(state.fields[id] || '').trim();
        return `<button type="button" class="pp-big__spot${id === onField ? ' is-on' : ''}${intro ? ' is-intro' : ''}" data-big-field="${id}" aria-label="${escape(f.label)}${v ? `: ${escape(v)}` : ''}" style="--i:${i};${room(b)};left:${pct(b.x0)};top:${pct(b.y0)};width:${pct(b.x1 - b.x0)};height:${pct(b.y1 - b.y0)}"></button>`;
      }).join('');
    }
    // not editing: the whole paper; editing: close on the line, kept clear of the bar and the keyboard
    function layoutBig(animate = true) {
      const paper = $('[data-big-paper]', big), st = $('[data-big-stage]', big).getBoundingClientRect(), {Wp, Hp, most} = bigBase;
      const boxes = bigBoxes[bigSide()] || {}, f = onField && fieldDef(onField), fit = Math.min(1, (st.width - 24) / Wp, (st.height - 24) / Hp);
      // a title is seen with the name it belongs to (the field before it); a short line keeps half the paper around it
      let b = onField && boxes[onField];
      const owner = f?.type === 'pick' && boxes[P.fields[P.fields.indexOf(f) - 1]?.id];
      if (b && owner) b = {x0: Math.min(b.x0, owner.x0), y0: Math.min(b.y0, owner.y0), x1: Math.max(b.x1, owner.x1), y1: Math.max(b.y1, owner.y1)};
      let m = fit, cx = .5, cy = .5;
      if (b) { m = Math.max(fit, Math.min(most, (st.width - 24) / (Math.max(.45, b.x1 - b.x0 + .14) * Wp), (st.height - 24) / ((b.y1 - b.y0 + .12) * Hp))); cx = (b.x0 + b.x1) / 2; cy = (b.y0 + b.y1) / 2; }
      const place = (size, room, c) => size <= room - 24 ? (room - size) / 2 : Math.min(12, Math.max(room - size - 12, room / 2 - c * size));
      paper.style.transition = animate && !reduceMotion ? '' : 'none';
      paper.style.setProperty('--m', m.toFixed(4));
      paper.style.transform = `translate(${place(Wp * m, st.width, cx).toFixed(1)}px, ${place(Hp * m, st.height, cy).toFixed(1)}px) scale(${m.toFixed(4)})`;
      big.classList.toggle('is-editing', !!onField);
    }
    function renderFoot() {
      const foot = $('[data-big-foot]', big), old = foot.firstElementChild, f = onField && fieldDef(onField);
      let html;
      if (f) {
        const list = steps(), i = list.indexOf(onField), v = state.fields[f.id] || '', last = i === list.length - 1;
        const input = f.type === 'check' ? `<label class="pp-tick"><input type="checkbox" data-big-input${v === '1' ? ' checked' : ''}><span>${escape(f.label)}</span></label>`
          : f.type === 'date' ? dateHtml(f, v).replace('data-pp-date=', 'data-big-date=')
          : f.type === 'time' ? `<input class="input" type="time" id="pp-big-in" data-big-input value="${escape(v)}">`
          : f.type === 'pick' ? `<select class="input" id="pp-big-in" data-big-input>${f.options.map(o => `<option value="${escape(o)}"${o === v ? ' selected' : ''}>${o ? escape(o) : 'בלי'}</option>`).join('')}</select>`
          : f.lines || f.perUnit ? `<textarea class="input" id="pp-big-in" data-big-input rows="${Math.min(3, f.lines || 3)}" maxlength="${f.max}" dir="auto">${escape(v)}</textarea>`
          : `<input class="input" id="pp-big-in" data-big-input maxlength="${f.max || 8}" dir="${f.type === 'number' ? 'ltr' : f.dir || 'auto'}"${f.type === 'number' ? ' inputmode="numeric" pattern="[0-9]*"' : f.dir === 'ltr' ? ` inputmode="${f.id === 'email' ? 'email' : 'tel'}"` : ''} enterkeyhint="${last ? 'done' : 'next'}" value="${escape(v)}">`;
        const head = f.type === 'check' ? '<span></span>' : f.type === 'date' ? `<b>${escape(f.label)}</b>` : `<label for="pp-big-in">${escape(f.label)}</label>`;
        html = `<div class="pp-big__edit"><div class="pp-big__head">${head}<span class="pp-big__nav"><button type="button" class="iconbtn" data-big-step="-1" aria-label="השדה הקודם"${i <= 0 ? ' disabled' : ''}><svg class="i"><use href="#i-chev-right"/></svg></button><button type="button" class="iconbtn" data-big-step="1" aria-label="השדה הבא"${last ? ' disabled' : ''}><svg class="i"><use href="#i-chev-left"/></svg></button></span></div>
          <div class="pp-big__row">${input}<button type="button" class="btn btn--primary" data-big-done>סיום</button></div></div>`;
      } else {
        const missing = state.method === 'template' ? editable().filter(id => !sideOf(id)) : [], backable = !$('[data-pp-flip]', pdp).hidden;
        html = `<div class="pp-big__rest">${missing.length ? `<div class="pp-big__more">${missing.map(id => `<button type="button" class="pp-big__add" data-big-field="${id}"><svg class="i i--sm"><use href="#i-plus"/></svg>${escape(fieldDef(id).label)}</button>`).join('')}</div>` : ''}${backable ? `<div class="pp-big__sides" role="group" aria-label="צד">${[['front', P.sideLabels[0]], ['back', P.sideLabels[1]]].map(([sd, label]) => `<button type="button" data-big-side="${sd}" aria-pressed="${sd === bigSide()}">${escape(label)}</button>`).join('')}</div>` : ''}</div>`;
      }
      // the new bar takes the focus before the old one goes, so the keyboard never drops between two fields
      foot.insertAdjacentHTML('beforeend', html);
      const input = f && !['check', 'date'].includes(f.type) && $('[data-big-input]', foot.lastElementChild);
      if (input) { input.focus({preventScroll: true}); if (input.tagName === 'TEXTAREA' || !input.type || input.type === 'text') { const n = input.value.length; try { input.setSelectionRange(n, n); } catch {} } }
      old?.remove();
    }
    function editOn(id) {
      if (!fieldDef(id)) return;
      onField = id;
      const home = sideOf(id); if (home && home !== bigSide()) turnBig(home);
      renderFoot(); renderSpots(); layoutBig();
    }
    function editOff() {
      const was = onField; onField = '';
      if (big.contains(document.activeElement)) document.activeElement.blur();
      renderFoot(); renderSpots(); layoutBig();
      $(`[data-big-field="${was}"]`, big)?.focus({preventScroll: true});
    }
    function stepField(dir) { const list = steps(), next = list[list.indexOf(onField) + dir]; if (next) editOn(next); else editOff(); }
    // turning the large paper over: the same half-turn as the page's paper; the boxes wait for the other side
    function turnBig(sd) {
      const dir = sd === 'back' ? 1 : -1, cv = $('[data-big-paper] canvas', big), spots = $('[data-big-spots]', big);
      state.side = sd; $$('[data-side]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.side === sd))); paint();
      $$('[data-big-side]', big).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.bigSide === sd)));
      if (reduceMotion || !cv.animate) { paintBigCanvas(); return renderSpots(); }
      spots.classList.add('is-turning');
      cv.animate([{transform: 'perspective(1000px) rotateY(0deg)'}, {transform: `perspective(1000px) rotateY(${90 * dir}deg)`}], {duration: 170, easing: 'cubic-bezier(.5,0,1,1)'})
        .onfinish = () => { paintBigCanvas(); renderSpots(); spots.classList.remove('is-turning'); cv.animate([{transform: `perspective(1000px) rotateY(${-90 * dir}deg)`}, {transform: 'perspective(1000px) rotateY(0deg)'}], {duration: 300, easing: 'cubic-bezier(.16,1,.3,1)'}); };
    }
    // the line under the finger: inside a box (the smallest when boxes nest), or the nearest one within a fingertip
    function hitField(x, y) {
      const r = $('[data-big-paper]', big).getBoundingClientRect(), px = (x - r.left) / r.width, py = (y - r.top) / r.height;
      let best = '', score = Infinity;
      for (const [id, b] of Object.entries(bigBoxes[bigSide()] || {})) {
        const d = Math.hypot(Math.max(b.x0 - px, 0, px - b.x1) * r.width, Math.max(b.y0 - py, 0, py - b.y1) * r.height);
        const sc = d * 1e4 + (b.x1 - b.x0) * (b.y1 - b.y0);
        if (d <= 24 && sc < score) { score = sc; best = id; }
      }
      return best;
    }
    function bigClick(e) {
      if (e.target.closest('[data-big-close]')) return big.close();
      const b = e.target.closest('button');
      if (b?.disabled) return;
      if (b?.dataset.bigSide) return b.dataset.bigSide !== bigSide() && turnBig(b.dataset.bigSide);
      if (b?.dataset.bigField) return editOn(b.dataset.bigField);
      if (b?.dataset.bigStep) return stepField(Number(b.dataset.bigStep));
      if (b?.matches('[data-big-done]')) return editOff();
      if (!b && e.target.closest('[data-big-stage]') && state.method === 'template') { const id = hitField(e.clientX, e.clientY); if (id) editOn(id); else if (onField) editOff(); }
    }
    // typing in the bar types in the form (its own checks, counts and saving run as always), then the paper follows
    function bigInput(e) {
      const t = e.target, id = onField; if (!id) return;
      const date = t.closest('[data-big-date]');
      if (date) {
        const real = $(`[data-pp-date="${id}"]`, pdp); if (!real) return;
        ['d', 'm', 'y'].forEach(k => { $(`[data-part="${k}"]`, real).value = $(`[data-part="${k}"]`, date).value; });
        $('select', real).dispatchEvent(new Event('input', {bubbles: true}));
      } else {
        const real = $(`[data-pp-field="${id}"]`, pdp); if (!real) return;
        if (real.type === 'checkbox') real.checked = t.checked; else real.value = t.value;
        real.dispatchEvent(new Event('input', {bubbles: true}));
      }
      if (!bigQueued) { bigQueued = true; requestAnimationFrame(() => { bigQueued = false; if (big.open) paintBigCanvas(); }); }
      clearTimeout(boxesTimer);
      boxesTimer = setTimeout(() => { if (!big.open) return; measureBig(false); renderSpots(); layoutBig(); }, 180);
    }
    // the band of light across the gold foil, once
    let sweeping = 0;
    function sweep() {
      if (!foilOn() || reduceMotion) return;
      const run = ++sweeping, t0 = performance.now();
      const tick = now => { if (run !== sweeping) return; const k = Math.min(1, (now - t0) / 1300); shine = -.15 + 1.3 * (1 - Math.pow(1 - k, 2)); paint(); if (k < 1) requestAnimationFrame(tick); else { shine = .35; paint(); } };
      requestAnimationFrame(tick);
    }
    stage.addEventListener('pointerenter', () => sweep());
    pdp.addEventListener('pointerover', e => { const t = e.pointerType === 'mouse' && e.target.closest?.('[data-pp-template]'); if (!t || previewT === t.dataset.ppTemplate) return; previewT = t.dataset.ppTemplate; paint(); });
    pdp.addEventListener('pointerout', e => { const t = e.target.closest?.('[data-pp-template]'); if (!t || !previewT || t.contains(e.relatedTarget)) return; previewT = ''; paint(); });
    const settle = () => { if (!reduceMotion) paperEl()?.animate([{filter: 'blur(2px) saturate(.5)', opacity: .5}, {filter: 'blur(0) saturate(1)', opacity: 1}], {duration: 320, easing: 'cubic-bezier(.16,1,.3,1)'}); };
    let envShown = false, sheetCount = 0;
    let thumbsQueued = false;
    function paintThumbs() {
      thumbsQueued = false;
      $$('[data-pp-template] canvas', pdp).forEach(cv => R.render(cv, draw({template: cv.dataset.t, fields: shown(false), side: 'front'})));
    }
    const refresh = () => { paint(); if (!thumbsQueued) { thumbsQueued = true; requestAnimationFrame(paintThumbs); } settleLater(); };
    // a moment after the last change: the small "בתמונה" picture, and the paper's texts for a screen reader
    let laterTimer = 0;
    const settleLater = () => { clearTimeout(laterTimer); laterTimer = setTimeout(describe, 350); };
    function describe() {
      const el = $('[data-pp-sr]', pdp); if (!el) return;
      if (state.method !== 'template') { el.textContent = PRINT_METHOD[state.method] || ''; return; }
      const values = clean(), parts = P.fields.filter(f => visible(f) && values[f.id] && f.type !== 'check').map(f => `${f.label.replace(/\s*\(.+\)$/, '')}: ${f.type === 'date' && H()?.valid(values[f.id]) ? H().hebrew(values[f.id]) : values[f.id]}`);
      el.textContent = [`עיצוב ${P.templates.find(t => t.id === state.template)?.label || ''}, ${colorName(state.color, P.palette.indexOf(state.color))}`, ...parts].join('. ');
    }

    const TICK = '<svg class="i pp-tickmark" aria-hidden="true"><use href="#i-check"/></svg>';
    function renderWays() {
      if (only) return;
      $('[data-pp-ways]', pdp).innerHTML = [['template', 'עיצוב מוכן', '', 'layout'], ['upload', 'יש לי קובץ', 'PDF או תמונה', 'file']]
        .map(([id, label, sub, icon]) => `<button type="button" class="pp-way" data-way="${id}" aria-pressed="${state.method === id}"${id === 'template' && !templateOk() ? ' disabled' : ''}>${TICK}<svg class="i pp-way__icon" aria-hidden="true"><use href="#i-${icon}"/></svg><b>${label}</b>${sub ? `<small>${bidi(sub)}</small>` : ''}</button>`).join('')
        + `<label class="pp-designer"><input type="checkbox" data-pp-designer${state.method === 'custom' ? ' checked' : ''}><span class="pp-designer__text"><b>תרצו שהמעצבת תעצב לכם?</b><small>${bidi(`${P.designHour} ₪ לשעה`)}</small></span><svg class="i pp-designer__icon" aria-hidden="true"><use href="#i-brush"/></svg></label>`;
    }
    const hebrewOf = v => v && H()?.valid(v) ? H().hebrew(v) : '';
    // "יום שלישי, ז׳ באדר ב׳ תשפ״ז · 16.3.2027": the date as the invitation prints it, to check before ordering
    const dateLine = v => v && H()?.valid(v) ? `${escape(H().weekday(v))}, <b>${escape(H().hebrew(v))}</b> · <bdi dir="ltr">${escape(H().gregorian(v))}</bdi>` : '';
    const linesOf = v => String(v || '').split('\n').filter(l => l.trim()).length;
    const countText = v => { const lines = String(v || '').split('\n').filter(l => l.trim()), bare = P.renderer === 'seating' ? lines.filter(l => !/[,\t]/.test(l)).length : 0; return lines.length ? `${lines.length} ${P.unit}${bare ? ` · ${bare} בלי שולחן` : ''}` : ''; };
    // a date as three Hebrew lists (day, month, year): never the browser's English "dd/mm/yyyy"
    const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
    const todayISO = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const dateHtml = (f, v) => { const [y, m, d] = (v || '').split('-').map(Number), year = new Date().getFullYear();
      const opt = (val, label, on) => `<option value="${val}"${on ? ' selected' : ''}>${label}</option>`;
      return `<span class="pp-date" data-pp-date="${f.id}"><select class="input" data-part="d" aria-label="${escape(f.label)}: יום">${opt('', 'יום', !d)}${Array.from({length: 31}, (_, i) => opt(i + 1, i + 1, d === i + 1)).join('')}</select><select class="input" data-part="m" aria-label="${escape(f.label)}: חודש">${opt('', 'חודש', !m)}${MONTHS.map((n, i) => opt(i + 1, n, m === i + 1)).join('')}</select><select class="input" data-part="y" aria-label="${escape(f.label)}: שנה">${opt('', 'שנה', !y)}${[0, 1, 2, 3].map(k => opt(year + k, year + k, y === year + k)).join('')}</select></span>`; };
    // a field's own error, under it (the button's message is for what has no field)
    const fieldError = (id, message) => {
      const holder = $(`[data-pp-field="${id}"], [data-pp-date="${id}"]`, pdp); if (!holder) return false;
      const fold = holder.closest('details'); if (fold) fold.open = true;
      const label = holder.closest('label') || holder.parentElement; label.querySelector('.pp-field__err')?.remove();
      holder.setAttribute('aria-invalid', 'true'); label.insertAdjacentHTML('beforeend', `<small class="pp-field__err" id="err-${escape(id)}" role="alert">${escape(message)}</small>`);
      (holder.matches('select, input, textarea') ? holder : holder.querySelector('select'))?.setAttribute('aria-describedby', `err-${id}`);
      label.scrollIntoView({block: 'center', behavior: reduceMotion ? 'auto' : 'smooth'}); (holder.matches('select, input, textarea') ? holder : holder.querySelector('select'))?.focus({preventScroll: true});
      return true;
    };
    const clearFieldError = el => { const label = el.closest('label') || el.closest('[data-pp-date]')?.parentElement; label?.querySelector('.pp-field__err')?.remove(); el.closest('[data-pp-date]')?.removeAttribute('aria-invalid'); el.removeAttribute('aria-invalid'); };
    function fieldHtml(f) {
      const v = state.fields[f.id] || '', optional = f.required ? '<b class="pp-req" aria-hidden="true">*</b>' : '';
      if (!visible(f)) return '';
      if (f.type === 'check') return `<label class="pp-tick pp-field--wide"><input type="checkbox" data-pp-field="${f.id}"${v === '1' ? ' checked' : ''}><span>${escape(f.label)}</span></label>`;
      if (f.type === 'pick') return `<label class="pp-field pp-field--pick"><span>${escape(f.label)}</span><select class="input" data-pp-field="${f.id}">${f.options.map(o => `<option value="${escape(o)}"${o === v ? ' selected' : ''}>${o ? escape(o) : 'בלי'}</option>`).join('')}</select></label>`;
      if (f.type === 'date') return `<div class="pp-field${f.wide ? ' pp-field--wide' : ''}" role="group" aria-label="${escape(f.label)}"><span>${escape(f.label)}${optional}</span>${dateHtml(f, v)}<p class="pp-date-out" data-pp-heb aria-live="polite">${dateLine(v)}</p></div>`;
      if (f.type === 'number') return `<label class="pp-field"><span>${escape(f.label)}${optional}</span><input class="input" data-pp-field="${f.id}" inputmode="numeric" pattern="[0-9]*" maxlength="8" dir="ltr" value="${escape(v)}"${f.required ? ' required' : ''}></label>`;
      if (f.perUnit) return `<label class="pp-field pp-field--wide"><span>${escape(f.label)} <small class="pp-heb" data-pp-count>${escape(countText(v))}</small></span><textarea class="input" data-pp-field="${f.id}" rows="${f.lines}" maxlength="${f.max}" dir="auto">${escape(v)}</textarea></label>`;
      if (f.type === 'time') return `<label class="pp-field${f.wide ? ' pp-field--wide' : ''}"><span>${escape(f.label)}${optional}</span><input class="input" type="time" data-pp-field="${f.id}" value="${escape(v)}"></label>`;
      return `<label class="pp-field${f.lines || f.wide ? ' pp-field--wide' : ''}"><span>${escape(f.label)}${optional}</span>${f.lines ? `<textarea class="input" data-pp-field="${f.id}" rows="${f.lines}" maxlength="${f.max}" dir="auto">${escape(v)}</textarea>` : `<input class="input" data-pp-field="${f.id}" maxlength="${f.max}" dir="${f.dir || 'auto'}"${f.dir === 'ltr' ? ' inputmode="' + (f.id === 'email' ? 'email' : 'tel') + '"' : ''} value="${escape(v)}"${f.required ? ' required' : ''}>`}</label>`;
    }
    const SECTIONS = [['פתיחה ושמות', ['bsd', 'invite', 'occasion', 'names', 'name', 'groom', 'groomTitle', 'bride', 'brideTitle']], ['מתי ואיפה', ['date', 'dateLead', 'greg', 'reception', 'chuppah', 'time', 'venue', 'address']],
      ['המשפחה', ['parents1', 'parents2', 'parents', 'elders']], ['בשוליים', ['jerusalem', 'verse']]];
    // what most invitations leave as it is folds away under "עוד פרטים"
    const MORE = ['dateLead', 'greg', 'elders', 'jerusalem'];
    let moreOpen = false;
    const fieldsHtml = () => {
      const sections = P.sections || (P.renderer === 'invitation' ? SECTIONS : null);
      if (!sections) return P.fields.map(fieldHtml).join('');
      let last = '';
      const more = P.renderer === 'invitation' ? P.fields.filter(f => visible(f) && MORE.includes(f.id)) : [];
      const fold = more.length ? `<details class="pp-more" data-pp-more${moreOpen ? ' open' : ''}><summary><span>עוד פרטים</span><small>${more.map(f => escape(f.label.replace(/\s*\(.+\)$/, ''))).join(' · ')}</small><svg class="i i--sm" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="pp-fields">${more.map(fieldHtml).join('')}</div></details>` : '';
      return P.fields.filter(f => visible(f) && !more.includes(f)).map(f => { const head = sections.find(([, ids]) => ids.includes(f.id))?.[0] || last, out = head !== last ? `<p class="pp-fields__head">${escape(head)}</p>` : ''; last = head; return out + fieldHtml(f); }).join('') + fold;
    };
    const fileList = (list, kind) => list.length ? `<ul class="pp-files">${list.map((f, i) => `<li><span class="pp-files__name">${escape(f.name)}</span>${(f.checks || []).map(([ok, text]) => `<span class="pp-check${ok ? '' : ' is-warn'}">${bidi(text)}</span>`).join('')}<button type="button" class="linkbtn" data-remove-${kind}="${i}" aria-label="הסרת ${escape(f.name)}">הסרה</button></li>`).join('')}</ul>` : '';
    // the look of each design, for the filter above them
    // the face of the text as the paper draws it: chosen, or classic in a haredi wording or a traditional design
    const bodyFace = () => state.body || (P.fields.some(f => f.id === 'groom' && visible(f)) || (R.TRADITIONAL || []).includes(state.template) ? 'serif' : 'sans');
    const STYLE_OF = {classic: 'קלאסי', monogram: 'קלאסי', frame: 'קלאסי', plain: 'קלאסי', botanical: 'מודרני', arch: 'מודרני', modern: 'מודרני', confetti: 'מודרני',
      night: 'מסורתי', ornate: 'מסורתי', royal: 'מסורתי', 'royal-dark': 'מסורתי', jerusalem: 'מסורתי', damask: 'מסורתי'};
    let tStyle = '';
    function renderDesign() {
      const box = $('[data-pp-design]', pdp);
      if (state.method === 'template') {
        const sample = String(state.fields.names || state.fields.groom || state.fields.name || state.fields.title || '').trim().split(/\s+/)[0] || 'שמחה';
        box.classList.add('pp-step--group');
        box.innerHTML = `<div class="pp-card"><div class="pp-card__head"><h2><span aria-hidden="true">2</span>בחרו עיצוב</h2><div class="pp-undo" role="group" aria-label="שינויים"><button type="button" class="iconbtn" data-pp-undo aria-label="ביטול השינוי האחרון" disabled><svg class="i i--sm"><use href="#i-undo"/></svg></button><button type="button" class="iconbtn" data-pp-redo aria-label="החזרת השינוי" disabled><svg class="i i--sm"><use href="#i-redo"/></svg></button></div></div>
          ${P.renderer === 'invitation' && P.templates.length > 6 ? `<div class="pp-chips pp-tfilter" role="group" aria-label="סגנון">${['הכל', ...new Set(P.templates.map(t => STYLE_OF[t.id]).filter(Boolean))].map(k => `<button type="button" class="pp-chip pp-chip--sm" data-pp-tstyle="${k}" aria-pressed="${(tStyle || 'הכל') === k}">${k}</button>`).join('')}</div>` : ''}
          <div class="pp-templates" role="group" aria-label="עיצוב">${P.templates.filter(t => !tStyle || tStyle === 'הכל' || STYLE_OF[t.id] === tStyle || t.id === state.template).map(t => `<button type="button" class="pp-template" data-pp-template="${t.id}" aria-pressed="${state.template === t.id}">${TICK}<canvas data-t="${t.id}" width="240" height="${Math.round(240 * size().h / size().w)}" aria-hidden="true"></canvas><span>${escape(t.label)}</span></button>`).join('')}</div>
          <div class="pp-swatches${foilOn() ? ' is-foil' : ''}" role="group" aria-label="צבע"${P.palette.length > 1 ? '' : ' hidden'}>${P.palette.map((c, i) => `<button type="button" class="pp-swatch" data-pp-color="${c}" style="--c:${c}" aria-pressed="${state.color === c}" aria-label="${escape(colorName(c, i))}" title="${escape(colorName(c, i))}"></button>`).join('')}<span class="pp-swatch-name" data-pp-color-name>${escape(colorName(state.color, P.palette.indexOf(state.color)))}</span></div>
          ${P.fonts?.length ? `<div class="pp-fonts" role="group" aria-label="גופן">${[{id: '', label: 'רגיל', family: 'Frank Ruhl Libre', weight: 700}, ...P.fonts].map(x => `<button type="button" class="pp-font" data-pp-font="${x.id}" aria-pressed="${(state.font || '') === x.id}"><span class="pp-font__sample" style="font-family:'${escape(x.family)}',serif;font-weight:${Number(x.weight)}" aria-hidden="true">${escape(sample)}</span><span class="pp-font__name">${escape(x.label)}</span></button>`).join('')}</div>` : ''}
          ${P.renderer === 'invitation' ? `<div class="pp-bodyfont" role="group" aria-label="גופן הטקסט"><span class="opt__label">גופן הטקסט</span>${[['serif', 'קלאסי'], ['sans', 'מודרני']].map(([id, label]) => `<button type="button" class="pp-chip pp-chip--sm" data-pp-body="${id}" aria-pressed="${bodyFace() === id}" style="font-family:${id === 'serif' ? "'Frank Ruhl Libre',serif" : 'Rubik,sans-serif'}">${label}</button>`).join('')}</div>` : ''}
          ${P.extras?.foil ? `<label class="pp-foil"><input type="checkbox" data-pp-foil${state.foil ? ' checked' : ''}><span class="pp-foil__chip" aria-hidden="true"></span><span class="pp-foil__text"><b>${escape(P.extras.foil.label)}</b><small>${bidi(`+${currency(P.extras.foil.price)} ל${P.unit === 'הזמנות' ? 'הזמנה' : 'יחידה'}`)}</small></span></label>
          ${P.extras.foilFrame ? `<div class="pp-chips pp-foil__more" role="group" aria-label="איפה הזהב"${state.foil ? '' : ' hidden'}><button type="button" class="pp-chip pp-chip--sm" data-pp-foil-all="" aria-pressed="${state.foil !== 'all'}">בשמות</button><button type="button" class="pp-chip pp-chip--sm" data-pp-foil-all="1" aria-pressed="${state.foil === 'all'}">${bidi(`גם במסגרת ובקישוטים · +${currency(P.extras.foilFrame.price)}`)}</button></div>` : ''}` : ''}
          </div><div class="pp-card pp-substep"><h2><span aria-hidden="true">3</span>הפרטים</h2>
          ${P.groups.filter(g => g.place === 'design').map(g => `<div class="pp-wording"><p class="opt__label">${escape(g.label)}</p><div class="pp-chips pp-chips--scroll" role="group" aria-label="${escape(g.label)}">${g.choices.map(c => `<button type="button" class="pp-chip" data-group="${g.id}" data-choice="${c.id}" aria-pressed="${state.options[g.id] === c.id}"><span class="pp-chip__main">${escape(c.label)}</span></button>`).join('')}</div></div>`).join('')}
          <div class="pp-fields">${fieldsHtml()}</div>
          <div class="pp-logo"${P.imageLabel ? '' : ' hidden'}>${state.logo ? `<img src="${escape(state.logo.local || fileUrl(state.logo.ref))}" alt="${escape(P.imageLabel)}"><button type="button" class="linkbtn" data-pp-logo-remove>${P.imageLabel.includes(' ') ? 'הסרה' : `הסרת ה${escape(P.imageLabel)}`}</button>` : `<button type="button" class="btn btn--ghost btn--sm" data-pp-logo><svg class="i i--sm"><use href="#i-upload"/></svg>הוספת ${escape(P.imageLabel)}</button>`}<input type="file" hidden accept="image/png,image/jpeg,image/webp" data-pp-logo-file></div></div>`;
      } else if (state.method === 'upload') {
        box.classList.remove('pp-step--group');
        box.innerHTML = `<h2><span aria-hidden="true">2</span>הקובץ שלכם</h2>
          <button type="button" class="pp-drop" data-pp-pick><svg class="i"><use href="#i-upload"/></svg><b>${state.uploads.length ? 'הוספת קובץ' : 'העלאת קובץ'}</b><small>PDF, JPG, PNG</small></button>
          <input type="file" hidden multiple accept="application/pdf,image/jpeg,image/png,image/webp" data-pp-file>${fileList(state.uploads, 'upload')}
          ${twoSided() && state.uploads.length === 1 && state.uploads[0].pages < 2 ? '<p class="pp-check is-warn">חסר קובץ לצד השני</p>' : ''}`;
      } else {
        box.classList.remove('pp-step--group');
        box.innerHTML = `<h2><span aria-hidden="true">2</span>${only ? 'הסגנון והפרטים' : 'מה צריך'}</h2>
          <div class="pp-chips" role="group" aria-label="סגנון">${PRINT_STYLES.map(s => `<button type="button" class="pp-chip" data-pp-style="${s}" aria-pressed="${state.style === s}">${s}</button>`).join('')}</div>
          <label class="pp-field pp-field--wide"><span>מה לכתוב ומה חשוב לכם</span><textarea class="input" data-pp-brief rows="4" maxlength="2000" dir="auto">${escape(state.brief)}</textarea></label>
          <button type="button" class="btn btn--ghost btn--sm" data-pp-pick><svg class="i i--sm"><use href="#i-upload"/></svg>צירוף לוגו או השראה</button><input type="file" hidden multiple accept="application/pdf,image/jpeg,image/png,image/webp" data-pp-file>${fileList(state.files, 'file')}`;
      }
      refresh(); numberSteps();
      const strip = $('.pp-templates', pdp), on = $('.pp-template[aria-pressed="true"]', pdp);
      if (strip && on && strip.scrollWidth > strip.clientWidth) { const a = strip.getBoundingClientRect(), b = on.getBoundingClientRect(); strip.scrollLeft += b.left - a.left - (a.width - b.width) / 2; }
    }
    // the steps count what is on the page (a ready template has a step more than a file)
    const numberSteps = () => $$('.pp-step h2 > span[aria-hidden]', pdp).filter(s => !s.closest('[hidden]')).forEach((s, i) => { s.textContent = String(i + 1); });
    // a choice is open when its price row exists with the rest of the current choices
    const open = (groupId, choiceId) => !!P.prices[printKey(product, {...state.options, [groupId]: choiceId})];
    const noTemplate = (groupId, choiceId) => groupId === 'size' && state.method === 'template' && !!P.templateSizes && !P.templateSizes.includes(choiceId);
    function renderOptions() {
      const sum = $('[data-pp-sum]', pdp); if (sum) sum.textContent = printLabels({...product, print: {...P, groups: P.groups.filter(g => g.place !== 'design')}}, state.options).join(' · ');
      $('[data-pp-options]', pdp).innerHTML = P.groups.filter(g => g.place !== 'design').map(g => `<div class="pp-group">${only ? '' : `<p class="opt__label">${escape(g.label)}</p>`}<div class="pp-chips" role="group" aria-label="${escape(g.label)}">${g.choices.map(c => `<button type="button" class="pp-chip${noTemplate(g.id, c.id) ? ' is-off' : ''}" data-group="${g.id}" data-choice="${c.id}" aria-pressed="${state.options[g.id] === c.id}"${noTemplate(g.id, c.id) ? ' aria-disabled="true" data-off' : ''}${open(g.id, c.id) ? '' : ' disabled'}><span class="pp-chip__main">${c.swatch ? `<i class="pp-chip__dot" style="--c:${c.swatch}" aria-hidden="true"></i>` : ''}${bidi(c.label)}</span>${c.note ? `<small>${bidi(c.note)}</small>` : ''}</button>`).join('')}</div></div>`).join('');
    }
    function renderPrice() {
      if (only) {
        const addBtn = $('[data-pp-add]', pdp); if (addBtn && !addBtn.disabled) addBtn.innerHTML = `${editing ? 'עדכון בסל' : 'הוספה לסל'}<span class="pp-buy__sum">${bidi(`${currency(P.designHour)} לשעה`)}</span>`;
        const sticky = $('.sticky-buy'); if (sticky) $('.sticky-buy__info').innerHTML = `${escape(product.name)}<b>${currency(P.designHour)} לשעה</b>`;
        return;
      }
      const foilAt = q => foilOn() ? Math.round(foilEach(product, state.foil === 'all') * q * 100) / 100 : 0;
      const pack = printTotal(product, state.options, state.quantity), total = pack ? pack + addrCost() + foilAt(state.quantity) : pack;
      $('[data-pp-ladder]', pdp).innerHTML = P.quantities.map(q => { const t0 = printTotal(product, state.options, q), t = t0 ? t0 + foilAt(q) : t0; return `<button type="button" class="pp-rung" data-qty="${q}" aria-pressed="${q === state.quantity}"><span>${packText(P, q)}</span><b>${t ? currency(t) : '—'}</b>${t ? `<small>${currency(Math.round(t / q * 100) / 100)} ליח׳</small>` : ''}</button>`; }).join('');
      const sample = $('[data-pp-sample]', pdp); if (sample) sample.hidden = state.method === 'custom';
      const parts = [[pack, `${state.quantity} ${P.unit}`], [foilAt(state.quantity), state.foil === 'all' ? 'זהב בשמות ובמסגרת' : 'הטבעת זהב'], [addrCost(), `${addrLines().length} כתובות`]].filter(([v]) => v);
      const brk = $('[data-pp-break]', pdp); if (brk) { brk.hidden = parts.length < 2; brk.innerHTML = parts.map(([v, l]) => `<span>${currency(v)} <small>${escape(l)}</small></span>`).join('<i aria-hidden="true">+</i>'); }
      syncUndo();
      const addBtn = $('[data-pp-add]', pdp); if (addBtn && !addBtn.disabled) addBtn.innerHTML = `${editing ? 'עדכון בסל' : 'הוספה לסל'}${total ? `<span class="pp-buy__sum">${currency(total)}</span>` : ''}`;
      const sticky = $('.sticky-buy'); if (sticky) { const before = $('.sticky-buy__info b')?.textContent; $('.sticky-buy__info').innerHTML = `${escape(packText(P, state.quantity))}<b>${total ? currency(total) : ''}</b>`; roll($('.sticky-buy__info b'), before); }
      const summary = $('[data-pp-summary]', pdp);
      if (summary) {
        const design = state.method === 'template' ? `${escape(P.templates.find(t => t.id === state.template)?.label || '')}${(P.fonts || []).find(x => x.id === state.font) ? ` · ${escape(P.fonts.find(x => x.id === state.font).label)}` : ''}` : escape(PRINT_METHOD[state.method] || '');
        summary.innerHTML = `<p class="pp-summary__head">ההזמנה שלכם</p><ul class="pp-summary__rows"><li><span>עיצוב</span><b>${design}</b></li><li><span>מפרט</span><b>${bidi(printLabels(product, state.options).join(' · '))}</b></li><li><span>כמות</span><b>${packText(P, state.quantity)}${pack ? ` · ${currency(Math.round(pack / state.quantity * 100) / 100)} ליח׳` : ''}</b></li>${foilOn() ? `<li><span>זהב</span><b>${state.foil === 'all' ? 'בשמות ובמסגרת' : escape(P.extras.foil.short)} · ${currency(foilAt(state.quantity))}</b></li>` : ''}${addrCost() ? `<li><span>כתובות</span><b>${addrLines().length} מעטפות · ${currency(addrCost())}</b></li>` : ''}</ul>
          <div class="pp-summary__total"><span>סה״כ<small>כולל מע״מ</small></span><b data-roll="pp-sum">${total ? currency(total) : '—'}</b></div>
          <button class="btn btn--primary btn--lg" type="button" data-pp-add-mirror>${editing ? 'עדכון בסל' : 'הוספה לסל'}</button>`;
      }
    }
    // the envelopes, addressed: a line per guest, priced per envelope; only with an envelope chosen
    const addrLines = () => addressList(state.addresses);
    const addrOn = () => !!P.addressing && !!state.addressing && !!state.options.envelope && state.options.envelope !== 'none';
    const addrCost = () => addrOn() ? Math.round(addrLines().length * P.addressing.price * 100) / 100 : 0;
    function renderAddr() {
      const box = $('[data-pp-addr]', pdp); if (!box) return;
      const env = state.options.envelope && state.options.envelope !== 'none';
      box.hidden = !env;
      if (!env) return;
      const n = addrLines().length;
      box.innerHTML = `<h2><span aria-hidden="true">5</span>כתובות על המעטפות</h2>
        <label class="pp-tick pp-addr__toggle"><input type="checkbox" data-pp-addr-on${state.addressing ? ' checked' : ''}><span>${escape(P.addressing.label)}</span><em>${currency(P.addressing.price)} למעטפה</em></label>
        <div class="pp-addr" ${state.addressing ? '' : 'hidden'}><label class="pp-field pp-field--wide"><span>שם וכתובת, שורה לכל מעטפה <small class="pp-heb" data-pp-addr-count>${n ? `${n} מעטפות · ${currency(addrCost())}` : ''}</small></span><textarea class="input" data-pp-addresses rows="6" maxlength="80000" dir="auto">${escape(state.addresses || '')}</textarea></label></div>`;
    }
    const all = () => { renderWays(); renderDesign(); renderOptions(); renderAddr(); renderPrice(); numberSteps(); };
    const showError = message => { const el = $('[data-pp-error]', pdp); el.hidden = !message; el.textContent = message || ''; };
    const uploadFile = file => api('/api/uploads', undefined, {method: 'POST', headers: {'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name)}, body: file});

    // the stage shows the live design, or the product's photo; any change to the design brings the design back
    // the stage shows the live design, or "בתמונה": the design in a scene (it lies on the table, by its envelope), and
    // the shop's own photos one dot further
    let photoPick = 'scene', sceneRun = 0;
    const scene = $('[data-pp-scene]', pdp);
    function paintScene(p = 1) {
      if (!scene || scene.hidden || !window.DR_SCENE) return;
      const box = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), s = size();
      scene.width = Math.round(box.width * dpr); scene.height = Math.round(box.height * dpr);
      if (photoPick === 'suite') return paintSuite(p);
      window.DR_SCENE.draw(scene, sceneArgs(900, p));
    }
    function sceneArgs(long, p) {
      const s = size(), page = side => { const cv = document.createElement('canvas'); cv.width = Math.round(s.w >= s.h ? long : long * s.w / s.h); cv.height = Math.round(s.w >= s.h ? long * s.h / s.w : long); drawPaper(cv, side, shown(false)); return cv; };
      const envChoice = P.groups.find(g => g.id === 'envelope')?.choices.find(c => c.id === state.options.envelope), env = envChoice?.swatch && sizeChoice().env;
      const backable = twoSided() && (state.method === 'template' || state.uploads.length > 1);
      return {renderer: P.renderer, front: page('front'), back: backable ? page('back') : null, envelope: env ? {w: env[0], h: env[1], color: envChoice.swatch, address: addrOn() ? addrLines()[0] || '' : ''} : null, cm: s, p};
    }
    // "הסט שלכם": the invitation, the menu, a table number and a seating card, in this design, colour and names; for the
    // business set, the letterhead, an envelope, the business card and a magnet with this logo, design, colour and details
    function paintSuite(p) {
      const biz = (P.suite?.id || 'simcha') === 'biz';
      const couple = String(state.fields.names || (state.fields.groom && state.fields.bride ? `${state.fields.bride} ו${state.fields.groom}` : '') || state.fields.name || '').trim();
      const piece = (id, extra = {}) => {
        const q = id === product.id ? product : currentProduct(id); if (!q?.print) return null;
        const Q = q.print, sizeC = Q.groups.find(g => g.id === 'size')?.choices.find(c => c.id === Q.defaults.size) || Q.groups.find(g => g.id === 'size')?.choices[0]; if (!sizeC) return null;
        const fields = Object.fromEntries(Q.fields.filter(f => !f.showIf || f.showIf.not).map(f => [f.id, f.value || f.values?.[Q.defaults[f.valueBy]] || f.sample || '']));
        if (biz) { const mine = shown(false); for (const k of Object.keys(fields)) if (mine[k]) fields[k] = mine[k]; }
        else if (couple) for (const k of ['names', 'name', 'event', 'signature']) if (k in fields) fields[k] = couple;
        if (state.fields.date && 'date' in fields) fields.date = state.fields.date;
        Object.assign(fields, extra);
        const long = 900, cv = document.createElement('canvas'); cv.width = Math.round(sizeC.w >= sizeC.h ? long : long * sizeC.w / sizeC.h); cv.height = Math.round(sizeC.w >= sizeC.h ? long * sizeC.h / sizeC.w : long);
        R.render(cv, {product: Q.renderer, variant: q.id, size: {w: sizeC.w, h: sizeC.h}, template: Q.templates.some(t => t.id === state.template) ? state.template : Q.templates[0].id,
          color: Q.palette.includes(state.color) ? state.color : Q.palette[0], fields, font: (Q.fonts || []).find(x => x.id === state.font) || null, options: Q.defaults, labels: {}, body: state.body || '', logo: Q.imageLabel ? logoImg() : null, side: extra.side || 'front'});
        return {cv, cm: {w: sizeC.w, h: sizeC.h}};
      };
      if (biz) {
        const own = id => id === product.id ? {cv: (() => { const s = size(), cv = document.createElement('canvas'), long = 900; cv.width = Math.round(s.w >= s.h ? long : long * s.w / s.h); cv.height = Math.round(s.w >= s.h ? long * s.h / s.w : long); drawPaper(cv, 'front', shown(false)); return cv; })()} : piece(id);
        return window.DR_SCENE.draw(scene, {renderer: 'brand', set: {letter: own('letterhead')?.cv, envelope: own('business-envelopes')?.cv, card: own('business-cards')?.cv, cardBack: piece('business-cards', {side: 'back'})?.cv, magnet: own('magnets')?.cv}, p});
      }
      const invite = P.renderer === 'invitation' ? {cv: (() => { const s = size(), cv = document.createElement('canvas'), long = 900; cv.width = Math.round(s.w >= s.h ? long : long * s.w / s.h); cv.height = Math.round(s.w >= s.h ? long * s.h / s.w : long); drawPaper(cv, 'front', shown(false)); return cv; })(), cm: size()} : piece('wedding-invitations');
      const menu = piece('event-menus'), table = piece('table-numbers', {numbers: '7'}), seat = piece('seating-cards', {guests: `משפחת כהן, שולחן 7`});
      const wed = currentProduct('wedding-invitations')?.print, envC = wed?.groups.find(g => g.id === 'envelope')?.choices.find(c => c.id === (state.options.envelope && state.options.envelope !== 'none' ? state.options.envelope : 'cream'));
      window.DR_SCENE.draw(scene, {renderer: 'suite', set: {invite: invite.cv, menu: menu?.cv, table: table?.cv, seat: seat?.cv}, envelope: envC?.swatch ? {w: 19, h: 13, color: envC.swatch} : null, cm: invite.cm, p});
    }
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const tilt = (x, y) => { if (!scene || scene.hidden || reduceMotion) return; scene.style.transform = `perspective(1100px) rotateX(${(-y * 2.4).toFixed(2)}deg) rotateY(${(x * 3.2).toFixed(2)}deg) scale(1.015)`; stage.style.setProperty('--lx', `${50 + x * 40}%`); stage.style.setProperty('--ly', `${40 + y * 40}%`); };
    stage.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = stage.getBoundingClientRect(); tilt((e.clientX - r.left) / r.width - .5, (e.clientY - r.top) / r.height - .5); });
    stage.addEventListener('pointerleave', () => { if (scene) scene.style.transform = ''; stage.style.removeProperty('--lx'); stage.style.removeProperty('--ly'); });
    addEventListener('deviceorientation', e => { if (e.gamma == null || !stage.classList.contains('is-photo')) return; tilt(clamp(e.gamma / 30, -.5, .5), clamp((e.beta - 45) / 30, -.5, .5)); });
    function playScene() {
      const run = ++sceneRun;
      if (reduceMotion) return paintScene(1);
      const t0 = performance.now(), tick = now => { if (run !== sceneRun || scene.hidden) return; const k = Math.min(1, (now - t0) / 700); paintScene(k); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
    const showView = view => {
      const photo = $('[data-pp-photo]', pdp), on = view === 'photo';
      if (on === stage.classList.contains('is-photo')) return;
      $$('[data-pp-view]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ppView === view)));
      stage.classList.toggle('is-photo', on); const dots = $('[data-pp-dots]', pdp); if (dots) dots.hidden = !on;
      const sceneOn = on && (photoPick === 'scene' || photoPick === 'suite');
      if (scene) scene.hidden = !sceneOn; if (photo) photo.hidden = !on || sceneOn;
      if (sceneOn) playScene();
      else if (on && photo && !reduceMotion) photo.animate([{opacity: 0, transform: 'scale(1.03)'}, {opacity: 1, transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.16,1,.3,1)'});
    };
    pdp.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.matches('[data-pp-full]')) return openBig();
      if (b.matches('[data-pp-undo]')) return stepBack(undoStack, redoStack);
      if (b.matches('[data-pp-redo]')) return stepBack(redoStack, undoStack);
      if (b.dataset.ppView) return showView(b.dataset.ppView);
      if (b.dataset.ppPhotoI !== undefined) {
        photoPick = b.dataset.ppPhotoI;
        $$('[data-pp-photo-i]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        const photo = $('[data-pp-photo]', pdp), sceneOn = photoPick === 'scene' || photoPick === 'suite';
        if (scene) scene.hidden = !sceneOn; photo.hidden = sceneOn;
        if (sceneOn) return playScene();
        const src = product.photos[Number(photoPick)], small = src.replace(/[.]webp$/, '-480.webp');
        Object.assign(photo, {src: small, srcset: `${small} 480w, ${src} 960w`});
        if (!reduceMotion) photo.animate([{opacity: .3}, {opacity: 1}], {duration: 300, easing: 'ease-out'});
        return;
      }
      if (b.closest('.pp-info')) showView('design');
      if (b.dataset.way) { state.method = b.dataset.way; state.side = 'front'; keep(); return all(); }
      if (b.dataset.side) return turnTo(b.dataset.side);
      if (b.dataset.ppTstyle) { tStyle = b.dataset.ppTstyle; return renderDesign(); }
      if (b.dataset.ppBody) { state.body = b.dataset.ppBody; $$('[data-pp-body]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); keep(); refresh(); return settle(); }
      if (b.dataset.ppFoilAll !== undefined) { state.foil = state.lastFoil = b.dataset.ppFoilAll ? 'all' : true; $$('[data-pp-foil-all]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); keep(); renderPrice(); refresh(); return sweep(); }
      if (b.dataset.ppTemplate) { previewT = ''; state.template = b.dataset.ppTemplate; $$('[data-pp-template]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); keep(); paint(); return settle(); }
      if (b.dataset.ppFont !== undefined) { state.font = b.dataset.ppFont; $$('[data-pp-font]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); keep(); R.loadFonts().then(refresh); return settle(); }
      if (b.dataset.ppColor) { state.color = b.dataset.ppColor; state.colorPicked = true; $$('[data-pp-color]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); const name = $('[data-pp-color-name]', pdp); if (name) name.textContent = b.getAttribute('aria-label'); keep(); refresh(); return settle(); }
      if (b.matches('[data-pp-fold-btn]')) { const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); b.closest('[data-pp-fold]').classList.toggle('is-open', open); return; }
      if (b.dataset.ppStyle) { state.style = b.dataset.ppStyle; $$('[data-pp-style]', pdp).forEach(x => x.setAttribute('aria-pressed', String(x === b))); return keep(); }
      if (b.dataset.group && b.hasAttribute('data-off')) { toast(`ל${($('.pp-chip__main', b) || b).textContent.trim()} אין עיצוב מוכן. אפשר להעלות קובץ או לבקש עיצוב אישי`); return; }
      if (b.dataset.guest) { const n = listLines().length; state.guest = ((state.guest || 0) + Number(b.dataset.guest) + n) % n; return paint(); }
      if (b.dataset.group) {
        pick(b.dataset.group, b.dataset.choice);
        const tone = P.groups.find(g => g.id === b.dataset.group)?.choices.find(c => c.id === b.dataset.choice)?.color;
        if (tone && !state.colorPicked && P.palette.includes(tone)) state.color = tone;
        // a combination that is not sold (a folded A4 is printed on both sides) moves to the nearest one that is
        if (!printTotal(product, state.options, state.quantity)) for (const g of P.groups) if (!open(g.id, state.options[g.id])) state.options[g.id] = g.choices.find(c => open(g.id, c.id))?.id || state.options[g.id];
        if (!templateOk() && state.method === 'template') state.method = 'upload';
        keep(); return all();
      }
      if (b.dataset.qty) { state.quantity = Number(b.dataset.qty); keep(); renderAddr(); return renderPrice(); }
      if (b.matches('[data-pp-logo]')) return $('[data-pp-logo-file]', pdp).click();
      if (b.matches('[data-pp-logo-remove]')) { state.logo = null; keep(); return renderDesign(); }
      if (b.matches('[data-pp-pick]')) return $('[data-pp-file]', pdp).click();
      if (b.dataset.removeUpload) { state.uploads.splice(Number(b.dataset.removeUpload), 1); keep(); return renderDesign(); }
      if (b.dataset.removeFile) { state.files.splice(Number(b.dataset.removeFile), 1); keep(); return renderDesign(); }
      if (b.matches('[data-pp-add]')) return add(b, {sample: !!editing?.sample});
      if (b.matches('[data-pp-sample]')) return add(b, {sample: true});
      if (b.matches('[data-pp-add-mirror]')) return add($('[data-pp-add]', pdp));
      if (b.matches('[data-pp-share]')) return share(b);
    });
    // "what do you think?": the design as it is now, under a private link, sent on WhatsApp to whoever decides with you
    async function share(b) {
      const win = window.open('', '_blank'), error = $('[data-pp-error]', pdp), label = $('span', b);
      b.disabled = true; error.hidden = true;
      try {
        const {id} = await api('/api/drafts', {productId: product.id, state: snapshot()});
        const link = new URL(`product.html?id=${encodeURIComponent(product.id)}&draft=${id}`, location.href).href;
        const wa = `https://wa.me/?text=${encodeURIComponent(`${product.name}: מה דעתך?\n${link}`)}`;
        if (win) win.location.href = wa; else location.href = wa;
        b.classList.add('is-sent'); label.textContent = 'הקישור נשלח לוואטסאפ';
        setTimeout(() => { b.classList.remove('is-sent'); label.textContent = 'שליחת הטיוטה בוואטסאפ'; }, 3200);
      } catch (err) { win?.close(); error.textContent = err.message; error.hidden = false; }
      finally { b.disabled = false; }
    }
    pdp.addEventListener('toggle', e => { if (e.target.matches?.('[data-pp-more]')) moreOpen = e.target.open; }, true);
    pdp.addEventListener('input', e => {
      const t = e.target;
      showView('design');
      if (t.matches('[data-pp-foil]')) { state.foil = t.checked ? (state.lastFoil || true) : false; const more = $('.pp-foil__more', pdp); if (more) more.hidden = !t.checked; $('.pp-swatches', pdp)?.classList.toggle('is-foil', t.checked); keep(); renderPrice(); refresh(); if (t.checked) sweep(); return; }
      if (t.matches('[data-pp-addr-on]')) { state.addressing = t.checked; keep(); renderAddr(); renderPrice(); if (t.checked) $('[data-pp-addresses]', pdp)?.focus(); return; }
      if (t.matches('[data-pp-addresses]')) {
        state.addresses = t.value; keep();
        const n = addrLines().length, count = $('[data-pp-addr-count]', pdp);
        if (count) count.textContent = n ? `${n} מעטפות · ${currency(addrCost())}` : '';
        t.toggleAttribute('aria-invalid', n > state.quantity);
        return renderPrice();
      }
      const datePart = t.closest('[data-pp-date]');
      if (datePart) {
        const id = datePart.dataset.ppDate, part = k => $(`[data-part="${k}"]`, datePart).value, [d, m, y] = ['d', 'm', 'y'].map(part);
        const iso = d && m && y ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
        state.fields[id] = iso && H()?.valid(iso) ? iso : ''; state.touched = true; clearFieldError(t);
        const heb = datePart.parentElement.querySelector('[data-pp-heb]'); if (heb) heb.innerHTML = dateLine(state.fields[id]);
        keep(); return refresh();
      }
      if (t.dataset.ppField) {
        state.fields[t.dataset.ppField] = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value; state.touched = true; clearFieldError(t);
        if (['names', 'groom', 'name', 'title'].includes(t.dataset.ppField)) { const word = String((visible(P.fields.find(f => f.id === 'names') || {}) && state.fields.names) || state.fields.groom || state.fields.name || state.fields.title || '').trim().split(/\s+/)[0] || 'שמחה'; $$('.pp-font__sample', pdp).forEach(el => { el.textContent = word; }); }
        if (t.type === 'date') { const heb = t.closest('label').querySelector('[data-pp-heb]'); if (heb) heb.innerHTML = dateLine(t.value); }
        const count = t.closest('label').querySelector('[data-pp-count]'); if (count) count.textContent = countText(t.value);
        keep(); return refresh();
      }
      if (t.matches('[data-pp-brief]')) { state.brief = t.value; keep(); }
    });
    pdp.addEventListener('change', async e => {
      const t = e.target;
      if (t.matches('[data-pp-designer]')) { state.method = t.checked ? 'custom' : templateOk() ? 'template' : 'upload'; state.side = 'front'; keep(); return all(); }
      if (t.matches('[data-pp-logo-file]')) {
        const file = t.files[0]; t.value = ''; if (!file) return;
        try { const ref = await uploadFile(file); state.logo = {ref, name: file.name, local: URL.createObjectURL(file)}; keep(); renderDesign(); } catch (error) { toast(error.message); }
      }
      if (t.matches('[data-pp-file]')) {
        const chosen = [...t.files].slice(0, 4); t.value = '';
        for (const file of chosen) {
          if (file.size > 25 * 1024 * 1024) { toast(`${file.name}: עד 25MB לקובץ`); continue; }
          try {
            if (state.method === 'upload') {
              const info = await inspectPrintFile(file, size(), P.bleed, state.options.sides);
              const ref = await uploadFile(file);
              state.uploads.push({ref, name: file.name, type: file.type, checks: info.checks, pages: info.pages, local: info.image?.src});
            } else state.files.push({ref: await uploadFile(file), name: file.name, type: file.type});
          } catch (error) { toast(error.message); }
        }
        keep(); renderDesign();
      }
    });
    function flyToCart() {
      const target = $$('.cartbtn__count').map(el => el.closest('a')).find(a => a && a.offsetParent), from = canvas.getBoundingClientRect();
      if (reduceMotion || only || !target || !from.width || !document.body.animate) return Promise.resolve();
      const to = target.getBoundingClientRect(), ghost = new Image();
      try { ghost.src = canvas.toDataURL('image/jpeg', .8); } catch { return Promise.resolve(); }
      ghost.className = 'pp-ghost'; ghost.alt = '';
      Object.assign(ghost.style, {left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`});
      document.body.append(ghost);
      const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
      const flight = ghost.animate([{transform: 'none', opacity: 1}, {transform: `translate(${dx * .45}px, ${dy * .35 - 50}px) scale(.5) rotate(-6deg)`, opacity: 1, offset: .5},
        {transform: `translate(${dx}px, ${dy}px) scale(.06) rotate(-14deg)`, opacity: .3}], {duration: 700, easing: 'cubic-bezier(.45,0,.2,1)'});
      return Promise.race([flight.finished, new Promise(r => setTimeout(r, 900))]).catch(() => {}).finally(() => ghost.remove());
    }
    async function add(button, {sample = !!editing?.sample} = {}) {
      if (editing?.adminView) return toast('תצוגת ניהול: כאן רק רואים מה הלקוח בחר. שום דבר לא נשמר');
      previewT = ''; showError(''); button.disabled = true; const label = button.innerHTML; button.textContent = 'מכינים…';
      try {
        let files = [], print = {method: state.method}, thumbUrl = '';
        if (state.method === 'template') {
          const missing = P.fields.find(f => f.required && visible(f) && !String(state.fields[f.id] || '').trim());
          const stop = (f, message) => { if (fieldError(f.id, message)) throw Object.assign(new Error(message), {inline: true}); throw new Error(message); };
          if (missing) stop(missing, `מלאו ${missing.label}`);
          const badDate = P.fields.find(f => f.type === 'date' && state.fields[f.id] && !H()?.valid(state.fields[f.id]));
          if (badDate) stop(badDate, `${badDate.label} אינו תקין`);
          const past = P.fields.find(f => f.type === 'date' && state.fields[f.id] && state.fields[f.id] < todayISO && !/greg/.test(f.id));
          if (past) stop(past, `${past.label}: התאריך כבר עבר`);
          const badNumber = P.fields.find(f => f.type === 'number' && state.fields[f.id] && !/^\d{1,8}$/.test(String(state.fields[f.id]).trim()));
          if (badNumber) stop(badNumber, `${badNumber.label}: רק ספרות`);
          const over = P.fields.find(f => f.perUnit && linesOf(state.fields[f.id]) > state.quantity);
          if (over) stop(over, `${linesOf(state.fields[over.id])} שורות ב${over.label}, יותר מ־${state.quantity} ${P.unit}. בחרו חבילה גדולה יותר`);
          await R.loadFonts();
          for (const side of twoSided() ? ['front', 'back'] : ['front']) {
            const blob = await R.printFile(draw({bleed: P.bleed, fields: clean(), side}));
            files.push(await uploadFile(new File([blob], `${product.id}-${P.sideLabels[side === 'front' ? 0 : 1]}.jpg`, {type: 'image/jpeg'})));
          }
          if (foilOn()) files.push(await uploadFile(new File([await R.foilFile(draw({bleed: P.bleed, fields: clean(), side: 'front'}))], `${product.id}-זהב.jpg`, {type: 'image/jpeg'})));
          print = {method: 'template', template: state.template, color: state.color, fields: clean(), ...(fontOf() ? {font: state.font} : {}), ...(state.logo ? {logo: state.logo.ref} : {}), ...(foilOn() ? {foil: state.foil === 'all' ? 'all' : true} : {})};
          const t = document.createElement('canvas'), s = size(); t.width = 220; t.height = Math.round(220 * s.h / s.w);
          R.render(t, draw({fields: clean(), side: 'front'})); thumbUrl = t.toDataURL('image/jpeg', .85);
        } else if (state.method === 'upload') {
          if (!state.uploads.length) throw new Error('העלו קובץ להדפסה');
          files = state.uploads.map(u => u.ref);
          const first = state.uploads.find(u => u.type.startsWith('image/'));
          if (first) { const img = imageOf(first.ref, first.local), t = document.createElement('canvas'); t.width = 220; t.height = Math.round(220 * img.naturalHeight / Math.max(1, img.naturalWidth)) || 140; t.getContext('2d').drawImage(img, 0, 0, t.width, t.height); try { thumbUrl = t.toDataURL('image/jpeg', .85); } catch {} }
        } else {
          if (!state.style) throw new Error('בחרו סגנון');
          if (!state.brief.trim()) throw new Error('כתבו מה צריך בעיצוב');
          files = state.files.map(f => f.ref); print = {method: 'custom', style: state.style, brief: state.brief.trim()};
        }
        if (!sample && addrOn() && addrLines().length) {
          if (addrLines().length > state.quantity) throw new Error(`${addrLines().length} כתובות, יותר מ־${state.quantity} ${P.unit}. בחרו חבילה גדולה יותר`);
          print.addresses = addrLines().join('\n');
        }
        const line = {id: sample && !editing?.sample ? crypto.randomUUID() : editing?.id || crypto.randomUUID(), productId: product.id, quantity: sample ? 1 : state.quantity, options: {...state.options}, text: '', files, print, printState: snapshot(), ...(sample ? {sample: true} : {})};
        await api('/api/quote', {items: [line], delivery: 'pickup'});
        try { if (thumbUrl) write('thumbs', {...read('thumbs', {}), [line.id]: thumbUrl}); } catch {}
        if (!editing || (sample && !editing.sample)) await flyToCart();
        saveCart(editing && (!sample || editing.sample) ? cart.map(l => l.id === editing.id ? line : l) : [...cart, line]);
        if (editing) { location.href = 'cart.html'; return; }
        if (sample) { toast(`דוגמה מודפסת של ${product.name} נוספה לסל`, {label: 'מעבר לסל', run: () => { location.href = 'cart.html'; }}); return; }
        try { localStorage.removeItem(`dr-${draftKey}`); } catch {}
        toast(`${product.name} נוסף לסל`, {label: 'מעבר לסל', run: () => { location.href = 'cart.html'; }});
      } catch (error) { showError(error.inline ? '' : error.message); } finally { button.disabled = false; button.innerHTML = label; }
    }
    // product page frame: crumbs, title, the sticky bar on phones; the gift sections below stay out
    document.title = `${product.name} | דפוס ראובן`;
    const crumb = $('.crumbs [aria-current]'); if (crumb) crumb.textContent = product.name;
    const catLink = $('.crumbs a[href^="category"]'); if (catLink) { catLink.href = 'category.html?category=print'; catLink.textContent = 'עיצוב ודפוס'; }
    const related = $('#more-title')?.closest('section'); if (related) related.hidden = true;
    const sticky = $('.sticky-buy'); if (sticky) { const link = $('a', sticky); link.href = '#'; link.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-bag"/></svg>${editing ? 'עדכון בסל' : 'הוספה לסל'}`; link.onclick = e => { e.preventDefault(); add($('[data-pp-add]', pdp)); }; sticky.removeAttribute('aria-hidden'); link.removeAttribute('tabindex'); }
    if (state.logo) imageOf(state.logo.ref);
    state.uploads.forEach(u => { if (u.type?.startsWith('image/')) imageOf(u.ref); });
    all();
    new ResizeObserver(() => paint()).observe(stage);
    R.loadFonts().then(refresh);
  }
  /* ---------- "כך הלקוח ראה": the product page opened by the admin on one line of an order ----------
     product.html?id=<product>&admin-order=<order id>&admin-line=<n> (admin.js orderViewUrl). The page and the designer
     open with what the customer chose and made, as they saw it, and nothing is saved: no cart, no draft, no upload, no
     visit counted. A change to how the product page or the designer reads a cart line must keep this working (see
     README, "תצוגת ניהול"). */
  const adminOrder = params.get('admin-order');
  // the same view from a share link (/v/<link> → ?shared-view=<link>), for someone outside the admin: one line, no way back into the order
  const sharedView = params.get('shared-view');
  // the designer's own state, rebuilt from what the order kept (lib/store.mjs designData): the photos, where each one sits, the texts
  async function editorStateOf(item) {
    const d = item.design; if (!d) return null;
    const sizeOf = f => new Promise(done => { const img = new Image(); img.onload = () => done({w: img.naturalWidth, h: img.naturalHeight}); img.onerror = () => done({w: 0, h: 0}); img.src = fileUrl(f); });
    const photos = await Promise.all((item.files || []).map(async f => ({ref: f, key: f.id, name: f.name, ...await sizeOf(f)})));
    return {v: 1, turned: !!d.print?.turned, layout: d.layout, bg: d.bg, texts: d.texts.map(t => ({...t})), photos,
      cells: d.cells.map(c => ({photo: c.file, x: c.x, y: c.y, zoom: c.zoom, fit: c.fit, rotate: c.rotate}))};
  }
  // the print file the customer approved, as the designer's summary shows it (the same picture, not a new rendering)
  const previewOf = item => !item.design?.preview ? Promise.resolve(null) : new Promise(done => {
    const img = new Image(); img.onerror = () => done(null);
    img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); done({ref: item.design.preview, url: img.src, canvas: c, w: c.width, h: c.height}); };
    img.src = fileUrl(item.design.preview);
  });
  // a print line (business cards, invitations…): the editor's state from what the order kept (lib/printshop.mjs line)
  const printStateOf = item => { const p = item.print || {}, files = (item.files || []).map(f => ({ref: f, name: f.name, type: f.type}));
    return {method: p.method || 'template', template: p.template, color: p.color, font: p.font || '', foil: p.foil ? (p.foilFrame ? 'all' : true) : false, fields: {...(p.fields || {})}, touched: true,
      logo: p.logo ? {ref: p.logo, name: p.logo.name} : null, uploads: p.method === 'upload' ? files : [], files: p.method === 'custom' ? files : [], style: p.style || '', brief: p.brief || '',
      addressing: !!p.addresses, addresses: p.addresses || '', options: item.options, quantity: item.quantity}; };
  function adminViewBar(v) {
    const bar = document.createElement('div'); bar.className = 'admin-view-bar'; bar.setAttribute('role', 'note');
    const link = n => `product.html?${new URLSearchParams({id: v.lines[n].productId, 'admin-order': v.id, 'admin-line': n})}`;
    if (v.shared) { const robots = document.createElement('meta'); robots.name = 'robots'; robots.content = 'noindex, nofollow'; document.head.append(robots);
      bar.innerHTML = `<div class="admin-view-bar__in"><b>${escape(viewTitle(v))}</b><span>כך נראה העיצוב של ${escape(v.item.name)} באתר. אפשר להסתכל; שום שינוי לא נשמר. הקישור פעיל עד ${escape(new Date(v.expiresAt).toLocaleDateString('he-IL', {day: 'numeric', month: 'numeric'}))}.</span></div>`;
      document.body.prepend(bar); document.body.classList.add('is-admin-view'); return; }
    bar.innerHTML = `<div class="admin-view-bar__in"><b>${escape(viewTitle(v))}</b><span>כך הלקוח ראה את ${escape(v.item.name)} באתר. שום שינוי כאן לא נשמר.</span>${v.count > 1 ? `<nav aria-label="פריטים בהזמנה">${v.lines.map((l, n) => n === v.line ? `<span aria-current="page">${n + 1}</span>` : `<a href="${escape(link(n))}" title="${escape(l.name)}">${n + 1}</a>`).join('')}</nav>` : ''}<a class="admin-view-bar__back" href="/admin#${encodeURIComponent(v.id)}">חזרה להזמנה</a></div>`;
    document.body.prepend(bar); document.body.classList.add('is-admin-view');
  }
  const viewTitle = v => v.shared ? 'תצוגת עיצוב · דפוס ראובן' : `תצוגת ניהול · הזמנה ${v.number ? `#${v.number}` : v.id}`;
  async function adminViewPage() {
    const stop = waitR($('.pdp'), 'פותחים את ההזמנה');
    let v;
    try { v = await api(sharedView ? `/api/view/${encodeURIComponent(sharedView)}` : `/api/admin/orders/view?${new URLSearchParams({id: adminOrder, line: params.get('admin-line') || '0'})}`); }
    catch (error) { stop(); $('.pdp').innerHTML = sharedView ? `<div class="store-empty"><h2>${escape(error.message)}</h2><a class="btn btn--primary" href="index.html">לאתר של דפוס ראובן</a></div>` : `<div class="store-empty"><h2>${escape(error.message)}</h2><a class="btn btn--primary" href="/admin-login?next=${encodeURIComponent(location.pathname + location.search)}">כניסה לניהול</a></div>`; return; }
    const item = v.item, view = {id: 'admin-view', adminView: v, options: item.options, quantity: item.quantity};
    if (item.kind === 'print') Object.assign(view, {printState: printStateOf(item), ...(item.print?.sample ? {sample: true} : {})});
    else Object.assign(view, {editorState: await editorStateOf(item), exported: await previewOf(item)});
    stop(); adminViewBar(v);
    productPage(view);
  }
  function productPage(view) {
    if ((adminOrder || sharedView) && !view) return adminViewPage();
    const product=currentProduct(params.get('id')||'mug-classic'); const editing=view||cart.find(l=>l.id===params.get('edit'));
    if(product&&!view)try{write('viewed',[product.id,...read('viewed',[]).filter(id=>id!==product.id)].slice(0,12));}catch{}
    if(product&&product.kind!=='print')markNav('gifts');
    if(product?.kind==='print'){
      const shared=!editing&&params.get('draft');
      if(!shared)return printPage(product,editing);
      const clear=()=>{const u=new URL(location.href);u.searchParams.delete('draft');history.replaceState(history.state,'',u);};
      const stopDraft=waitR($('.pdp'),'פותחים את הטיוטה');
      return api(`/api/drafts/${encodeURIComponent(shared)}`).finally(stopDraft).then(d=>{if(d.productId===product.id)write(`print-draft-${product.id}`,d.state);}).catch(()=>{}).finally(()=>{clear();printPage(product);});
    }
    if(!product) { $('.pdp').innerHTML=empty('המוצר לא נמצא');return; }
    const designable=product.design!==false&&product.maxFiles>0&&!!window.DRDesigner;
    // An unfinished design is kept per product, so leaving the page never loses the customer's work.
    const draftKey=`draft-${product.id}`;let draft=editing?null:read(draftKey,null);
    const pickSize=product.sizeLabel==='מידה';
    let options=editing?.options ? {...editing.options} : {color:product.colors[0],size:pickSize?'':product.sizes?.[0].id||'',layout:'cover',...(draft?.options||{})};
    if(!product.colors.includes(options.color))options.color=product.colors[0];if(product.sizes&&!(pickSize&&!options.size)&&!product.sizes.some(s=>s.id===options.size))options.size=pickSize?'':product.sizes[0].id;
    let quantity=editing?.quantity||product.minQty;
    document.body.classList.add('product-blue');
    const pdp=$('.pdp');pdp.classList.add('pdp--gift');pdp.dataset.product=product.id;
    const info=$('.info');info.dataset.product=product.id;
    const addons=(product.addons||[]).map(currentProduct).filter(Boolean);const specs=[['מספר קטלוגי',product.sku],...product.specs].filter(([,v])=>v);
    // the product's own noun on the button and in the steps ("לעיצוב הספל"), the general word for the rest
    const noun={'ספל':'הספל','מאג':'הספל','כוס':'הכוס','בקבוק':'הבקבוק','תרמוס':'התרמוס','תיק':'התיק','שעון':'השעון','מסגרת':'המסגרת','כרית':'הכרית','חולצה':'החולצה','מגבת':'המגבת','פאזל':'הפאזל','מחברת':'המחברת','סינר':'הסינר','קלמר':'הקלמר','מגנט':'המגנט','כובע':'הכובע','צלחת':'הצלחת'}[product.name.split(' ')[0]]||'המוצר';
    const ctaLabel=()=>editing?.adminView?(editing.adminView.shared?'לצפייה בעיצוב':'לעיצוב של הלקוח'):editing?'עריכת העיצוב':draft?'המשך העיצוב':`לעיצוב ${noun}`;
    const qtyBlock=`<div class="gift-quantity"><div><label class="opt__label" for="product-qty">כמות</label><div class="qty" role="group" aria-label="כמות"><button type="button" data-step="+" aria-label="הוספת יחידה"><svg class="i"><use href="#i-plus"/></svg></button><input type="number" id="product-qty" min="${product.minQty}" max="999" step="1" inputmode="numeric" value="${quantity}" aria-label="כמות"><button type="button" data-step="-" aria-label="הפחתת יחידה"><svg class="i"><use href="#i-minus"/></svg></button></div></div>${product.tiers?.length?'<button type="button" class="gift-tier-link" data-show-tiers aria-controls="gift-tiers" aria-expanded="false">מחירים לפי כמות <svg class="i"><use href="#i-chev-down"/></svg></button>':''}</div>`;
    const priceBlock=`<div class="gift-price" aria-live="polite" aria-atomic="true"><strong data-unit-price></strong><span data-unit-context></span><p id="buy-total"></p></div>`;
    const favorite=`<button class="wishbtn" data-toggle aria-pressed="false" aria-label="הוספה למועדפים"><svg class="i"><use href="#i-heart"/></svg></button>`;
    const designBlock=`<div class="design-cta" data-buy="away"><button class="btn btn--primary btn--lg design-cta__go" id="start-design" type="button"><svg class="i"><use href="#i-pen"/></svg><span>${ctaLabel()}</span></button>${favorite}<p class="design-cta__note">הוסיפו שם, תמונה או הקדשה</p><p class="design-cta__note" id="draft-note"${draft?'':' hidden'}>${draft?'<button class="linkbtn" type="button" id="drop-draft">להתחיל עיצוב חדש</button>':''}</p></div>`;
    const buyBlock=`<div class="buy" data-buy="away"><button class="btn btn--primary btn--lg" id="add-to-cart" type="button">הוספה לסל</button>${favorite}</div><p id="design-error" role="alert" hidden class="store-error"></p>`;
    info.innerHTML=`<div class="info__head"><h1 class="info__title">${escape(product.name)}</h1><p class="info__desc">${product.description.split(/(?<=[.!?])\s+/).map(bidi).join('<br>')}</p>${product.specs.length?`<ul class="gift-specs">${product.specs.slice(0,2).map(([k,v])=>`<li>${k==='נפח'?'':`${escape(k)} `}${bidi(v)}</li>`).join('')}</ul>`:''}</div>${product.colors.length>1?'<div class="opt" id="product-colors"></div>':''}${product.sizes?sizePicker(product,options):''}${qtyBlock}${product.tiers?.length?'<details class="gift-tiers" id="gift-tiers"><summary><svg class="i" aria-hidden="true"><use href="#i-chev-down"/></svg>מחירים לפי כמות</summary><div class="tiers__list" id="tiers"></div></details>':''}${priceBlock}${designable?designBlock:buyBlock}${!designable&&addons.length?`<div class="opt addons"><p class="opt__label">מוסיפים להזמנה</p>${addons.map(a=>`<label class="addon"><input type="checkbox" data-addon="${a.id}"><img src="${escape(a.image)}" alt=""><span><b>${escape(a.name)}</b><small>${escape(a.description)}</small></span><em>+${currency(a.price)}</em></label>`).join('')}</div>`:''}<div class="acc gift-details"><details><summary><svg class="i gift-details__icon" aria-hidden="true"><use href="#i-truck"/></svg><b>איסוף ומשלוח</b><span class="gift-details__sum">איסוף מהדפוס: ${escape(business.address)}</span><svg class="i gift-details__chev" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="acc__body"><p><b>איסוף מהדפוס:</b> ${escape(business.address)}</p><p><a href="help.html#shipping">אפשרויות משלוח ועלויות</a></p></div></details><details><summary><svg class="i gift-details__icon" aria-hidden="true"><use href="#i-list"/></svg><b>פרטי המוצר</b><svg class="i gift-details__chev" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="acc__body"><dl class="specs">${specs.map(([k,v])=>`<dt>${escape(k)}</dt><dd>${bidi(v)}</dd>`).join('')}</dl></div></details></div>`;

    const showError=message=>{const el=$('#design-error');if(!el)return toast(message);el.hidden=!message;el.textContent=message;};
    function sync() {
      options.sizeLabel=options.size?sizeOf(product,options)?.label||'':'';
      const qtyInput=$('#product-qty');if(qtyInput)quantity=Math.min(999,Math.max(product.minQty,Math.floor(Number(qtyInput.value)||product.minQty)));
      const minus=$('[data-step="-"]',info),plus=$('[data-step="+"]',info);if(minus)minus.disabled=quantity<=product.minQty;if(plus)plus.disabled=quantity>=999;
      const line={productId:product.id,options,quantity};const unit=linePrice(line),list=listPrice(line);
      const unitEl=$('[data-unit-price]',info);if(unitEl)unitEl.textContent=currency(unit);
      const context=$('[data-unit-context]',info);if(context)context.textContent=quantity===1?'ליחידה אחת':`ליחידה בהזמנת ${quantity} יחידות`;
      // the ladder is rebuilt only when its prices change, so the selected step can slide from one button to the next
      const tiers=$('#tiers');if(tiers){const ladder=PRICING.ladder(product,options),key=ladder.map(s=>`${s.min}-${s.max}-${s.price}`).join();if(tiers.dataset.key!==key){tiers.dataset.key=key;tiers.innerHTML=ladder.map(step=>`<button type="button" class="tier" data-tier-qty="${step.min}" aria-pressed="false" aria-label="${step.max?`${step.min} עד ${step.max}`:`${step.min} ומעלה`} יחידות, ${currency(step.price)} ליחידה"><span><bdi dir="ltr">${step.max?`${step.min}–${step.max}`:`${step.min}+`}</bdi></span><b>${currency(step.price)}</b></button>`).join('');}$$('.tier',tiers).forEach((b,i)=>b.setAttribute('aria-pressed',String(quantity>=ladder[i].min&&(ladder[i].max===null||quantity<=ladder[i].max))));}
      const extras=$$('[data-addon]:checked').map(el=>currentProduct(el.dataset.addon)).filter(Boolean);const total=unit*quantity+extras.reduce((sum,a)=>sum+PRICING.unitPrice(a,{},quantity)*quantity,0);
      const totalEl=$('#buy-total');if(totalEl)totalEl.innerHTML=`<span>סכום ביניים${extras.length?' כולל תוספות':''}:</span><b>${currency(total)}</b>`;
      const sticky=$('.sticky-buy');if(sticky)$('.sticky-buy__info').innerHTML=`${unitsLabel(quantity)} · סכום ביניים<b>${currency(total)}</b>`;

    }
    const tone=sw=>{const m=/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(sw);if(!m)return ' is-mixed';const [r,g,b]=m.slice(1).map(x=>parseInt(x,16));return .299*r+.587*g+.114*b>165?' is-light':'';};
    function colors() {const box=$('#product-colors');if(!box)return;const label=product.optionLabel||'צבע',compact=product.colors.every(c=>c.length<=3),swatches=label==='צבע'&&product.colors.every(c=>swatchFor(c));box.innerHTML=`<p class="opt__label">בחרו ${escape(label)}</p><div class="choices ${swatches?'gift-swatches':compact?'choices--compact':'choices--inline'}" role="group" aria-label="${escape(label)}">${product.colors.map(c=>{const sw=label==='צבע'&&swatchFor(c);return `<button class="choice" type="button" data-color="${escape(c)}" aria-pressed="${c===options.color}">${sw?`<i class="choice__dot${tone(sw)}" style="--c:${sw}"><svg class="gift-color-check i" aria-hidden="true"><use href="#i-check"/></svg></i>`:''}${escape(c)}</button>`;}).join('')}</div>`;}
    const related=()=>{const others=catalog.filter(p=>p.category===product.category&&p.id!==product.id&&p.design!==false);return [...others.filter(p=>p.featured||p.badge),...others.filter(p=>!p.featured&&!p.badge)].slice(0,4);};
    function refreshCta(){const go=$('#start-design span');if(go)go.textContent=ctaLabel();const note=$('#draft-note');if(note){note.hidden=!draft;note.innerHTML=draft?'<button class="linkbtn" type="button" id="drop-draft">להתחיל עיצוב חדש</button>':'';}}
    function openDesigner() {
      const qty=$('#product-qty');if(qty&&!qty.reportValidity())return;
      sync();
      window.DRDesigner.open({
        product, options:{...options}, quantity, editing:!!editing, startStep:editing?.adminView?'summary':editing?'design':undefined,
        view: editing?.adminView ? {exported: editing.exported, label: viewTitle(editing.adminView), note: editing.adminView.shared ? 'כך נראה העיצוב באתר. אפשר לעבור בין השלבים; שום שינוי לא נשמר.' : ''} : null,
        state: (params.get('photo')==='last'||params.has('name'))&&!editing ? null : editing?.editorState || draft?.state || null,
        seedText: !editing ? (params.get('name')||'').trim().slice(0,40) : '',
        // photos stay available for the next product, and "your photo on…" opens with the same photo
        recentPhotos: ()=>editing?.adminView?[]:read('photos',[]), seedPhoto: params.get('photo')==='last'&&!editing ? read('photos',[])[0] : null,
        rememberPhoto: ph=>{if(editing?.adminView)return;try{write('photos',[ph,...read('photos',[]).filter(x=>x?.ref?.id!==ph.ref.id)].slice(0,12));}catch{}},
        photoProducts: current=>['glass-wall','clock-glass-round','crystal-heart','bottle-steel','mdf-block','magic-mirror','insta-board','mug-classic','teddy','pillow-square','acrylic-photo','button-pin'].map(currentProduct).filter(x=>x&&x.category!==current.category&&x.id!==current.id).slice(0,4),
        fileUrl, currency, pricing:PRICING, toast, productById:currentProduct, related:related(),
        swatch: c=>product.optionLabel==='צבע'?swatchFor(c):null,
        // the admin's view uploads nothing: a photo tried there stays in this browser
        upload: file=>editing?.adminView ? Promise.resolve({id:'admin-view-'+crypto.randomUUID(),token:'',name:file.name,type:file.type}) : api('/api/uploads',undefined,{method:'POST',headers:{'Content-Type':file.type,'X-File-Name':encodeURIComponent(file.name)},body:file}),
        onChange:(state,opts)=>{options={...options,...opts};if(editing)return;draft={state,options:opts,at:Date.now()};try{write(draftKey,draft);}catch{}},
        onAdd: async payload=>{
          if(editing?.adminView)throw new Error('תצוגת ניהול: שום דבר לא נשמר');
          const line={id:editing?.id||crypto.randomUUID(),productId:product.id,quantity:payload.quantity,options:payload.options,text:payload.text,files:payload.files,design:payload.design,editorState:payload.editorState};
          const extras=payload.addons.map(currentProduct).filter(Boolean).map(a=>({id:crypto.randomUUID(),productId:a.id,quantity:line.quantity,options:{color:a.colors[0],layout:'contain'},text:'',files:[]}));
          await api('/api/quote',{items:[line,...extras],delivery:'pickup'});
          if(payload.thumb)try{write('thumbs',{...read('thumbs',{}),[line.id]:payload.thumb});}catch{}
          saveCart(editing?cart.map(item=>item.id===editing.id?line:item):[...cart,line,...extras]);
          if(editing){location.href='cart.html';return;}
          draft=null;try{localStorage.removeItem(`dr-${draftKey}`);}catch{}
          quantity=line.quantity;const qty=$('#product-qty');if(qty)qty.value=quantity;
        },
        onClose: ()=>{options={...options};$$('[data-size]',info).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.size===options.size)));colors();refreshCta();sync();},
      });
    }
    async function add() {
      const button=$('#add-to-cart');if(!button)return;showError('');button.disabled=true;
      try {
        const qty=$('#product-qty');if(!qty.reportValidity())return;
        const line={id:crypto.randomUUID(),productId:product.id,quantity:Number(qty.value),options:{...options},text:'',files:[]};
        const extras=$$('[data-addon]:checked').map(el=>currentProduct(el.dataset.addon)).filter(Boolean).map(a=>({id:crypto.randomUUID(),productId:a.id,quantity:line.quantity,options:{color:a.colors[0],layout:'contain'},text:'',files:[]}));
        await api('/api/quote',{items:[line,...extras],delivery:'pickup'});
        saveCart([...cart,line,...extras]);toast(`${product.name} נוסף לסל`,{label:'מעבר לסל',run:()=>{location.href='cart.html';}});
      } catch(error){showError(error.message);} finally{button.disabled=false;}
    }
    pdp.addEventListener('click',e=>{
      if(e.target.closest('[data-show-tiers]')){const panel=$('#gift-tiers');panel.open=!panel.open;e.target.closest('button').setAttribute('aria-expanded',String(panel.open));if(panel.open)panel.scrollIntoView({block:'nearest',behavior:'instant'});return;}
      if(e.target.closest('#start-design'))return openDesigner();
      if(e.target.closest('#drop-draft')){draft=null;try{localStorage.removeItem(`dr-${draftKey}`);}catch{}refreshCta();return toast('העיצוב השמור נמחק');}
      const color=e.target.closest('[data-color]');if(color){options.color=color.dataset.color;colors();$$('[data-color]',info).find(b=>b.dataset.color===options.color)?.focus();}
      const size=e.target.closest('[data-size]');if(size){options.size=size.dataset.size;$$('[data-size]',info).forEach(b=>b.setAttribute('aria-pressed',String(b===size)));}
      const step=e.target.closest('[data-step]'),qty=$('#product-qty');if(step&&qty)qty.value=Math.min(999,Math.max(product.minQty,Number(qty.value)+(step.dataset.step==='+'?1:-1)));
      const tier=e.target.closest('[data-tier-qty]');if(tier){if(qty)qty.value=tier.dataset.tierQty;else quantity=Number(tier.dataset.tierQty);}
      sync();
    });
    info.addEventListener('input',e=>{if(e.target.id==='product-qty')sync();});info.addEventListener('change',e=>{if(e.target.id==='product-qty'){e.target.value=Math.min(999,Math.max(product.minQty,Math.floor(Number(e.target.value)||product.minQty)));sync();}else if(e.target.matches('[data-addon]'))sync();});
    if(!designable)$('#add-to-cart').onclick=add;
    const sticky=$('.sticky-buy');if(sticky){const link=$('a',sticky);link.href='#';link.textContent=designable?ctaLabel():'הוספה לסל';link.onclick=e=>{e.preventDefault();designable?openDesigner():add();};sticky.removeAttribute('aria-hidden');link.removeAttribute('tabindex');}
    $('.gallery__hint')?.remove();showGallery(product);const galleryBadge=$('.gallery__main .badge');if(galleryBadge){if(product.badge){galleryBadge.textContent=product.badge==='new'?'חדש':'רב מכר';galleryBadge.classList.toggle('badge--new',product.badge==='new');}else galleryBadge.remove();}document.title=`${product.name} | דפוס ראובן`;$('.crumbs [aria-current]').textContent=product.name;
    $('.crumbs a[href^="category"]').href=`category.html?category=${product.category}`;$('.crumbs a[href^="category"]').textContent=categoryName(product.category);
    const relatedSection=$('#more-title')?.closest('section');if(relatedSection){const others=catalog.filter(p=>p.category===product.category&&p.id!==product.id&&p.design!==false);
      // what customers ordered together with this product (two orders or more) comes first, then the same category
      const withIt=(together[product.id]||[]).map(currentProduct).filter(p=>p&&p.id!==product.id);
      const picks=[...new Set([...withIt,...others.filter(p=>p.featured||p.badge),...others.filter(p=>!p.featured&&!p.badge)])].slice(0,8);$('#more-title').textContent=withIt.length>=2?'לקוחות הזמינו גם':`עוד ב${categoryName(product.category)}`;const lead=$('.lead',relatedSection);if(lead){lead.textContent=withIt.length>=2?'':'מוצרים נוספים מאותה קטגוריה בקטלוג';lead.hidden=withIt.length>=2;}$('.track',relatedSection).innerHTML=picks.map(card).join('');relatedSection.hidden=!picks.length;}
    const fav=$('.wishbtn',info);if(fav)$('.gallery__main').append(fav);
    const tierPanel=$('#gift-tiers');if(tierPanel){const wide=matchMedia('(min-width: 1000px)'),place=()=>{if(wide.matches){$('.gallery').append(tierPanel);tierPanel.open=true;}else{$('.gift-quantity',info).after(tierPanel);tierPanel.open=false;}};place();wide.addEventListener('change',place);tierPanel.addEventListener('toggle',()=>{$('[data-show-tiers]')?.setAttribute('aria-expanded',String(tierPanel.open));});}
    if(designable){const pick=product.colors.length>1&&product.sizes?'אפשרויות':product.colors.length>1?product.optionLabel||'צבע':product.sizes?product.sizeLabel||'גודל':'';
      const steps=document.createElement('section');steps.className='gift-steps';steps.setAttribute('aria-label','שלבי העיצוב');
      steps.innerHTML=`<h2>כך יוצרים את ${noun} שלכם</h2><ol>${[[['הספל','הכוס','התרמוס'].includes(noun)?'i-mug':'i-sliders',pick?`בוחרים ${pick} וכמות`:'בוחרים כמות'],['i-image','מוסיפים תמונה או טקסט'],['i-cart','בודקים וממשיכים לסל']].map(([icon,text],i)=>`<li><span class="gift-steps__n">${i+1}</span><svg class="i" aria-hidden="true"><use href="#${icon}"/></svg><span>${escape(text)}</span></li>`).join('')}</ol>`;pdp.append(steps);}
    colors();sync();wishlist();$('.pdp').classList.remove('is-loading');
    if(sticky&&'IntersectionObserver' in window)new IntersectionObserver(([entry])=>{sticky.classList.toggle('is-product-visible',!entry.isIntersecting);}).observe($('[data-buy]',info));
    // opened straight from a product card or the cart: drop the flag so reloading shows the product page
    if(designable&&(params.has('design')||editing)){if(!editing?.adminView){const clean=new URLSearchParams({id:product.id});history.replaceState(null,'',`${location.pathname}?${clean}`);}openDesigner();}
  }
  // What the customer designed: the rendered print file when there is one, otherwise the catalog photo.
  const designThumb = (line, p) => read('thumbs',{})[line.id] || (p?.kind==='print' ? (line.files?.find(f=>/^image\//.test(f.type||'')) ? fileUrl(line.files.find(f=>/^image\//.test(f.type||''))) : p.image) : line.design?.preview ? fileUrl(line.design.preview) : (p ? thumb(p) : line.image || ''));
  const designText = (line, p) => p?.kind==='print' ? PRINT_METHOD[line.print?.method]||'' : p?.design===false ? 'ללא עיצוב' : [line.files?.length ? (line.files.length===1?'תמונה אחת':`${line.files.length} תמונות`) : '', line.text ? `טקסט: ${line.text}` : ''].filter(Boolean).join(' · ') || 'עיצוב אישי';
  function quickDates() {
    const today=new Date(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'})+'T12:00:00'),iso=d=>d.toLocaleDateString('en-CA'),plus=n=>{const d=new Date(today);d.setDate(d.getDate()+n);return d;};
    const toFriday=(5-today.getDay()+7)%7||7,out=[['לפני שבת',iso(plus(toFriday))],['בעוד שבוע',iso(plus(7))],['בעוד שבועיים',iso(plus(14))]];
    const O=window.DR_OCCASIONS,next=O?.ordered().find(o=>{const d=O.nextDate(o);return d&&(d-today)/864e5>=3&&(d-today)/864e5<=90;});
    if(next){const d=new Date(O.nextDate(next));d.setDate(d.getDate()-1);out.push([`לפני ${next.name}`,iso(d)]);}
    return out.filter(([,day],i,all)=>all.findIndex(x=>x[1]===day)===i);
  }
  const shippingFor = (method, net) => method==='pickup' ? 0 : method==='express' ? 49 : net>=199 ? 0 : 29;
  const steps = current => `<ol class="co-steps" aria-label="שלבי ההזמנה">${[['סל הקניות','סל'],['פרטים ומשלוח','פרטים'],['אישור','אישור']].map(([label,short],i)=>`<li class="${i<current?'is-done':i===current?'is-on':''}"${i===current?' aria-current="step"':''}><span>${i<current?'<svg class="i i--xs"><use href="#i-check"/></svg>':i+1}</span><b class="co-steps__full">${label}</b><b class="co-steps__short" aria-hidden="true">${short}</b></li>`).join('')}</ol>`;
  // a gift line needs a photo, a text or a design before it can be ordered (the same rule the server checks)
  const lineMissing = line => { const p=currentProduct(line.productId); return !!p&&p.kind!=='print'&&p.design!==false&&!line.text&&!(line.files||[]).length&&!line.design&&!line.editorState; };
  // One cart line, compact: the picture, what it is and how it is designed (with "עריכה" when it can be edited), a remove
  // button in the corner, and the quantity next to the price on one row.
  // prices that moved since the line went into the cart (found once per visit, then remembered as seen)
  const priceNotes={};
  function lineHtml(line) {
    const p=currentProduct(line.productId),edit=`${productUrl(p.id)}&edit=${line.id}`,past=!!line.design&&!line.editorState&&p.kind!=='print';
    const canEdit=p.kind==='print'||(p.design!==false&&!past),tier=p.kind==='print'?null:nextTier(p,line.quantity),missing=lineMissing(line);
    const qty=p.kind==='print'?`<span class="line__pack">${line.sample?'דוגמה מודפסת':packText(p.print, line.quantity)}</span>`:`<div class="qty qty--sm"><button data-cart-step="+" aria-label="הוספת יחידה"${line.quantity>=999?' disabled':''}>+</button><input type="number" data-cart-quantity min="${p.minQty}" max="999" value="${line.quantity}" aria-label="כמות ${escape(p.name)}"><button data-cart-step="-" aria-label="הפחתת יחידה"${line.quantity<=p.minQty?' disabled':''}>−</button></div>`;
    // the picture is the plain product when the design is only a text or photos: a tag says it is personal
    const tag=p.kind!=='print'&&p.design!==false&&!line.design?.preview&&!read('thumbs',{})[line.id]?(line.files?.length?'עם תמונה':line.text?'עם טקסט':''):'';
    const price=p.print?.designOnly?`<p class="line__price"><span class="line__sum">${currency(DESIGN_HOUR)}</span><small>לשעה, לפי הצעה</small></p>`
      :`<p class="line__price"><span class="line__sum">${currency(linePrice(line)*line.quantity)}</span>${p.kind==='print'?(inSet(line)?`<small class="line__set">סט −${suitePct(suiteOfLine(line))}% <s>${currency(listPrice(line)*line.quantity)}</s></small>`:''):line.quantity>1||linePrice(line)<listPrice(line)?`<small>${currency(linePrice(line))} ליח׳${linePrice(line)<listPrice(line)?` <s>${currency(listPrice(line))}</s>`:''}</small>`:''}${tier?`<button class="line__tier" type="button" data-cart-tier="${tier.min}" aria-label="שינוי הכמות ל־${tier.min}, ${currency(PRICING.unitPrice(p,line.options,tier.min))} ליחידה">מ־${tier.min}: ${currency(PRICING.unitPrice(p,line.options,tier.min))} ליח׳</button>`:''}</p>`;
    const note=priceNotes[line.id];
    return `<li class="line${missing?' line--missing':''}" data-line="${line.id}"><button class="line__thumb${line.design||p.kind==='print'?' line__thumb--design':''}" type="button" data-cart-zoom aria-label="הגדלה של ${escape(p.name)}"><img src="${escape(designThumb(line,p))}" alt="">${tag?`<span class="line__tag">${tag}</span>`:''}</button>
      <div class="line__main"><a class="line__title" href="${productUrl(p.id)}">${escape(p.name)}</a>${[optionText(p,line.options),addrNote(line)].filter(Boolean).length?`<p class="line__opts">${bidi([optionText(p,line.options),addrNote(line)].filter(Boolean).join(' · '))}</p>`:''}
        ${missing?`<a class="line__missing" href="${edit}"><svg class="i i--xs"><use href="#i-pen"/></svg>הוספת עיצוב</a>`:`<p class="line__file">${escape(designText(line,p))}${past?' · מהזמנה קודמת':''}</p>`}
        <p class="line__acts">${canEdit?`<a class="line__edit" href="${edit}"><svg class="i i--xs"><use href="#i-pen"/></svg>עריכה</a><button class="line__edit" type="button" data-cart-dup>שכפול</button>`:''}<button class="line__edit" type="button" data-cart-later>לאחר כך</button></p>
        ${note?`<p class="line__changed">המחיר עודכן · היה ${currency(note.from)} ליח׳</p>`:''}</div>
      <button class="line__remove" type="button" data-remove-line aria-label="הסרת ${escape(p.name)} מהסל"><svg class="i"><use href="#i-trash"/></svg></button>
      <div class="line__foot">${qty}${price}</div></li>`;
  }
  function cartPage() {
    $('.cart-head').insertAdjacentHTML('afterend',steps(0));
    $('.summary .radios')?.remove();
    $('.summary__secure')?.remove();const paymentIcons=$('.summary .pay');if(paymentIcons)paymentIcons.hidden=true;
    const checkout=$('.summary .btn--primary');checkout.dataset.buy='before';checkout.textContent='המשך לפרטים ומשלוח';checkout.href='checkout.html';
    $('.sticky-buy a').textContent='המשך לפרטים ומשלוח';$('.sticky-buy a').href='checkout.html';$('.sticky-buy a').removeAttribute('tabindex');$('.sticky-buy').removeAttribute('aria-hidden');
    const couponForm=$('.coupon');$('#coupon').value=coupon;
    const couponToggle=Object.assign(document.createElement('button'),{type:'button',className:'coupon-toggle',innerHTML:'<svg class="i i--sm"><use href="#i-tag"/></svg>קוד קופון'});
    couponForm.before(couponToggle);couponForm.hidden=!coupon;couponToggle.hidden=!!coupon;
    couponToggle.onclick=()=>{couponForm.hidden=false;couponToggle.hidden=true;$('#coupon').focus();};
    // "המשך" stops at the first line still without its design
    for(const go of [$('.summary .btn--primary'),$('.sticky-buy a')].filter(Boolean))go.addEventListener('click',e=>{const line=cart.find(lineMissing);if(!line)return;e.preventDefault();const row=$(`[data-line="${line.id}"]`);row?.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'center'});row?.classList.remove('is-flash');void row?.offsetWidth;row?.classList.add('is-flash');toast(`חסר עיצוב ל${currentProduct(line.productId)?.name||'מוצר'}`);});
    const more=$('.cart-head .textlink');if(more){$('.lines').insertAdjacentHTML('afterend',`<a class="textlink cart-more" href="${escape(more.getAttribute('href'))}"><svg class="i i--xs"><use href="#i-chev-right"/></svg>להמשיך לקנות</a>`);more.remove();}
    const message=document.createElement('p');message.className='store-note';message.setAttribute('role','status');couponForm.after(message);
    couponForm.onsubmit=async e=>{e.preventDefault();const value=$('#coupon').value.trim().toUpperCase();const btn=$('button',couponForm);btn.disabled=true;try{const q=await api('/api/quote',{items:cart,delivery:'pickup',coupon:value});write('coupon',value);coupon=value;couponOff=q.couponOff||null;write('coupon-off',couponOff);message.textContent=value?'הקופון הופעל':'הקופון הוסר';render();}catch(error){message.textContent=error.message;}finally{btn.disabled=false;}};
    const lines=$('.lines');
    // Under the free-shipping line, suggest a few low-priced items that fit what is already in the cart.
    function upsell(missing) {
      const box=$('.upsell');if(!box)return;
      const inCart=new Set(cart.map(l=>l.productId));
      const addonIds=[...new Set(cart.flatMap(l=>currentProduct(l.productId)?.addons||[]))].filter(id=>!inCart.has(id));
      // the same category first, then gifts for a holiday the cart already shares that is coming up; nothing unrelated
      const cats=new Set(cart.map(l=>currentProduct(l.productId)?.category)),O=window.DR_OCCASIONS,soon=(O?O.ordered().slice(0,2):[]).filter(o=>cart.some(l=>o.ids.includes(l.productId)));
      const fit=p=>cats.has(p.category)?2:soon.some(o=>o.ids.includes(p.id))?1:0;
      const cheap=catalog.filter(p=>!inCart.has(p.id)&&p.price<=49&&p.minQty===1&&fit(p)).sort((a,b)=>fit(b)-fit(a)||Number(!!(b.featured||b.badge))-Number(!!(a.featured||a.badge))||a.price-b.price);
      const picks=[...addonIds.map(currentProduct).filter(Boolean),...cheap].filter((p,i,all)=>all.indexOf(p)===i).slice(0,3);
      box.hidden=!missing||!picks.length;if(box.hidden)return;
      $('#upsell-title').textContent=missing<=50?'להשלמה למשלוח חינם':'מתאים להוסיף';
      $('.minis',box).innerHTML=picks.map(p=>`<div class="mini"><img src="${escape(thumb(p))}" alt="" loading="lazy"><div><b>${escape(p.name)}</b></div><a class="iconbtn" href="${productUrl(p.id)}${p.design!==false?'&design=1':''}" aria-label="${p.design!==false?'לעיצוב':'לפרטים על'} ${escape(p.name)}"><svg class="i"><use href="#i-plus"/></svg></a></div>`).join('');
    }
    // a price that moved since the line was added is marked once, on this visit
    try{let moved=false;const seen=cart.map(l=>{const now=listPrice(l);if(l.seenPrice===undefined){moved=true;return {...l,seenPrice:now};}if(Math.abs(l.seenPrice-now)>.009){priceNotes[l.id]={from:l.seenPrice,to:now};moved=true;return {...l,seenPrice:now};}return l;});if(moved)saveCart(seen);}catch{}
    // an empty cart offers what the visitor opened lately and its favourites, before anything else
    function emptyCart(){
      const viewed=read('viewed',[]).map(currentProduct).filter(Boolean).slice(0,4),favs=favorites.map(currentProduct).filter(p=>p&&!viewed.includes(p)).slice(0,4);
      const grid=(title,list)=>list.length?`<section class="empty-picks"><h2 class="h3">${title}</h2><div class="grid">${list.map(card).join('')}</div></section>`:'';
      return empty('הסל שלכם ריק')+(viewed.length||favs.length?grid('ראיתם לאחרונה',viewed)+grid('מהמועדפים שלכם',favs):picksHtml());
    }
    // lines put aside: kept with their design, back to the cart in one tap
    function laterHtml(){
      const later=read('later',[]).filter(l=>currentProduct(l.productId));
      return later.length?`<section class="later" aria-labelledby="later-title"><h2 id="later-title">שמורים לאחר כך <span>(${later.length})</span></h2><ul>${later.map(l=>{const p=currentProduct(l.productId);return `<li data-later="${escape(l.id)}"><img src="${escape(designThumb(l,p))}" alt=""><span><b>${escape(p.name)}</b><small>${bidi([optionText(p,l.options),designText(l,p)].filter(Boolean).join(' · '))}</small></span><button class="btn btn--ghost btn--sm" type="button" data-later-back>החזרה לסל</button><button class="line__remove" type="button" data-later-delete aria-label="מחיקת ${escape(p.name)}"><svg class="i"><use href="#i-trash"/></svg></button></li>`;}).join('')}</ul></section>`:'';
    }
    let laterBox=$('#cart-later');if(!laterBox){laterBox=document.createElement('div');laterBox.id='cart-later';($('.cart-more')||lines).after(laterBox);}
    // the cart on WhatsApp: a short link to it, with a line per product
    const share=Object.assign(document.createElement('button'),{type:'button',className:'cart-share',innerHTML:'<svg class="i i--sm i--fill"><use href="#i-whatsapp"/></svg>שליחת הסל בוואטסאפ'});
    $('.summary .btn--primary').after(share);
    share.onclick=async()=>{
      const win=window.open('','_blank');share.disabled=true;
      try{const {id}=await api('/api/carts',{items:cart});const link=new URL(`cart.html#share=${id}`,location.href).href;
        const text=`הסל שלי בדפוס ראובן:\n${cart.map(l=>{const p=currentProduct(l.productId);return `• ${p.name}${p.kind==='print'?` · ${l.sample?'דוגמה מודפסת':packWords(p.print, l.quantity)}`:` ×${l.quantity}`}`;}).join('\n')}\nסה״כ ${currency(totals().subtotal-totals().discount)}\n${link}`;
        const url=`https://wa.me/?text=${encodeURIComponent(text)}`;if(win)win.location.href=url;else location.href=url;}
      catch(error){win?.close();toast(error.message);}finally{share.disabled=false;}
    };
    // the large view of a design, to read its texts before ordering
    function zoomLine(line){
      const p=currentProduct(line.productId),past=!!line.design&&!line.editorState&&p.kind!=='print',canEdit=p.kind==='print'||(p.design!==false&&!past);
      let d=$('#cart-zoom');if(!d){d=Object.assign(document.createElement('dialog'),{id:'cart-zoom',className:'cart-zoom'});document.body.append(d);d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-zoom-close]'))d.close();});}
      const big=line.design?.preview?fileUrl(line.design.preview):designThumb(line,p),texts=[line.text,...(line.design?.texts||[]).map(t=>t?.text??t)].filter(t=>typeof t==='string'&&t.trim());
      d.innerHTML=`<div class="cart-zoom__bar"><b>${escape(p.name)}</b><button class="iconbtn" type="button" data-zoom-close aria-label="סגירה"><svg class="i"><use href="#i-x"/></svg></button></div><div class="cart-zoom__stage"><img src="${escape(big)}" alt="העיצוב של ${escape(p.name)}"></div>
        <div class="cart-zoom__info">${optionText(p,line.options)?`<p>${bidi(optionText(p,line.options))}</p>`:''}${texts.map(t=>`<p class="cart-zoom__text" dir="auto">${escape(t)}</p>`).join('')}${canEdit?`<a class="btn btn--primary" href="${productUrl(p.id)}&edit=${line.id}"><svg class="i i--sm"><use href="#i-pen"/></svg>עריכה</a>`:''}</div>`;
      if(!d.dataset.swipe){d.dataset.swipe='1';window.DRswipeAway?.(d,{axis:'y',sign:1,close:()=>d.close()});}
      d.showModal();
    }
    // a cart someone shared: shown above this one, added in one tap
    const sharedId=(location.hash.match(/^#share=([0-9a-f]{16})$/)||[])[1];
    const stopShared=sharedId?waitR($('.lines'),'פותחים את הסל ששותף'):()=>{};
    if(sharedId)api(`/api/carts/${sharedId}`).finally(stopShared).then(({lines:shared})=>{
      const list=shared.filter(l=>currentProduct(l.productId));if(!list.length)return;
      const box=document.createElement('section');box.className='shared-cart';box.setAttribute('aria-labelledby','shared-title');
      box.innerHTML=`<h2 id="shared-title">סל ששותף איתכם</h2><ul>${list.map(l=>{const p=currentProduct(l.productId),img=l.design?.preview?fileUrl(l.design.preview):designThumb(l,p);return `<li><img src="${escape(img)}" alt=""><span><b>${escape(p.name)}</b><small>${bidi([optionText(p,l.options),p.kind==='print'?packWords(p.print, l.quantity):`×${l.quantity}`].filter(Boolean).join(' · '))}</small></span><b>${currency(linePrice(l)*l.quantity)}</b></li>`;}).join('')}</ul>
        <div class="shared-cart__actions"><button class="btn btn--primary" type="button" data-shared-add>הוספה לסל שלי</button><button class="btn btn--ghost" type="button" data-shared-close>סגירה</button></div>`;
      $('.cart').before(box);
      const close=()=>{box.remove();history.replaceState(null,'',location.pathname+location.search);};
      $('[data-shared-close]',box).onclick=close;
      $('[data-shared-add]',box).onclick=async e=>{const items=list.map(l=>({...l,id:crypto.randomUUID()}));e.target.disabled=true;
        try{await api('/api/quote',{items,delivery:'pickup'});saveCart([...cart,...items]);close();render();toast(`${plural(items.length,'מוצר אחד נוסף','מוצרים נוספו')} לסל`);}catch(error){toast(error.message);e.target.disabled=false;}};
    }).catch(error=>toast(error.message));
    let painted=false;
    function render() {
      const sums=Object.fromEntries($$('[data-line]',lines).map(r=>[r.dataset.line,$('.line__sum',r)?.textContent])),totalBefore=$('.summary__total b')?.textContent,stickyBefore=$('.sticky-buy__info b')?.textContent;
      const amount=totals(),net=amount.subtotal-amount.discount;$('.cart-head p').textContent=cart.length?`${plural(cart.length,'מוצר אחד','מוצרים')} בסל`:'';lines.innerHTML=cart.length?cart.map(lineHtml).join(''):emptyCart();laterBox.innerHTML=laterHtml();share.hidden=!cart.length;if($('.cart-more'))$('.cart-more').hidden=!cart.length;let setBox=$('#cart-set');if(!setBox){setBox=document.createElement('div');setBox.id='cart-set';lines.after(setBox);}setBox.innerHTML=suitesInCart().map(s=>setStrip('',s)).join('');
      $('.summary').hidden=!cart.length;$('.freeship').hidden=!cart.length;$('.sticky-buy').hidden=!cart.length;$('.co-steps').hidden=!cart.length;
      // an empty cart takes the full width; a line without its design is named in the summary, before "המשך"
      document.body.classList.toggle('cart-empty',!cart.length);
      const missingCount=cart.filter(lineMissing).length;let missBox=$('.summary__missing');if(!missBox){missBox=document.createElement('p');missBox.className='summary__missing';$('.summary .btn--primary').before(missBox);}
      missBox.hidden=!missingCount;missBox.innerHTML=missingCount?`<svg class="i i--xs"><use href="#i-pen"/></svg>${missingCount===1?'חסר עיצוב במוצר אחד':`חסר עיצוב ב־${missingCount} מוצרים`}`:'';
      const saved=Math.round(cart.filter(l=>!inSet(l)).reduce((sum,l)=>sum+(listPrice(l)-linePrice(l))*l.quantity,0)*100)/100,setSaved=Math.round(cart.filter(inSet).reduce((sum,l)=>sum+(listPrice(l)-linePrice(l))*l.quantity,0));$('.summary__rows').innerHTML=`<div class="summary__row"><span>מוצרים</span><span>${currency(amount.subtotal)}</span></div>${saved>0?`<div class="summary__row summary__row--save"><span>הנחת כמות</span><span>${currency(saved)}</span></div>`:''}${setSaved>0?`<div class="summary__row summary__row--save"><span>הנחת ${escape((l=>l.length===1?l[0]:'סט')([...new Set(cart.filter(inSet).map(l=>suiteOfLine(l).label))]))}</span><span>${currency(setSaved)}</span></div>`:''}${amount.discount?`<div class="summary__row summary__row--save"><span>קופון 10%</span><span>−${currency(amount.discount)}</span></div>`:''}${designRow(cart,'summary__row')}<div class="summary__row"><span>משלוח</span><span>${net>=199?'איסוף או משלוח חינם':'איסוף חינם · משלוח 29 ₪'}</span></div>`;
      $('.summary__total').innerHTML=`<span>סה״כ<small>${net>=199?'כולל מע״מ':'כולל מע״מ, לפני משלוח'}</small></span><b data-roll="cart-total">${currency(net)}</b>`;const allSaved=Math.round((saved+setSaved+amount.discount)*100)/100;$('.sticky-buy__info').innerHTML=`סה״כ<b>${currency(net)}</b>${allSaved>0?`<small class="sticky-buy__save">חסכתם ${currency(allSaved)}</small>`:''}`;
      const missing=Math.max(0,199-net);$('.freeship__text span').textContent=missing?`עוד ${currency(missing)} למשלוח חינם עד הבית`:'המשלוח עד הבית חינם';const bar=$('.freeship__bar');bar.setAttribute('aria-valuenow',String(Math.min(199,net)));$('span',bar).style.width=`${Math.min(100,net/199*100)}%`;
      // crossing the free-shipping line is the one moment in the cart worth marking
      const ship=$('.freeship'),wasFree=ship.classList.contains('is-free');ship.classList.toggle('is-free',!missing);if(missing)ship.classList.remove('is-reached');else if(painted&&!wasFree&&!reduceMotion){ship.classList.remove('is-reached');void ship.offsetWidth;ship.classList.add('is-reached');}
      if(painted){$$('[data-line]',lines).forEach(r=>roll($('.line__sum',r),sums[r.dataset.line]));roll($('.summary__total b'),totalBefore);roll($('.sticky-buy__info b'),stickyBefore);}
      upsell(cart.length?missing:0);updateBadge();painted=true;
    }
    // Removing folds the row away and offers undo, since a line can hold a design the customer worked on.
    function removeLine(row,line,byKeyboard){
      const index=cart.indexOf(line);
      try{saveCart(cart.filter(l=>l!==line));}catch{return toast('לא ניתן לשמור את הסל. אפשרו אחסון בדפדפן');}
      let finished=false;const done=()=>{if(finished)return;finished=true;render();const note=toast(`${currentProduct(line.productId)?.name||'המוצר'} הוסר מהסל`,{label:'ביטול',run:()=>restore(line,index)});if(byKeyboard)$('button',note)?.focus();};
      if(reduceMotion||!row.animate)return done();
      row.style.overflow='hidden';
      row.animate([{height:`${row.offsetHeight}px`,opacity:1},{height:'0px',opacity:0,paddingTop:'0px',paddingBottom:'0px',borderBottomWidth:'0px'}],{duration:280,easing:'cubic-bezier(.4,0,.2,1)'}).finished.then(done,done);
      setTimeout(done,450); // a tab that isn't painting never finishes the animation; the cart still has to update
    }
    function restore(line,index){
      try{saveCart([...cart.slice(0,index),line,...cart.slice(index)]);}catch{return toast('לא ניתן לשמור את הסל. אפשרו אחסון בדפדפן');}
      render();const row=$(`[data-line="${line.id}"]`,lines);if(!row)return;
      if(!reduceMotion)row.animate([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}],{duration:360,easing:'cubic-bezier(.16,1,.3,1)'});
      if(!lines.contains(document.activeElement))$('.line__title',row)?.focus({preventScroll:true});
    }
    lines.addEventListener('click',e=>{
      const row=e.target.closest('[data-line]');if(!row)return;const line=cart.find(l=>l.id===row.dataset.line);
      if(e.target.closest('[data-remove-line]'))return removeLine(row,line,e.detail===0);
      if(e.target.closest('[data-cart-zoom]'))return zoomLine(line);
      const tierBtn=e.target.closest('[data-cart-tier]');
      if(tierBtn){try{saveCart(cart.map(l=>l.id===line.id?{...l,quantity:Number(tierBtn.dataset.cartTier)}:l));}catch{return toast('לא ניתן לשמור את הכמות');}render();toast(`הכמות עודכנה ל־${tierBtn.dataset.cartTier}`);return;}
      if(e.target.closest('[data-cart-dup]')){
        // a copy right after it, opened for editing: the same design with another name or text
        const copy={...line,id:crypto.randomUUID()},at=cart.indexOf(line);
        try{saveCart([...cart.slice(0,at+1),copy,...cart.slice(at+1)]);const thumbs=read('thumbs',{});if(thumbs[line.id])write('thumbs',{...thumbs,[copy.id]:thumbs[line.id]});}catch{return toast('לא ניתן לשמור את הסל. אפשרו אחסון בדפדפן');}
        location.href=`${productUrl(line.productId)}&edit=${copy.id}`;return;
      }
      if(e.target.closest('[data-cart-later]')){
        try{write('later',[line,...read('later',[]).filter(l=>l.id!==line.id)].slice(0,20));saveCart(cart.filter(l=>l!==line));}catch{return toast('לא ניתן לשמור. אפשרו אחסון בדפדפן');}
        render();toast(`${currentProduct(line.productId)?.name||'המוצר'} נשמר לאחר כך`);return;
      }
      const step=e.target.closest('[data-cart-step]');if(!step)return;const focused=step===document.activeElement;
      try{saveCart(cart.map(l=>l.id===line.id?{...l,quantity:Math.min(999,Math.max(currentProduct(l.productId).minQty,l.quantity+(step.dataset.cartStep==='+'?1:-1)))}:l));}catch{return toast('לא ניתן לשמור את הסל. אפשרו אחסון בדפדפן');}
      render();if(focused)$(`[data-line="${line.id}"] [data-cart-step="${step.dataset.cartStep}"]`,lines)?.focus();
    });
    laterBox.addEventListener('click',e=>{
      const row=e.target.closest('[data-later]');if(!row)return;const later=read('later',[]),line=later.find(l=>l.id===row.dataset.later);if(!line)return;
      try{write('later',later.filter(l=>l!==line));if(e.target.closest('[data-later-back]'))saveCart([...cart,line]);else saveCart(cart);}catch{return toast('לא ניתן לשמור. אפשרו אחסון בדפדפן');}
      render();toast(e.target.closest('[data-later-back]')?`${currentProduct(line.productId)?.name||'המוצר'} חזר לסל`:'נמחק');
    });
    lines.addEventListener('change',e=>{if(!e.target.matches('[data-cart-quantity]'))return;if(!e.target.reportValidity()){render();return;}const id=e.target.closest('[data-line]').dataset.line;try{saveCart(cart.map(l=>l.id===id?{...l,quantity:Number(e.target.value)}:l));render();}catch{toast('לא ניתן לשמור את הכמות');}});render();
  }
  const customerFields = address => `<label>שם מלא<input class="input" name="name" autocomplete="name" maxlength="100" dir="auto" required></label><label>טלפון<input class="input" type="tel" name="phone" autocomplete="tel" dir="ltr" placeholder="050-1234567" maxlength="24" pattern="(?:\\+972|0)[0-9 \\-]{8,16}" required></label><label>אימייל (לא חובה)<input class="input" type="email" name="email" autocomplete="email" dir="ltr" maxlength="254"></label>${address?'<label>כתובת למשלוח<input class="input" name="address" autocomplete="street-address" dir="auto" maxlength="250" required></label>':''}`;
  const consentField = '<label class="check check--consent"><input type="checkbox" name="consent" required><span class="check__box"><svg class="i"><use href="#i-check"/></svg></span><span>אישור לשימוש בפרטים ובקבצים לצורך הטיפול בהזמנה</span></label>';
  const formData = form => Object.fromEntries(new FormData(form));
  // graphic work, once its hours are agreed, is paid with the order (lib/designs.mjs designDue)
  const designOwed = order => Math.round((order.designs||[]).filter(d=>['working','proof','changes','approved'].includes(d.status)).reduce((sum,d)=>sum+(d.cost||0),0)*100)/100;
  const summaryHtml = pricing => { const owed = designOwed(pricing); return `<h2>סיכום ההזמנה</h2><ul class="order-details">${pricing.items.map((l,i)=>{const dz=(pricing.designs||[]).find(d=>d.line===i);return `<li><span>${escape(l.name)}${l.options?.sizeLabel?` (${bidi(l.options.sizeLabel)})`:''} × ${l.quantity}${l.quantityDiscount?` <small>(הנחת כמות ${l.quantityDiscount}%)</small>`:''}</span><b>${l.designOnly?(dz?.cost&&dz.status!=='estimate'&&dz.status!=='new'?currency(dz.cost):`${currency(DESIGN_HOUR)} לשעה`):currency(l.total)}</b></li>`;}).join('')}</ul><p>מוצרים: ${currency(pricing.subtotal)}</p>${pricing.discount?`<p>הנחה: ${currency(pricing.discount)}</p>`:''}<p>משלוח: ${pricing.shipping?currency(pricing.shipping):'חינם'}</p>${owed?`<p>עבודה גרפית: ${currency(owed)}</p>`:''}<h3>סה״כ כולל מע״מ: ${currency(pricing.total+owed)}</h3>`; };
  function whatsappUrl(order) {
    const share=new URL('orders.html',location.href);share.hash=new URLSearchParams({id:order.id,key:order.token}).toString();
    const summary=`שלום דפוס ראובן, שלחתי הזמנה ${order.id} ואשמח לאישור:\n${order.items.map(l=>`${l.name}${l.sku?` (מק״ט ${l.sku})`:''} × ${l.quantity}${optionText(null,l.options)?' · '+optionText(null,l.options):''}${l.text?' · טקסט: '+l.text:''}`).join('\n')}\nשם: ${order.customer.name}\nטלפון: ${order.customer.phone}\nאופן קבלה: ${{pickup:'איסוף מהדפוס',standard:'משלוח',express:'שליח אקספרס'}[order.delivery]}${order.customer.neededBy?`\nצריך עד: ${new Date(order.customer.neededBy+'T12:00:00').toLocaleDateString('he-IL')}`:''}\nסה״כ: ${currency(order.total)}\nפרטי ההזמנה והעיצובים: ${share.href}${business.localMode?'\nזהו קישור לסביבה המקומית; התמונות יועברו בנפרד.':''}`;
    return `https://wa.me/${business.whatsapp}?text=${encodeURIComponent(summary)}`;
  }
  function orderHtml(order, {actions = true} = {}) {
    const stages=[['request_saved','התקבלה'],['in_review','בטיפול'],['ready',order.delivery==='pickup'?'מוכנה לאיסוף':'מוכנה למשלוח'],['completed','הושלמה']];
    const at=stages.findIndex(([id])=>id===order.status);
    const progress=order.status==='cancelled'?'<p class="order-status order-status--cancelled">ההזמנה בוטלה</p>':`<ol class="order-progress" aria-label="מצב ההזמנה">${stages.map(([,label],i)=>`<li class="${i<at?'is-done':i===at?'is-on':''}"${i===at?' aria-current="step"':''}>${label}</li>`).join('')}</ol>`;
    const track=order.status!=='cancelled'&&order.shippedAt?`<p class="order-track"><svg class="i i--sm"><use href="#i-truck"/></svg><span>ההזמנה יצאה אליכם${order.tracking?` · מספר משלוח <b><bdi>${escape(order.tracking)}</bdi></b>`:''}</span></p>`:'';
    const when=momentText(order.createdAt);
    const owed=designOwed(order),fresh=order.status==='request_saved',number=order.number?`<bdi>#${escape(order.number)}</bdi>`:`<bdi dir="ltr">${escape(order.id)}</bdi>`;
    const badge=order.status==='cancelled'?'<span class="order-badge order-badge--cancelled">בוטלה</span>':`<span class="order-badge order-badge--${escape(order.status)}${order.shippedAt&&order.status!=='completed'?' order-badge--shipped':''}">${order.shippedAt&&order.status!=='completed'?'יצאה אליכם':escape(stages[at]?.[1]||'')}</span>`;
    const pics=order.items.slice(0,4).map(l=>{const pr=currentProduct(l.productId),src=l.design?.preview?fileUrl(l.design.preview):pr?thumb(pr):'';return src?`<img src="${escape(src)}" alt="" loading="lazy">`:'';}).join('')+(order.items.length>4?`<span>+${order.items.length-4}</span>`:'');
    const waiting=(order.designs||[]).find(d=>['estimate','proof'].includes(d.status));
    const action=waiting?`<a class="order-action" href="/proof/${escape(waiting.token)}"><svg class="i i--sm"><use href="#i-pen"/></svg><span>${waiting.status==='proof'?'סקיצה מחכה לאישור שלכם':'הערכת השעות מחכה לאישור שלכם'}</span><svg class="i i--sm"><use href="#i-chev-left"/></svg></a>`:'';
    const pickup=order.status==='ready'&&order.delivery==='pickup'?`<div class="order-pickup"><svg class="i"><use href="#i-pin"/></svg><span><b>${escape(business.address)}</b>${bidi(business.hours)}</span><a class="btn btn--ghost btn--sm" target="_blank" rel="noopener" href="https://waze.com/ul?q=${encodeURIComponent(business.address)}&navigate=yes">ניווט</a></div>`:'';
    const ask=`https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`שלום דפוס ראובן, יש לי שאלה על הזמנה ${order.number?`#${order.number}`:order.id}`)}`;
    const buttons=actions?`<div class="order-card__actions">${page==='orders.html'?`<button class="btn ${fresh?'btn--ghost':'btn--primary'}" type="button" data-reorder="${escape(order.id)}"><svg class="i i--sm"><use href="#i-refresh"/></svg>הזמנה חוזרת</button>`:''}${readyAlert(order)}<a class="btn ${fresh?'btn--wa':'btn--ghost'}" target="_blank" rel="noopener" href="${escape(fresh?whatsappUrl(order):ask)}"><svg class="i i--sm"><use href="#i-whatsapp"/></svg>${fresh?'שליחה בוואטסאפ לאישור מהיר':'שאלה על ההזמנה'}</a></div>`:'';
    return `<article class="order-card" data-order="${escape(order.id)}"><header class="order-card__head"><div><h2>הזמנה ${number}</h2><p>${when}</p></div>${badge}</header>${progress}${track}${pickup}${action}<div class="order-card__items"><div class="order-card__pics">${pics}</div><p><span>${order.items.map(l=>escape(l.name)).join(' · ')}</span><b>${currency(order.total+owed)}</b></p></div>${buttons}<details class="order-more"><summary>פרטי ההזמנה<svg class="i i--sm" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><div class="order-more__body"><p>${escape(order.customer.name)} · <bdi>${escape(order.customer.phone)}</bdi></p>${order.customer.address?`<p>${escape(order.customer.address)}</p>`:''}${summaryHtml(order)}<h3 class="order-more__title">העיצובים</h3><div class="order-designs">${order.items.map((line,i)=>{const pp=line.kind==='print'?currentProduct(line.productId):null,dz=(order.designs||[]).find(d=>d.line===i);return `<section class="order-design">${line.design?.preview?`<a href="${fileUrl(line.design.preview)}" target="_blank" rel="noopener"><img class="order-design__preview" src="${fileUrl(line.design.preview)}" alt="העיצוב של ${escape(line.name)}"></a>`:''}<h3>${escape(line.name)}</h3><p>${bidi([line.sku?`מק״ט ${line.sku}`:'',optionText(pp,line.options),addrNote(line),pp?packWords(pp.print, line.quantity):line.quantity>1?`${line.quantity} יחידות`:''].filter(Boolean).join(' · '))}</p>${dz?`<a class="order-proof order-proof--${dz.status}" href="/proof/${escape(dz.token)}">${{new:'העיצוב: נחזור אליכם עם הערכת שעות',estimate:'העיצוב: מחכה לאישור השעות שלכם',working:'העיצוב בעבודה',proof:'סקיצה מחכה לאישור שלכם',changes:'התיקונים אצלנו',approved:'העיצוב אושר',cancelled:'העיצוב בוטל'}[dz.status]||''}<svg class="i i--xs"><use href="#i-chev-left"/></svg></a>`:''}${line.text?`<p dir="auto">${escape(line.text)}</p>`:''}${line.files.length?`<div class="uploaded-files">${line.files.map(file=>`<a class="uploaded-file" href="${fileUrl(file)}" target="_blank" rel="noopener">${file.type==='application/pdf'?'<span class="uploaded-file__pdf">PDF</span>':`<img src="${fileUrl(file)}" alt="${escape(file.name)}">`}${escape(file.name)}</a>`).join('')}</div>`:''}</section>`;}).join('')}</div></div></details></article>`;
  }
  /* "התראה כשמוכנה": a notification on this device when the order is ready (and when a sketch waits), for whoever asks */
  const canAlert=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&Notification.permission!=='denied';
  const alertOn=id=>{try{return localStorage.getItem('dr-ready-alert:'+id)==='1';}catch{return false;}};
  function readyAlert(order){
    if(!canAlert()||!['request_saved','in_review'].includes(order.status)||!order.token)return '';
    return alertOn(order.id)?'<span class="ready-on"><svg class="i i--sm"><use href="#i-bell"/></svg>התראה כשמוכנה</span>'
      :`<button class="btn btn--ghost" type="button" data-ready-alert="${escape(order.id)}" data-key="${escape(order.token)}"><svg class="i i--sm"><use href="#i-bell"/></svg>התראה כשמוכנה</button>`;
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-ready-alert]');if(!button)return;
    const id=button.dataset.readyAlert,token=button.dataset.key;button.disabled=true;
    try{
      if(await Notification.requestPermission()!=='granted')throw new Error('ההתראות חסומות בדפדפן');
      const reg=await navigator.serviceWorker.register('/order-sw.js',{scope:'/orders'});
      await new Promise(done=>{const w=reg.installing||reg.waiting;if(reg.active||!w)return done();w.addEventListener('statechange',()=>{if(w.state==='activated')done();});});
      const {key}=await api('/api/orders/push',{id,token});
      const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4)),c=>c.charCodeAt(0));
      const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
      await api('/api/orders/push',{id,token,subscription:sub.toJSON()});
      try{localStorage.setItem('dr-ready-alert:'+id,'1');}catch{/* private mode */}
      button.outerHTML='<span class="ready-on is-new"><svg class="i i--sm"><use href="#i-bell"/></svg>התראה כשמוכנה</span>';
      toast('תגיע התראה כשההזמנה מוכנה');
    }catch(error){button.disabled=false;toast(error.message||'לא ניתן להפעיל התראה במכשיר הזה');}
  });
  // a moment as people say it: היום 10:08, אתמול 09:51, יום ג׳ 14:00 this week, then 19.10.2026 · 14:00
  function momentText(iso){
    const d=new Date(iso),tz={timeZone:'Asia/Jerusalem'},key=x=>x.toLocaleDateString('en-CA',tz),now=new Date();
    const time=d.toLocaleTimeString('he-IL',{...tz,hour:'2-digit',minute:'2-digit'}),days=Math.round((Date.parse(key(now))-Date.parse(key(d)))/864e5);
    if(days===0)return `היום ${time}`;
    if(days===1)return `אתמול ${time}`;
    if(days>1&&days<7)return `${d.toLocaleDateString('he-IL',{...tz,weekday:'short'})} ${time}`;
    return `${d.toLocaleDateString('he-IL',tz)} · ${time}`;
  }
  /* a price that changes rolls to its new number, so the change is seen; data-roll names it across re-draws */
  const rollSeen=new Map(),rollReduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rollNum=el=>{const m=el.textContent.replace(/\s/g,'').match(/\d[\d,]*(?:\.\d+)?/);return m?Number(m[0].replace(/,/g,'')):NaN;};
  function rollFrom(el,from,to){
    const html=el.innerHTML,m=html.match(/\d[\d,]*(?:\.\d+)?/);if(!m)return;
    const before=html.slice(0,m.index),after=html.slice(m.index+m[0].length),dec=(m[0].split('.')[1]||'').length,t0=performance.now();
    el.dataset.rolling='1';
    const step=t=>{const k=Math.min(1,(t-t0)/450),e=1-Math.pow(1-k,3),v=from+(to-from)*e;
      el.innerHTML=before+v.toLocaleString('he-IL',{minimumFractionDigits:dec,maximumFractionDigits:dec})+after;
      if(k<1)requestAnimationFrame(step);else{el.innerHTML=html;delete el.dataset.rolling;}};
    requestAnimationFrame(step);
  }
  const rollCheck=()=>document.querySelectorAll('[data-roll]').forEach(el=>{if(el.dataset.rolling)return;const key=el.dataset.roll,v=rollNum(el),prev=rollSeen.get(key);rollSeen.set(key,v);if(!rollReduce&&prev!==undefined&&Number.isFinite(prev)&&Number.isFinite(v)&&prev!==v)rollFrom(el,prev,v);});
  let rollQueued=false;new MutationObserver(()=>{if(rollQueued)return;rollQueued=true;requestAnimationFrame(()=>{rollQueued=false;rollCheck();});}).observe(document.body,{childList:true,subtree:true,characterData:true});
  // 9. an order sent: paper confetti in the rainbow's colours, once
  function confetti(){
    if(rollReduce||!document.body.animate)return;
    const colors=['#33C3F5','#2FD6A0','#FFE04A','#FF8A3D','#FF3DA8','#6B4BD8'],box=document.createElement('div');box.className='confetti';box.setAttribute('aria-hidden','true');document.body.append(box);
    for(let i=0;i<42;i++){const p=document.createElement('i'),x=Math.random()*100,drift=(Math.random()-.5)*160,spin=(Math.random()-.5)*900;p.style.cssText=`left:${x}vw;background:${colors[i%colors.length]};width:${6+Math.random()*5}px;height:${9+Math.random()*7}px`;box.append(p);
      p.animate([{transform:'translate(0,-12vh) rotate(0deg)',opacity:1},{transform:`translate(${drift}px,105vh) rotate(${spin}deg)`,opacity:.9}],{duration:1700+Math.random()*1100,delay:Math.random()*350,easing:'cubic-bezier(.25,.6,.4,1)',fill:'forwards'});}
    setTimeout(()=>box.remove(),3400);
  }
  async function checkoutPage() {
    const content=$('#page-content');$('.service-main h1').textContent='פרטים ומשלוח';
    if(!cart.length){content.innerHTML=empty('הסל ריק');return;}
    content.innerHTML='<div class="store-skeleton" role="status" aria-label="בודק את הסל"><i></i><i></i><i></i><i></i></div>';
    let pricing;try{pricing=await api('/api/quote',{items:cart,delivery:'pickup',coupon});}catch(error){content.innerHTML=`<p class="store-error">${escape(error.message)}</p><a class="btn btn--primary" href="cart.html">לתיקון בסל</a>`;return;}
    const net=pricing.subtotal-pricing.discount;
    const methods=[['pickup','איסוף מהדפוס',business.address],['standard','משלוח עד הבית','חינם בהזמנה מעל 199 ₪'],['express','שליח אקספרס','אזור המרכז · את המועד מתאמים איתכם']];
    const saved=Math.round(pricing.items.filter(l=>!l.suiteDiscount).reduce((sum,l)=>sum+(l.listPrice-l.price)*l.quantity,0)*100)/100;
    const itemsHtml=`<ul class="co-items">${pricing.items.map((l,i)=>`<li><span class="co-items__thumb"><img src="${escape(designThumb(cart[i],currentProduct(l.productId)))}" alt=""><b>${l.quantity}</b></span><span><b>${escape(l.name)}</b><small>${bidi([l.options?.sizeLabel,designText(cart[i],currentProduct(l.productId)),addrNote(l)].filter(Boolean).join(' · '))}</small></span><em>${l.designOnly?`${currency(DESIGN_HOUR)} לשעה`:currency(l.total)}</em></li>`).join('')}</ul>`;
    content.innerHTML=`${steps(1)}<details class="co-mini"><summary><span>ההזמנה שלכם · ${plural(pricing.items.length,'מוצר אחד','מוצרים')}</span><b class="co-mini__total"></b><svg class="i i--sm" aria-hidden="true"><use href="#i-chev-down"/></svg></summary>${itemsHtml}<a class="textlink" href="cart.html">עריכת הסל</a></details><div class="co"><form class="co-form" id="checkout-form">
      <section class="co-card"><h2><span aria-hidden="true">1</span>איך תרצו לקבל את ההזמנה?</h2><div class="co-methods">${methods.map(([id,label,detail])=>`<label class="radio-card"><input type="radio" name="delivery" value="${id}" ${delivery===id?'checked':''}><span><b>${label}</b><small>${bidi(detail)}</small></span><span class="radio-card__price">${shippingFor(id,net)?currency(shippingFor(id,net)):'חינם'}</span></label>`).join('')}</div>
        <div class="co-address" id="co-address"><label>רחוב ומספר בית<input class="input" name="street" autocomplete="address-line1" dir="auto" maxlength="160"></label><label>עיר<input class="input" name="city" autocomplete="address-level2" dir="auto" maxlength="80"></label></div>
        <p class="co-pickup" id="co-pickup"><svg class="i i--sm"><use href="#i-clock"/></svg><span>${bidi(business.hours)} · <a class="textlink" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}" target="_blank" rel="noopener">ניווט לדפוס</a></span></p></section>
      <section class="co-card"><h2><span aria-hidden="true">2</span>פרטים ליצירת קשר</h2><div class="co-grid"><label>שם מלא<input class="input" name="name" autocomplete="name" maxlength="100" dir="auto" required></label><label>טלפון נייד<input class="input" type="tel" name="phone" autocomplete="tel" dir="ltr" placeholder="050-1234567" maxlength="24" pattern="(?:\\+972|0)[0-9 \\-]{8,16}" required></label><label class="co-grid__wide"><span>אימייל <small>(לא חובה)</small></span><input class="input" type="email" name="email" autocomplete="email" dir="ltr" maxlength="254"></label></div></section>
      <section class="co-card"><h2><span aria-hidden="true">3</span>מתי צריך? <small>(לא חובה)</small></h2><div class="co-grid"><label>לאיזה תאריך צריך?<input class="input" type="date" name="neededBy" min="${new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'})}"><span class="co-dates" role="group" aria-label="תאריכים מהירים">${quickDates().map(([label,day])=>`<button type="button" class="pill pill--sm" data-date="${day}" aria-pressed="false">${escape(label)}</button>`).join('')}</span></label><button class="co-note-toggle co-grid__wide" type="button" id="co-note-toggle"><svg class="i i--sm"><use href="#i-plus"/></svg>הערה להזמנה</button><label class="co-grid__wide" id="co-note" hidden>הערות להזמנה<textarea class="input" id="co-notes" name="notes" maxlength="1000" dir="auto" rows="3"></textarea></label></div></section>
      ${consentField}
      <p class="co-paytotal" id="co-paytotal"></p>
      <button class="btn btn--primary btn--lg btn--block co-submit" type="submit"></button>
      <p class="store-error" role="alert" hidden></p></form>
      <aside class="co-summary"><h2>ההזמנה שלכם</h2>${itemsHtml}
        <div class="co-rows" id="co-rows"></div><a class="textlink" href="cart.html">עריכת הסל</a></aside></div>`;
    const form=$('#checkout-form');const draft=read('customer',{});for(const [key,value] of Object.entries(draft)){const input=form.elements.namedItem(key);if(input&&typeof value==='string'&&input.type!=='radio'&&input.type!=='checkbox')input.value=value;}
    // the note opens on a tap, or by itself when one was already written
    const noteOpen=()=>{$('#co-note').hidden=false;$('#co-note-toggle').hidden=true;};if(form.elements.notes.value.trim())noteOpen();
    // phones: the total and the send button stay at the bottom, like in the cart, until the form's own button is in view
    const coBar=document.createElement('div');coBar.className='sticky-buy';coBar.innerHTML='<div class="sticky-buy__info">סה״כ<b class="co-sticky__total" data-roll="co-sticky"></b></div><button class="btn btn--primary" type="button">שליחת ההזמנה</button>';document.body.append(coBar);
    $('button',coBar).onclick=()=>form.requestSubmit($('.co-submit'));$('.co-submit').dataset.buy='before';
    $('#co-note-toggle').addEventListener('click',()=>{noteOpen();form.elements.notes.focus();});
    function sync(){
      const method=form.elements.delivery.value||'pickup',ship=shippingFor(method,net),shipping=method!=='pickup';
      $('#co-address').hidden=!shipping;$('#co-pickup').hidden=shipping;form.elements.street.required=form.elements.city.required=shipping;
      $('#co-rows').innerHTML=`<div><span>מוצרים</span><span>${currency(pricing.subtotal)}</span></div>${saved>0?`<div class="is-save"><span>הנחת כמות</span><span>${currency(saved)}</span></div>`:''}${pricing.suiteDiscount?`<div class="is-save"><span>הנחת ${escape((l=>l.length===1?l[0]:'סט')([...new Set(pricing.items.filter(i=>i.suiteDiscount).map(i=>currentProduct(i.productId)?.print?.suite?.label).filter(Boolean))]))}</span><span>${currency(pricing.suiteDiscount)}</span></div>`:''}${pricing.discount?`<div class="is-save"><span>קופון</span><span>−${currency(pricing.discount)}</span></div>`:''}${designRow(cart)}<div><span>${{pickup:'איסוף מהדפוס',standard:'משלוח עד הבית',express:'שליח אקספרס'}[method]}</span><span>${ship?currency(ship):'חינם'}</span></div><div class="co-rows__total"><span>סה״כ<small>כולל מע״מ</small></span><b data-roll="co-total">${currency(net+ship)}</b></div>`;
      $('.co-submit').textContent='שליחת ההזמנה · בלי תשלום עכשיו';const mini=$('.co-mini__total');if(mini)mini.textContent=currency(net+ship);const stickyTotal=$('.co-sticky__total');if(stickyTotal)stickyTotal.textContent=currency(net+ship);
      // on a phone the summary is the folded line at the top; the total also sits next to the button
      $('#co-paytotal').innerHTML=`<span>סה״כ <small>כולל מע״מ${ship?`, משלוח ${currency(ship)}`:''}</small></span><b>${currency(net+ship)}</b>`;
    }
    // validation messages in Hebrew whatever language the browser speaks
    const messages={name:'נא למלא שם מלא',phone:'מספר טלפון ישראלי, למשל 050-1234567',street:'נא למלא רחוב ומספר בית למשלוח',city:'נא למלא עיר למשלוח',email:'כתובת אימייל לא תקינה',consent:'כדי לשלוח את ההזמנה צריך לאשר את השימוש בפרטים'};
    form.addEventListener('invalid',e=>{const el=e.target;if(messages[el.name]&&!el.validity.valid)el.setCustomValidity(el.validity.customError&&el.validationMessage!==messages[el.name]?el.validationMessage:messages[el.name]);},true);
    form.addEventListener('input',e=>e.target.setCustomValidity?.(''));form.addEventListener('change',e=>e.target.setCustomValidity?.(''));
    let key=read('checkout-key','');if(!key){key=crypto.randomUUID();write('checkout-key',key);}
    form.addEventListener('change',e=>{if(e.target.name==='delivery'){delivery=e.target.value;write('delivery',delivery);sync();}if(e.target.name==='neededBy')$$('[data-date]',form).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.date===e.target.value)));});
    form.addEventListener('click',e=>{const b=e.target.closest('[data-date]');if(!b)return;const input=form.elements.neededBy;input.value=b.dataset.date;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});
    form.addEventListener('input',()=>{try{const {consent,delivery:_,...fields}=formData(form);write('customer',fields);}catch{}});sync();
    form.onsubmit=async e=>{e.preventDefault();if(!form.reportValidity())return;const btn=$('.co-submit');if(btn.disabled)return;btn.disabled=true;btn.innerHTML=`<img class="r-inline" src="${LOADER}" alt="" width="20" height="22">שולחים את ההזמנה…`;const err=$('.store-error',form);err.hidden=true;
      const fields=formData(form);const customer={name:fields.name,phone:fields.phone,email:fields.email,notes:fields.notes,neededBy:fields.neededBy||'',address:delivery==='pickup'?'':[fields.street,fields.city].map(v=>(v||'').trim()).filter(Boolean).join(', '),city:delivery==='pickup'?'':(fields.city||'').trim()};
      try{const order=await api('/api/orders',{items:cart,delivery,coupon,customer,consent:form.elements.consent.checked,idempotencyKey:key});const orders=read('orders',[]);if(!orders.some(o=>o.id===order.id))orders.push({id:order.id,token:order.token});write('orders',orders);saveCart([]);write('checkout-key','');write('coupon','');coupon='';write('coupon-off',null);couponOff=null;
        $('.service-main h1').textContent='ההזמנה התקבלה';document.title='ההזמנה התקבלה | דפוס ראובן';
        setTimeout(confetti,250);content.innerHTML=`${steps(2)}<div class="co-done"><span class="co-done__check"><svg class="i"><use href="#i-check"/></svg></span><h2>תודה, ${escape(order.customer.name.split(' ')[0])}! ההזמנה אצלנו</h2><p>מספר הזמנה <b dir="ltr">${order.number?`#${escape(order.number)}`:escape(order.id)}</b> · סה״כ ${currency(order.total)}</p>
          <ol class="co-timeline"><li class="is-done"><b>קיבלנו את ההזמנה והעיצובים</b><span>עכשיו</span></li>${order.designs?.length?`<li><b>העיצוב: הערכת שעות, ואחריה סקיצה לאישור</b><span>בקישור אישי בוואטסאפ</span></li>`:''}<li><b>בודקים את הקבצים ומאשרים איתכם</b><span>בוואטסאפ או בטלפון, ${bidi(business.hours)}</span></li><li><b>מדפיסים ומכינים</b><span>${order.customer.neededBy?`ביקשתם עד ${new Date(order.customer.neededBy+'T12:00:00').toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long'})}; נאשר איתכם שזה אפשרי`:'את מועד המסירה נתאם איתכם'}</span></li><li><b>${order.delivery==='pickup'?'איסוף מהדפוס':'משלוח עד הבית'}</b><span>${escape(order.delivery==='pickup'?business.address:order.customer.address)}</span></li></ol>
          <a class="btn btn--wa btn--lg" target="_blank" rel="noopener" href="${escape(whatsappUrl(order))}"><svg class="i"><use href="#i-whatsapp"/></svg>שליחה בוואטסאפ לאישור מהיר</a></div>${orderHtml(order,{actions:false})}<a class="textlink" href="orders.html">לכל ההזמנות שלי</a>`;
        coBar.remove();document.body.classList.remove('has-sticky');requestAnimationFrame(()=>scrollTo({top:0,behavior:'instant'}));}catch(error){err.hidden=false;err.textContent=error.message;}finally{btn.disabled=false;if(document.body.contains(btn))sync();}
    };
  }
  const loadedOrders=new Map();
  // the same designs, files and options go back into the cart; they are checked again by the server
  document.addEventListener('click',async e=>{
    const button=e.target.closest('[data-reorder]');if(!button)return;
    const order=loadedOrders.get(button.dataset.reorder);if(!order)return;
    const lines=order.items.filter(l=>currentProduct(l.productId)).map(l=>l.kind==='print'?({id:crypto.randomUUID(),productId:l.productId,quantity:l.quantity,options:Object.fromEntries(currentProduct(l.productId).print.groups.map(g=>[g.id,l.options[g.id]])),text:'',files:l.files,print:l.print}):({id:crypto.randomUUID(),productId:l.productId,quantity:Math.max(currentProduct(l.productId).minQty,l.quantity),options:{color:l.options.color,size:l.options.size,sizeLabel:l.options.sizeLabel,layout:l.options.layout},text:l.text,files:l.files,...(l.design?{design:l.design}:{})}));
    button.disabled=true;
    try{await api('/api/quote',{items:lines,delivery:'pickup'});saveCart([...cart,...lines]);toast(`${plural(lines.length,'מוצר אחד נוסף','מוצרים נוספו')} לסל. אפשר לשנות כמות בסל`);setTimeout(()=>{location.href='cart.html';},900);}
    catch(error){toast(error.message);button.disabled=false;}
  });
  async function ordersPage() {
    const content=$('#page-content'),refs=read('orders',[]);
    const lookup=`<form class="store-form lookup-form">${refs.length?'':'<h2>איתור הזמנה</h2>'}<div class="lookup-form__fields"><label>מספר הזמנה<input class="input" name="number" inputmode="numeric" dir="ltr" required maxlength="10" autocomplete="off"></label><label>הטלפון שמסרתם בהזמנה<input class="input" name="phone" type="tel" inputmode="tel" dir="ltr" required maxlength="20" autocomplete="tel"></label></div><button class="btn btn--primary">איתור ההזמנה</button><p class="store-error" role="alert" hidden></p></form>`;
    content.innerHTML=`<div id="lookup-result"></div><div id="saved-orders">${refs.slice(0,3).map(()=>'<div class="order-card order-card--loading" aria-hidden="true"></div>').join('')}</div>${refs.length?`<details class="lookup-more"><summary><svg class="i i--sm" aria-hidden="true"><use href="#i-search"/></svg>איתור הזמנה אחרת<svg class="i i--sm" aria-hidden="true"><use href="#i-chev-down"/></svg></summary>${lookup}</details>`:`<div class="orders-empty"><span class="orders-empty__icon"><svg class="i"><use href="#i-bag"/></svg></span>${lookup}<a class="textlink" href="category.html">לכל המוצרים</a></div>`}`;
    const list=$('#saved-orders');
    if(refs.length){const results=await Promise.allSettled(refs.slice().reverse().map(ref=>api('/api/orders/lookup',ref)));list.innerHTML=results.map(result=>result.status==='fulfilled'?(loadedOrders.set(result.value.id,result.value),orderHtml(result.value)):`<p class="store-error">${escape(result.reason.message)}</p>`).join('');}
    const show=order=>{loadedOrders.set(order.id,order);const mine=$(`#saved-orders [data-order="${CSS.escape(order.id)}"]`);if(mine){$('#lookup-result').innerHTML='';mine.classList.add('is-found');mine.scrollIntoView({block:'start',behavior:reduceMotion?'auto':'smooth'});}else $('#lookup-result').innerHTML=orderHtml(order);};
    const form=$('.lookup-form');form.onsubmit=async e=>{e.preventDefault();const btn=$('button',form);btn.disabled=true;const err=$('.store-error',form);err.hidden=true;try{const order=await api('/api/orders/lookup',formData(form));show(order);const kept=read('orders',[]);if(!kept.some(o=>o.id===order.id)){kept.push({id:order.id,token:order.token});write('orders',kept);}}catch(error){err.textContent=error.message;err.hidden=false;$('#lookup-result').innerHTML='';}finally{btn.disabled=false;}};
    const shared=new URLSearchParams(location.hash.slice(1));
    if(shared.get('id')&&shared.get('key')){try{show(await api('/api/orders/lookup',{id:shared.get('id'),token:shared.get('key')}));}catch(error){const err=$('.store-error',form);err.textContent=error.message;err.hidden=false;const more=$('.lookup-more');if(more)more.open=true;}}
  }
  // "ראשון–חמישי 09:30–18:30 · שישי–שבת סגור" → open now? and when it opens next (Israel time)
  function openingState(hours) {
    const DAYS=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
    const m=/([א-ת]+)[–-]([א-ת]+)\s+(\d\d:\d\d)[–-](\d\d:\d\d)/.exec(hours||'');if(!m||!DAYS.includes(m[1])||!DAYS.includes(m[2]))return null;
    const [from,to]=[DAYS.indexOf(m[1]),DAYS.indexOf(m[2])],openDay=d=>d>=from&&d<=to;
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Jerusalem',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
    const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday),now=`${parts.hour}:${parts.minute}`;
    if(openDay(day)&&now>=m[3]&&now<m[4])return {open:true,text:`פתוח עכשיו · עד ${m[4]}`};
    for(let i=0;i<8;i++){const d=(day+i)%7;if(openDay(d)&&(i>0||now<m[3]))return {open:false,text:`סגור עכשיו · נפתח ${i===0?'היום':i===1?'מחר':`ביום ${DAYS[d]}`} ב־${m[3]}`};}
    return null;
  }
  function weekHours(hours) {
    const DAYS=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
    const m=/([א-ת]+)[–-]([א-ת]+)\s+(\d\d:\d\d)[–-](\d\d:\d\d)/.exec(hours||'');if(!m||!DAYS.includes(m[1])||!DAYS.includes(m[2]))return '';
    const [from,to]=[DAYS.indexOf(m[1]),DAYS.indexOf(m[2])],today=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Jerusalem',weekday:'short'}).format(new Date()));
    return `<ul class="week-hours">${DAYS.map((d,i)=>`<li${i===today?' class="is-today" aria-current="date"':''}><span>${d}</span><b>${i>=from&&i<=to?`<bdi dir="ltr">${m[3]}–${m[4]}</bdi>`:'סגור'}</b></li>`).join('')}</ul>`;
  }
  function contactPage() {
    const ext='<svg class="i i--xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
    const waze=`https://waze.com/ul?q=${encodeURIComponent(business.address)}&navigate=yes`,maps='https://www.google.com/maps?cid=7099385565079079847';
    // "ראשון–חמישי 09:30–18:30 · שישי–שבת סגור" → one row per part: the days, then the hours
    const hours=String(business.hours||'').split('·').map(part=>part.trim().match(/^(\S+)\s+(.+)$/)).filter(Boolean);
    $('[data-cx-actions]').innerHTML=`<a class="btn cx-btn cx-btn--wa" target="_blank" rel="noopener" href="https://wa.me/${business.whatsapp}"><svg class="i"><use href="#i-whatsapp"/></svg>דברו איתנו בוואטסאפ</a><a class="btn cx-btn cx-btn--tel" href="tel:${business.phone}" aria-label="התקשרו ${business.phoneDisplay}"><svg class="i"><use href="#i-phone"/></svg><bdi dir="ltr">${business.phoneDisplay}</bdi></a><a class="cx-mail" href="mailto:${business.email}"><svg class="i"><use href="#i-mail"/></svg><span dir="ltr">${business.email}</span></a>`;
    $('[data-cx-visit]').innerHTML=`<h2 id="cx-visit-title"><svg class="i"><use href="#i-pin"/></svg>קופצים לדפוס?</h2><p class="cx-visit__address">${escape(business.address)}</p>${hours.length?`<dl class="cx-hours">${hours.map(([,days,time])=>`<div><dt>${escape(days)}</dt><dd>${/\d/.test(time)?`<bdi dir="ltr">${escape(time)}</bdi>`:escape(time)}</dd></div>`).join('')}</dl>`:''}<p class="cx-nav"><a target="_blank" rel="noopener" href="${waze}">ניווט ב־Waze${ext}</a><span aria-hidden="true">|</span><a target="_blank" rel="noopener" href="${maps}">Google Maps${ext}</a></p><p class="cx-years"><b>30 שנה</b> של עיצוב ודפוס בבני ברק</p>`;
    $('#page-content').innerHTML=`<form class="store-form cx-card" id="request"><h2>מה תרצו להדפיס?</h2><p class="cx-card__sub">כמה פרטים, ונוכל להתקדם עם הצעת מחיר.</p><div class="cx-pair"><label>שם מלא<input class="input" name="name" autocomplete="name" maxlength="100" dir="auto" required></label><label>טלפון<input class="input" type="tel" name="phone" autocomplete="tel" dir="ltr" placeholder="050-1234567" maxlength="24" pattern="(?:\\+972|0)[0-9 \\-]{8,16}" required></label></div><label><span>אימייל <small>(לא חובה)</small></span><input class="input" type="email" name="email" autocomplete="email" dir="ltr" placeholder="name@example.com" maxlength="254"></label><label>פרטי העבודה<textarea class="input" name="message" required maxlength="3000" dir="auto" placeholder="מה מדפיסים, באיזו כמות ומתי צריך להיות מוכן?"></textarea></label><div class="quote-files"><button type="button" class="cx-attach" data-quote-pick><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg><span>צירוף קובץ או תמונה</span><small>(לא חובה)</small></button><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden data-quote-files><ul class="quote-files__list" aria-live="polite"></ul></div><label class="check check--consent"><input type="checkbox" name="consent" required><span class="check__box"><svg class="i"><use href="#i-check"/></svg></span><span>אישור לשימוש בפרטים ובקבצים לצורך הטיפול בבקשה</span></label><button class="btn btn--primary cx-submit" type="submit">שליחת בקשה להצעת מחיר<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button><p class="cx-note">הבקשה אינה מחייבת הזמנה.</p><p class="store-error" role="alert" hidden></p><div class="contact-result"></div></form>`;
    if(location.hash==='#about')requestAnimationFrame(()=>$('#about')?.scrollIntoView({block:'start'}));
    const form=$('#request');let quoteFiles=[],uploading=0;const fileInput=$('[data-quote-files]',form),fileList=$('.quote-files__list',form);
    // a logo or photo goes up right away, so sending the request is quick
    const drawFiles=()=>{fileList.innerHTML=[...quoteFiles.map((f,i)=>`<li><span>${escape(f.name)}</span><button type="button" class="linkbtn" data-quote-remove="${i}" aria-label="הסרת ${escape(f.name)}">הסרה</button></li>`),...(uploading?[`<li class="is-busy">מעלים ${uploading===1?'קובץ':`${uploading} קבצים`}…</li>`]:[])].join('');$('[data-quote-pick]',form).hidden=quoteFiles.length+uploading>=3;};
    $('[data-quote-pick]',form).onclick=()=>fileInput.click();
    fileList.addEventListener('click',e=>{const b=e.target.closest('[data-quote-remove]');if(!b)return;quoteFiles.splice(Number(b.dataset.quoteRemove),1);drawFiles();$('[data-quote-pick]',form).focus();});
    fileInput.addEventListener('change',async()=>{const files=[...fileInput.files].slice(0,Math.max(0,3-quoteFiles.length-uploading));fileInput.value='';for(const file of files){if(file.size>25*1024*1024){toast(`${file.name}: עד 25MB לקובץ`);continue;}uploading++;drawFiles();try{quoteFiles.push(await api('/api/uploads',undefined,{method:'POST',headers:{'Content-Type':file.type,'X-File-Name':encodeURIComponent(file.name)},body:file}));}catch(error){toast(error.message);}finally{uploading--;drawFiles();}}});
    form.onsubmit=async e=>{e.preventDefault();const btn=$('button[type=submit]',form);if(btn.disabled)return;if(uploading){toast('רגע, הקבצים עוד עולים');return;}btn.disabled=true;const err=$('.store-error',form);err.hidden=true;try{const values=formData(form);const response=await api('/api/contact',{...values,consent:form.elements.consent.checked,...(quoteFiles.length?{files:quoteFiles}:{})});quoteFiles=[];drawFiles();$('.contact-result',form).innerHTML=`<div class="store-success"><h3>הבקשה התקבלה. מספר פנייה: ${escape(response.id)}</h3><a class="btn btn--primary" target="_blank" rel="noopener" href="https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`שלום, שמי ${values.name}, טלפון ${values.phone}.\n${values.message}`)}">המשך בוואטסאפ</a></div>`;}catch(error){err.textContent=error.message;err.hidden=false;}finally{btn.disabled=false;}};
  }
  // Home: one photo on six products. The photo stays in the browser until a product is chosen; then it is uploaded
  // and the designer opens with it already placed (the same hand-off as "your photo on…" after adding to the cart).
  function tryHero() {
    const root=$('[data-try]'),grid=$('[data-try-grid]',root||document),D=window.DRDesigner;if(!root||!grid||!D?.photoOn)return;
    const picks=[['mug-classic','ספל'],['pillow-square','כרית'],['clock-glass-round','שעון קיר'],['crystal-heart','לב קריסטל'],['glass-wall','תמונת זכוכית'],['bottle-steel','בקבוק']].map(([id,label])=>[currentProduct(id),label]).filter(([p])=>p);
    grid.innerHTML=picks.map(([p,label])=>`<li><a class="try-tile" href="${productUrl(p.id)}&design=1" data-try-id="${p.id}" aria-label="${escape(p.name)}: לעיצוב"><span class="try-tile__art"><canvas width="360" height="360" aria-hidden="true"></canvas></span><b>${escape(label)}</b><span class="try-tile__busy">פותחים את העורך…</span></a></li>`).join('');
    let mine=null;
    const paint=(img,fresh)=>$$('canvas',grid).forEach((cv,i)=>{D.photoOn(cv,picks[i][0],img);if(fresh&&!reduceMotion){const tile=cv.closest('.try-tile');tile.classList.remove('is-new');void tile.offsetWidth;tile.style.setProperty('--i',i);tile.classList.add('is-new');}});
    const sample=new Image();sample.onload=()=>{if(!mine)paint(sample,false);};sample.src='assets/lifestyle/sample-family.jpg';
    const input=$('[data-try-file]',root),pick=$('[data-try-pick]',root),note=$('[data-try-note]',root);
    if(pick)pick.onclick=()=>input.click();
    const use=file=>{
      if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type))return toast('אפשר לבחור תמונת JPG, PNG או WebP');if(file.size>25*1024*1024)return toast('עד 25MB לתמונה');
      const url=URL.createObjectURL(file),img=new Image();
      img.onload=()=>{if(mine)URL.revokeObjectURL(mine.url);mine={file,img,url,ref:null};paint(img,true);root.classList.add('has-photo');if(pick)$('span',pick).textContent='החלפת התמונה';note.textContent='התמונה שלכם';};
      img.onerror=()=>{URL.revokeObjectURL(url);toast('לא ניתן לקרוא את התמונה');};img.src=url;
    };
    input.onchange=()=>{use(input.files[0]);input.value='';};
    // on a computer a photo can also be dropped anywhere on the hero
    root.addEventListener('dragover',e=>{if([...(e.dataTransfer?.items||[])].some(i=>i.kind==='file')){e.preventDefault();root.classList.add('is-drop');}});
    root.addEventListener('dragleave',e=>{if(!root.contains(e.relatedTarget))root.classList.remove('is-drop');});
    root.addEventListener('drop',e=>{e.preventDefault();root.classList.remove('is-drop');use(e.dataTransfer?.files?.[0]);});
    grid.addEventListener('click',async e=>{
      const tile=e.target.closest('[data-try-id]');if(!tile||!mine)return;e.preventDefault();if(tile.classList.contains('is-busy'))return;tile.classList.add('is-busy');tile.setAttribute('aria-busy','true');
      try{
        mine.ref=mine.ref||await api('/api/uploads',undefined,{method:'POST',headers:{'Content-Type':mine.file.type,'X-File-Name':encodeURIComponent(mine.file.name)},body:mine.file});
        try{write('photos',[{ref:mine.ref,w:mine.img.naturalWidth,h:mine.img.naturalHeight,name:mine.file.name},...read('photos',[]).filter(x=>x?.ref?.id!==mine.ref.id)].slice(0,12));}catch{}
        location.href=`${productUrl(tile.dataset.tryId)}&design=1&photo=last`;
      }catch(error){toast(error.message);tile.classList.remove('is-busy');tile.removeAttribute('aria-busy');}
    });
  }
  // Home v2: a name typed once appears on four products at once (an invitation, a bentcher, a sticker, a mug), and a
  // tap opens that product with the name already in it. A photo can go on the mug instead of the name.
  function homeV2() {
    const root=$('[data-try2-root]')||$('.hero2'),grid=$('[data-try2-grid]'),R=window.DR_PRINT,D=window.DRDesigner;if(!root||!grid||!R)return;
    const input=$('[data-try2-name]',root),SAMPLE=$('[data-try2-stage]',root)?'מזל טוב יוסף':'נועה ויוסף',fileInput=$('[data-try2-file]',root);
    const LOOK={'wedding-invitations':{template:'botanical',color:'#5E7F64',turn:-.035},bentchers:{template:'solid',color:'#1F3A5F',turn:.03},stickers:{template:'ring',color:'#CC0077',turn:-.06}};
    let mine=null,demo='';
    const nameOf=()=>input.value.trim()||SAMPLE;
    // the name for the mug: in a festive face, with a small heart under it
    // (the mug's print wraps all the way round, so the name keeps to the front, the middle third)
    const nameArt=name=>{const mug=currentProduct('mug-classic'),A=D?.printArea?.(mug)||{w:20,h:9},cv=document.createElement('canvas');cv.width=1600;cv.height=Math.round(1600*A.h/A.w);const g=cv.getContext('2d'),W=cv.width,H=cv.height;g.fillStyle='#FFFFFF';g.fillRect(0,0,W,H);
      let size=H*.3;const font=()=>`400 ${size}px "Suez One", "Rubik", serif`;g.font=font();while(g.measureText(name).width>W*.34&&size>H*.1){size*=.94;g.font=font();}
      g.fillStyle='#CC0077';g.textAlign='center';g.textBaseline='middle';g.direction='rtl';g.fillText(name,W/2,H*.46);
      const x=W/2,y=H*.46+size*.82,r=size*.13;g.beginPath();g.moveTo(x,y+r);g.bezierCurveTo(x-r*1.7,y-r*.2,x-r*.6,y-r*1.5,x,y-r*.5);g.bezierCurveTo(x+r*.6,y-r*1.5,x+r*1.7,y-r*.2,x,y+r);g.fill();return cv;};
    const paintPrint=(cv,id,name)=>{
      const p=currentProduct(id);if(p?.kind!=='print')return;const P=p.print,sizes=P.groups.find(g=>g.id==='size').choices,sz=sizes.find(c=>c.id===P.defaults.size)||sizes[0];
      const fields=Object.fromEntries(P.fields.filter(f=>!f.showIf||f.showIf.not).map(f=>[f.id,(f.valueBy?f.values?.[P.defaults[f.valueBy]]:f.value)||f.sample||'']));
      for(const k of ['names','name','signature'])if(k in fields)fields[k]=name;
      const paper=document.createElement('canvas'),long=760;paper.width=Math.round(sz.w>=sz.h?long:long*sz.w/sz.h);paper.height=Math.round(sz.w>=sz.h?long*sz.h/sz.w:long);
      const look=LOOK[id]||{};R.render(paper,{product:P.renderer,variant:id,size:{w:sz.w,h:sz.h},template:look.template||P.templates[0].id,color:look.color||P.palette[0],fields,options:P.defaults,shape:sz.shape||'',labels:{}});
      const g=cv.getContext('2d'),k=Math.min(cv.width*.8/paper.width,cv.height*.8/paper.height),w=paper.width*k,h=paper.height*k;
      g.clearRect(0,0,cv.width,cv.height);g.save();g.translate(cv.width/2,cv.height/2);g.rotate(look.turn||0);
      g.shadowColor='rgba(21,48,71,.3)';g.shadowBlur=26;g.shadowOffsetY=12;g.fillStyle='#FFFFFF';g.beginPath();if(sz.shape==='circle')g.arc(0,0,w/2,0,Math.PI*2);else g.rect(-w/2,-h/2,w,h);g.fill();
      g.shadowColor='transparent';g.clip();g.drawImage(paper,-w/2,-h/2,w,h);g.restore();
    };
    // the designer draws loaded images, so the name's drawing becomes one (kept for the names already drawn)
    const arts=new Map(),nameImg=name=>{if(!arts.has(name)){if(arts.size>30)arts.clear();arts.set(name,new Promise(res=>{const img=new Image();img.onload=()=>res(img);img.src=nameArt(name).toDataURL('image/png');}));}return arts.get(name);};
    // the big preview (index.html, home of 7 Nov 2026): the chosen product with the name. The mug is the photo with the
    // name written on it; with the customer's photo it is the drawn mug, and a print product is its drawing.
    const stage=$('[data-try2-stage]',root),stageCanvas=stage&&$('canvas',stage),mugName=stage&&$('[data-try2-mugname]',stage),go=$('[data-try2-go]',root);
    const WHAT={'mug-classic':'הספל',stickers:'המדבקה',bentchers:'הברכון','wedding-invitations':'ההזמנה'};
    let chosen=$('[data-try2][aria-pressed="true"]',grid)?.dataset.try2||$('[data-try2]',grid)?.dataset.try2;
    // the name's size is set in px from the size the stylesheet gives it (cqi), shrinking until it fits the mug's face
    const fitName=()=>{if(!mugName)return;mugName.textContent=nameOf();mugName.style.removeProperty('font-size');if(!mugName.clientHeight)return;
      const base=parseFloat(getComputedStyle(mugName).fontSize);let k=1;
      while(k>.3&&(mugName.scrollHeight>mugName.clientHeight+1||mugName.scrollWidth>mugName.clientWidth+1)){k*=.92;mugName.style.fontSize=`${(base*k).toFixed(2)}px`;}};
    const paintStage=()=>{if(!stage)return;const p=currentProduct(chosen),name=nameOf(),kind=p?.kind==='print'?'print':mine?'photo':'mug';stage.dataset.kind=kind;
      if(kind==='print')paintPrint(stageCanvas,chosen,name);else if(kind==='photo'&&D?.photoOn&&p)D.photoOn(stageCanvas,p,mine.img);else fitName();};
    const choose=id=>{chosen=id;$$('[data-try2]',grid).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.try2===id)));const p=currentProduct(id);
      if(go){go.href=productUrl(id);const what=$('[data-try2-what]',go);if(what)what.textContent=WHAT[id]||p?.name||'';}
      const label=stage&&$('[data-try2-product]',stage);if(label&&p)label.textContent=p.name;paintStage();};
    const paint=skipMug=>{const name=nameOf();$$('[data-try2]',grid).forEach(a=>{const cv=$('canvas',a),id=a.dataset.try2,p=currentProduct(id);if(p?.kind==='print')paintPrint(cv,id,name);else if(!skipMug&&D?.photoOn&&p)(mine?Promise.resolve(mine.img):nameImg(name)).then(img=>{if(mine?.img===img||nameOf()===name)D.photoOn(cv,p,img);});});paintStage();};
    let timer=0;input.addEventListener('input',()=>{demo='';clearTimeout(timer);timer=setTimeout(()=>{paint();root.classList.toggle('has-name',!!input.value.trim());},90);});
    $('[data-try2-form]',root).addEventListener('submit',e=>{e.preventDefault();input.blur();});
    if(chosen)choose(chosen);
    // the name is fitted to the mug once the preview has its size, and again whenever that size changes
    if(stage&&'ResizeObserver' in window)new ResizeObserver(()=>{if(stage.dataset.kind==='mug')fitName();}).observe(stage);else addEventListener('resize',()=>{if(stage?.dataset.kind==='mug')fitName();},{passive:true});
    document.fonts?.ready.then(()=>{if(stage?.dataset.kind==='mug')fitName();});
    R.loadFonts().then(()=>paint());paint();
    // while the products are in view, the field writes names by itself, one after another, and they change with every letter
    // (the mug, whose drawing is heavier, with every word); out of view it waits. The names count as the sample: a tap on
    // the field selects one, and a product opens without it. A key, a tap on the field or a photo stops the writing for good.
    input.addEventListener('focus',()=>{if(demo&&input.value===demo)setTimeout(()=>input.setSelectionRange(0,input.value.length));});
    if(!reduceMotion&&'IntersectionObserver' in window&&!input.value){const NAMES=$('[data-try2-stage]',root)?['מזל טוב יוסף','שירה ודוד','משפחת לוי','סבתא רחל']:['שירה ודוד','משפחת לוי','מזל טוב יוסף','סבתא רחל'],wait=ms=>new Promise(r=>setTimeout(r,ms));
      let inView=false,started=false;const stopped=()=>!!mine||document.activeElement===input||input.value!==demo;
      const ready=async()=>{while(!stopped()&&(!inView||document.hidden))await wait(400);};
      const run=async()=>{await R.loadFonts().catch(()=>{});await wait(450);
        for(let n=0;!stopped();n=(n+1)%NAMES.length){const NAME=NAMES[n];root.classList.add('is-typing');
          for(let i=1;i<=NAME.length;i++){await ready();if(stopped())break;input.value=demo=NAME.slice(0,i);paint(i<NAME.length&&NAME[i]!==' ');await wait(NAME[i-1]===' '?70:125);}
          root.classList.remove('is-typing');if(stopped())break;await wait(2600);await ready();
          // rubbed out quicker than it was written, down to its first letter (the next name takes its place)
          for(let i=NAME.length-1;i>=1;i--){if(stopped())break;input.value=demo=NAME.slice(0,i);paint(true);await wait(40);}
          if(stopped())break;await wait(300);}
        root.classList.remove('is-typing');};
      new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;if(inView&&!started){started=true;run();}},{threshold:.6}).observe(grid);}
    // a photo goes on the mug; it is uploaded only when the mug is chosen (as on the product page)
    $('[data-try2-photo]',root).onclick=()=>fileInput.click();
    fileInput.onchange=()=>{const file=fileInput.files[0];fileInput.value='';if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type))return toast('אפשר לבחור תמונת JPG, PNG או WebP');if(file.size>25*1024*1024)return toast('עד 25MB לתמונה');
      const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{if(mine)URL.revokeObjectURL(mine.url);mine={file,img,url,ref:null};root.classList.add('has-photo');paint();};img.onerror=()=>{URL.revokeObjectURL(url);toast('לא ניתן לקרוא את התמונה');};img.src=url;};
    const open=async(e,a,id)=>{
      const p=currentProduct(id),name=demo&&input.value===demo?'':input.value.trim();
      if(p?.kind==='print'){if(name){e.preventDefault();location.href=`${productUrl(id)}&name=${encodeURIComponent(name)}`;}return;}
      e.preventDefault();if(!mine){const seed=document.body.dataset.homeVariant&&name?`&name=${encodeURIComponent(name.slice(0,40))}`:'';location.href=`${productUrl(id)}&design=1${seed}`;return;}
      if(a.classList.contains('is-busy'))return;a.classList.add('is-busy');a.setAttribute('aria-busy','true');
      try{mine.ref=mine.ref||await api('/api/uploads',undefined,{method:'POST',headers:{'Content-Type':mine.file.type,'X-File-Name':encodeURIComponent(mine.file.name)},body:mine.file});
        try{write('photos',[{ref:mine.ref,w:mine.img.naturalWidth,h:mine.img.naturalHeight,name:mine.file.name},...read('photos',[]).filter(x=>x?.ref?.id!==mine.ref.id)].slice(0,12));}catch{}
        location.href=`${productUrl(id)}&design=1&photo=last`;}
      catch(error){toast(error.message);a.classList.remove('is-busy');a.removeAttribute('aria-busy');}
    };
    if(go)grid.addEventListener('click',e=>{const b=e.target.closest('[data-try2]');if(b){e.preventDefault();choose(b.dataset.try2);}});
    else grid.addEventListener('click',e=>{const a=e.target.closest('[data-try2]');if(a)open(e,a,a.dataset.try2);});
    if(go)go.addEventListener('click',e=>open(e,go,chosen));
  }
  // Home: the next holiday leads, then every occasion as a quick way in. Product photos are real catalog images.
  function homePage() {
    // the business section's product types: five on a phone, the rest behind "+N"
    const tags=$('.biz__tags');if(tags&&tags.children.length>5){const more=document.createElement('li');more.className='biz__more';more.innerHTML=`<button type="button">+${tags.children.length-5}</button>`;tags.append(more);$('button',more).onclick=()=>{tags.classList.add('is-open');more.remove();};}
    const O=window.DR_OCCASIONS;const quick=$('.quick'),slot=$('[data-occasions-slot]');if(!O||(!quick&&!slot)){slot?.remove();return;}
    const [next,...rest]=O.ordered(),PRINT_FOR=document.body.dataset.home==='v2'?{hanukkah:['greeting-cards','stickers'],purim:['stickers','greeting-cards'],pesach:['greeting-cards'],'rosh-hashana':['greeting-cards','stickers']}:{};const picks=[...(PRINT_FOR[next.id]||[]),...(next.prints||next.ids)].map(currentProduct).filter(Boolean);
    // the page keeps the section's room from the start (index.html), so nothing below it jumps when it fills
    const section=slot||document.createElement('section');section.className='section occasions';section.setAttribute('aria-labelledby','occ-title');
    section.innerHTML=`<div class="wrap"><div class="sec-head"><div class="sec-head__text"><h2 class="h2" id="occ-title">לאיזה אירוע?</h2></div></div>
      <div class="occasions__layout">
        <a class="occ-next" href="category.html?occasion=${next.id}">
          <span class="occ-next__copy">${O.countdown(next)?`<span class="occ-next__when"><svg class="i i--sm"><use href="#i-clock"/></svg>${O.countdown(next)}</span>`:''}<span class="occ-next__name">${escape(next.name)}</span><span class="occ-next__lead">${escape(next.lead)}</span><span class="btn btn--light">למתנות ל${escape(next.name)}<svg class="i i--sm"><use href="#i-chev-left"/></svg></span></span>
          <span class="occ-next__prints" aria-hidden="true">${picks.slice(0,3).map((p,i)=>`<img class="occ-print occ-print--${i}" src="${escape(thumb(p))}" alt="" loading="lazy" width="320" height="320">`).join('')}</span>
        </a>
        <ul class="occ-grid">${rest.map(o=>{const p=currentProduct(o.cover)||o.ids.map(currentProduct).find(Boolean);const when=O.countdown(o);return `<li><a class="occ" href="category.html?occasion=${o.id}"><span class="occ__pic"><img src="${escape(thumb(p))}" alt="" loading="lazy" width="96" height="96"></span><span class="occ__text"><b>${escape(o.tile||o.name)}</b><small>${escape(when||o.short||o.lead)}</small></span></a></li>`;}).join('')}</ul>
      </div></div>`;
    if(!slot)($('[data-print-row]')||quick).after(section);
  }
  // The rotating bar's last message always points at the next occasion.
  function announceOccasion() {
    // the shop can keep the bar's own lines (admin: האתר)
    if(siteFlags.announceOccasion===false)return;
    const O=window.DR_OCCASIONS,msgs=$$('.announce__msg');if(!O||!msgs.length)return;
    const next=O.ordered()[0],when=O.countdown(next);const msg=msgs[msgs.length-1];
    msg.innerHTML=`<a href="category.html?occasion=${next.id}">${escape(next.name)}${when?` ${escape(when)}`:''} · ${escape(next.lead)}</a>`;
  }
  function pricelistPage() {
    // On a phone each category starts closed, so the 249 products are a short list of categories to open.
    const content=$('#page-content'),phone=matchMedia('(max-width: 767px)').matches;
    // a print product's cheapest row (the same "from" price as its card) and its packs
    const cheapest=p=>Object.values(p.print.prices).reduce((best,row)=>!best||row[String(p.print.quantities[0])]<best[String(p.print.quantities[0])]?row:best,null);
    const qtyCell=p=>{if(p.print?.designOnly)return '<span class="pl-none">—</span>';if(p.kind==='print'){const row=cheapest(p);return `<div class="pl-steps">${p.print.quantities.slice(1).map(q=>`<span>${q} ${escape(p.print.unit)}: <b>${currency(row[String(q)])}</b></span>`).join('')}</div>`;}if(!p.tiers?.length)return '<span class="pl-none">—</span>';if(p.sizes)return `<div class="pl-steps">${p.tiers.map(t=>`<span>מ־${t.min} יח׳: <b>−${t.off}%</b></span>`).join('')}</div>`;return `<div class="pl-steps">${PRICING.ladder(p,{}).slice(1).map(s=>`<span>מ־${s.min} יח׳: <b>${currency(s.price)}</b></span>`).join('')}</div>`;};
    const priceCell=p=>p.print?.designOnly?`<div><b class="pl-price">${currency(p.print.designHour)}</b><small>לשעת עבודה גרפית</small></div>`:p.kind==='print'?`<div><b class="pl-price">${currency(p.price)}</b><small>החל מ־, ${p.print.quantities[0] === 1 && p.print.one ? `ל${escape(p.print.one)}` : `ל־${p.print.quantities[0]} ${escape(p.print.unit)}`}</small></div>`:p.sizes?`<ul class="pl-sizes">${p.sizes.map(z=>`<li><span>${bidi(z.label)}</span><b>${currency(z.price)}</b></li>`).join('')}</ul>`:`<div><b class="pl-price">${currency(p.price)}</b>${p.minQty>1?`<small>ליחידה, מינימום ${p.minQty}</small>`:''}</div>`;
    const variety=p=>p.colors.length>1?`${p.colors.length} ${PLURAL[p.optionLabel]||'אפשרויות'}`:'';
    content.innerHTML=`<p class="lead pl-lead">מחיר ליחידה, כולל מע״מ · איסוף חינם · משלוח 29 ₪, חינם מעל 199 ₪</p>
      <div class="pl-tools"><input class="input" type="search" id="pl-search" placeholder="חיפוש לפי שם מוצר או מספר קטלוגי" aria-label="חיפוש במחירון"><button class="btn btn--ghost" type="button" id="pl-pdf"><svg class="i i--sm"><use href="#i-printer"/></svg> הדפסה או שמירה כ־PDF</button></div>
      <nav class="pl-jump" aria-label="קטגוריות במחירון">${CATEGORIES.map(c=>`<a class="pill pill--sm" href="#pl-${c.id}">${escape(c.name)}</a>`).join('')}</nav>
      ${CATEGORIES.map(c=>`<section class="pl-cat" id="pl-${c.id}"><details class="pl-details" ${phone?'':'open'}><summary><h2>${escape(c.name)} <small>${catalog.filter(p=>p.category===c.id).length} מוצרים</small></h2><svg class="i pl-chev" aria-hidden="true"><use href="#i-chev-down"/></svg></summary><table class="pl-table"><thead><tr><th scope="col">מוצר</th><th scope="col">מק״ט</th><th scope="col">${c.id==='print'?'מחיר':'מחיר ליחידה'}</th><th scope="col">${c.id==='print'?'חבילות':'מחיר לכמות'}</th><th scope="col"><span class="sr-only">הזמנה</span></th></tr></thead><tbody>${catalog.filter(p=>p.category===c.id).map(p=>`<tr data-search="${escape(`${p.name} ${p.sku} ${p.subtype}`)}"><td data-label="מוצר"><a class="pl-product" href="${productUrl(p.id)}"><img src="${escape(thumb(p))}" alt="" loading="lazy" width="64" height="64"><span><b>${escape(p.name)}</b><small>${escape([p.subtype,variety(p)].filter(Boolean).join(' · '))}</small></span></a></td><td data-label="מק״ט" class="pl-sku">${escape(p.sku||'—')}</td><td data-label="מחיר ליחידה">${priceCell(p)}</td><td data-label="מחיר לכמות" class="pl-qty">${qtyCell(p)}</td><td class="pl-cta"><a class="btn btn--primary btn--sm" href="${productUrl(p.id)}">להזמנה</a></td></tr>`).join('')}</tbody></table></details></section>`).join('')}
      <p class="pl-empty store-empty" hidden>לא נמצאו מוצרים. נסו מילה אחרת.</p>`;
    const search=$('#pl-search');search.addEventListener('input',()=>{const q=search.value.trim();let any=false;$$('.pl-cat').forEach(sec=>{let visible=0;$$('tbody tr',sec).forEach(tr=>{const show=!q||norm(tr.dataset.search).includes(norm(q));tr.hidden=!show;visible+=show;});sec.hidden=!visible;if(q&&visible)$('details',sec).open=true;any=any||visible>0;});$('.pl-empty').hidden=any;});
    $('#pl-pdf').onclick=()=>print();
    $$('.pl-jump a').forEach(a=>a.addEventListener('click',()=>{const d=$(`${a.getAttribute('href')} details`);if(d)d.open=true;}));
    // printing always shows every category, then puts back what was open
    let wasOpen=[];addEventListener('beforeprint',()=>{wasOpen=$$('.pl-details').map(d=>d.open);$$('.pl-details').forEach(d=>d.open=true);});addEventListener('afterprint',()=>$$('.pl-details').forEach((d,i)=>d.open=wasOpen[i]??d.open));
  }
  // questions about design and print: only what the site itself does (no times, no promises)
  function printFaq(P) {
    const sets = P ? (P.suite ? [P.suite] : []) : allSuites(), addr = catalog.find(p => p.print?.addressing)?.print.addressing;
    return [
      ['print-file','באיזה קובץ להעלות?',`<p>PDF או תמונה (JPG, PNG). האתר בודק את הקובץ כשמעלים אותו: את הגודל, את השוליים לחיתוך ואת האיכות, ומסמן אם משהו חסר. קובץ דו־צדדי אפשר להעלות כ־PDF של שני עמודים.</p>`],
      ['print-bleed','מה זה שוליים לחיתוך?',`<p>3 מ״מ מכל צד שהרקע ממשיך אליהם, כדי שאחרי החיתוך לא יישאר פס לבן בקצה. בעיצוב מוכן מהאתר זה כבר בפנים, ובקובץ משלכם האתר בודק את זה.</p>`],
      ['print-finish','מט או מבריק?',`<p>מט בלי ברק, נעים למגע ונוח לכתוב עליו. מבריק נותן צבעים חיים ובוהקים יותר. בכל מוצר מופיעות האפשרויות שלו, והמחיר מתעדכן כשבוחרים.</p>`],
      ['print-proof','רואים את העיצוב לפני ההדפסה?',`<p>בעיצוב מוכן רואים את המוצר משתנה בזמן שממלאים את הפרטים, וזה מה שיודפס. בעיצוב אישי מקבלים קודם הערכת שעות, ואחר כך סקיצה לאישור בקישור אישי. מדפיסים רק אחרי שאישרתם.</p>`],
      ...sets.map(suite => [`print-set-${suite.id || 'simcha'}`, suite.label, `<p>${escape(suite.blurb || '')} כשבהזמנה ${suite.min} מוצרים שונים מהסט או יותר, כל אחד מהם מקבל ${suite.pct}% הנחה. מוצר נוסף מהסט נפתח כבר עם ${(suite.id || 'simcha') === 'biz' ? 'הלוגו, הפרטים, הצבע והעיצוב' : 'השמות, התאריך, הצבע והעיצוב'} שבחרתם.</p>`]),
      ...(addr && (!P || P.addressing) ? [['print-envelopes','אפשר להדפיס כתובות על המעטפות?',`<p>כן, בהזמנות ובכרטיסי תודה עם מעטפה. מדביקים שם וכתובת, שורה לכל מעטפה, ${bidi(`${currency(addr.price)}`)} למעטפה.</p>`]] : []),
    ];
  }
  function helpPage() {
    const shipFree=199;
    const faq=[
      ['order','איך מזמינים?',`<h2 class="help-sub">הזמנות, ברכונים, כרטיסי ביקור ושאר הדפוס</h2><ol class="help-steps"><li><b>בוחרים מוצר</b> מעיצוב ודפוס.</li><li><b>בוחרים איך מעצבים:</b> עיצוב מוכן שממלאים ורואים מיד, קובץ משלכם, או עיצוב אישי שלנו.</li><li><b>בוחרים אפשרויות וכמות</b> ומוסיפים לסל.</li><li><b>שולחים את ההזמנה.</b> אין תשלום באתר. אנחנו בודקים ומאשרים איתכם לפני ההדפסה.</li></ol><a class="btn btn--primary btn--sm" href="category.html?category=print">לעיצוב ודפוס</a>
        <h2 class="help-sub">מתנות עם תמונה</h2><ol class="help-steps"><li><b>בוחרים מוצר</b> ולוחצים ״התחלת עיצוב״.</li><li><b>מעלים תמונה ומוסיפים טקסט.</b> מזיזים, מגדילים ובוחרים גופן; רואים בדיוק את שטח ההדפסה.</li><li><b>בודקים את התצוגה</b> ומוסיפים לסל.</li><li><b>שולחים את ההזמנה.</b> אין תשלום באתר. אנחנו בודקים את הקבצים ומאשרים איתכם מחיר ומועד.</li></ol><a class="btn btn--ghost btn--sm" href="category.html">לכל המוצרים</a>`],
      ['photo','איך בוחרים תמונה שתודפס יפה?',`<ul class="help-list"><li><b>מקור, לא צילום מסך.</b> קחו את התמונה מגלריית הטלפון. תמונות שעברו בוואטסאפ או צילומי מסך מאבדים חדות.</li><li><b>שימו לב לסימון האיכות בעורך.</b> ״איכות טובה״ מתאימה להדפסה. ״גבולית״ תודפס, אבל פחות חדה. ״נמוכה״ עלולה לצאת מטושטשת בגודל שבחרתם.</li><li><b>השאירו מרווח מהשוליים.</b> פנים, שמות ותאריכים כדאי למקם מעט רחוק מהקצה.</li><li><b>בספלים ובבקבוקים</b> ההדפסה מקיפה את המוצר, והקצוות נפגשים ליד הידית או התפר. מרכז העיצוב נמצא בצד הקדמי.</li><li><b>טקסט:</b> בדקו איות של שמות ותאריכים. אם הטקסט ארוך מדי, העורך מקטין אותו כדי שייכנס.</li></ul>`],
      ['prices','מחירים והנחות כמות',`<p>כל המחירים כוללים מע״מ. בהרבה מוצרים המחיר ליחידה יורד לפי הכמות, וההנחה מחושבת אוטומטית בעורך ובסל.</p><a class="textlink" href="pricelist.html">למחירון המלא</a>`],
      ['shipping','איסוף ומשלוח',`<ul class="help-list"><li><b>איסוף מהדפוס, בלי עלות:</b> ${bidi(business.address)}. ${bidi(business.hours)}.</li><li><b>משלוח עד הבית:</b> 29 ₪, וחינם בהזמנה מעל ${shipFree} ₪.</li><li><b>שליח אקספרס:</b> 49 ₪.</li></ul><a class="textlink" href="contact.html">דרכי הגעה ויצירת קשר</a>`],
      ['time','כמה זמן זה לוקח?',`<p>זמן ההכנה תלוי במוצר ובכמות, ונאשר אותו איתכם לפני ההדפסה. צריכים את ההזמנה עד תאריך מסוים? ציינו אותו בשלב ״פרטים ומשלוח״ ונגיד לכם אם אפשר להספיק.</p>`],
      ['payment','תשלום',`<p>אין תשלום באתר. אחרי שליחת ההזמנה נאשר איתכם את הפרטים בוואטסאפ או בטלפון, ותשלמו באיסוף או לפני המשלוח.</p>`],
      ['after','מה קורה אחרי שליחת ההזמנה?',`<p>ההזמנה, התמונות וקובץ ההדפסה מגיעים אלינו. אנחנו עוברים על כל קובץ, ואם משהו לא תקין חוזרים אליכם לפני שמדפיסים. את מצב ההזמנה רואים בעמוד <a class="textlink" href="orders.html">ההזמנות שלי</a>.</p>`],
      ...printFaq(),
      ['returns','שינויים, ביטולים והחזרות',`<p>מוצרים בעיצוב אישי מודפסים במיוחד בשבילכם. רוצים לשנות או לבטל? כתבו לנו מוקדם ככל האפשר. התנאים המלאים בתקנון.</p><a class="textlink" href="terms.html">לתקנון האתר</a>`],
    ];
    $('#page-content').innerHTML=`<div class="help-search"><svg class="i" aria-hidden="true"><use href="#i-search"/></svg><input class="input" type="search" id="help-q" placeholder="חיפוש שאלה" aria-label="חיפוש בשאלות" autocomplete="off" enterkeyhint="search"></div><div class="help-faq">${faq.map(([id,q,a])=>`<details class="help-item" id="${id}"><summary>${q}<svg class="i i--sm"><use href="#i-chev-down"/></svg></summary><div class="help-item__body">${a}</div></details>`).join('')}</div><p class="help-none" hidden>לא מצאנו שאלה כזאת.</p>
      <section class="help-ask"><h2>יש עוד שאלה?</h2><div class="help-ask__actions"><a class="btn btn--wa" href="https://wa.me/${business.whatsapp}" target="_blank" rel="noopener"><svg class="i i--sm"><use href="#i-whatsapp"/></svg>וואטסאפ</a><a class="btn btn--ghost" href="tel:${escape(business.phone)}"><svg class="i i--sm"><use href="#i-phone"/></svg><bdi dir="ltr">${escape(business.phoneDisplay)}</bdi></a></div></section>`;
    // the questions as FAQ data for search engines
    try{const ld=document.createElement('script');ld.type='application/ld+json';ld.textContent=JSON.stringify({'@context':'https://schema.org','@type':'FAQPage',mainEntity:faq.map(([,q,a])=>{const d=document.createElement('div');d.innerHTML=a.replace(/<\/(li|p|h3)>/g,' $&');return {'@type':'Question',name:q.replace(/<[^>]+>/g,''),acceptedAnswer:{'@type':'Answer',text:d.textContent.replace(/\s+/g,' ').trim()}};})});document.head.append(ld);}catch{}
    const items=$$('.help-item'),q=$('#help-q');
    q.addEventListener('input',()=>{const words=norm(q.value).split(' ').filter(w=>w.length>1);let shown=0;items.forEach(d=>{const text=norm(d.textContent),hit=!words.length||words.every(w=>text.includes(w)||(w.length>3&&text.includes(w.replace(/(ימ|ות)$/,''))));d.hidden=!hit;d.open=Boolean(words.length&&hit);shown+=hit;});$('.help-none').hidden=shown>0;});
    const target=location.hash&&document.getElementById(location.hash.slice(1));if(target?.tagName==='DETAILS'){target.open=true;target.scrollIntoView({block:'start'});}
  }
  function newsletter() {
    const form=$('.news__form');if(!form)return;
    $('input',form).required=true;const consent=document.createElement('label');consent.className='check news__consent';consent.innerHTML='<input type="checkbox" required name="consent"><span class="check__box"><svg class="i"><use href="#i-check"/></svg></span><span>אישור לשמירת האימייל לצורך ההרשמה</span>';form.after(consent);
    $('.news p').textContent='נרשמים ומקבלים קוד הנחה.';
    const status=document.createElement('p');status.className='store-note';status.setAttribute('role','status');consent.after(status);
    form.onsubmit=async e=>{e.preventDefault();if(!$('input',consent).checked){$('input',consent).reportValidity();return;}const btn=$('button',form);btn.disabled=true;try{const result=await api('/api/newsletter',{email:$('#news-email').value,consent:true});status.textContent=`קוד ההנחה שלכם: ${result.coupon}`;}catch(error){status.textContent=error.message;}finally{btn.disabled=false;}};
  }
  function accessibility() {
    const btn=$('.a11y-btn');if(!btn)return;const panel=document.createElement('div');panel.className='a11y-panel';panel.id='a11y-panel';panel.hidden=true;panel.innerHTML='<h2>הגדרות תצוגה</h2><button class="btn btn--ghost" data-display="large-text" aria-pressed="false">טקסט מוגדל</button><button class="btn btn--ghost" data-display="high-contrast" aria-pressed="false">ניגודיות מוגברת</button><button class="textlink" data-reset>איפוס</button><button class="textlink" data-dismiss>סגירה</button>';document.body.append(panel);btn.setAttribute('aria-controls',panel.id);btn.setAttribute('aria-expanded','false');
    const prefs=read('display',[]);if(Array.isArray(prefs))prefs.forEach(value=>{if(['large-text','high-contrast'].includes(value))document.documentElement.classList.add(value);});
    const sync=()=>{$$('[data-display]',panel).forEach(b=>b.setAttribute('aria-pressed',String(document.documentElement.classList.contains(b.dataset.display))));try{write('display',$$('[data-display]',panel).filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.display));}catch{}};sync();
    // phones: the display settings live in the menu (the header keeps menu, logo, search and cart); larger screens keep the floating button
    const head=document.createElement('button');head.type='button';head.className='drawer__a11y';head.setAttribute('aria-controls',panel.id);head.setAttribute('aria-expanded','false');head.innerHTML='<span class="drawer__ico"><svg class="i"><use href="#i-a11y"/></svg></span>נגישות ותצוגה';$('.drawer__nav')?.append(head);
    let opener=btn;const close=()=>{panel.hidden=true;[btn,head].forEach(b=>b.setAttribute('aria-expanded','false'));opener.focus();};const toggle=from=>{opener=from;panel.hidden=!panel.hidden;panel.classList.toggle('a11y-panel--top',from===head);panel.style.top=from===head?`${Math.round(($('.header')?.getBoundingClientRect().bottom||0)+8)}px`:'';from.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)$('button',panel).focus();};btn.onclick=()=>toggle(btn);head.onclick=()=>{$('#drawer [data-close]')?.click();document.body.classList.remove('header-away');toggle(head);opener=$('[data-open="drawer"]')||head;};panel.onclick=e=>{const control=e.target.closest('[data-display]');if(control){document.documentElement.classList.toggle(control.dataset.display);sync();}if(e.target.closest('[data-reset]')){document.documentElement.classList.remove('large-text','high-contrast');sync();}if(e.target.closest('[data-dismiss]'))close();};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)close();});
  }
  async function init() {
    updateBadge();accessibility();
    const stopWait=waitR();let data;try{data=await api('/api/catalog');}finally{stopWait();}catalog=data.products;business=data.business;siteFlags=data.content||{};together=data.together||{};
    $$('a').forEach(link=>{
      if($('use[href="#i-instagram"],use[href="#i-facebook"]',link)){link.remove();return;}
      if($('use[href="#i-whatsapp"]',link)){link.href=`https://wa.me/${business.whatsapp}`;link.setAttribute('aria-label','שיחה בוואטסאפ');}
      if(link.closest('.header__actions')){
        if($('use[href="#i-heart"]',link)){link.href='favorites.html';link.setAttribute('aria-label','מועדפים');}
        if($('use[href="#i-user"]',link)){link.href='orders.html';link.setAttribute('aria-label','ההזמנות שלי');}
      }
    });
    cart=cart.filter(l=>{const p=currentProduct(l.productId);if(!p||!Number.isInteger(l.quantity))return false;return p.kind==='print'?(l.sample?l.quantity===1&&!!p.print.extras?.sample:p.print.quantities.includes(l.quantity)):l.quantity>=p.minQty&&l.quantity<=999;});
    delivery=['pickup','standard','express'].includes(delivery)?delivery:'pickup';if(coupon&&!couponOff)coupon='';
    // Invalidate an old idempotency key whenever the request payload changes.
    const signature=JSON.stringify({cart,delivery,coupon});if(read('checkout-signature','')!==signature){write('checkout-key','');write('checkout-signature',signature);}
    document.body.dataset.page=page.replace('.html','');
    if(!params.has('admin-order')&&!params.has('shared-view')){track('visit');if(page==='product.html'&&params.get('id'))track('product',params.get('id'));if(page==='checkout.html')track('checkout');}
    // on phones the floating buttons step aside while someone is typing
    document.addEventListener('focusin',e=>{if(e.target.matches('input:not([type=checkbox]):not([type=radio]),textarea,select'))document.body.classList.add('is-typing');});document.addEventListener('focusout',()=>document.body.classList.remove('is-typing'));
    menuDetails();
    updateBadge();search();newsletter();announceOccasion();if(page==='index.html'){homePage();tryHero();homeV2();}
    // Homepage rows are pre-rendered for first paint; refresh them so prices always match catalog.json.
    $$('.track[data-ids]').forEach(track=>{const items=track.dataset.ids.split(',').map(currentProduct).filter(Boolean);if(items.length)track.innerHTML=items.map(card).join('');});
    // the not-found page: categories as a way back in
    if($('.lost')){$('#page-content').innerHTML=`<ul class="lost__cats">${CATEGORIES.map(c=>`<li><a href="category.html?category=${c.id}"><img src="${escape(c.image.replace('assets/products/','assets/products/thumbs/'))}" alt="" loading="lazy" width="64" height="64"><span>${escape(c.name)}</span></a></li>`).join('')}</ul><p class="lost__help">לא מוצאים? <a class="textlink" href="https://wa.me/${business.whatsapp}" target="_blank" rel="noopener">כתבו לנו בוואטסאפ</a></p>`;}
    if(page==='category.html')categoryPage();if(page==='product.html')productPage();if(page==='cart.html')cartPage();if(page==='checkout.html')await checkoutPage();if(page==='orders.html')await ordersPage();if(page==='contact.html')contactPage();if(page==='help.html')helpPage();if(page==='pricelist.html')pricelistPage();wishlist();stickyBuy();
    $$('.overlay').forEach(overlay=>{const panel=$('.drawer__panel, .search__panel',overlay);if(panel){panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',overlay.id==='search'?'חיפוש מוצרים':'תפריט');}});
    document.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const overlay=$('.overlay.is-open, .filters.is-open');if(!overlay)return;const focusable=$$('a,button,input,select,textarea,[tabindex="0"]',overlay).filter(el=>!el.disabled&&el.getClientRects().length);const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}});
  }
  init().catch(error=>{$('.pdp')?.classList.remove('is-loading');toast(error.message);const main=$('#main');if(main){const notice=document.createElement('div');notice.className='store-error wrap';notice.setAttribute('role','alert');notice.textContent='לא ניתן לטעון את האתר כרגע. נסו לרענן את העמוד.';main.prepend(notice);}$$('a[href="cart.html"], [data-buy] a').forEach(el=>el.addEventListener('click',e=>{if(page==='product.html'){e.preventDefault();toast('נדרש חיבור למערכת כדי לשמור את העיצוב');}}));});
})();
