import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createStorage, StoreError, quote, customerData, field, validEmail, token, nextOrderNumber, verifiedFile, SHIPPING, money} from './lib/store.mjs';
import {adminAuthorized, legacyRequests, setStatus, addNote, removeNote, ORDER_STATUSES, CONTACT_STATUSES} from './lib/admin.mjs';
import {createCatalogSettings} from './lib/catalog-settings.mjs';
import {createPriceBook, pricesOf} from './lib/prices.mjs';
import {createPrintShop, PRINT_STYLES} from './lib/printshop.mjs';
import {createDrafts} from './lib/drafts.mjs';
import {designTasks, findDesign, designByToken, shopAction, customerAction, proofView, designList, designCost, DESIGN_STATUS} from './lib/designs.mjs';
import {headFor, applyHead, loadBrowserList} from './lib/seo.mjs';
import {LANDINGS, landingPage} from './lib/landing.mjs';
import {createCoupons, normalCode} from './lib/coupons.mjs';
import {createProductEdits} from './lib/product-edits.mjs';
import {createSiteContent} from './lib/site-content.mjs';
import {createMailer} from './lib/mailer.mjs';
import {orderEmail, quoteEmail, morningReport, backupEmail, testEmail, automationState, startAutomations, jobEmail, jobCancelEmail, jobUpdateEmail, jobReminderEmail, jobTimeoutEmail, jobQuestionEmail, jobAnswerEmail, jobInvoiceEmail, jobOfferEmail, jobChangeEmail, jobPhotoEmail, jobLink, dayIL, weekdayIL, designEmail, customerOrderEmail, customerReadyEmail, customerDesignEmail} from './lib/automations.mjs';
import {createSupplierBook, VAT_RATE} from './lib/suppliers.mjs';
import {recommend, buildJob, supplierView, SUPPLIER_ACTIONS, OPEN_JOB, dueAfter, jobFlags, jobDue, scaleItems, jobChanges, supplierDay, pickupWindow, addWorkingDays, undoUntil} from './lib/jobs.mjs';
import {buildReports} from './lib/reports.mjs';
import {qrSvg} from './lib/qr.mjs';
import {zip, imageSize} from './lib/files.mjs';
import {createPush} from './lib/webpush.mjs';
import {createSessions, cookieValue, SESSION_COOKIE} from './lib/sessions.mjs';
import {createStats} from './lib/stats.mjs';
import {createErrorLog} from './lib/errors.mjs';
import {createMissing} from './lib/missing.mjs';
import {createCustomerBook} from './lib/customers.mjs';
import {createTeam, CAPS} from './lib/team.mjs';
import {createActivity} from './lib/activity.mjs';
import {createAlerts} from './lib/alerts.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const baseCatalog = JSON.parse(fs.readFileSync(path.join(ROOT,'catalog.json'), 'utf8'));
const production = process.env.NODE_ENV === 'production';
const business = {...JSON.parse(fs.readFileSync(path.join(ROOT,'business.json'), 'utf8')), localMode: !production};
const publicUrl = process.env.PUBLIC_SITE_URL || 'https://www.dfusreuven.co.il';
const legacyFolder = process.env.LEGACY_QUOTE_DIR || path.join(ROOT,'legacy-quotes');
const storage = createStorage(process.env.DATA_DIR || path.join(ROOT,'data'));
const {state, save} = storage;
// The shop's own product edits (/admin/products): names, descriptions and photos, and products added by copying one.
const productEdits = createProductEdits(storage.folder);
baseCatalog.push(...productEdits.addedProducts(baseCatalog));
// The prices the site charges (set in /admin/prices); catalog.json keeps the researched prices as the recommendation.
const prices = createPriceBook(storage.folder, baseCatalog);
// Which products show on the site and their badges (set in /admin/products). The public site, quotes, the sitemap
// and link previews use shopCatalog(); the admin sees every product.
const settings = createCatalogSettings(storage.folder);
const shopCatalog = () => productEdits.apply(settings.apply(prices.catalog));
// design-and-print products (business cards, flyers…): their own options and pack prices, listed with the catalog on the site
const printShop = createPrintShop(storage.folder);
// print designs shared before ordering (a private link on WhatsApp)
const drafts = createDrafts(storage.folder);
const siteCatalog = () => [...shopCatalog(), ...productEdits.apply(settings.apply(printShop.catalog()))];
// print products for sale: one the shop hid in /admin/products can't be ordered either
const printForSale = {...printShop, line: (raw, ...rest) => { if (raw && printShop.byId(raw.productId) && settings.isHidden(raw.productId)) throw new StoreError('המוצר אינו זמין כרגע'); return printShop.line(raw, ...rest); }};
const allProducts = () => [...productEdits.apply(printShop.catalog()), ...productEdits.apply(prices.catalog)];
// Coupon codes (/admin/site), their uses counted from the orders; and the words on the site the shop changes there.
const coupons = createCoupons(storage.folder);
// the shop's phones and computers: a notification on a new order or quote request, even when the admin is closed
const push = createPush(storage.folder, {subject: publicUrl.startsWith('https://') ? publicUrl : 'https://www.dfusreuven.co.il'});
// customers who asked on their order page to hear when it is ready (a separate book: they never get the shop's news)
const customerPush = createPush(storage.folder, {subject: publicUrl.startsWith('https://') ? publicUrl : 'https://www.dfusreuven.co.il', file: 'push-customers.json', max: 2000});
const orderPageUrl = order => `/orders.html#${new URLSearchParams({id: order.id, key: order.token})}`;
const pushCustomer = (order, message) => { if (customerPush.count) customerPush.notify({url: orderPageUrl(order), tag: `order-${order.id}`, ...message}, {filter: s => s.order === order.id}).catch(() => {}); };
const readyPush = (order, shipped = false) => pushCustomer(order, {title: `הזמנה${order.number ? ` #${order.number}` : ''} ${shipped ? 'יצאה אליכם' : 'מוכנה'}`, body: shipped ? 'דפוס ראובן' : order.delivery === 'pickup' ? `לאיסוף · ${business.address}` : 'מוכנה למשלוח'});
// the admin's sign-in, kept on each device by a cookie (lib/sessions.mjs); the browser's login box still works too
const sessions = createSessions(storage.folder);
// the staff (lib/team.mjs), who did what (lib/activity.mjs), and who is asking right now (for every request)
const team = createTeam(storage.folder);
const activity = createActivity(storage.folder);
const requestContext = new AsyncLocalStorage();
const whoNow = () => requestContext.getStore()?.user || null;
/* the area an admin request belongs to: 'any' for everyone signed in, a list for "any of these", 'owner' for the owner
   alone. A request not named here is the owner's. */
function capabilityOf(p) {
  if (/^\/api\/admin\/(?:me|people|alerts|push(?:\/subscribe|\/unsubscribe|\/prefs)?|logout|qr)$/.test(p)) return 'any';
  if (/^\/api\/admin\/requests$/.test(p)) return ['orders', 'customers'];
  if (/^\/api\/admin\/orders\/(?:view|share|unshare)$/.test(p)) return ['orders', 'designs'];
  if (/^\/api\/admin\/(?:orders\/(?:status|note|note-delete|paid|test|create|preview|print-extra|assign)|contacts\/(?:status|note|note-delete)|legacy\/.+)$/.test(p)) return ['orders'];
  if (/^\/api\/admin\/customers$/.test(p)) return ['orders', 'customers'];
  if (/^\/api\/admin\/designs(?:\/.+)?$/.test(p)) return ['designs'];
  if (/^\/api\/admin\/(?:suppliers(?:\/.+)?|jobs(?:\/.+)?|order-suppliers)$/.test(p)) return ['suppliers'];
  if (/^\/api\/admin\/(?:products(?:\/.+)?|pricing|print-prices|print-suite|print-addressing|print-extra)$/.test(p)) return ['catalog'];
  if (/^\/api\/admin\/(?:site|coupons|missing)$/.test(p)) return ['site'];
  if (/^\/api\/admin\/(?:reports|errors)$/.test(p)) return ['reports'];
  return 'owner';
}
const allowed = (who, cap) => !!who && (cap === 'any' || who.owner || (Array.isArray(cap) && cap.some(c => who.caps.includes(c))));
const can = cap => allowed(whoNow(), [cap]);
// a device registered by a staff member hears only what their areas allow ('owner': the owner's devices alone)
const pushFilter = cap => s => !s.staff || (cap !== 'owner' && !!team.byUsername(s.user)?.caps.includes(cap));
const teamAdmin = () => { const devices = sessions.byUser(); return {users: team.list().map(u => ({...u, devices: devices[u.username] || 0})), caps: CAPS, roles: team.ROLES, activity: activity.list(), owner: process.env.ADMIN_USER || '', ownerName: team.ownerName(), ownerDevices: devices[process.env.ADMIN_USER] || 0}; };
const missingAdmin = () => { const {paths, redirects} = missing.list(); return {paths: paths.slice(0, 100).map(p => ({...p, suggest: suggestFor(p.path)})), redirects, targets: redirectTargets()}; };
let loginFails = [], loginAlertAt = 0;
// the storefront's visit counts for the funnel report (lib/stats.mjs)
const stats = createStats(storage.folder);
// script errors from the shop's pages and the admin; ten in an hour ring the shop's phones
const errorLog = createErrorLog(storage.folder, {onSpike: (n, e) => pushShop({title: 'שגיאות באתר', body: `${n} שגיאות בשעה האחרונה, למשל: ${e.message.slice(0, 80)}`, url: '/admin/settings', tag: 'errors'})});
// tags, notes and repeat offers per customer (lib/customers.mjs)
const customerBook = createCustomerBook(storage.folder);
// pages asked for and not found, and the shop's redirects (lib/missing.mjs)
const missing = createMissing(storage.folder);
const sessionCookie = (req, value, maxAge) => `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '') ? '' : '; Secure'}`;
const deviceOf = ua => /iPhone|iPad/.test(ua || '') ? 'אייפון' : /Android/.test(ua || '') ? 'אנדרואיד' : /Windows/.test(ua || '') ? 'מחשב Windows' : /Mac OS/.test(ua || '') ? 'Mac' : 'דפדפן';
const alerts = createAlerts(storage.folder);
// how many new orders wait for approval: the number on the app's icon
const waitingCount = () => Object.values(state.orders).filter(o => !o.test && o.status === 'request_saved').length;
// the shop's phones (by area) and the "מה חדש" list; feed: false keeps routine news (a sign-in) out of the list
const pushShop = (message, cap = 'owner', {feed = true} = {}) => {
  const kind = cap === 'owner' ? 'system' : cap;
  if (feed) alerts.add({...message, kind});
  if (push.count) push.notify({kind, count: waitingCount(), ...message}, {filter: pushFilter(cap)}).catch(() => {});
};
const shekels = v => new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', maximumFractionDigits: 0}).format(v || 0);
// the admin installed on a phone's home screen (its icon, its name, opening on "היום")
// the store on a phone's home screen: its name and the R (an iPhone also needs this for "התראה כשמוכנה")
const SITE_MANIFEST = JSON.stringify({name: 'דפוס ראובן', short_name: 'דפוס ראובן', lang: 'he', dir: 'rtl', id: '/', start_url: '/', scope: '/', display: 'standalone', background_color: '#FAFAFA', theme_color: '#33C3F5',
  icons: [{src: '/assets/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any'}, {src: '/assets/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any'}, {src: '/assets/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'}]});
// the admin's own icon (the R in white on navy), so it is not mistaken for the store's on a phone's home screen
const ADMIN_MANIFEST = JSON.stringify({name: 'ניהול דפוס ראובן', short_name: 'ניהול', lang: 'he', dir: 'rtl', id: '/admin', start_url: '/admin/today', scope: '/admin', display: 'standalone', background_color: '#F3F5F4', theme_color: '#FFFFFF',
  icons: [{src: '/assets/brand/admin-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any'}, {src: '/assets/brand/admin-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any'}, {src: '/assets/brand/admin-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'}]});
// orders the shop marked as a test stay in the store but count nowhere: lists, reports, coupon uses, ordered units
const realOrders = () => Object.values(state.orders).filter(o => !o.test);
const couponUses = code => realOrders().filter(o => o.coupon === code && o.status !== 'cancelled').length;
const couponCheck = code => coupons.resolve(code, couponUses(normalCode(code)));
const siteContent = createSiteContent(storage.folder);
const siteAdmin = () => ({content: siteContent.get(), coupons: {revision: coupons.revision, list: coupons.list().map(c => ({...c, used: couponUses(c.code)}))}});
// Suppliers and the prices agreed with them (/admin/suppliers), checked against the admin catalog (hidden products included).
const suppliers = createSupplierBook(storage.folder, {catalog: () => [...prices.catalog, ...printShop.supplierCatalog()]});
// the nightly backup also carries the supplier data, as text
const backupExtra = () => { const data = suppliers.exportJson(); return data ? {'suppliers.json': data} : {}; };
// Email to the shop (/admin/settings): order and quote alerts, the morning report and the nightly backup.
const mailer = createMailer(storage.folder, {defaultTo: business.email});
const mailStatus = () => { const {lastBackupHash, ...times} = automationState(mailer); return {...mailer.status(), ...times}; };
// The customer's request never waits for Gmail: the message is queued and sent in the background.
// alert: the same news on the shop's phones too (the email's subject as the title, its first lines as the text, a
// tap opens the order or the design), whether or not that email is turned on
function notify(flag, build, alert = null) {
  try { if (mailer.wants(flag) && mailer.enqueue(build())) mailer.flush().catch(error => console.error('mail:', error)); }
  catch (error) { console.error('mail:', error); }
  if (alert && push.count) {
    try {
      const m = build(), lines = String(m.text || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && l !== m.subject && !/^https?:/.test(l));
      pushShop({title: String(m.subject).slice(0, 120), body: lines.slice(0, 2).join(' · ').slice(0, 180), ...alert}, alert.url?.startsWith('/admin/designs') ? 'designs' : 'suppliers');
    } catch (error) { console.error('push:', error); }
  }
}
// and the customer, when the order has an email
const notifyCustomer = (order, build) => { if (order.customer?.email) notify('customers', build); };
const adminUser = () => whoNow()?.name || process.env.ADMIN_USER || 'admin';
/* A link to one order line's design for someone outside the admin (README, "קישור שיתוף לעיצוב"): /v/<link> opens the
   product page read-only, like the admin's "כך הלקוח ראה". 48 random hex characters, one line only, open for SHARE_DAYS
   and closed from the order at any time; once closed or expired, its page, its data and its files all stop. It carries
   nothing about the customer (name, phone, address, the guests' addresses) and none of the shop's own files, and the
   photos open through the link itself, never with their /files tokens, so closing the link closes them too. */
const SHARE_DAYS = 14;
const shareOpen = (s, now = new Date()) => !!s && !s.revokedAt && new Date(s.expiresAt) > now;
function shareByToken(link) {
  if (!/^[0-9a-f]{48}$/.test(link || '')) return null;
  for (const order of Object.values(state.orders)) for (const share of order.viewShares || [])
    if (share.token === link) return shareOpen(share) && order.items[share.line] ? {order, share} : null;
  return null;
}
function sharedLine({order, share}) {
  const files = new Map(), item = structuredClone(order.items[share.line]);
  delete item.print?.extras; delete item.print?.addresses; delete item.print?.addressCount;
  // every file in the line (photos, the approved print file, a logo) becomes a file of the link
  const swap = value => {
    if (Array.isArray(value)) return value.map(swap);
    if (!value || typeof value !== 'object') return value;
    if (typeof value.id === 'string' && typeof value.token === 'string') { files.set(value.id, value); return {id: value.id, name: value.name, type: value.type, url: `/v/${share.token}/file/${value.id}`}; }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v)]));
  };
  return {files, view: {shared: true, number: order.number || null, line: 0, count: 1, expiresAt: share.expiresAt, item: swap(item), lines: [{productId: item.productId, name: item.name}]}};
}
const researchFile = path.join(ROOT,'pricing-research.json');
const categories = loadBrowserList(path.join(ROOT,'assets/js/categories.js'),'DR_CATEGORIES');
const occasions = loadBrowserList(path.join(ROOT,'assets/js/occasions.js'),'DR_OCCASIONS');
let research;
const marketResearch = () => research ??= fs.existsSync(researchFile) ? JSON.parse(fs.readFileSync(researchFile,'utf8')).products : {};
const pricingAdmin = () => ({revision:prices.revision,updatedAt:prices.updatedAt,stale:prices.stale,history:prices.history(300),
  products:productEdits.apply(prices.catalog).map((p,i)=>({id:p.id,sku:p.sku||'',name:p.name,category:p.category,subtype:p.subtype||'',image:p.image,sizeLabel:p.sizeLabel||'',sizes:(p.sizes||[]).map(s=>({id:s.id,label:s.label})),current:pricesOf(p),recommended:pricesOf(baseCatalog[i]),research:marketResearch()[p.id]||null,hidden:settings.isHidden(p.id)}))});
