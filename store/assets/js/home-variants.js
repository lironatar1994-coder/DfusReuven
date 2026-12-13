/* The variants change discovery, while product configuration stays in store.js. */
(() => {
  'use strict';
  const config = window.DR_HOME_VARIANTS;
  if (!document.body.dataset.homeVariant || !config) return;
  // Keep the equal-weight category cards clear of the floating WhatsApp shortcut.
  // The drawer and footer retain their contact actions while this section is visible.
  const categorySection = document.querySelector('.hv-catalog');
  if (document.body.dataset.homeLayout === 'eight' && categorySection && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => document.body.classList.toggle('home-catalog-visible', entry.isIntersecting)).observe(categorySection);
  }
  // phones get the shorter search line from the phone mockup
  const query = document.querySelector('[data-placeholder-narrow]');
  if (query) {
    const narrow = matchMedia('(max-width: 700px)'), wide = query.placeholder;
    const fit = () => { query.placeholder = narrow.matches ? query.dataset.placeholderNarrow : wide; };
    fit(); narrow.addEventListener('change', fit);
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Category cards still below the screen rise in as they are scrolled to, a few at a time in reading order.
  // Cards already on screen are never hidden, and without the observer every card simply stays visible.
  const tiles = [...document.querySelectorAll('.hv-categories > .hv-category')];
  const waiting = still || !('IntersectionObserver' in window) ? [] : tiles.filter(tile => tile.getBoundingClientRect().top > innerHeight);
  if (waiting.length) {
    const reveal = new IntersectionObserver(entries => {
      entries.filter(entry => entry.isIntersecting).map(entry => entry.target).sort((a, b) => tiles.indexOf(a) - tiles.indexOf(b)).forEach((tile, i) => {
        reveal.unobserve(tile);
        tile.style.setProperty('--hv-delay', `${Math.min(i, 4) * 70}ms`);
        tile.classList.replace('hv-await', 'hv-arrive');
        tile.addEventListener('animationend', () => { tile.classList.remove('hv-arrive'); tile.style.removeProperty('--hv-delay'); }, {once: true});
      });
    }, {rootMargin: '0px 0px -6% 0px'});
    waiting.forEach(tile => { tile.classList.add('hv-await'); reveal.observe(tile); });
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const arrow = '<svg class="i" aria-hidden="true"><use href="#i-chev-right"/></svg>';
  let catalog = [];
  const byId = id => catalog.find(p => p.id === id);
  // the card's second photo (the product in a scene, or the design on paper), which the card turns to now and then
  const second = p => { const scene = p.scenes?.[0]; return scene ? `<img class="hv-product__alt" src="${escape(scene.small || scene.src)}" alt="" loading="lazy" decoding="async"${scene.focus ? ` style="object-position:${escape(scene.focus)}"` : ''}><small class="hv-image-note hv-product__note">הדמיה להמחשה</small>` : ''; };
  const productCard = (p, featured = false) => `<article class="hv-product${featured ? ' hv-product--featured' : ''}" data-product="${escape(p.id)}"><a class="hv-product__image" href="product.html?id=${encodeURIComponent(p.id)}" tabindex="-1" aria-hidden="true"><img src="${escape(config.images?.[p.id] || p.image)}" alt="" width="640" height="640" loading="lazy" decoding="async">${second(p)}</a><div class="hv-product__body"><h3><a href="product.html?id=${encodeURIComponent(p.id)}">${escape(p.name)}</a></h3><a class="hv-product__action" href="product.html?id=${encodeURIComponent(p.id)}">לבחירה ולעיצוב${arrow}</a></div></article>`;

  // A chosen filter fades the old cards out and brings the new ones in one after another (opacity only when motion is reduced).
  async function renderShelf(root, filter, animate = false) {
    const ids = config.shelves[root.dataset.hvShelf]?.[filter];
    if (!ids) return;
    const products = ids.map(byId).filter(Boolean), list = root.querySelector('[data-hv-products]');
    root.querySelectorAll('[data-hv-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.hvFilter === filter)));
    animate = animate && typeof list.animate === 'function';
    if (animate) {
      list.getAnimations().forEach(a => a.cancel());
      const turn = list.dataset.hvTurn = String(Number(list.dataset.hvTurn || 0) + 1);
      const out = list.animate([{opacity: 1}, {opacity: 0}], {duration: 120, easing: 'ease-in', fill: 'forwards'});
      try { await out.finished; } catch { return; }
      if (list.dataset.hvTurn !== turn) return;
      list.innerHTML = products.map(p => productCard(p)).join('');
      out.cancel();
      [...list.children].forEach((card, i) => card.animate(still ? [{opacity: 0}, {opacity: 1}] : [{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 340, delay: Math.min(i, 5) * 50, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards'}));
    } else list.innerHTML = products.map(p => productCard(p)).join('');
    const status = root.querySelector('[data-hv-status]');
    status.hidden = products.length > 0;
    status.textContent = products.length ? '' : 'אין כרגע מוצרים בקבוצה הזו. אפשר לבחור סינון אחר או לעבור לכל הקטלוג.';
  }

  function renderOccasion(id, announce = true) {
    const selected = config.occasions.find(o => o.id === id);
    if (!selected) return;
    const allOccasions = window.DR_OCCASIONS;
    // Resolve holidays from the existing Hebrew calendar rather than freezing a seasonal campaign.
    const occasion = id === 'holidays' ? allOccasions?.ordered().find(o => o.heb) : allOccasions?.byId(id);
    const ids = id === 'holidays' ? occasion?.ids || [] : selected.picks || occasion?.ids || [];
    const products = ids.map(byId).filter(Boolean).slice(0, 5);
    document.querySelectorAll('[data-hv-occasion]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.hvOccasion === id)));
    document.querySelector('#collection-title').textContent = id === 'holidays' && occasion ? `מתכוננים ל${occasion.name}` : selected.heading;
    document.querySelector('[data-hv-occasion-description]').textContent = id === 'holidays' && occasion ? occasion.lead : selected.description;
    document.querySelector('[data-hv-collection]').innerHTML = products.map((p, i) => productCard(p, i === 0)).join('');
    const all = document.querySelector('.hv-occasion-all');
    all.href = `category.html?occasion=${encodeURIComponent(occasion?.id || selected.id)}`;
    const status = document.querySelector('#occasion-collection [data-hv-status]');
    status.hidden = products.length > 0;
    status.textContent = products.length ? '' : 'אין כרגע מוצרים באוסף הזה. אפשר לבחור אירוע אחר או לעבור לכל הקטלוג.';
    if (announce) {
      const live = document.querySelector('[data-hv-live]');
      live.textContent = `${document.querySelector('#collection-title').textContent}: ${products.length} מוצרים מוצגים`;
    }
  }

  async function load() {
    const controls = document.querySelectorAll('[data-hv-filter], [data-hv-occasion]');
    controls.forEach(button => { button.disabled = true; });
    try {
      const response = await fetch('/api/catalog');
      if (!response.ok) throw new Error('Catalog unavailable');
      const data = await response.json();
      if (!Array.isArray(data.products)) throw new Error('Invalid catalog');
      catalog = data.products;
      document.querySelectorAll('[data-hv-shelf]').forEach(root => renderShelf(root, root.querySelector('[aria-pressed="true"]')?.dataset.hvFilter || 'all'));
      if (document.querySelector('[data-hv-collection]')) renderOccasion(document.querySelector('[data-hv-occasion][aria-pressed="true"]').dataset.hvOccasion, false);
      controls.forEach(button => { button.disabled = false; });
      document.body.dataset.hvReady = 'true';
    } catch {
      document.querySelectorAll('[data-hv-status]').forEach(status => {
        status.hidden = false;
        status.replaceChildren(document.createTextNode('לא הצלחנו לטעון את הסינון. אפשר עדיין לפתוח מוצר או לנסות שוב.'));
        const retry = document.createElement('button');
        retry.type = 'button'; retry.textContent = 'ניסיון נוסף';
        retry.addEventListener('click', load, {once: true}); status.append(retry);
      });
    }
  }
  document.querySelectorAll('[data-hv-filter]').forEach(button => button.addEventListener('click', () => { if (button.getAttribute('aria-pressed') !== 'true') renderShelf(button.closest('[data-hv-shelf]'), button.dataset.hvFilter, true); }));
  document.querySelectorAll('[data-hv-occasion]').forEach(button => button.addEventListener('click', () => renderOccasion(button.dataset.hvOccasion)));
  // While a row of products is on screen, one card at a time turns to its second photo for a few seconds, then the next
  // one does: never the card under the pointer or the keyboard, never in a hidden tab, never when motion is reduced.
  if (!still && 'IntersectionObserver' in window) {
    const onScreen = new Set();
    const watch = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting ? onScreen.add(entry.target) : onScreen.delete(entry.target)), {threshold: .4});
    document.querySelectorAll('[data-hv-products], [data-hv-collection]').forEach(list => watch.observe(list));
    setInterval(() => {
      if (document.hidden) return;
      onScreen.forEach(list => {
        const cards = [...list.querySelectorAll('.hv-product')].filter(card => card.querySelector('.hv-product__alt'));
        if (!cards.length) return;
        const next = Number(list.dataset.hvAlt || 0) % cards.length;
        list.dataset.hvAlt = String(next + 1);
        cards.forEach(card => card.classList.remove('is-alt'));
        if (!cards[next].matches(':hover, :focus-within')) cards[next].classList.add('is-alt');
      });
    }, 3200);
  }
  // On a phone the starter products are a row to swipe; the dots under it say where in the row you are.
  // The occasions row works the same way.
  document.querySelectorAll('[data-hv-dots-for]').forEach(dots => {
    const shelfList = document.querySelector(dots.dataset.hvDotsFor);
    if (!shelfList) return;
    const step = () => { const cards = shelfList.children; return cards.length > 1 ? Math.abs(cards[1].offsetLeft - cards[0].offsetLeft) : 1; };
    const draw = () => {
      const max = shelfList.scrollWidth - shelfList.clientWidth, pages = max > 4 ? Math.round(max / step()) + 1 : 1;
      if (dots.children.length !== pages) dots.innerHTML = '<i></i>'.repeat(pages);
      dots.hidden = pages < 2;
      const at = Math.min(pages - 1, Math.round(Math.abs(shelfList.scrollLeft) / step()));
      [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === at));
    };
    shelfList.addEventListener('scroll', draw, {passive: true});
    addEventListener('resize', draw, {passive: true});
    new MutationObserver(() => { shelfList.scrollLeft = 0; draw(); }).observe(shelfList, {childList: true});
    draw();
  });
  document.querySelectorAll('[data-hv-row]').forEach(row => {
    const list = row.querySelector('[data-hv-products], .hv-occasion-links'), buttons = row.querySelectorAll('[data-row-step]');
    if (!list) return;
    const step = () => { const c = list.children; return c.length > 1 ? Math.abs(c[1].offsetLeft - c[0].offsetLeft) : list.clientWidth; };
    const sync = () => {
      const max = list.scrollWidth - list.clientWidth, at = Math.abs(list.scrollLeft);
      buttons.forEach(b => { b.hidden = max < 4; b.disabled = Number(b.dataset.rowStep) < 0 ? at < 4 : at > max - 4; });
    };
    // in a right-to-left row the next card is further left
    buttons.forEach(b => b.addEventListener('click', () => list.scrollBy({left: -Number(b.dataset.rowStep) * step(), behavior: still ? 'auto' : 'smooth'})));
    list.addEventListener('scroll', sync, {passive: true}); addEventListener('resize', sync, {passive: true});
    new MutationObserver(sync).observe(list, {childList: true}); sync();
  });
  const live = document.createElement('div'); live.className = 'sr-only'; live.dataset.hvLive = ''; live.setAttribute('role', 'status'); document.querySelector('main').append(live);
  load();
})();
