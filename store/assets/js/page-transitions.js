/* Page-to-page motion (cross-document View Transitions, opted into in styles.css).
   The product photo you tap grows into the product page and shrinks back into its card on Back.
   Loaded at the top of <body> so the reveal handler is in place before the first frame.
   Browsers without support, and visitors who reduce motion, navigate exactly as before. */
(() => {
  const NAME = 'product-photo', KEY = 'dr-photo-flight';
  let named = null, tapped = null;
  const name = el => { if (named && named !== el) named.style.viewTransitionName = ''; named = el; if (el) el.style.viewTransitionName = NAME; };
  // The product a link opens on its own page: not the designer (?design=1) or an edit from the cart, which open full-screen.
  const productOf = href => {
    try { const url = new URL(href, location.href); return url.pathname.endsWith('/product.html') && !url.searchParams.has('design') && !url.searchParams.has('edit') ? url.searchParams.get('id') : null; } catch { return null; }
  };
  const save = value => { try { value ? sessionStorage.setItem(KEY, JSON.stringify(value)) : sessionStorage.removeItem(KEY); } catch {} };
  const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } };
  const onScreen = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
  const galleryPhoto = () => document.querySelector('[data-gallery-main]');

  addEventListener('click', e => {
    const link = e.target.closest?.('a[href]'), id = link && productOf(link.href);
    tapped = id && !e.ctrlKey && !e.metaKey && !e.shiftKey ? { id, img: link.closest('.pcard, .search-result')?.querySelector('img'), at: Date.now() } : null;
  }, true);

  addEventListener('pageswap', e => {
    if (!e.viewTransition) return save(null);
    e.viewTransition.ready.catch(() => {}); // the outgoing page's side reports "skipped" as it unloads; nothing to handle
    const nav = e.activation, here = productOf(location.href);
    // Back from a product page: its photo flies home to the card it came from
    if (nav?.navigationType === 'traverse' && here && galleryPhoto()) { name(galleryPhoto()); return save({ id: here, back: true }); }
    const fresh = tapped?.img && Date.now() - tapped.at < 4000 && (!nav?.entry?.url || productOf(nav.entry.url) === tapped.id);
    if (fresh) { name(tapped.img); save({ id: tapped.id }); } else save(null);
  });

  addEventListener('pagereveal', e => {
    name(null); // a page restored from the back/forward cache still carries the name it left with
    const flight = saved(); save(null);
    if (!e.viewTransition || !flight) return;
    const target = flight.back
      ? [...document.querySelectorAll(`.pcard[data-product="${CSS.escape(flight.id)}"] img`)].find(onScreen)
      : productOf(location.href) === flight.id && galleryPhoto();
    if (!target) return;
    name(target);
    e.viewTransition.finished.finally(() => name(null));
  });
})();