// Units ordered per product (cancelled requests left out), so the shop can see what sells.
const orderedUnits = () => { const units = {}; for (const o of realOrders()) if (o.status!=='cancelled') for (const item of o.items) { const u = units[item.productId] ||= {units:0,orders:0}; u.units+=item.quantity; u.orders++; } return units; };
// What the customer may see of their order: the shop's internal notes stay in the admin.
// the customer's view of an order: no internal notes and no status history (who moved it, the shop or a supplier, stays inside)
// a design task goes out with its private link and the hours, not its inner history
// what the customer's own pages get: no internal notes, no admin user names, nothing about suppliers or test marks
const forCustomer = ({notes, history, designs, shippedBy, shippedMailDue, createdBy, test, source, paid, viewShares, ...order}) => ({...order, paid: !!paid, ...(designs?.length ? {designs: designs.map(d => ({line: d.line, status: d.status, token: d.token, hours: d.hours, cost: designCost(d)}))} : {})});
const productsAdmin = () => { const units = orderedUnits(); return {revision:settings.revision,updatedAt:settings.updatedAt,history:settings.history(300),
  products:allProducts().map(p=>({id:p.id,sku:p.sku||'',name:p.name,category:p.category,subtype:p.subtype||'',image:p.image,description:p.description,price:p.price,sizes:p.kind==='print'?(p.print.groups.find(g=>g.id==='size')?.choices.length||0):(p.sizes||[]).length,colors:p.kind==='print'?(p.print.palette||[]).length:p.colors.length,catalogBadge:p.badge||'',badge:settings.badgeOf(p),hidden:settings.isHidden(p.id),design:p.design!==false,kind:p.kind||'',ordered:units[p.id]||{units:0,orders:0},edited:productEdits.edited(p.id),copiedFrom:p.copiedFrom||''}))}; };
// Items ordered per product in the last N days (cancelled left out): what the supplier coverage is measured against.
const orderedSince = days => { const from = Date.now() - days * 864e5, units = {}; for (const o of realOrders()) if (o.status!=='cancelled' && Date.parse(o.createdAt) >= from) for (const item of o.items) { const u = units[item.productId] ||= {units:0,orders:0}; u.units+=item.quantity; u.orders++; } return units; };
const suppliersCatalog = () => [...prices.catalog.map(p=>({id:p.id,sku:p.sku||'',name:p.name,category:p.category,subtype:p.subtype||'',image:p.image,sizeLabel:p.sizeLabel||'',sizes:(p.sizes||[]).map(s=>({id:s.id,label:s.label,price:s.price})),price:p.price,tiers:p.tiers||[],minQty:p.minQty||1,colors:p.colors,optionLabel:p.optionLabel||'צבע',hidden:settings.isHidden(p.id)})), ...printShop.supplierCatalog()];
/* ---------- phase 2: which supplier makes an order, and the job sent to it ---------- */
const orderOf = id => { const order = typeof id === 'string' && Object.hasOwn(state.orders, id) ? state.orders[id] : null; if (!order) throw new StoreError('ההזמנה לא נמצאה', 404); return order; };
const receiverOf = supplier => supplier.contacts?.find(c => c.receivesJobs) || supplier.contacts?.[0] || supplier.contact || null;
// A reorder: the suppliers that made this customer's earlier orders of the same products (same phone), the latest job of each
const phoneKey = phone => String(phone || '').replace(/\D/g, '').slice(-9);
function repeatFor(order) {
  const key = phoneKey(order.customer?.phone), products = new Set(order.items.map(i => i.productId)), out = {};
  if (key.length < 9) return out;
  for (const o of realOrders()) {
    if (o.id === order.id || o.createdAt >= order.createdAt || phoneKey(o.customer?.phone) !== key || !o.items.some(i => products.has(i.productId))) continue;
    for (const j of suppliers.jobsForOrder(o.id)) if (['accepted', 'shipped', 'ready', 'done'].includes(j.status) && j.items.some(i => products.has(i.productId)) && (!out[j.supplierId] || out[j.supplierId].at < j.createdAt)) out[j.supplierId] = {number: j.number, at: j.createdAt};
  }
  return out;
}
function recommendationFor(order) {
  const list = suppliers.list();
  // suppliers that declined this order, let the answer time run out, or asked a price the shop turned down go to the end of the list
  const tried = new Set(suppliers.jobsForOrder(order.id).filter(j => j.status === 'declined' || j.timedOutAt || j.offer?.status === 'declined').map(j => j.supplierId));
  const rec = recommend(order, {suppliers: list.suppliers, prices: list.prices, settings: list.settings, vatRate: VAT_RATE, today: dayIL(), tried, stats: list.stats, repeat: repeatFor(order)});
  const productIds = order.items.map(i => i.productId);
  for (const c of rec.candidates) { const s = list.suppliers.find(x => x.id === c.supplierId); c.contactName = s.contact?.name || ''; c.email = Boolean(s.contact?.email); c.phone = s.contact?.whatsapp || s.contact?.phone || '';
    c.rules = suppliers.rulesFor(c.supplierId, productIds).map(r => ({text: r.text, product: r.productId ? order.items.find(i => i.productId === r.productId)?.name || '' : ''})); }
  return {rec, list};
}
const jobItemsText = job => job.items.map(i => `${i.name} ×${i.quantity}${i.sizeLabel ? ` (${i.sizeLabel})` : ''}`).join(', ');
const whatsappText = (job, contactName) => `שלום${contactName ? ` ${contactName}` : ''}, עבודה חדשה מ${business.name}, מס׳ ${job.number}: ${jobItemsText(job)}.${job.neededBy ? ` צריך עד ${new Date(job.neededBy + 'T12:00:00Z').toLocaleDateString('he-IL', {day: 'numeric', month: 'numeric'})}.` : ''} כל הפרטים, הקבצים ואישור בלחיצה: ${jobLink(publicUrl, job)}`;
// what the shop sends the supplier on WhatsApp after a change: the update, or the price it took
const updateText = (job, contactName) => `שלום${contactName ? ` ${contactName}` : ''}, עדכון לעבודה מס׳ ${job.number} מ${business.name}: ${job.changes?.note || ''}. הפרטים המעודכנים ואישור מחדש: ${jobLink(publicUrl, job)}`;
const offerText = (job, contactName) => `שלום${contactName ? ` ${contactName}` : ''}, המחיר שהצעת לעבודה מס׳ ${job.number} אושר: ${new Intl.NumberFormat('he-IL', {style: 'currency', currency: 'ILS', maximumFractionDigits: 2}).format(job.supplierTotal)}. אפשר להתחיל. ${jobLink(publicUrl, job)}`;
// what the shop keeps at a supplier's price: the order without VAT, less the supplier (without VAT) and the delivery
function profitAt(job, price) {
  const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null, vat = 1 + VAT_RATE / 100;
  if (!order) return null;
  const cost = suppliers.get(job.supplierId).supplier.vat === 'included' ? price / vat : price;
  return Math.round(((order.total || 0) / vat - cost - (job.shippingCost || 0)) * 100) / 100;
}
const reminderText = (job, contactName) => `שלום${contactName ? ` ${contactName}` : ''}, תזכורת לגבי עבודה מס׳ ${job.number} מ${business.name}: נשמח לתשובה (מאשר או לא יכול). ${jobLink(publicUrl, job)}`;
const adminJob = job => { const s = suppliers.get(job.supplierId).supplier, c = receiverOf(s), last = job.events.at(-1)?.kind;
  return {...job, supplierName: s.name, contactName: c?.name || '', phone: c?.whatsapp || c?.phone || '', email: Boolean(c?.email), link: jobLink(publicUrl, job),
    whatsapp: last === 'updated' ? updateText(job, c?.name) : last === 'offer-accepted' ? offerText(job, c?.name) : whatsappText(job, c?.name), reminder: job.revision > 1 ? updateText(job, c?.name) : reminderText(job, c?.name),
    flags: jobFlags(job), due: jobDue(job), ...(job.offer ? {offerProfit: profitAt(job, job.offer.price), wasProfit: profitAt(job, job.offer.was)} : {})}; };
const orderSuppliers = id => { const order = orderOf(id), {rec} = recommendationFor(order); return {recommendation: rec, jobs: suppliers.jobsForOrder(id).map(adminJob), mail: {configured: mailer.configured()}, settings: suppliers.settings()}; };
// mail to a supplier is part of the job itself, not an alert: it goes out whenever Gmail is connected
function mailSupplier(message) {
  try { if (mailer.enqueue(message)) mailer.flush().catch(error => console.error('mail:', error)); }
  catch (error) { console.error('mail:', error); }
}
// Send an order to a supplier: the job with its private link, the answer deadline in the supplier's working hours,
// and the email when that is the channel. A new order moves to "in progress".
function sendJob({order, supplierId, channel, note = '', user = adminUser()}) {
  const {rec, list} = recommendationFor(order);
  const candidate = rec.candidates.find(c => c.supplierId === supplierId), supplier = list.suppliers.find(x => x.id === supplierId);
  if (!supplier) throw new StoreError('הספק לא נמצא', 404);
  if (channel === 'email' && !mailer.configured()) throw new StoreError('המייל של האתר עוד לא מחובר. מחברים אותו ב"התראות במייל", או שולחים בוואטסאפ', 409);
  if (channel === 'email' && !supplier.contact?.email) throw new StoreError(`אין אימייל לעבודות בכרטיס של ${supplier.name}. מוסיפים אותו בפרטי הספק, או שולחים בוואטסאפ`, 409);
  const rules = suppliers.rulesFor(supplierId, order.items.filter(i => !i.designOnly).map(i => i.productId));
  const job = buildJob(order, candidate, {supplier, business, note: typeof note === 'string' ? note : '', rules}), sentAt = Date.now(), minutes = list.settings.responseMinutes;
  job.respondBy = new Date(dueAfter(sentAt, supplier.hours, minutes)).toISOString();
  job.remindAt = list.settings.reminders ? new Date(dueAfter(sentAt, supplier.hours, Math.round(minutes / 2))).toISOString() : null;
  const saved = suppliers.job(suppliers.createJob(job, {channel, user}));
  if (channel === 'email') mailSupplier(jobEmail(saved, {to: supplier.contact.email, contactName: supplier.contact.name, business, uploads: state.uploads, publicUrl}));
  if (order.status === 'request_saved') { setStatus(order, 'in_review', ORDER_STATUSES, user); save(); }
  return saved;
}
// Automatic mode: the next supplier that has not been tried, by email. Without email the shop decides.
/* An order the shop takes itself (on the phone, on WhatsApp, at the counter). Catalog lines are priced as on the site;
   a print line needs no file yet (the customer sends it, or the shop designs it). A free line has its own name and price.
   Any line's price can be set, a discount in shekels taken off, and the shipping is as on the site unless it is set. */
const ORDER_SOURCES = ['phone', 'whatsapp', 'shop'];
const amountOf = (value, label) => { const n = Number(value); if (value === '' || !Number.isFinite(n) || n < 0 || n > 1000000) throw new StoreError(`${label} אינו תקין`); return money(n); };
const given = value => value !== undefined && value !== null && value !== '';
function manualQuote(raw) {
  const lines = Array.isArray(raw?.items) ? raw.items : [];
  if (!lines.length || lines.length > 30) throw new StoreError('הוסיפו לפחות פריט אחד');
  const delivery = ['pickup', 'standard', 'express'].includes(raw.delivery) ? raw.delivery : 'pickup';
  const fromCatalog = lines.filter(l => l && !l.custom).map(({total, ...l}) => l.print?.method === 'custom' && !l.print.style ? {...l, print: {...l.print, style: PRINT_STYLES[0]}} : l);
  const priced = fromCatalog.length ? quote(shopCatalog(), {items: fromCatalog, delivery}, state.uploads, false, printForSale) : {items: []};
  let next = 0;
  const items = lines.map(l => {
    if (l?.custom) {
      const quantity = Number(l.quantity), total = amountOf(l.total, 'המחיר של הפריט');
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) throw new StoreError('הכמות של הפריט: מספר שלם, 1 ומעלה');
      return {productId: 'custom', kind: 'custom', sku: '', name: field(l.name, 'שם הפריט', 120), image: '', quantity, options: {color: '', size: '', sizeLabel: '', layout: 'contain'}, text: field(l.text || '', 'פירוט', 500, false), files: [], listPrice: money(total / quantity), quantityDiscount: 0, price: money(total / quantity), total};
    }
    const item = priced.items[next++];
    if (given(l.total)) { const total = amountOf(l.total, `המחיר של ${item.name}`); Object.assign(item, {price: money(total / item.quantity), total, priceSet: true}); }
    return item;
  });
  const subtotal = money(items.reduce((sum, i) => sum + i.total, 0));
  const discount = given(raw.discount) ? money(Math.min(amountOf(raw.discount, 'ההנחה'), subtotal)) : 0;
  const shipping = given(raw.shipping) ? amountOf(raw.shipping, 'המשלוח') : delivery === 'pickup' ? 0 : delivery === 'express' ? SHIPPING.express : subtotal - discount >= SHIPPING.freeFrom ? 0 : SHIPPING.standard;
  return {items, subtotal, discount, delivery, shipping, coupon: '', ...(priced.suiteDiscount ? {suiteDiscount: priced.suiteDiscount} : {}), total: money(subtotal - discount + shipping), currency: 'ILS', estimated: true};
}

/* The category page draws its products only after store.js and the catalog arrive; the first pictures (the
   largest thing on a phone's first screen) are asked for with the page instead. The order repeats categoryPage() and
   mixed() in assets/js/store.js; if they drift apart, only an extra picture is fetched. Four: two rows on a phone. */
const PRINT_FIRST = ['wedding-invitations','simcha-invitations','bentchers','thank-you-cards','event-menus','seating-cards','cream-invitations','table-numbers','welcome-sign','event-signs','stickers','greeting-cards','mazal-tov-notice','death-notice','business-cards','magnets','letterhead','business-envelopes','flyers','invoice-pads','logo-design'];
function mixedOrder(list) {
  const rank = p => p.design===false ? 3 : p.featured ? 0 : p.badge==='best' ? 1 : 2;
  const groups = categories.map(c => list.filter(p => p.category===c.id).sort((a, b) => rank(a)-rank(b))).filter(g => g.length);
  const known = new Set(categories.map(c => c.id)), other = list.filter(p => !known.has(p.category)), out = [];
  for (let i = 0; out.length < list.length-other.length; i++) for (const g of groups) if (g[i]) out.push(g[i]);
  const lead = out.filter(p => p.category==='print').slice(0, 4);
  return [...lead, ...out.filter(p => p.design!==false && !lead.includes(p)), ...other, ...out.filter(p => p.design===false)];
}
function categoryLead(params) {
  if (params.has('q') || params.has('favorites')) return [];
  const all = siteCatalog(), category = params.get('category') || '';
  if (category==='print') return all.filter(p => p.category==='print' && (p.audience||[]).includes('לשמחות')).sort((a, b) => (PRINT_FIRST.indexOf(a.id)+100)%100 - (PRINT_FIRST.indexOf(b.id)+100)%100).slice(0, 4);
  if (categories.some(c => c.id===category)) return all.filter(p => p.category===category).slice(0, 4);
  const occasion = occasions.byId?.(params.get('occasion') || '');
  return mixedOrder(occasion ? all.filter(p => occasion.ids.includes(p.id)) : all).slice(0, 4);
}
// the same picture and sizes the product card asks for (card() in assets/js/store.js)
function imagePreload(p) {
  const img = String(p.image || ''), sizes = '(min-width: 1100px) 300px, 46vw';
  const print = img.match(/^assets\/print\/([\w-]+)\.webp$/), gift = img.match(/^assets\/products\/([\w.-]+)\.jpg$/);
  const set = print ? `/assets/print/${print[1]}-480.webp 480w, /${img} 960w` : gift ? `/assets/products/card/${gift[1]}-360.webp 360w, /assets/products/card/${gift[1]}-640.webp 640w` : '';
  return img ? `<link rel="preload" as="image" href="/${img}"${set ? ` imagesrcset="${set}" imagesizes="${sizes}"` : ''} fetchpriority="high">` : '';
}

/* "לקוחות הזמינו גם": products that were ordered together in at least two real orders, the most often first (up to
   four per product). Counted from the orders on each catalog request; a pair seen once says nothing yet. */
function orderedTogether() {
  const pairs = new Map();
  for (const o of realOrders()) {
    if (o.status === 'cancelled') continue;
    const ids = [...new Set(o.items.map(i => i.productId).filter(id => id && id !== 'custom'))];
    for (const a of ids) for (const b of ids) if (a !== b) { const m = pairs.get(a) || new Map(); m.set(b, (m.get(b) || 0) + 1); pairs.set(a, m); }
  }
  const out = {};
  for (const [a, m] of pairs) { const top = [...m].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([b]) => b); if (top.length) out[a] = top; }
  return out;
}
// Google Merchant Center (free listings in Google Shopping): every product on the site, with its price, picture and page
const xml = v => String(v ?? '').replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]));
function merchantFeed() {
  const names = Object.fromEntries(categories.map(c => [c.id, c.name]));
  const items = siteCatalog().filter(p => p.image && p.price > 0 && !p.print?.designOnly).map(p => `<item><g:id>${xml(p.sku || p.id)}</g:id><title>${xml(p.name)}</title><description>${xml(String(p.description || p.name).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4900))}</description><link>${xml(`${publicUrl}/product.html?id=${encodeURIComponent(p.id)}`)}</link><g:image_link>${xml(`${publicUrl}/${p.image}`)}</g:image_link><g:price>${Number(p.price).toFixed(2)} ILS</g:price><g:availability>in_stock</g:availability><g:condition>new</g:condition><g:brand>${xml(business.name || 'דפוס ראובן')}</g:brand><g:identifier_exists>no</g:identifier_exists><g:product_type>${xml(p.category === 'print' ? 'מוצרי דפוס' : names[p.category] || '')}</g:product_type></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${xml(business.name || 'דפוס ראובן')}</title><link>${xml(publicUrl)}</link><description>${xml(business.name || '')}</description>${items}</channel></rss>`;
}

/* For a path that was not found, the page it most likely meant: a product whose id is in it, a category, a local
   landing page, or one of the site's pages by a known word (old site names in English or Hebrew). */
const SITE_PAGES = [['/contact.html', 'צור קשר', ['contact', 'kesher', 'about', 'odot', 'צור', 'קשר', 'אודות', 'location', 'map']], ['/help.html', 'עזרה ושאלות', ['help', 'faq', 'shipping', 'delivery', 'returns', 'שאלות', 'משלוח', 'עזרה']], ['/cart.html', 'הסל', ['cart', 'basket', 'סל']], ['/orders.html', 'ההזמנות שלי', ['order', 'orders', 'account', 'my', 'track', 'הזמנה', 'הזמנות']], ['/terms.html', 'תנאי שימוש', ['terms', 'takanon', 'תקנון']], ['/privacy.html', 'פרטיות', ['privacy', 'פרטיות']], ['/accessibility.html', 'הצהרת נגישות', ['accessibility', 'negishut', 'נגישות']], ['/pricelist.html', 'מחירון', ['price', 'prices', 'pricelist', 'מחירון', 'מחירים']], ['/category.html', 'כל המוצרים', ['shop', 'store', 'products', 'catalog', 'gifts', 'חנות', 'מוצרים', 'מתנות']], ['/category.html?category=print', 'עיצוב ודפוס', ['print', 'printing', 'dfus', 'דפוס']]];
function redirectTargets() {
  return [...siteCatalog().map(p => ({to: `/product.html?id=${p.id}`, label: p.name, id: p.id})), ...categories.map(c => ({to: `/category.html?category=${c.id}`, label: c.name, id: c.id})),
    ...Object.entries(LANDINGS).map(([slug, l]) => ({to: `/${slug}`, label: l.name || slug, id: slug})), ...SITE_PAGES.map(([to, label]) => ({to, label, id: ''})), {to: '/', label: 'דף הבית', id: ''}];
}
function suggestFor(pathname) {
  let words = []; try { words = decodeURIComponent(pathname).toLowerCase().split(/[^a-z0-9\u0590-\u05ff]+/).filter(w => w.length > 1); } catch { words = []; }
  if (!words.length) return {to: '/', label: 'דף הבית'};
  let best = null, score = 0;
  const consider = (to, label, s) => { if (s > score) { best = {to, label}; score = s; } };
  for (const p of siteCatalog()) { const parts = p.id.split('-'), hit = parts.filter(w => words.includes(w)).length; const s = words.includes(p.id) || words.join('-').includes(p.id) ? 10 : hit * 2 + (hit === parts.length ? 2 : 0); if (s >= 4 || (s >= 2 && parts.length === 1)) consider(`/product.html?id=${p.id}`, p.name, s); }
  for (const c of categories) if (words.includes(c.id) || words.some(w => w.length > 2 && c.name.includes(w))) consider(`/category.html?category=${c.id}`, c.name, 3);
  for (const [slug, l] of Object.entries(LANDINGS)) { const hit = slug.split('-').filter(w => words.includes(w)).length; if (hit >= 2) consider(`/${slug}`, l.name || slug, hit + 1); }
  for (const [to, label, keys] of SITE_PAGES) if (words.some(w => keys.includes(w))) consider(to, label, 2.5);
  return best;
}
// the week in one line on the shop's phones, Saturday night: takings and orders against the week before, the best seller
function weekSummary(t) {
  const end = t.getTime(), week = 7 * 864e5, live = realOrders().filter(o => o.status !== 'cancelled');
  const span = (from, to) => live.filter(o => { const at = Date.parse(o.createdAt); return at >= from && at < to; });
  const now = span(end - week, end), before = span(end - 2 * week, end - week), sum = list => list.reduce((s, o) => s + (o.total || 0), 0);
  const units = {}; for (const o of now) for (const i of o.items) units[i.name] = (units[i.name] || 0) + (i.kind === 'print' ? 1 : i.quantity);
  const top = Object.entries(units).sort((a, b) => b[1] - a[1])[0]?.[0];
  const change = sum(before) ? Math.round((sum(now) - sum(before)) / sum(before) * 100) : null;
  return {title: 'השבוע בדפוס ראובן', body: `${shekels(sum(now))} · ${now.length === 1 ? 'הזמנה אחת' : `${now.length} הזמנות`}${change === null ? '' : change >= 0 ? ` · ${change}% יותר משבוע שעבר` : ` · ${-change}% פחות משבוע שעבר`}${top ? ` · הכי נמכר: ${top}` : ''}`, url: '/admin/reports', tag: 'week'};
}

function autoNext(order) {
  if (order?.test || !mailer.configured() || suppliers.jobsForOrder(order.id).some(j => OPEN_JOB.includes(j.status))) return null;
  const {rec, list} = recommendationFor(order);
  const next = rec.candidates.find(c => !c.tried && list.suppliers.find(x => x.id === c.supplierId)?.contact?.email);
  if (!next) return null;
  try { return adminJob(sendJob({order, supplierId: next.supplierId, channel: 'email', user: 'system'})); } catch (error) { console.error('jobs:', error); return null; }
}
// stop a job: the supplier hears it is no longer needed when it got the job by email
function cancelJob(job, {actor = 'shop', user = adminUser(), reason = ''} = {}) {
  const done = suppliers.moveJob(job.id, 'cancelled', {actor, user, note: reason});
  const c = receiverOf(suppliers.get(job.supplierId).supplier);
  if (job.channel === 'email' && c?.email) mailSupplier(jobCancelEmail(done, {to: c.email, contactName: c.name, business, publicUrl, reason}));
  return done;
}
// The suppliers' clock, every minute: a reminder at half the answer time, and an alert (or the switch, in automatic
// mode) when the time runs out. Nothing goes to suppliers on Saturday.
// "יצאה אליכם" goes to the customer once the supplier's two minutes to take the mark back are over, and only if it stands
function sendShippedMails(at) {
  const iso = at.toISOString();
  for (const order of Object.values(state.orders)) {
    if (!order.shippedMailDue || order.shippedMailAt || order.shippedMailDue > iso) continue;
    let job = null; try { job = order.shippedBy ? suppliers.job(order.shippedBy) : null; } catch { job = null; }
    delete order.shippedMailDue;
    if (job && !['shipped', 'done'].includes(job.status)) { save(); continue; }
    order.shippedMailAt = iso; save();
    notifyCustomer(order, () => customerReadyEmail(order, {publicUrl, business, shipped: true}));
    readyPush(order, true);
  }
}
export async function jobsTick(at = new Date()) {
  sendShippedMails(at);
  if (weekdayIL(at) === 6) return;
  const iso = at.toISOString(), settings = suppliers.settings();
  for (const job of suppliers.dueJobs(iso)) {
    const s = suppliers.get(job.supplierId).supplier, c = receiverOf(s), order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
    if (!job.remindedAt && job.remindAt && job.remindAt <= iso && job.respondBy > iso) {
      if (job.channel === 'email' && c?.email) mailSupplier(jobReminderEmail(job, {to: c.email, contactName: c.name, business, publicUrl}));
      suppliers.markJob(job.id, {remindedAt: iso}, {kind: 'reminded', note: job.channel === 'email' && c?.email ? 'email' : ''});
    }
    if (!job.timedOutAt && job.respondBy && job.respondBy <= iso) {
      suppliers.markJob(job.id, {timedOutAt: iso}, {kind: 'timeout'});
      if (!order) continue;
      let moved = null;
      // an update the supplier has not approved again is not taken away from it: the shop decides
      if (settings.autoMode && (job.revision || 1) === 1) { cancelJob(job, {actor: 'system', user: 'system', reason: 'לא התקבלה תשובה בזמן'}); moved = autoNext(order); }
      const backup = moved ? null : recommendationFor(order).rec.candidates.find(x => x.supplierId !== job.supplierId && !x.tried) || null;
      notify('jobs', () => jobTimeoutEmail(job, {supplier: s, order, publicUrl, backup, moved}), {url: `/admin#${order.id}`, tag: `job-${job.id}`});
    }
  }
}
// the suppliers part of the morning report
const jobsReport = at => {
  const jobs = suppliers.allJobs(500), now = at.getTime(), today = dayIL(at);
  return {waiting: jobs.filter(j => j.status === 'sent' && !jobFlags(j, now).overdue), overdue: jobs.filter(j => jobFlags(j, now).overdue), late: jobs.filter(j => jobFlags(j, now).late),
    pickups: jobs.filter(j => j.status === 'ready'), offers: jobs.filter(j => j.status === 'offered'), unpaid: jobs.filter(j => jobFlags(j, now).unpaid && j.updatedAt.slice(0, 10) <= today)};
};
// the jobs board: every job with its order's customer and what needs attention
const jobsBoard = () => ({jobs: suppliers.allJobs().map(j => { const o = Object.hasOwn(state.orders, j.orderId) ? state.orders[j.orderId] : null; return {...j, token: undefined, link: jobLink(publicUrl, j), flags: jobFlags(j), order: o ? {id: o.id, number: o.number, name: o.customer.name, status: o.status, total: o.total} : {id: j.orderId}}; }),
  settings: suppliers.settings(), mail: {configured: mailer.configured()}});
const INVOICE_TYPES = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
const invoiceType = bytes => bytes.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : imageType(bytes);
function jobFile(job, fileId) {
  if (!job.items.some(i => i.files.some(f => f.id === fileId)) || !Object.hasOwn(state.uploads, fileId)) throw new StoreError('הקובץ לא נמצא', 404);
  return state.uploads[fileId];
}
// the name a job file downloads under: job number, line, print or photo, and its place ("1001-1-print-1.jpg")
const jobFileName = (job, item, file, type) => `${job.number}-${job.items.indexOf(item) + 1}-${file.kind === 'print' ? 'print' : 'photo'}-${item.files.indexOf(file) + 1}.${{'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf'}[type] || 'bin'}`;
// the pixel size of each file on the supplier's page (read once from the file's header)
const pixelSizes = new Map();
function pixelSize(id) {
  if (!pixelSizes.has(id)) { let size = null; try { size = imageSize(fs.readFileSync(path.join(storage.folder, 'uploads', id))); } catch { /* a missing file has no size */ } pixelSizes.set(id, size); }
  return pixelSizes.get(id);
}
const jobView = job => { const view = supplierView(job, {supplier: suppliers.get(job.supplierId).supplier, business, portal: suppliers.portalOf(job.supplierId), publicUrl}); for (const item of view.items) for (const f of item.files) { const size = pixelSize(f.id); if (size) Object.assign(f, size); } return view; };
const suppliersAdmin = () => { const list = suppliers.list(); return {...list, catalog:suppliersCatalog(), ordered:orderedSince(list.settings.coverageDays)}; };
const MIME = {'.woff2':'font/woff2','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon'};
const limits = new Map();
const rateTimer = setInterval(() => {const now = Date.now(); for (const [key,v] of limits) if (now-v.start>v.window) limits.delete(key);},60000);
rateTimer.unref();
function rate(req, bucket='request', maximum=120, window=60000) {
  const peer = req.socket.remoteAddress;
  const forwarded = req.headers['x-real-ip'];
  const ip = (peer==='127.0.0.1'||peer==='::1'||peer==='::ffff:127.0.0.1') && typeof forwarded==='string' && net.isIP(forwarded) ? forwarded : peer;
  const key = `${bucket}:${ip}`;
  const now = Date.now(); let value = limits.get(key);
  if (!value || now-value.start > window) { value = {start: now,count:0,window}; limits.set(key,value); }
  if (++value.count > maximum) throw new StoreError('יותר מדי בקשות. נסו שוב מאוחר יותר',429);
}
async function body(req, max = 200000) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size>max) throw new StoreError('הקובץ או הבקשה גדולים מדי',413); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function jsonBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new StoreError('נדרש תוכן JSON',415);
  try {const raw=JSON.parse((await body(req)).toString('utf8'));if(!raw || typeof raw!=='object'||Array.isArray(raw))throw new StoreError('נתוני הבקשה אינם תקינים');return raw;} catch (error) { if (error instanceof StoreError) throw error; throw new StoreError('נתוני הבקשה אינם תקינים'); }
}
// Text responses are gzipped when the browser accepts it: the catalog shrinks from about 100KB to about 15KB on a phone.
const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg)/;
/* Every page says what it may load: its own scripts (and its own inline scripts, by their hash), styles and fonts
   from the site and Google Fonts (the designer's fonts), pictures from the site, data: and blob:, the Google map on
   the contact page, and nothing else; no one may frame it. */
const CSP_BASE = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-src https://www.google.com; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";
function cspFor(html) {
  // the browser hashes the script's text after turning CR LF into LF
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64')}'`);
  return `${CSP_BASE}; script-src 'self'${hashes.length ? ' ' + hashes.join(' ') : ''}`;
}
function send(res, status, headers, body) {
  if (/^text\/html/.test(headers['Content-Type'] || '')) headers = {...headers, 'Content-Security-Policy': cspFor(String(body))};
  if (typeof body === 'string') body = Buffer.from(body);
  if (body.length > 1024 && COMPRESSIBLE.test(headers['Content-Type'] || '') && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) {
    body = zlib.gzipSync(body); headers = {...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding'};
  }
  res.writeHead(status, {...headers, 'Content-Length': body.length});
  res.end(res.req?.method === 'HEAD' ? undefined : body);
}
function json(res, value, status = 200) {
  const ctx = requestContext.getStore();
  if (ctx?.user && ctx.raw && status < 400 && res.req?.method === 'POST') { try { const d = describe(new URL(res.req.url, 'http://x').pathname, ctx.raw, value); if (d) activity.record({user: ctx.user.name, ...d}); } catch { /* the action stands */ } }
  send(res, status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}, JSON.stringify(value));
}
// an admin change in words, for the activity log (what it was, and the order or thing it was about)
const STATUS_NAME = {request_saved: 'חדשה', in_review: 'בטיפול', ready: 'מוכנה', completed: 'הושלמה', cancelled: 'בוטלה', open: 'פתוחה', done: 'טופלה'};
function describe(p, raw, value) {
  const order = id => { const o = state.orders?.[id]; return o ? `#${o.number || o.id}` : id || ''; };
  if (/\/(?:preview|push\/|logout$)/.test(p)) return null;
  if (p === '/api/admin/orders/status') return {what: `סטטוס: ${STATUS_NAME[raw.status] || raw.status}${raw.reason ? ` (${raw.reason})` : ''}`, ref: order(raw.id)};
  if (p === '/api/admin/contacts/status') return {what: `בקשת הצעת מחיר: ${STATUS_NAME[raw.status] || raw.status}`, ref: raw.id};
  if (/\/(orders|contacts)\/note$/.test(p)) return {what: 'הערה', ref: p.includes('orders') ? order(raw.id) : raw.id};
  if (/\/(orders|contacts)\/note-delete$/.test(p)) return {what: 'מחיקת הערה', ref: p.includes('orders') ? order(raw.id) : raw.id};
  if (p === '/api/admin/orders/share') return {what: `קישור שיתוף לעיצוב (פריט ${Number(raw.line) + 1})`, ref: order(raw.id)};
  if (p === '/api/admin/orders/unshare') return {what: 'סגירת קישור שיתוף לעיצוב', ref: order(raw.id)};
  if (p === '/api/admin/orders/paid') return {what: raw.paid ? 'סומן ששולם' : 'בוטל סימון התשלום', ref: order(raw.id)};
  if (p === '/api/admin/orders/assign') return {what: raw.to ? `שיוך ל${team.people().find(x => x.username === raw.to)?.name || raw.to}` : 'ביטול שיוך', ref: order(raw.id)};
  if (p === '/api/admin/orders/test') return {what: raw.test ? 'סומנה כהזמנת בדיקה' : 'בוטל סימון הבדיקה', ref: order(raw.id)};
  if (p === '/api/admin/orders/create') return {what: raw.fromQuote ? 'הזמנה מבקשת הצעת מחיר' : 'הזמנה חדשה', ref: value?.entry?.number ? `#${value.entry.number}` : ''};
  if (p.startsWith('/api/admin/designs/')) return {what: `עיצוב: ${raw.action || 'עדכון'}`, ref: p.split('/').pop()};
  if (p.startsWith('/api/admin/jobs/')) return {what: `עבודת ספק: ${p.split('/').pop()}`, ref: p.split('/')[4]};
  if (p.startsWith('/api/admin/suppliers')) return {what: 'ספקים: עדכון', ref: p.split('/')[4] || ''};
  if (/\/api\/admin\/(products|pricing|print-)/.test(p)) return {what: 'מוצרים ומחירים: עדכון', ref: raw.id || raw.productId || ''};
  if (/\/api\/admin\/(site|coupons)$/.test(p)) return {what: p.endsWith('coupons') ? `קופון ${raw.coupon?.code || ''}` : 'הטקסטים באתר', ref: ''};
  if (p === '/api/admin/missing') return {what: raw.ignore ? 'דף שלא נמצא: התעלמות' : raw.to ? 'הפניה חדשה' : 'ביטול הפניה', ref: raw.from || ''};
  if (p === '/api/admin/customers') return {what: raw.offered ? 'הצעה חוזרת ללקוח' : 'לקוח: תגיות או הערה', ref: raw.key || ''};
  if (p === '/api/admin/team') return {what: `צוות: ${{add: 'משתמש חדש', update: 'עדכון', invite: 'קישור סיסמה חדש', deactivate: 'השבתה', activate: 'הפעלה מחדש', owner: 'שם הבעלים'}[raw.action] || raw.action}`, ref: raw.name || team.list().find(u => u.id === raw.id)?.name || raw.username || ''};
  if (p.startsWith('/api/admin/mail')) return {what: 'הגדרות מייל', ref: ''};
  return {what: p.replace('/api/admin/', ''), ref: ''};
}
const zipped = new Map();
/* Static files carry a tag made from their content: a repeat visit gets "304, nothing changed" instead of the file,
   and a deploy that leaves a file as it was keeps it cached. Pages link their scripts and styles with that tag
   (?v=…), so those and the logo files are kept for a year; pictures for a day; the gzip copy of a text file is made once per version. */
const tags = new Map();
function fileTag(filename) {
  const stat = fs.statSync(filename), key = `${stat.size}:${stat.mtimeMs}`;
  let t = tags.get(filename);
  if (!t || t.key !== key) { const raw = fs.readFileSync(filename); t = {key, size: stat.size, mtime: stat.mtime, tag: crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 12)}; tags.set(filename, t); }
  return t;
}
// "ו־249 מתנות בעיצוב אישי", "ועוד 249 מוצרים מהקטלוג": the number is the catalog's own (gifts, without the print products)
const giftCount = () => siteCatalog().filter(p => p.kind !== 'print' && !p.hidden).length;
const liveCounts = html => /\d+ (?:מתנות בעיצוב אישי|מוצרים (?:מהקטלוג|בקטלוג))/.test(html) ? html.replace(/\d+(?= (?:מתנות בעיצוב אישי|מוצרים (?:מהקטלוג|בקטלוג)))/g, String(giftCount())) : html;
// a gift's product page arrives with its own photo, name, price and description (the page's sample is a mug), so nothing has
// to be hidden or swapped while store.js loads; the options below fill in after. Print products draw their own page.
const htmlText = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
function productFirstPaint(html, route, params) {
  // the category page: its category chips, real names and counts, as store.js will draw them (the page's sample is mugs)
  if (route === '/category.html' && !params.get('q')) {
    const i = html.indexOf('<div class="subcats" data-choice-group>'), j = html.indexOf('</div></div>', i);
    if (i < 0 || j < 0) return html;
    const list = siteCatalog(), current = categories.some(c => c.id === params.get('category')) ? params.get('category') : '';
    const pills = [['', 'הכל'], ...categories.map(c => [c.id, c.name])].map(([id, name]) => `<button class="pill${id === current ? ' is-active' : ''}" data-category="${htmlText(id)}" aria-pressed="${id === current}">${htmlText(name)}<small>${list.filter(x => !id || x.category === id).length}</small></button>`).join('');
    return html.slice(0, i) + `<div class="subcats">${pills}` + html.slice(j);
  }
  if (route !== '/product.html') return html;
  const p = siteCatalog().find(x => x.id === params.get('id'));
  if (!p || p.kind === 'print' || p.hidden) return html;
  const i = html.indexOf('<div class="info__head">'), j = html.indexOf('<div class="opt">', i);
  if (i < 0 || j < 0) return html;
  // the same head the page script draws: the name, then one sentence per line
  const head = `<div class="info__head"><h1 class="info__title">${htmlText(p.name)}</h1><p class="info__desc">${String(p.description || '').split(/(?<=[.!?])\s+/).map(htmlText).join('<br>')}</p></div>
        `;
  return (html.slice(0, i) + head + html.slice(j))
    .replace('<div class="pdp is-loading">', '<div class="pdp is-loading is-ssr">')
    .replace(/(<img id="product-photo" data-gallery-main src=")[^"]*(" alt=")[^"]*(")/, `$1${htmlText(p.image)}$2${htmlText(p.name)}$3`);
}
const versioned = html => liveCounts(html).replace(/(src|href)="(\/?assets\/(?:(?:js|css)\/[\w.-]+\.(?:js|css)|brand\/[\w.-]+\.(?:svg|png)))"/g, (m, attr, ref) => { const file = path.join(ROOT, ref.replace(/^\//, '')); return fs.existsSync(file) ? `${attr}="${ref}?v=${fileTag(file).tag}"` : m; });
const packed = new Map();
function sendStatic(req, res, filename, type, cache) {
  const t = fileTag(filename), etag = `"${t.tag}"`;
  const headers = {'Content-Type': type, 'Cache-Control': cache, ETag: etag, 'Last-Modified': t.mtime.toUTCString()};
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).some(v => v.replace(/^W\//, '') === etag)) { res.writeHead(304, headers); return res.end(); }
  if (COMPRESSIBLE.test(type)) {
    let entry = packed.get(filename);
    if (!entry || entry.tag !== t.tag) { const raw = fs.readFileSync(filename); entry = {tag: t.tag, raw, gz: raw.length > 1024 ? zlib.gzipSync(raw, {level: 9}) : null}; packed.set(filename, entry); }
    const gz = Boolean(entry.gz) && /\bgzip\b/.test(req.headers['accept-encoding'] || ''), body = gz ? entry.gz : entry.raw;
    res.writeHead(200, {...headers, ...(entry.gz ? {Vary: 'Accept-Encoding'} : {}), ...(gz ? {'Content-Encoding': 'gzip'} : {}), 'Content-Length': body.length});
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  res.writeHead(200, {...headers, 'Content-Length': t.size});
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filename).pipe(res);
}
function staticText(filename) {
  const stat = fs.statSync(filename), key = `${filename}:${stat.mtimeMs}`;
  if (!zipped.has(key)) { for (const k of zipped.keys()) if (k.startsWith(filename + ':')) zipped.delete(k); zipped.set(key, fs.readFileSync(filename)); }
  return zipped.get(key);
}
function imageType(bytes) {
  if (bytes.length<16) return null;
  if (bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
  return null;
}
export const server = http.createServer((req, res) => requestContext.run({user: null}, () => handle(req, res)));
async function handle(req, res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('X-Release-Id',process.env.RELEASE_ID || 'local');
  // the browser keeps to https for a year (not on a local test address)
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '')) res.setHeader('Strict-Transport-Security','max-age=31536000');
  try {
    const url = new URL(req.url,`http://${req.headers.host}`);
    const pathname = decodeURIComponent(url.pathname);
    const adminRoute = pathname==='/admin' || pathname==='/admin.html' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/');
    const sessionUser = adminRoute ? sessions.check(cookieValue(req.headers.cookie)) : '';
    const who = !adminRoute ? null : (sessionUser && team.byUsername(sessionUser)) || (adminAuthorized(req.headers.authorization) ? team.byUsername(process.env.ADMIN_USER) : null);
    if (adminRoute && who) {
      requestContext.getStore().user = who;
      if (pathname.startsWith('/api/admin/') && !allowed(who, capabilityOf(pathname))) throw new StoreError('אין לך הרשאה לפעולה הזו',403);
    }
    if (adminRoute && !who) {
      rate(req,'admin',20);
      if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD_SHA256) throw new StoreError('אזור הניהול אינו מוגדר',503);
      // a page goes to the sign-in page and comes back after it; the admin's own requests get 401 (no browser login box)
      if (!pathname.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(pathname) && ['GET','HEAD'].includes(req.method)) return send(res,302,{Location:`/admin-login?next=${encodeURIComponent(pathname+url.search)}`,'Cache-Control':'no-store'},'');
      return json(res,{error:'נדרשת כניסה לאזור הניהול'},401);
    }
    if (req.method==='POST') {
      rate(req);
      if (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host) throw new StoreError('מקור הבקשה אינו מורשה',403);
      // the supplier's invoice for a job: a PDF or a photo, from its job page
      const invoiceUpload = pathname.match(/^\/api\/job\/([0-9a-f]{48})\/invoice$/);
      if (invoiceUpload) {
        rate(req,'upload',20,600000);
        const job = suppliers.jobByToken(invoiceUpload[1]);
        if (!['accepted','shipped','ready','done'].includes(job.status)) throw new StoreError('מעלים חשבונית אחרי שמאשרים את העבודה',409);
        const bytes = await body(req,10*1024*1024), type = invoiceType(bytes);
        if (!type || type !== req.headers['content-type']) throw new StoreError('יש להעלות חשבונית כקובץ PDF או תמונה',415);
        const id = token();
        fs.writeFileSync(path.join(storage.folder,'uploads',id),bytes,{mode:0o600});
        const name = field(req.headers['x-file-name'] ? decodeURIComponent(req.headers['x-file-name']) : `invoice.${INVOICE_TYPES[type]}`,'שם קובץ',180);
        // the amount on the invoice, as the supplier's prices were agreed (before VAT, or with it): checked against the job
        const amount = Number(req.headers['x-invoice-amount']);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) throw new StoreError('כתבו את הסכום שבחשבונית');
        const updated = suppliers.markJob(job.id,{invoice:{id,type,bytes:bytes.length,name,amount:Math.round(amount*100)/100,at:new Date().toISOString()}},{actor:'supplier',kind:'invoice',note:`${name} · ${Math.round(amount*100)/100}`});
        const due = jobDue(updated), order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
        if (order && Math.abs(updated.invoice.amount - due) > 1) notify('jobs', () => jobInvoiceEmail(updated, {supplier: suppliers.get(job.supplierId).supplier, order, publicUrl, due}), {url: `/admin#${order.id}`, tag: `job-${job.id}`});
        return json(res,jobView(updated),201);
      }
      // a photo of the finished work, from the supplier's page; the shop gets it by email
      const photoUpload = pathname.match(/^\/api\/job\/([0-9a-f]{48})\/photo$/);
      if (photoUpload) {
        rate(req,'upload',20,600000);
        const job = suppliers.jobByToken(photoUpload[1]);
        if (!['accepted','shipped','ready','done'].includes(job.status)) throw new StoreError('מצלמים אחרי שמאשרים את העבודה',409);
        if ((job.photos||[]).length >= 6) throw new StoreError('עד 6 תמונות לעבודה',409);
        const bytes = await body(req,10*1024*1024), type = imageType(bytes);
        if (!type || type !== req.headers['content-type']) throw new StoreError('יש להעלות תמונה (JPG, PNG או WebP)',415);
        const id = token();
        fs.writeFileSync(path.join(storage.folder,'uploads',id),bytes,{mode:0o600});
        const updated = suppliers.patchJob(job.id,{photos:[...(job.photos||[]),{id,type,bytes:bytes.length,at:new Date().toISOString()}]},{actor:'supplier',kind:'photo'});
        const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
        if (order) notify('jobs', () => jobPhotoEmail(updated, {supplier: suppliers.get(job.supplierId).supplier, order, publicUrl, photo: {id, type}}));
        return json(res,jobView(updated),201);
      }
      // a product photo from /admin/products: checked by its bytes, then public under /media/
      if (pathname==='/api/admin/products/photo') {
        const bytes = await body(req,8*1024*1024), type = imageType(bytes);
        if (!type || type!==req.headers['content-type']) throw new StoreError('העלו תמונה (JPG, PNG או WebP)',415);
        return json(res,{image:productEdits.savePhoto(bytes,type)},201);
      }
      if (pathname==='/api/uploads') {
        rate(req,'upload',20,600000);
        const used=Object.values(state.uploads).reduce((sum,file)=>sum+(file.bytes||0),0);
        if(used>=Number(process.env.MAX_UPLOAD_STORAGE_BYTES||1073741824))throw new StoreError('אין כרגע מקום להעלאת תמונות. פנו לדפוס',507);
        const bytes = await body(req,25*1024*1024);
        if(used+bytes.length>Number(process.env.MAX_UPLOAD_STORAGE_BYTES||1073741824))throw new StoreError('אין כרגע מקום להעלאת התמונות. פנו לדפוס',507);
        // images for the designer; print products also take a PDF (the customer's own print file)
        const type = imageType(bytes) || (bytes.subarray(0,5).toString('latin1')==='%PDF-' ? 'application/pdf' : null);
        if (!type || type!==req.headers['content-type']) throw new StoreError('העלו קובץ JPG, PNG, WebP או PDF תקין',415);
        const name = field(req.headers['x-file-name'] ? decodeURIComponent(req.headers['x-file-name']) : 'image', 'שם קובץ',180);
        const id = token(); const secret = token();
        fs.writeFileSync(path.join(storage.folder,'uploads',id),bytes,{mode:0o600});
        state.uploads[id] = {name, type, bytes:bytes.length, token:secret, createdAt:new Date().toISOString()}; save();
        return json(res,{id,token:secret,name,type},201);
      }
      const raw = await jsonBody(req);
      if (adminRoute) requestContext.getStore().raw = raw;
      // custom design: the shop sets the hours, sends a sketch, or records what the customer said on the phone
      const designPost = pathname.match(/^\/api\/admin\/designs\/(d[0-9a-f]{8})$/);
      if (designPost) {
        const {order, design} = findDesign(Object.values(state.orders), designPost[1]);
        const files = raw.action === 'proof' ? (Array.isArray(raw.files) ? raw.files.slice(0, 6) : []).map(f => verifiedFile(f, state.uploads)) : [];
        shopAction(design, raw, files); order.updatedAt = design.updatedAt; save();
        // new hours to approve, or a new sketch: the customer hears of it
        if (raw.action === 'estimate' || raw.action === 'proof') { notifyCustomer(order, () => customerDesignEmail(order, design, {publicUrl, business})); pushCustomer(order, {title: raw.action === 'proof' ? 'סקיצה מחכה לאישור שלכם' : 'הערכת השעות מחכה לאישור שלכם', body: order.items[design.line]?.name || '', url: `/proof/${design.token}`, tag: `design-${design.id}`}); }
        return json(res, {design: designList([order]).find(d => d.id === design.id)});
      }
      // the customer's answer on the design page: the hours, or the sketch (approved, or what to change)
      const proofPost = pathname.match(/^\/api\/proof\/([0-9a-f]{48})$/);
      if (proofPost) {
        const {order, design} = designByToken(Object.values(state.orders), proofPost[1]);
        customerAction(design, raw); order.updatedAt = design.updatedAt; save();
        notify('orders', () => designEmail(order, design, {publicUrl}), {url: `/admin/designs#${design.id}`, tag: `design-${design.id}`});
        return json(res, proofView(order, design, business));
      }
      // order and quote-request workflow: status (with history) and internal notes
      const adminEntry = pathname.match(/^\/api\/admin\/(orders|contacts)\/(status|note|note-delete)$/);
      if (adminEntry) {
        const list = adminEntry[1]==='orders' ? state.orders : state.contacts;
        const entry = typeof raw.id==='string' && Object.hasOwn(list,raw.id) ? list[raw.id] : null;
        if (!entry) throw new StoreError('הבקשה לא נמצאה',404);
        if (adminEntry[2]==='status') {
          const from=entry.status;
          if (typeof raw.expect==='string' && from!==raw.expect) throw new StoreError('ההזמנה כבר טופלה',409);
          setStatus(entry,raw.status,adminEntry[1]==='orders'?ORDER_STATUSES:CONTACT_STATUSES,adminUser());
          if (adminEntry[1]==='orders') { if (entry.status==='cancelled' && typeof raw.reason==='string' && raw.reason.trim()) entry.cancelReason = raw.reason.trim().slice(0,120); else if (entry.status!=='cancelled') delete entry.cancelReason; }
          if (adminEntry[1]==='orders' && entry.status==='ready' && from!=='ready') { notifyCustomer(entry,()=>customerReadyEmail(entry,{publicUrl,business})); readyPush(entry); }
          if (adminEntry[1]==='orders' && ['completed','cancelled'].includes(entry.status)) customerPush.drop(s => s.order === entry.id);
          // automatic mode: approving a new order ("חדשה" → "בטיפול") sends it to the recommended supplier. Only that
          // step, so undoing a later status never sends it again; the admin is told, since undo does not take a job back.
          if (adminEntry[1]==='orders' && from==='request_saved' && entry.status==='in_review' && suppliers.settings().autoMode) { save(); const sent=autoNext(entry); if (sent) { save(); return json(res,{ok:true,entry,job:{number:sent.number,supplierName:sent.supplierName}}); } }
        }
        else if (adminEntry[2]==='note') addNote(entry,raw.text,adminUser());
        else removeNote(entry,raw.noteId);
        save(); return json(res,{ok:true,entry});
      }
      if (pathname==='/api/admin/products/edit') {
        productEdits.edit([...printShop.catalog(), ...prices.catalog].find(p=>p.id===raw.id), raw.changes||{}, adminUser());
        return json(res,productsAdmin());
      }
      // a new product, copied from one: it starts at that product's current prices and shows at once (badge "חדש")
      if (pathname==='/api/admin/products/add') {
        const from = prices.catalog.find(p=>p.id===raw.from);
        const id = productEdits.add(from, raw, adminUser());
        baseCatalog.push(...productEdits.addedProducts(baseCatalog).filter(p=>p.id===id)); prices.refresh();
        try { prices.update({[id]: pricesOf(from)}, prices.revision, adminUser()); } catch { /* the copy keeps the catalog's prices */ }
        return json(res,{id,...productsAdmin()},201);
      }
      if (pathname==='/api/admin/coupons') { coupons.save(raw.coupon, raw.revision); return json(res,siteAdmin()); }
      if (pathname==='/api/admin/site') { siteContent.save(raw.content, raw.revision); return json(res,siteAdmin()); }
      // paid (with how) or not yet; the customer never sees how
      if (pathname==='/api/admin/orders/paid') {
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order) throw new StoreError('ההזמנה לא נמצאה',404);
        order.paid = raw.paid===true ? {at:new Date().toISOString(),method:['cash','bit','card','transfer','other'].includes(raw.method)?raw.method:'other',user:adminUser()} : false;
        order.updatedAt = new Date().toISOString(); save();
        return json(res,{ok:true,entry:order});
      }
      if (pathname==='/api/admin/missing') { missing.set(raw); return json(res,missingAdmin()); }
      if (pathname==='/api/admin/errors/clear') { errorLog.clear(); return json(res,{errors:[]}); }
      if (pathname==='/api/admin/team') {
        const action = raw.action;
        let token = '', who = null;
        if (action==='add') ({token, user: who} = team.add(raw, adminUser()));
        else if (action==='update') who = team.update(raw.id, raw);
        else if (action==='invite') ({token, user: who} = team.invite(raw.id));
        else if (action==='deactivate' || action==='activate') who = team.update(raw.id, {active: action==='activate'});
        else if (action==='owner') { team.setOwnerName(raw.name); return json(res,teamAdmin()); }
        else throw new StoreError('הפעולה אינה מוכרת');
        if (action==='deactivate') { sessions.closeUser(who.username); }
        return json(res,{...teamAdmin(),...(token?{invite:`${publicUrl}/admin-login?invite=${token}`,inviteFor:who.name}:{})});
      }
      if (pathname==='/api/admin/customers') return json(res,{entry:customerBook.save(raw,adminUser()),customers:customerBook.all()});
      if (pathname==='/api/admin/logout') { sessions.close(cookieValue(req.headers.cookie)); res.setHeader('Set-Cookie',sessionCookie(req,'',0)); return json(res,{ok:true}); }
      if (pathname==='/api/admin/logout-all') { sessions.closeAll(); res.setHeader('Set-Cookie',sessionCookie(req,'',0)); return json(res,{ok:true}); }
      // an order the shop takes itself: priced as it is filled in, then saved as approved ("בטיפול")
      if (pathname==='/api/admin/orders/preview') return json(res,manualQuote(raw));
      if (pathname==='/api/admin/orders/create') {
        const pricing = manualQuote(raw), customer = customerData(raw.customer && typeof raw.customer==='object' ? {email:'',...raw.customer} : raw.customer, pricing.delivery!=='pickup'), at = new Date().toISOString();
        const id = `DR-${Date.now().toString(36).toUpperCase()}-${token().slice(0,6).toUpperCase()}`;
        const order = {id,number:nextOrderNumber(state.orders),token:token(),createdAt:at,status:'request_saved',paid:false,source:ORDER_SOURCES.includes(raw.source)?raw.source:'phone',createdBy:adminUser(),customer,...pricing};
        if (['cash','bit','card','transfer'].includes(raw.paid)) order.paid = {at,method:raw.paid,user:adminUser()};
        const designs = designTasks(order.items); if (designs.length) order.designs = designs;
        setStatus(order,'in_review',ORDER_STATUSES,adminUser());
        state.orders[id]=order; save();
        if (raw.notifyCustomer===true) notifyCustomer(order,()=>customerOrderEmail(order,{publicUrl,business}));
        // made from a quote request: the request is marked handled, with a note that says which order it became
        const quote = typeof raw.fromQuote==='string' && Object.hasOwn(state.contacts,raw.fromQuote) ? state.contacts[raw.fromQuote] : null;
        if (quote) { order.fromQuote = quote.id; setStatus(quote,'done',CONTACT_STATUSES,adminUser()); addNote(quote,`נוצרה הזמנה #${order.number}`,adminUser()); save(); }
        const sent = suppliers.settings().autoMode ? autoNext(order) : null; if (sent) save();
        return json(res,{ok:true,entry:order,contact:quote,job:sent?{number:sent.number,supplierName:sent.supplierName}:null},201);
      }
      // an order given to a person ("שלי" in their lists); their devices hear about it
      if (pathname==='/api/admin/orders/assign') {
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order) throw new StoreError('ההזמנה לא נמצאה',404);
        const to = raw.to ? team.people().find(p => p.username === raw.to) : null;
        if (raw.to && !to) throw new StoreError('האדם לא נמצא בצוות',404);
        if (to) order.assignedTo = {username: to.username, name: to.name, at: new Date().toISOString(), by: adminUser()}; else delete order.assignedTo;
        order.updatedAt = new Date().toISOString(); save();
        if (to && to.username !== whoNow()?.username) {
          const m = {title: `הזמנה ${order.number ? `#${order.number}` : order.id} אצלך`, body: `${order.customer?.name || ''} · ${order.items[0]?.name || ''} · מ${adminUser()}`, url: `/admin#${order.id}`, tag: `assign-${order.id}`};
          alerts.add({...m, kind: 'orders', to: to.username});
          if (push.count) push.notify({kind: 'orders', count: waitingCount(), ...m}, {filter: s => s.user === to.username || (!s.user && to.username === process.env.ADMIN_USER)}).catch(() => {});
        }
        return json(res,{ok:true,entry:order});
      }
      // a share link to one line's design (SHARE_DAYS), or closing one; an open link for the same line is given again
      if (pathname==='/api/admin/orders/share' || pathname==='/api/admin/orders/unshare') {
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order) throw new StoreError('ההזמנה לא נמצאה',404);
        const now = new Date(); order.viewShares = order.viewShares || [];
        if (pathname.endsWith('/unshare')) {
          const share = order.viewShares.find(s => s.token === raw.token && !s.revokedAt);
          if (!share) throw new StoreError('הקישור כבר סגור',404);
          Object.assign(share, {revokedAt: now.toISOString(), revokedBy: adminUser()}); order.updatedAt = now.toISOString(); save();
          return json(res,{ok:true,entry:order});
        }
        if (!Number.isInteger(raw.line) || !order.items[raw.line]) throw new StoreError('הפריט לא נמצא בהזמנה',404);
        let share = order.viewShares.find(s => s.line === raw.line && shareOpen(s, now));
        if (!share) { share = {token: token(), line: raw.line, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + SHARE_DAYS * 864e5).toISOString(), by: adminUser()}; order.viewShares.push(share); order.updatedAt = now.toISOString(); save(); }
        return json(res,{ok:true,entry:order,share:{...share,url:`${publicUrl}/v/${share.token}`}});
      }
      // a test order: out of the lists, counts and reports, and never sent to a supplier on its own; reversible
      if (pathname==='/api/admin/orders/test') {
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order) throw new StoreError('ההזמנה לא נמצאה',404);
        if (raw.test===true) order.test = {at:new Date().toISOString(),user:adminUser()}; else delete order.test;
        order.updatedAt = new Date().toISOString(); save();
        return json(res,{ok:true,entry:order});
      }
      // a device that turned notifications on (a test goes only to it), or one that turned them off
      if (pathname==='/api/admin/push/subscribe') {
        const devices = push.subscribe(raw.subscription, raw.label, {user: whoNow()?.username, staff: !whoNow()?.owner});
        if (raw.test===true) push.notify({title:'ההתראות פועלות', body:'כך תגיע הזמנה חדשה', url:'/admin/today', tag:'test'}, {only:raw.subscription.endpoint}).catch(() => {});
        return json(res,{devices});
      }
      if (pathname==='/api/admin/push/unsubscribe') return json(res,{devices:push.unsubscribe(String(raw.endpoint||''))});
      // this device's choices: which kinds, and quiet hours
      if (pathname==='/api/admin/push/prefs') return json(res,{prefs:push.prefs(String(raw.endpoint||''),raw.prefs,whoNow())});
      if (pathname==='/api/admin/products') {
        const changed=settings.update(raw.changes,raw.revision,allProducts(),adminUser());
        return json(res,{changed,...productsAdmin()});
      }
      if (pathname==='/api/admin/pricing') {
        const changed=prices.update(raw.changes,raw.revision,adminUser());
        return json(res,{changed,...pricingAdmin()});
      }
      // the pack prices of one design-and-print product: {productId, prices: {'2|lam': {'100': 140, …}, …}}
      if (pathname==='/api/admin/print-prices') return json(res,{product:printShop.update(raw.productId,raw.prices,adminUser())});
      if (pathname==='/api/admin/print-suite') return json(res,{suite:printShop.updateSuite(raw,adminUser())});
      if (pathname==='/api/admin/print-addressing') return json(res,{addressing:printShop.updateAddressing(raw,adminUser())});
      if (pathname==='/api/admin/print-extra') return json(res,{extras:printShop.updateExtra(raw?.id,raw,adminUser())});
      if (pathname==='/api/admin/orders/print-extra') {
        const order = orderOf(raw.id), item = order.items[raw.line];
        if (!Number.isInteger(raw.line) || !item || item.kind!=='print') throw new StoreError('השורה לא נמצאה',404);
        if (!['cards','envelopes'].includes(raw.kind)) throw new StoreError('סוג הקובץ אינו מוכר');
        const file = verifiedFile(raw.file,state.uploads);
        if (state.uploads[file.id]?.type!=='application/pdf') throw new StoreError('צרפו קובץ PDF');
        item.print = {...item.print, extras: [...(item.print?.extras||[]).filter(f=>f.kind!==raw.kind), {kind:raw.kind, id:file.id, token:file.token, name:file.name, type:'application/pdf', at:new Date().toISOString()}]};
        order.updatedAt = new Date().toISOString(); save();
        return json(res,{entry:order});
      }
      if (pathname==='/api/admin/suppliers') return json(res,{id:suppliers.create(raw,adminUser())},201);
      if (pathname==='/api/admin/suppliers/settings') return json(res,{settings:suppliers.saveSettings(raw,adminUser())});
      const supplierEntry = pathname.match(/^\/api\/admin\/suppliers\/([^/]+)(?:\/(note|note-delete|rule|rule-delete|portal))?$/);
      if (supplierEntry) {
        const [,id,action] = supplierEntry;
        if (action==='note') suppliers.addNote(id,raw.text,adminUser());
        else if (action==='note-delete') suppliers.removeNote(id,raw.noteId);
        else if (action==='portal') return json(res,{link:`${publicUrl}/supplier/${suppliers.portal(id,raw.rotate===true,adminUser())}`});
        else if (action==='rule') suppliers.addRule(id,{productId:raw.productId,text:raw.text},adminUser());
        else if (action==='rule-delete') suppliers.removeRule(id,raw.ruleId);
        else { const result=suppliers.update(id,{revision:raw.revision,details:raw.details,contacts:raw.contacts,prices:raw.prices},adminUser()); return json(res,{...result,...suppliers.get(id)}); }
        return json(res,suppliers.get(id));
      }
      if (pathname==='/api/admin/jobs') {
        const order = orderOf(raw.orderId), job = sendJob({order, supplierId: raw.supplierId, channel: raw.channel, note: raw.note});
        return json(res, {job: adminJob(job), entry: order, ...orderSuppliers(order.id)}, 201);
      }
      const jobEntry = pathname.match(/^\/api\/admin\/jobs\/(job-\d+)\/(cancel|done|switch|paid|remind|answer|offer-accept|offer-decline|update)$/);
      if (jobEntry) {
        const job = suppliers.job(jobEntry[1]), action = jobEntry[2];
        if (action === 'offer-accept') {
          // the supplier's price becomes the job's price: each line takes its share, and the supplier hears it
          if (job.status !== 'offered' || job.offer?.status !== 'pending') throw new StoreError('אין הצעת מחיר שמחכה לאישור. רעננו את הדף', 409);
          const updated = suppliers.patchJob(job.id, {status: 'accepted', supplierTotal: job.offer.price, items: scaleItems(job.items, job.offer.price), offer: {...job.offer, status: 'accepted'}}, {actor: 'shop', user: adminUser(), kind: 'offer-accepted', note: `${job.offer.price}`});
          const c = receiverOf(suppliers.get(job.supplierId).supplier);
          if (c?.email && mailer.configured()) mailSupplier(jobOfferEmail(updated, {to: c.email, contactName: c.name, business, publicUrl}));
        } else if (action === 'offer-decline') {
          // not at that price: the job stops with a thank-you, and the order is free for the next supplier
          if (job.status !== 'offered') throw new StoreError('אין הצעת מחיר שמחכה לאישור. רעננו את הדף', 409);
          suppliers.patchJob(job.id, {offer: {...job.offer, status: 'declined'}}, {actor: 'shop', user: adminUser(), kind: 'offer-declined', note: `${job.offer.price}`});
          cancelJob(suppliers.job(job.id), {reason: 'המחיר לא מתאים לנו הפעם. תודה על התשובה'});
          if (suppliers.settings().autoMode) autoNext(orderOf(job.orderId));
        } else if (action === 'update') {
          // the customer changed something after the job went out: the job's texts or print file change, the supplier sees
          // what changed and approves again, and the answer clock starts over
          if (!['sent', 'offered', 'accepted'].includes(job.status)) throw new StoreError('מעדכנים רק עבודה שעוד לא יצאה מהספק. אחרי זה מדברים איתו', 409);
          const note = typeof raw.note === 'string' ? raw.note.trim() : '';
          if (note.length < 2 || note.length > 500) throw new StoreError('כתבו לספק מה השתנה (עד 500 תווים)');
          const lines = raw.lines && typeof raw.lines === 'object' && !Array.isArray(raw.lines) ? raw.lines : {};
          const items = job.items.map(item => {
            const change = Object.hasOwn(lines, String(item.line)) ? lines[item.line] : null;
            if (!change || typeof change !== 'object') return item;
            const next = {...item};
            if (item.kind !== 'print' && typeof change.text === 'string') next.text = field(change.text, 'טקסט', 500, false);
            if (item.kind === 'print' && Array.isArray(change.fields)) { next.fields = (item.fields || []).map((f, i) => typeof change.fields[i] === 'string' ? {...f, value: field(change.fields[i], f.label, 4000, false)} : f); next.texts = next.fields.map(f => f.value); }
            if (change.file) {
              const file = verifiedFile(change.file, state.uploads);
              if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new StoreError('קובץ ההדפסה: PDF או תמונה');
              // the new print file takes the place of the old ones; the guest-card and envelope PDFs and the customer's photos stay
              next.files = [{id: file.id, kind: 'print', name: `updated-${(job.revision || 1) + 1}`}, ...item.files.filter(f => f.kind !== 'print' || ['all-cards', 'envelopes'].includes(f.name))];
            }
            return next;
          });
          const s = suppliers.get(job.supplierId).supplier, settings = suppliers.settings(), sentAt = Date.now(), revision = (job.revision || 1) + 1;
          const updated = suppliers.patchJob(job.id, {items, status: 'sent', revision, changes: {at: new Date(sentAt).toISOString(), note, revision, lines: jobChanges(job.items, items)},
            respondBy: new Date(dueAfter(sentAt, s.hours, settings.responseMinutes)).toISOString(), remindAt: settings.reminders ? new Date(dueAfter(sentAt, s.hours, Math.round(settings.responseMinutes / 2))).toISOString() : null,
            remindedAt: null, timedOutAt: null, ...(job.offer?.status === 'pending' ? {offer: {...job.offer, status: 'withdrawn'}} : {})}, {actor: 'shop', user: adminUser(), kind: 'updated', note});
          const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
          if (order) { addNote(order, `עדכון לספק (עבודה ${job.number}): ${note}`, adminUser()); order.updatedAt = new Date().toISOString(); save(); }
          const c = receiverOf(s);
          if (c?.email && mailer.configured()) mailSupplier(jobChangeEmail(updated, {to: c.email, contactName: c.name, business, publicUrl}));
        } else if (action === 'answer') {
          // the answer shows on the job page; it also goes by email when the supplier has one
          const {job: updated} = suppliers.addJobMessage(job.id, {actor: 'shop', text: raw.text, user: adminUser()});
          const c = receiverOf(suppliers.get(job.supplierId).supplier);
          if (c?.email && mailer.configured()) mailSupplier(jobAnswerEmail(updated, {to: c.email, contactName: c.name, business, publicUrl, text: raw.text.trim()}));
        } else if (action === 'cancel') {
          if (!OPEN_JOB.includes(job.status)) throw new StoreError('אפשר לבטל רק עבודה פתוחה');
          cancelJob(job, {reason: typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 500) : ''});
        } else if (action === 'done') {
          if (!['accepted', 'shipped', 'ready'].includes(job.status)) throw new StoreError('אפשר לסמן כהושלמה רק עבודה שהספק אישר');
          suppliers.moveJob(job.id, 'done', {actor: 'shop', user: adminUser()});
        } else if (action === 'switch') {
          // one click: stop this job and send the order to the chosen backup
          if (!['sent', 'offered'].includes(job.status)) throw new StoreError('מעבירים לספק אחר רק עבודה שעוד מחכה לתשובה. עבודה שאושרה מבטלים קודם');
          const order = orderOf(job.orderId);
          if (job.status === 'offered') suppliers.patchJob(job.id, {offer: {...job.offer, status: 'declined'}}, {actor: 'shop', user: adminUser(), kind: 'offer-declined', note: `${job.offer.price}`});
          cancelJob(suppliers.job(job.id), {reason: job.status === 'offered' ? 'המחיר לא מתאים לנו הפעם. תודה על התשובה' : 'העבודה הועברה לספק אחר'});
          const next = sendJob({order, supplierId: raw.supplierId, channel: raw.channel, note: job.note});
          return json(res, {job: adminJob(next), entry: order, ...orderSuppliers(order.id)});
        } else if (action === 'paid') {
          suppliers.setPaid(job.id, raw.clear === true ? null : raw, adminUser());
        } else {
          if (job.status !== 'sent') throw new StoreError('שולחים תזכורת רק לעבודה שמחכה לתשובה');
          const c = receiverOf(suppliers.get(job.supplierId).supplier);
          if (!mailer.configured() || !c?.email) throw new StoreError('אין איך לשלוח תזכורת במייל. שולחים בוואטסאפ', 409);
          mailSupplier(jobReminderEmail(job, {to: c.email, contactName: c.name, business, publicUrl}));
          suppliers.markJob(job.id, {remindedAt: new Date().toISOString()}, {actor: 'shop', kind: 'reminded', note: 'email'});
        }
        return json(res, url.searchParams.has('board') ? jobsBoard() : orderSuppliers(job.orderId));
      }
      // the supplier's answer, from its private job page (no login: the link itself is the key)
      const publicJob = pathname.match(/^\/api\/job\/([0-9a-f]{48})$/);
      if (publicJob) {
        const job = suppliers.jobByToken(publicJob[1]);
        if (raw.action === 'photo-delete') {
          if (!(job.photos || []).some(p => p.id === raw.id)) throw new StoreError('התמונה לא נמצאה', 404);
          return json(res, jobView(suppliers.patchJob(job.id, {photos: job.photos.filter(p => p.id !== raw.id)}, {actor: 'supplier', kind: 'photo-deleted'})));
        }
        if (raw.action === 'undo') {
          // a mark made by mistake, taken back within two minutes: the job is in the works again, and the order goes back too
          // (the customer's "יצאה אליכם" mail waits for these two minutes, so it never went out)
          if (!undoUntil(job)) throw new StoreError('עברו יותר משתי דקות. לשינוי מדברים עם דפוס ראובן', 409);
          const updated = suppliers.patchJob(job.id, {status: 'accepted', ...(job.status === 'shipped' ? {tracking: ''} : {})}, {actor: 'supplier', kind: 'undone', note: job.status});
          const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
          if (order && job.status === 'shipped' && order.shippedBy === job.id && !order.shippedMailAt) {
            const last = (order.history || []).at(-1);
            if (order.status === 'ready' && last?.user === 'supplier' && last.to === 'ready') setStatus(order, last.from, ORDER_STATUSES, 'supplier');
            for (const key of ['tracking', 'shippedAt', 'shippedMailDue', 'shippedBy']) delete order[key];
            order.updatedAt = new Date().toISOString(); save();
          }
          if (order) { const s = suppliers.get(job.supplierId).supplier; notify('jobs', () => jobUpdateEmail(updated, {supplier: {...s, contact: receiverOf(s)}, order, publicUrl, undone: job.status})); }
          return json(res, jobView(updated));
        }
        if (raw.action === 'question') {
          rate(req,'question',10,600000);
          if (['cancelled','declined'].includes(job.status)) throw new StoreError('העבודה כבר לא פתוחה. לשאלות: בטלפון או בוואטסאפ', 409);
          const {job: updated} = suppliers.addJobMessage(job.id, {actor: 'supplier', text: raw.text});
          const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
          if (order) notify('jobs', () => jobQuestionEmail(updated, {supplier: suppliers.get(job.supplierId).supplier, order, text: raw.text.trim(), publicUrl}), {url: `/admin#${order.id}`, tag: `job-${job.id}`});
          return json(res, jobView(updated));
        }
        const move = SUPPLIER_ACTIONS[raw.action];
        if (!move || !move.from.includes(job.status) || (move.carrier && move.carrier !== job.carrier)) throw new StoreError('אי אפשר לעשות את זה במצב הנוכחי של העבודה. רעננו את הדף', 409);
        const reason = typeof raw.reason === 'string' ? raw.reason.trim() : '';
        if (raw.action === 'decline' && (reason.length < 2 || reason.length > 500)) throw new StoreError('כתבו בקצרה למה אי אפשר (עד 500 תווים)');
        const tracking = typeof raw.tracking === 'string' ? raw.tracking.trim().slice(0, 80) : '';
        const today = dayIL(), extra = {};
        // the day the supplier says the work is ready (on approval, or later): the arrival follows it, by the courier's days
        if (raw.action === 'date' || (raw.action === 'accept' && raw.readyBy)) {
          extra.readyBy = supplierDay(raw.readyBy, today, 90, 'היום שהעבודה מוכנה');
          extra.expectedBy = addWorkingDays(extra.readyBy, job.courierDays ?? (job.carrier === 'supplier' ? 1 : suppliers.settings().ourCourierDays));
        }
        if (raw.action === 'accept' && job.offer?.status === 'pending') extra.offer = {...job.offer, status: 'withdrawn'};
        // its own price for the whole job, in the same terms as the agreed one (before VAT, or with it)
        if (raw.action === 'offer') {
          const price = Math.round(Number(raw.price) * 100) / 100, note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 500) : '';
          if (!Number.isFinite(price) || price <= 0 || price > 1000000) throw new StoreError('כתבו את המחיר שלך לכל העבודה');
          if (Math.abs(price - job.supplierTotal) < 0.5) throw new StoreError('זה המחיר שסוכם. אם הוא מתאים, מאשרים את העבודה');
          extra.offer = {price, note, at: new Date().toISOString(), was: job.supplierTotal, status: 'pending'};
        }
        if ((raw.action === 'ready' && raw.pickup) || raw.action === 'pickup') extra.pickup = pickupWindow(raw.pickup, today);
        if (raw.action === 'date' && extra.readyBy === job.readyBy) return json(res, jobView(job));
        if (raw.action === 'pickup' && JSON.stringify(extra.pickup) === JSON.stringify(job.pickup)) return json(res, jobView(job));
        const updated = raw.action === 'date'
          ? suppliers.patchJob(job.id, extra, {actor: 'supplier', kind: 'redated', note: extra.readyBy})
          : raw.action === 'pickup' ? suppliers.patchJob(job.id, extra, {actor: 'supplier', kind: 'repicked', note: `${extra.pickup.day} ${extra.pickup.from}–${extra.pickup.to}`})
          : suppliers.moveJob(job.id, move.to, {actor: 'supplier', ...(raw.action === 'decline' ? {declineReason: reason} : {}), ...(raw.action === 'shipped' && tracking ? {tracking} : {}), ...(raw.action === 'offer' ? {note: `${extra.offer.price}`} : {}), ...(raw.action === 'accept' && extra.readyBy ? {note: extra.readyBy} : {}), extra});
        const order = Object.hasOwn(state.orders, job.orderId) ? state.orders[job.orderId] : null;
        // a new day that is not later than the one before needs no mail
        if (raw.action === 'date' && !(updated.expectedBy > (job.expectedBy || '') || (updated.neededBy && updated.expectedBy > updated.neededBy))) return json(res, jobView(updated));
        // handed to the courier straight to the customer: the order is on its way, with its tracking number, and the customer
        // hears it from the shop (once), never from or about the supplier
        if (order && raw.action === 'shipped' && job.destination === 'customer' && !['completed', 'cancelled'].includes(order.status)) {
          if (['request_saved', 'in_review'].includes(order.status)) setStatus(order, 'ready', ORDER_STATUSES, 'supplier');
          Object.assign(order, {...(tracking ? {tracking} : {}), shippedAt: new Date().toISOString(), updatedAt: new Date().toISOString()});
          save();
          if (!order.shippedMailAt) { order.shippedMailDue = new Date(Date.now() + 120000).toISOString(); order.shippedBy = job.id; save(); }
        }
        if (order) {
          const s = suppliers.get(job.supplierId).supplier;
          // automatic mode: a decline sends the order straight to the next supplier
          const moved = raw.action === 'decline' && suppliers.settings().autoMode ? autoNext(order) : null;
          const backup = raw.action === 'decline' && !moved ? recommendationFor(order).rec.candidates.find(c => c.supplierId !== job.supplierId && !c.tried) || null : null;
          const offer = raw.action === 'offer' ? {price: updated.offer.price, was: updated.offer.was, profit: profitAt(updated, updated.offer.price), wasProfit: profitAt(updated, updated.offer.was)} : null;
          notify('jobs', () => jobUpdateEmail(updated, {supplier: {...s, contact: receiverOf(s)}, order, publicUrl, backup, moved, offer, redated: raw.action === 'date', repicked: raw.action === 'pickup'}), {url: `/admin#${order.id}`, tag: `job-${job.id}`});
        }
        return json(res, jobView(updated));
      }
      if (pathname==='/api/admin/mail') return json(res,(mailer.saveSettings(raw),mailStatus()));
      if (pathname==='/api/admin/mail/send') {
        const message = raw.what==='test' ? testEmail(mailer.config().flags,{publicUrl}) : raw.what==='report' ? morningReport(state,{now:new Date(),since:automationState(mailer).lastReportAt,publicUrl}) : raw.what==='backup' ? backupEmail(storage.folder,{state,publicUrl,extra:backupExtra()}).message : null;
        if (!message) throw new StoreError('סוג המייל אינו מוכר');
        await mailer.sendNow(message); return json(res,mailStatus());
      }
      if (pathname==='/api/err') {
        rate(req,'err',30);
        if (!/bot|crawl|spider|headless/i.test(req.headers['user-agent']||'')) errorLog.record(raw||{});
        return send(res,204,{'Cache-Control':'no-store'},'');
      }
      // a step of a visit (no cookie, nothing about the visitor); robots and test browsers are not counted
      if (pathname==='/api/t') {
        rate(req,'t',240);
        if (!/bot|crawl|spider|slurp|headless|lighthouse|preview|monitor/i.test(req.headers['user-agent']||'')) stats.record(raw||{});
        return send(res,204,{'Cache-Control':'no-store'},'');
      }
      // the sign-in page: the same user and password as before; a wrong one costs a try (8 in 15 minutes)
      if (pathname==='/api/admin-login') {
        rate(req,'login',8,900000);
        if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD_SHA256) throw new StoreError('אזור הניהול אינו מוגדר',503);
        const user = typeof raw.user==='string' ? raw.user.trim().slice(0,100) : '', password = typeof raw.password==='string' ? raw.password.slice(0,200) : '';
        const person = adminAuthorized('Basic '+Buffer.from(`${user}:${password}`).toString('base64')) ? {username: user, name: user} : team.verify(user, password);
        if (!person) {
          // five wrong passwords within 15 minutes: the shop's phones hear about it (once per quarter hour)
          const now = Date.now(); loginFails = loginFails.filter(t => now - t < 900000); loginFails.push(now);
          if (loginFails.length >= 5 && now - loginAlertAt > 900000) { loginAlertAt = now; pushShop({title:'ניסיונות כניסה שנכשלו', body:`${loginFails.length} סיסמאות שגויות ברבע השעה האחרונה בכניסה לניהול`, url:'/admin/settings', tag:'login-fail'}); }
          throw new StoreError('שם המשתמש או הסיסמה אינם נכונים',401);
        }
        const device = deviceOf(req.headers['user-agent']);
        res.setHeader('Set-Cookie',sessionCookie(req,sessions.open(person.username,device),sessions.maxAge));
        activity.record({user: person.name, what: `כניסה (${device})`});
        // a sign-in on any device is told to the owner's phones, so a leaked password shows at once
        pushShop({title:'כניסה לניהול', body:`${person.name} · ${device} · ${new Date().toLocaleTimeString('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'})}`, url:'/admin/team', tag:`login-${Date.now()}`}, 'owner', {feed: false});
        const next = typeof raw.next==='string' && /^\/admin(?:[/?#]|$)/.test(raw.next) && !raw.next.startsWith('//') && !raw.next.includes('\\') ? raw.next : '/admin/today';
        return json(res,{ok:true,next});
      }
      // a staff member chooses their password from the invite link the owner sent them, and is signed in
      if (pathname==='/api/admin-invite') {
        rate(req,'login',8,900000);
        const person = team.acceptInvite(raw.token, raw.password), device = deviceOf(req.headers['user-agent']);
        sessions.closeUser(person.username);
        res.setHeader('Set-Cookie',sessionCookie(req,sessions.open(person.username,device),sessions.maxAge));
        activity.record({user: person.name, what: `בחירת סיסמה וכניסה ראשונה (${device})`});
        pushShop({title:'כניסה ראשונה לניהול', body:`${person.name} · ${device}`, url:'/admin/team', tag:`invite-${Date.now()}`});
        return json(res,{ok:true,next:'/admin/today'});
      }
      if (pathname==='/api/quote') return json(res, quote(shopCatalog(),raw,state.uploads,true,printForSale,couponCheck));
      if (pathname==='/api/orders') {
        if (typeof raw.idempotencyKey!=='string' || !/^[a-f\d-]{32,48}$/i.test(raw.idempotencyKey)) throw new StoreError('מזהה בקשה חסר');
        const prior = Object.values(state.orders).find(o=>o.idempotencyKey===raw.idempotencyKey);
        if (prior) { save(); return json(res,forCustomer(prior)); }
        const pricing = quote(shopCatalog(),raw,state.uploads,true,printForSale,couponCheck);
        const customer = customerData(raw.customer,pricing.delivery!=='pickup');
        if (raw.consent!==true) throw new StoreError('אשרו שמירת פרטים לצורך הבקשה');
        const id = `DR-${Date.now().toString(36).toUpperCase()}-${token().slice(0,6).toUpperCase()}`;
        const order = {id,number:nextOrderNumber(state.orders),token:token(),idempotencyKey:raw.idempotencyKey,createdAt:new Date().toISOString(),status:'request_saved',paid:false,customer,...pricing};
        // every line Michal designs gets its design task: hours ahead, sketches, the customer's approval
        const designs = designTasks(order.items); if (designs.length) order.designs = designs;
        state.orders[id]=order; save();
        notify('orders',()=>orderEmail(order,{uploads:state.uploads,publicUrl}));
        pushShop({title:`הזמנה חדשה${order.number?` #${order.number}`:''}`, body:`${customer.name} · ${order.items[0]?.name||''}${order.items.length>1?` ועוד ${order.items.length-1}`:''} · ${shekels(order.total)}`, url:`/admin#${id}`, tag:`order-${id}`, order:id, actions:[{action:'approve',title:'אישור'},{action:'open',title:'פתיחה'}]}, 'orders');
        notifyCustomer(order,()=>customerOrderEmail(order,{publicUrl,business}));
        return json(res,forCustomer(order),201);
      }
      // a cart shared on WhatsApp: checked like an order would be, then kept under a short link for 60 days
      if (pathname==='/api/carts') {
        rate(req,'draft',30,600000);
        quote(shopCatalog(),{items:raw.items,delivery:'pickup'},state.uploads,true,printForSale);
        return json(res,{id:drafts.createCart(raw.items)},201);
      }
      if (pathname==='/api/drafts') {
        rate(req,'draft',30,600000);
        if (typeof raw.productId!=='string' || !printShop.byId(raw.productId)) throw new StoreError('המוצר לא נמצא',404);
        return json(res,{id:drafts.create(raw.productId,raw.state)},201);
      }
      // "התראה כשמוכנה": the customer's own device, for one order (no subscription in the body: the key to subscribe with)
      if (pathname==='/api/orders/push') {
        rate(req,'order-push',20,600000);
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order || order.token!==raw.token) throw new StoreError('לא נמצאה בקשה עם פרטי הגישה האלה',404);
        if (!raw.subscription) return json(res,{key:customerPush.publicKey});
        if (['completed','cancelled'].includes(order.status)) throw new StoreError('ההזמנה כבר נסגרה');
        customerPush.subscribe(raw.subscription,'',{order:order.id});
        return json(res,{ok:true});
      }
      if (pathname==='/api/orders/lookup') {
        // by the short number and the phone the order was placed with (the customer's own words), or by the private link
        if (raw.number!==undefined) {
          rate(req,'lookup',20,600000);
          const number = Number(String(raw.number).replace(/\D/g,'')), phone = String(raw.phone||'').replace(/\D/g,'').slice(-9);
          const found = number && phone.length===9 ? Object.values(state.orders).find(o=>o.number===number && String(o.customer?.phone||'').replace(/\D/g,'').slice(-9)===phone) : null;
          if (!found) throw new StoreError('לא נמצאה הזמנה עם המספר והטלפון האלה. בדקו את מספר ההזמנה במייל או בוואטסאפ',404);
          return json(res,forCustomer(found));
        }
        const order = typeof raw.id==='string' && Object.hasOwn(state.orders,raw.id) ? state.orders[raw.id] : null;
        if (!order || order.token!==raw.token) throw new StoreError('לא נמצאה בקשה עם פרטי הגישה האלה',404);
        return json(res,forCustomer(order));
      }
      if (pathname==='/api/contact') {
        const customer = customerData(raw);
        const message = field(raw.message,'תיאור הבקשה',3000);
        if (raw.consent!==true) throw new StoreError('אשרו שמירת פרטים לצורך הבקשה');
        // a logo or a photo of what to print (from 16/10/2026), up to three uploaded images
        if (raw.files!==undefined && (!Array.isArray(raw.files) || raw.files.length>3)) throw new StoreError('אפשר לצרף עד 3 קבצים');
        const files = (raw.files||[]).map(f=>verifiedFile(f,state.uploads));
        const id = `Q-${token().slice(0,12).toUpperCase()}`;
        state.contacts[id] = {id,customer,message,...(files.length?{files}:{}),createdAt:new Date().toISOString()}; save();
        notify('quotes',()=>quoteEmail(state.contacts[id],{publicUrl}));
        pushShop({title:'בקשת הצעת מחיר', body:`${customer.name} · ${message.slice(0,90)}`, url:`/admin#${id}`, tag:`quote-${id}`}, 'orders');
        return json(res,{id,status:'request_saved'},201);
      }
      if (pathname==='/api/newsletter') {
        if (!validEmail(raw.email) || raw.consent!==true) throw new StoreError('הזינו אימייל תקין ואשרו הרשמה');
        const email = raw.email.trim().toLowerCase();
        state.subscriptions[email] = {email,createdAt:new Date().toISOString()}; save();
        return json(res,{saved:true,coupon:'WELCOME10',emailSent:false},201);
      }
      throw new StoreError('הכתובת לא נמצאה',404);
    }
    if (req.method!=='GET' && req.method!=='HEAD') throw new StoreError('פעולה לא נתמכת',405);
    // the shop's own redirects (admin: האתר וקופונים ← דפים שלא נמצאו)
    const shopRedirect = !adminRoute && !pathname.startsWith('/api/') ? missing.redirectFor(pathname) : '';
    if (shopRedirect) return send(res,301,{Location:shopRedirect,'Cache-Control':'no-cache'},'');
    if (pathname==='/api/catalog') return json(res,{products:siteCatalog(),business,content:siteContent.public(),together:orderedTogether()});
    if (pathname==='/merchant-feed.xml') return send(res,200,{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=3600'},merchantFeed());
    if (pathname==='/api/admin/site') return json(res,siteAdmin());
    if (pathname==='/api/admin/customers') return json(res,{customers:customerBook.all()});
    if (pathname==='/api/admin/me') { const w = whoNow(); return json(res,{name:w.name,username:w.username,owner:w.owner,role:w.role,roleName:w.owner?'בעלים':team.ROLES[w.role]?.name||'',caps:w.caps}); }
    if (pathname==='/api/admin/people') return json(res,{people:team.people()});
    if (pathname==='/api/admin/team') return json(res,teamAdmin());
    if (pathname==='/api/admin/errors') return json(res,{errors:errorLog.list()});
    if (pathname==='/api/admin/missing') return json(res,missingAdmin());
    if (pathname==='/api/admin/push') return json(res,{key:push.publicKey,devices:push.count,signedIn:sessions.count});
    if (pathname==='/api/admin/alerts') return json(res,{alerts:alerts.for(whoNow())});
    // the admin's service worker and app manifest hold nothing private, and browsers fetch them without the login
    if (pathname==='/api/admin-invite') { rate(req,'login',30,900000); const u = team.inviteInfo(url.searchParams.get('token')); return json(res,{name:u.name,username:u.username}); }
    if (pathname==='/admin-login') return send(res,200,{'Content-Type':MIME['.html'],'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'},fs.readFileSync(path.join(ROOT,'admin-login.html')));
    if (pathname==='/order-sw.js') return send(res,200,{'Content-Type':MIME['.js'],'Cache-Control':'no-cache'},staticText(path.join(ROOT,'assets','js','sw-order.js')));
    if (pathname==='/admin-sw.js') return send(res,200,{'Content-Type':MIME['.js'],'Cache-Control':'no-cache'},staticText(path.join(ROOT,'assets','js','sw-admin.js')));
    if (pathname==='/site.webmanifest') return send(res,200,{'Content-Type':'application/manifest+json; charset=utf-8','Cache-Control':'public, max-age=3600'},SITE_MANIFEST);
    if (pathname==='/admin-manifest.webmanifest') return send(res,200,{'Content-Type':'application/manifest+json; charset=utf-8','Cache-Control':'no-cache'},ADMIN_MANIFEST);
    // product photos the shop uploaded (named by chance, so kept a year)
    const media = pathname.match(/^\/media\/([0-9a-f]{24}\.(?:jpg|png|webp))$/);
    if (media) { const file = productEdits.photoPath(media[1]); if (!file) throw new StoreError('הדף לא נמצא',404); return sendStatic(req,res,file,MIME[path.extname(file)],'public, max-age=31536000, immutable'); }
    if (pathname==='/api/health') return json(res,{ok:true,mode:production?'production':'local',paymentConfigured:false,release:process.env.RELEASE_ID||'local'});
    if (pathname==='/api/admin/pricing') return json(res,pricingAdmin());
    if (pathname==='/api/admin/print-prices') return json(res,{products:printShop.admin(),suite:printShop.suite(),suites:printShop.suites(),addressing:printShop.addressing(),extras:printShop.extras()});
    if (pathname==='/api/admin/products') return json(res,productsAdmin());
    if (pathname==='/api/admin/mail') return json(res,mailStatus());
    if (pathname==='/api/admin/suppliers') return json(res,suppliersAdmin());
    if (pathname==='/api/admin/order-suppliers') return json(res,orderSuppliers(url.searchParams.get('id')));
    if (pathname==='/api/admin/jobs') return json(res,jobsBoard());
    // the reports (/admin/reports) for a range of Israel days, both ends included
    if (pathname==='/api/admin/reports') {
      const from=url.searchParams.get('from')||'', to=url.searchParams.get('to')||'', valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+'T12:00:00Z'));
      if (!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>3*366*864e5) throw new StoreError('טווח התאריכים אינו תקין');
      return json(res,buildReports({visits:stats.range(from,to),names:Object.fromEntries(siteCatalog().map(p=>[p.id,p.name])),orders:realOrders(),from,to,catalog:prices.catalog,suppliersList:suppliers.list(),jobs:suppliers.allJobs(5000),vatRate:VAT_RATE,hidden:new Set(prices.catalog.filter(p=>settings.isHidden(p.id)).map(p=>p.id))}));
    }
    // the QR code on the printed job ticket (it opens the order in the admin)
    if (pathname==='/api/admin/qr') {
      const text=url.searchParams.get('text')||'';
      if (!text || text.length>200) throw new StoreError('הטקסט לקוד אינו תקין');
      return send(res,200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'private, max-age=86400'},qrSvg(text));
    }
    const invoiceFile = pathname.match(/^\/api\/admin\/jobs\/(job-\d+)\/invoice$/);
    if (invoiceFile) {
      const invoice = suppliers.job(invoiceFile[1]).invoice;
      if (!invoice || !fs.existsSync(path.join(storage.folder,'uploads',invoice.id))) throw new StoreError('אין חשבונית לעבודה הזאת',404);
      res.writeHead(200,{'Content-Type':invoice.type,'Cache-Control':'private, no-store','Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(invoice.name)}`});
      return fs.createReadStream(path.join(storage.folder,'uploads',invoice.id)).pipe(res);
    }
    // every file of a job in one ZIP ("הורדת כל הקבצים" on the supplier's page)
    const jobZip = pathname.match(/^\/api\/job\/([0-9a-f]{48})\/files\.zip$/);
    if (jobZip) {
      rate(req,'zip',30,600000);
      const job = suppliers.jobByToken(jobZip[1]), entries = [];
      for (const item of job.items) for (const file of item.files) {
        const upload = Object.hasOwn(state.uploads, file.id) ? state.uploads[file.id] : null, filename = path.join(storage.folder, 'uploads', file.id);
        if (upload && fs.existsSync(filename)) entries.push({name: jobFileName(job, item, file, upload.type), data: fs.readFileSync(filename)});
      }
      if (!entries.length) throw new StoreError('אין קבצים בעבודה הזאת', 404);
      return send(res, 200, {'Content-Type': 'application/zip', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="job-${job.number}.zip"`}, zip(entries));
    }
    // the photos of the finished work: on the supplier's page, and in the admin
    const jobPhoto = pathname.match(/^\/api\/job\/([0-9a-f]{48})\/photos\/([0-9a-f]{48})$/) || pathname.match(/^\/api\/admin\/jobs\/(job-\d+)\/photos\/([0-9a-f]{48})$/);
    if (jobPhoto) {
      const job = jobPhoto[1].startsWith('job-') ? suppliers.job(jobPhoto[1]) : suppliers.jobByToken(jobPhoto[1]), photo = (job.photos || []).find(p => p.id === jobPhoto[2]);
      const file = photo && path.join(storage.folder, 'uploads', photo.id);
      if (!file || !fs.existsSync(file)) throw new StoreError('התמונה לא נמצאה', 404);
      res.writeHead(200, {'Content-Type': photo.type, 'Cache-Control': 'private, max-age=86400'});
      return fs.createReadStream(file).pipe(res);
    }
    // the supplier's own list of jobs (its permanent link): no customer and no order details, only what its job pages show
    const portalApi = pathname.match(/^\/api\/supplier\/([0-9a-f]{48})$/);
    if (portalApi) {
      const supplier = suppliers.supplierByPortal(portalApi[1]);
      return json(res, {supplier: {name: supplier.name, vat: supplier.vat}, shop: {name: business.name, phone: business.phoneDisplay || business.phone, whatsapp: business.whatsapp},
        jobs: suppliers.jobsForSupplier(supplier.id).map(j => ({number: j.number, status: j.status, link: `/job/${j.token}`, sentAt: j.sentAt, respondBy: j.respondBy, neededBy: j.neededBy, readyBy: j.readyBy,
          carrier: j.carrier, destination: j.destination, pickup: j.pickup, revision: j.revision, offer: j.offer?.status === 'pending' ? j.offer.price : null, total: j.supplierTotal, due: jobDue(j),
          paid: j.paid ? {at: j.paid.at, amount: j.paid.amount} : null, invoice: !!j.invoice, items: j.items.map(i => ({name: i.name, quantity: i.quantity, pack: i.pack || ''}))}))});
    }
    // the QR on the job sheet the supplier prints: it opens this job's page again
    const jobQr = pathname.match(/^\/api\/job\/([0-9a-f]{48})\/qr\.svg$/);
    if (jobQr) return send(res, 200, {'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'private, max-age=86400'}, qrSvg(jobLink(publicUrl, suppliers.jobByToken(jobQr[1]))));
    const publicJob = pathname.match(/^\/api\/job\/([0-9a-f]{48})(?:\/files\/([0-9a-f]{48}))?$/);
    if (publicJob) {
      const job = suppliers.jobByToken(publicJob[1]);
      if (!publicJob[2]) return json(res, jobView(job));
      const upload = jobFile(job, publicJob[2]), item = job.items.find(i => i.files.some(f => f.id === publicJob[2])), file = item.files.find(f => f.id === publicJob[2]);
      res.writeHead(200, {'Content-Type': upload.type, 'Cache-Control': 'private, no-store', ...(url.searchParams.has('download') ? {'Content-Disposition': `attachment; filename="${jobFileName(job, item, file, upload.type)}"`} : {})});
      return fs.createReadStream(path.join(storage.folder, 'uploads', publicJob[2])).pipe(res);
    }
    if (pathname.startsWith('/api/admin/suppliers/')) return json(res,suppliers.get(pathname.slice('/api/admin/suppliers/'.length)));
    if (pathname==='/api/admin/designs') return json(res,{designs:designList(Object.values(state.orders)),statuses:DESIGN_STATUS});
    const draftGet = pathname.match(/^\/api\/drafts\/([0-9a-f]{16})$/);
    if (draftGet) return json(res, drafts.get(draftGet[1]));
    const cartGet = pathname.match(/^\/api\/carts\/([0-9a-f]{16})$/);
    if (cartGet) return json(res, drafts.getCart(cartGet[1]));
    const proofGet = pathname.match(/^\/api\/proof\/([0-9a-f]{48})$/);
    if (proofGet) { const {order, design} = designByToken(Object.values(state.orders), proofGet[1]); return json(res, proofView(order, design, business)); }
    // a share link's line, for the product page (store.js adminViewPage with ?shared-view=)
    const viewGet = pathname.match(/^\/api\/view\/([0-9a-f]{48})$/);
    if (viewGet) { rate(req,'view',60); const found = shareByToken(viewGet[1]); if (!found) throw new StoreError('הקישור הזה כבר לא פעיל. בקשו מדפוס ראובן קישור חדש',404); return json(res,sharedLine(found).view); }
    /* "כך הלקוח ראה": one line of an order, for the product page to open exactly as the customer left it (store.js
       adminView). Only what that page needs: the line itself (its files carry their own tokens), not the customer's details. */
    if (pathname==='/api/admin/orders/view') {
      const order = Object.hasOwn(state.orders, url.searchParams.get('id') || '') ? state.orders[url.searchParams.get('id')] : null;
      const line = Number(url.searchParams.get('line'));
      if (!order || !Number.isInteger(line) || !order.items[line]) throw new StoreError('הפריט לא נמצא בהזמנה',404);
      return json(res,{id:order.id,number:order.number||null,createdAt:order.createdAt,line,count:order.items.length,item:order.items[line],lines:order.items.map(i=>({productId:i.productId,name:i.name}))});
    }
    // autoSend: approving a new order sends it to a supplier by email (automatic mode with the site's mail connected)
    if (pathname==='/api/admin/requests' && !can('suppliers')) return json(res,{autoSend:false,jobs:{},orders:Object.values(state.orders).reverse(),contacts:Object.values(state.contacts).reverse(),subscriptions:Object.values(state.subscriptions),legacy:legacyRequests(legacyFolder)});
    if (pathname==='/api/admin/requests') return json(res,{autoSend:!!suppliers.settings().autoMode&&mailer.configured(),jobs:suppliers.latestJobs(),orders:Object.values(state.orders).reverse(),contacts:Object.values(state.contacts).reverse(),subscriptions:Object.values(state.subscriptions),legacy:legacyRequests(legacyFolder)});
    if (pathname.startsWith('/api/admin/legacy/')) {
      const match=pathname.match(/^\/api\/admin\/legacy\/([^/]+)\/files\/([^/]+)$/);
      if (!match) throw new StoreError('הקובץ לא נמצא',404);
      const lead=legacyRequests(legacyFolder).find(lead=>lead.id===match[1]);
      const attachment=lead?.files.find(file=>file.stored===match[2]);
      const base=path.resolve(legacyFolder,'files',match[1]);const target=path.resolve(base,match[2]);
      if (!attachment || path.basename(match[1])!==match[1] || !target.startsWith(base+path.sep) || !fs.existsSync(target)) throw new StoreError('הקובץ לא נמצא',404);
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(attachment.original||match[2])}`,'Cache-Control':'no-store'});
      return fs.createReadStream(target).pipe(res);
    }
    if (pathname==='/robots.txt') {res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /files/\nDisallow: /proof/\nDisallow: /v/\nDisallow: /orders.html\nDisallow: /checkout.html\nDisallow: /cart.html\nDisallow: /favorites.html\nSitemap: ${publicUrl}/sitemap.xml\n`);}
    // the product feed for Google Merchant Center (Shopping): every product at its "from" price
    if (pathname==='/merchant-feed.xml') {
      const x = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
      const low = p => p.sizes?.length ? Math.min(...p.sizes.map(s => s.price)) : p.price;
      const items = siteCatalog().filter(p => !p.hidden && low(p) > 0).map(p => `<item><g:id>${x(p.sku || p.id)}</g:id><title>${x(p.name)}</title><description>${x(p.description)}</description><link>${x(`${publicUrl}/product.html?id=${encodeURIComponent(p.id)}`)}</link><g:image_link>${x(`${publicUrl}/${p.image}`)}</g:image_link><g:price>${low(p).toFixed(2)} ILS</g:price><g:availability>in_stock</g:availability><g:condition>new</g:condition><g:brand>${x(business.name)}</g:brand><g:identifier_exists>no</g:identifier_exists>${p.category ? `<g:product_type>${x(categories.find(c => c.id === p.category)?.name || p.category)}</g:product_type>` : ''}</item>`).join('');
      res.writeHead(200,{'Content-Type':'application/xml; charset=utf-8'});
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${x(business.name)}</title><link>${x(publicUrl)}</link><description>${x(business.name)}</description>${items}</channel></rss>`);
    }
    if (pathname==='/sitemap.xml') {
      const pages=['/','/category.html',...categories.filter(c=>siteCatalog().some(p=>p.category===c.id)).map(c=>`/category.html?category=${c.id}`),...(occasions.list||[]).map(o=>`/category.html?occasion=${o.id}`),'/pricelist.html','/contact.html','/help.html',...Object.keys(LANDINGS).map(slug=>`/${slug}`),...siteCatalog().map(p=>`/product.html?id=${p.id}`)];
      res.writeHead(200,{'Content-Type':'application/xml; charset=utf-8'});return res.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(page=>`<url><loc>${publicUrl}${page}</loc></url>`).join('')}</urlset>`);
    }
    const aliases = {'/products':'/category.html','/prices':'/pricelist.html','/pricelist':'/pricelist.html','/contact':'/contact.html','/quote':'/contact.html#request','/about':'/contact.html','/portfolio':'/#biz','/terms':'/terms.html','/privacy':'/privacy.html','/accessibility':'/accessibility.html','/cart':'/cart.html','/index.html':'/'};
    const redirect=aliases[pathname] || (pathname.startsWith('/products/') ? '/category.html' : pathname.startsWith('/services/') ? '/contact.html#request' : null);
    if(redirect){res.writeHead(301,{Location:redirect});return res.end();}
    if (pathname.startsWith('/files/')) {
      const id = pathname.slice(7); const upload = Object.hasOwn(state.uploads,id) ? state.uploads[id] : null;
      if (!upload || upload.token!==url.searchParams.get('token')) throw new StoreError('קובץ לא נמצא',404);
      res.writeHead(200,{'Content-Type':upload.type,'Cache-Control':'private, no-store'});
      return fs.createReadStream(path.join(storage.folder,'uploads',id)).pipe(res);
    }
    // a missing page gets a real page with search and a way back, not an error message
    const notFound = () => { if (['GET','HEAD'].includes(req.method) && !/bot|crawl|spider|curl|python|go-http|zgrab|masscan|scan/i.test(req.headers['user-agent']||'') || /Googlebot|bingbot/i.test(req.headers['user-agent']||'')) missing.record(pathname, req.headers.referer); const html=fs.readFileSync(path.join(ROOT,'notfound.html'),'utf8').replace('<head>','<head><base href="/">').replace('</head>','<meta name="robots" content="noindex"></head>'); return send(res,404,{'Content-Type':MIME['.html'],'Cache-Control':'no-cache'},versioned(html)); };
    // a supplier's job page: the same page for every job, filled from /api/job/<link>. Customers must never learn that suppliers
    // exist, so the page, its script and its styles open only under a real job's private link
    const jobPage = pathname.match(/^\/job\/([0-9a-f]{48})(?:\/(job\.js|admin\.css))?$/);
    if (jobPage) {
      try { suppliers.jobByToken(jobPage[1]); } catch { return notFound(); }
      const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'};
      if (jobPage[2]==='job.js') return send(res,200,{...headers,'Content-Type':MIME['.js']},staticText(path.join(ROOT,'assets','js','job.js')));
      if (jobPage[2]==='admin.css') return send(res,200,{...headers,'Content-Type':MIME['.css']},staticText(path.join(ROOT,'assets','css','admin.css')));
      return send(res,200,{...headers,'Content-Type':MIME['.html']},fs.readFileSync(path.join(ROOT,'job.html'),'utf8').replace('/assets/css/admin.css',`/job/${jobPage[1]}/admin.css`).replace('/assets/js/job.js',`/job/${jobPage[1]}/job.js`));
    }
    // the supplier's page of all its jobs: open only under its own link, like the job page
    const portalPage = pathname.match(/^\/supplier\/([0-9a-f]{48})(?:\/(portal\.js|admin\.css))?$/);
    if (portalPage) {
      try { suppliers.supplierByPortal(portalPage[1]); } catch { return notFound(); }
      const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'};
      if (portalPage[2]==='portal.js') return send(res,200,{...headers,'Content-Type':MIME['.js']},staticText(path.join(ROOT,'assets','js','portal.js')));
      if (portalPage[2]==='admin.css') return send(res,200,{...headers,'Content-Type':MIME['.css']},staticText(path.join(ROOT,'assets','css','admin.css')));
      return send(res,200,{...headers,'Content-Type':MIME['.html']},fs.readFileSync(path.join(ROOT,'supplier.html'),'utf8').replace('/assets/css/admin.css',`/supplier/${portalPage[1]}/admin.css`).replace('/assets/js/portal.js',`/supplier/${portalPage[1]}/portal.js`));
    }
    // a share link: /v/<link> goes to the product page in its read-only view; /v/<link>/file/<id> is one of that line's files
    const sharePage = pathname.match(/^\/v\/([0-9a-f]{48})(?:\/file\/([0-9a-f]{48}))?$/);
    if (sharePage) {
      rate(req,'view',120);
      const found = shareByToken(sharePage[1]); if (!found) return notFound();
      const headers = {'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
      if (sharePage[2]) {
        const file = sharedLine(found).files.get(sharePage[2]), saved = file && Object.hasOwn(state.uploads, file.id) ? state.uploads[file.id] : null;
        if (!saved || saved.token !== file.token) return notFound();
        res.writeHead(200,{...headers,'Content-Type':saved.type}); return fs.createReadStream(path.join(storage.folder,'uploads',file.id)).pipe(res);
      }
      res.writeHead(302,{...headers,Location:`/product.html?${new URLSearchParams({id: found.order.items[found.share.line].productId, 'shared-view': sharePage[1]})}`}); return res.end();
    }
    // the customer's design page: the same page for every design, filled from /api/proof/<link>
    const proofPage = pathname.match(/^\/proof\/([0-9a-f]{48})$/);
    if (proofPage) {
      try { designByToken(Object.values(state.orders), proofPage[1]); } catch { return notFound(); }
      return send(res,200,{'Content-Type':MIME['.html'],'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'},fs.readFileSync(path.join(ROOT,'proof.html')));
    }
    // the admin's own code and styles are served only behind the login, as /admin/assets/…
    const adminAsset = pathname.startsWith('/admin/assets/');
    // the pages for local searches ("דפוס בבני ברק"), written on the server from the site's own facts
    const landingSlug = pathname.slice(1);
    if (Object.hasOwn(LANDINGS, landingSlug) && ['GET','HEAD'].includes(req.method)) {
      const page = landingPage(landingSlug, {catalog: siteCatalog(), categories, business, publicUrl, suite: printShop.suite(), suites: printShop.suites(), addressing: printShop.addressing()});
      const tags = `<meta property="og:site_name" content="${business.name}"><meta property="og:locale" content="he_IL"><meta property="og:type" content="website">${page.image ? `<meta property="og:image" content="${page.image}">` : ''}<meta name="twitter:card" content="summary_large_image">${page.tags}`;
      const html = applyHead(fs.readFileSync(path.join(ROOT,'landing.html'),'utf8').replace('<!--LANDING-->', page.body), {title: page.title, description: page.description, trail: page.trail, tags}, `${publicUrl}/${landingSlug}`);
      return send(res,200,{'Content-Type':MIME['.html'],'Cache-Control':'no-cache'},versioned(siteContent.inject(html,'')));
    }
    const relative = pathname==='/' ? 'index.html' : adminAsset ? pathname.slice('/admin/'.length) : adminRoute && !pathname.startsWith('/api/') ? 'admin.html' : pathname.slice(1);
    const wantsPage = !pathname.startsWith('/api/') && !pathname.startsWith('/assets/') && !/\.(?:png|jpe?g|webp|svg|ico|css|js|json)$/i.test(pathname);
    if (!/^(?:[a-z0-9-]+\.html|logo-r\.png|assets\/[a-zA-Z0-9_./-]+)$/.test(relative) || relative.split('/').some(part=>part.startsWith('.'))) { if (wantsPage) return notFound(); throw new StoreError('הדף לא נמצא',404); }
    if (!adminAsset && /^(?:job\.html|proof\.html|supplier\.html|landing\.html|assets\/js\/(?:admin[a-z-]*|job|portal)\.js|assets\/css\/admin\.css)$/.test(relative)) { if (wantsPage) return notFound(); throw new StoreError('הדף לא נמצא',404); }
    let filename = path.resolve(ROOT,relative);
    // a product card's WebP copy not built yet: the photo itself
    const card = /^assets\/products\/card\/([\w.-]+)-(?:360|640)\.webp$/.exec(relative);
    if (card && !fs.existsSync(filename)) filename = path.resolve(ROOT,'assets','products',`${card[1]}.jpg`);
    if (!filename.startsWith(ROOT+path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) { if (wantsPage) return notFound(); throw new StoreError('הדף לא נמצא',404); }
    const type = MIME[path.extname(filename)]||'application/octet-stream';
    const cache = adminRoute ? 'no-store' : relative.startsWith('assets/fonts/') ? 'public, max-age=31536000, immutable' : (/\.(?:js|css)$/.test(relative) || relative.startsWith('assets/brand/')) && url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : /\.(?:png|jpe?g|webp|svg|ico)$/.test(relative) ? 'public, max-age=86400, stale-while-revalidate=604800' : 'no-cache';
    if (relative.endsWith('.html')) {
      const route = pathname==='/index.html' ? '/' : pathname;
      const head = adminRoute ? {tags:''} : headFor({pathname:route, params:url.searchParams, catalog:siteCatalog(), categories, business, publicUrl, occasions});
      if (head.notFound) return notFound();
      const canonical=`${publicUrl}${route==='/' ? '/' : route+(route==='/product.html'&&url.searchParams.has('id')?`?id=${encodeURIComponent(url.searchParams.get('id'))}`:route==='/category.html'&&url.searchParams.has('category')?`?category=${encodeURIComponent(url.searchParams.get('category'))}`:route==='/category.html'&&url.searchParams.has('occasion')&&(occasions.list||[]).some(o=>o.id===url.searchParams.get('occasion'))?`?occasion=${encodeURIComponent(url.searchParams.get('occasion'))}`:'')}`;
      // every storefront page needs the catalog; it starts loading with the page instead of after store.js
      const page = productFirstPaint(versioned(siteContent.inject(applyHead(fs.readFileSync(filename,'utf8'),head,canonical),route)), route, url.searchParams);
      const early = route==='/category.html' ? categoryLead(url.searchParams).map(imagePreload).join('') : '';
      return send(res,200,{'Content-Type':type,'Cache-Control':cache},adminRoute || !page.includes('assets/js/store.js') ? page : page.replace('</head>',`<link rel="preload" href="/api/catalog" as="fetch" crossorigin>${early}</head>`));
    }
    return sendStatic(req,res,filename,type,cache);
  } catch (error) {
    if (!res.headersSent) json(res,{error:error instanceof StoreError ? error.message : 'לא ניתן להשלים כרגע. נסו שוב'},error.status||500);
    else res.end();
    if (!(error instanceof StoreError)) console.error(error);
  }
}
// the supplier database closes with the server (tests remove their data folder afterwards)
server.on('close', () => suppliers.close());
if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT||5810);
  server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Dfus Reuven ready: http://127.0.0.1:${port}`));
  // the morning report, the nightly backup and retries of queued mail; off in the short-lived deploy preview
  if (process.env.AUTOMATIONS!=='off') startAutomations({storage,mailer,publicUrl,business,backupExtra,jobsTick,jobsReport,weeklyPush:t=>push.count?push.notify({kind:'reports',...weekSummary(t)},{filter:pushFilter('reports')}):null,morningPush:m=>push.count?push.notify({kind:'orders',count:waitingCount(),title:'מה מחכה היום',body:String(m.subject).replace(/^[^:]*:\s*/,''),url:'/admin/today',tag:'morning'},{filter:pushFilter('orders')}):null});
}
