/* Shared navigation, gallery and motion behavior. Commerce lives in store.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // decorative motion waits for the visitor's first scroll, tap or key: until then the browser is still timing the page's
  // largest picture (LCP), and a photo that fades or grows would be counted late. Photos already on screen stay as they are.
  const touched = () => { if (document.documentElement.classList.contains('is-touched')) return; $$('img[loading="lazy"]').forEach(img => { if (img.complete || img.getBoundingClientRect().top < innerHeight) img.classList.add('is-in'); }); document.documentElement.classList.add('is-touched'); };
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'].forEach(type => addEventListener(type, touched, {once: true, passive: true}));

  /* Announcement bar rotation */
  const msgs = $$('.announce__msg');
  if (msgs.length > 1 && !reduceMotion) {
    let i = 0;
    setInterval(() => {
      msgs[i].classList.remove('is-active');
      i = (i + 1) % msgs.length;
      msgs[i].classList.add('is-active');
    }, 4500);
  }

  /* Hero slider: crossfade, dots, arrows, autoplay that pauses on hover/focus */
  $$('[data-slider]').forEach(slider => {
    const slides = $$('.slide', slider);
    const dots = $$('.slider__dot', slider);
    let current = 0;
    let timer = null;
    let first = true;
    const go = n => {
      current = (n + slides.length) % slides.length;
      if (!first) { slides[current].classList.remove('is-entering'); void slides[current].offsetWidth; slides[current].classList.add('is-entering'); }
      first = false;
      slides.forEach((s, i) => {
        s.classList.toggle('is-active', i === current);
        s.setAttribute('aria-hidden', String(i !== current));
      });
      dots.forEach((d, i) => d.setAttribute('aria-current', String(i === current)));
    };
    const stop = () => { clearInterval(timer); timer = null; };
    const start = () => { if (!reduceMotion && !timer) timer = setInterval(() => go(current + 1), 6000); };
    $$('[data-slide]', slider).forEach(b => b.addEventListener('click', () => go(current + (b.dataset.slide === 'next' ? 1 : -1))));
    dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
    let touchX = null, touchY = 0, sideways = false;
    const held = () => slides[current];
    slider.addEventListener('touchstart', e => { if (e.touches.length === 1) { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; sideways = false; stop(); } }, {passive: true});
    slider.addEventListener('touchmove', e => {
      if (touchX === null || reduceMotion) return;
      const dx = e.touches[0].clientX - touchX, dy = e.touches[0].clientY - touchY;
      if (!sideways && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) sideways = true;
      if (sideways) { const s = held(); s.style.transition = 'none'; s.style.transform = `translateX(${dx * .45}px)`; s.style.opacity = String(Math.max(.35, 1 - Math.abs(dx) / 500)); }
    }, {passive: true});
    slider.addEventListener('touchend', e => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY, s = held(); touchX = null;
      s.style.transition = ''; s.style.transform = ''; s.style.opacity = '';
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) go(current + (dx > 0 ? 1 : -1));
      start();
    }, {passive: true});
    slider.addEventListener('mouseenter', stop);
    slider.addEventListener('mouseleave', start);
    slider.addEventListener('focusin', stop);
    slider.addEventListener('focusout', start);
    go(Math.max(0, slides.findIndex(s => s.classList.contains('is-active'))));
    start();
  });

  /* a phone: under the shop's line, three buttons a thumb can reach (WhatsApp, a call, the way there) in place of the lone WhatsApp circle */
  if (matchMedia('(max-width: 767px)').matches) {
    const about = $('.footer__about'), wa = $('.footer .socials a[href*="wa.me"]'), tel = $('.footer__contact a[href^="tel:"]');
    const addr = $$('.footer__contact li').find(li => li.querySelector('use[href="#i-pin"]'))?.textContent.trim();
    if (about && (wa || tel || addr)) {
      const btn = (href, ic, label, ext) => `<a class="footer__act" href="${href}"${ext ? ' target="_blank" rel="noopener"' : ''}><svg class="i${ic === 'whatsapp' ? ' i--fill' : ''}" aria-hidden="true"><use href="#i-${ic}"/></svg>${label}</a>`;
      about.insertAdjacentHTML('beforeend', `<div class="footer__acts">${wa ? btn(wa.href, 'whatsapp', 'וואטסאפ', true) : ''}${tel ? btn(tel.href, 'phone', 'התקשרו') : ''}${addr ? btn(`https://waze.com/ul?q=${encodeURIComponent(addr)}&navigate=yes`, 'pin', 'ניווט', true) : ''}</div>`);
      // the footer has its own WhatsApp button: the floating one steps aside while the footer is on screen
      if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => document.body.classList.toggle('at-footer', e.isIntersecting)).observe($('.footer__acts'));
    }
  }

  /* a phone: the footer's help card has its own WhatsApp button, so the floating one steps aside while it is on screen */
  const footHelp = $('.sf-help');
  if (footHelp && matchMedia('(max-width: 767px)').matches && 'IntersectionObserver' in window) new IntersectionObserver(([e]) => document.body.classList.toggle('at-footer', e.isIntersecting || e.boundingClientRect.top < 0)).observe(footHelp);

  /* a phone: the footer's link lists fold under their titles, like the questions in "שאלות נפוצות" */
  if (matchMedia('(max-width: 767px)').matches) $$('.footer__grid > div').forEach((col, i) => {
    const title = $('.footer__title', col), list = $('.footer__links', col);
    if (!title || !list || col.classList.contains('footer__about') || col.classList.contains('footer__contact')) return;
    col.classList.add('footer__col'); list.id ||= `footer-links-${i}`; list.hidden = true;
    title.innerHTML = `<button class="footer__fold" type="button" aria-expanded="false" aria-controls="${list.id}">${title.textContent}<svg class="i i--sm" aria-hidden="true"><use href="#i-chev-down"/></svg></button>`;
    $('button', title).addEventListener('click', e => {
      const open = list.hidden, button = e.currentTarget; button.setAttribute('aria-expanded', String(open));
      if (reduceMotion || !list.animate) { list.hidden = !open; return; }
      if (open) { list.hidden = false; const h = list.scrollHeight; list.animate([{height: '0px', opacity: 0}, {height: `${h}px`, opacity: 1}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'}); }
      else { const h = list.scrollHeight; list.animate([{height: `${h}px`, opacity: 1}, {height: '0px', opacity: 0}], {duration: 200, easing: 'ease-in'}).onfinish = () => { list.hidden = true; }; }
    });
  });

  /* 4. photos that load late come in softly instead of popping (only lazy ones: the first screen paints at once) */
  if (!reduceMotion) {
    document.documentElement.classList.add('js-fade');
    // a photo already on the first screen shows at once (fading it would make the page's main picture late)
    const settle = img => { if (img.complete || img.getBoundingClientRect().top < innerHeight) img.classList.add('is-in'); else { img.addEventListener('load', () => img.classList.add('is-in'), {once: true}); img.addEventListener('error', () => img.classList.add('is-in'), {once: true}); } };
    $$('img[loading="lazy"]').forEach(settle);
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.matches?.('img[loading="lazy"]')) settle(n); n.querySelectorAll?.('img[loading="lazy"]').forEach(settle); }))).observe(document.body, {childList: true, subtree: true});
  }

  /* 7. the rainbow line over the footer draws itself once, like ink, when it comes into view */
  const footerLine = $('.footer');
  if (footerLine && !reduceMotion && 'IntersectionObserver' in window) {
    footerLine.classList.add('is-waiting');
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { footerLine.classList.remove('is-waiting'); footerLine.classList.add('is-drawn'); seen.disconnect(); } }, {threshold: .05});
    seen.observe(footerLine);
  }

  /* 3. the chosen step on a price ladder: a ring glides to it from the one before */
  const glideLast = new Map();
  const glide = list => {
    if (list.dataset.glide) return; list.dataset.glide = '1';
    const place = animate => {
      const on = list.querySelector('[aria-pressed="true"]');
      let ring = list.querySelector(':scope > .tier-glide');
      if (!on) { ring?.remove(); return; }
      const key = list.className.split(' ')[0], last = glideLast.get(key);
      if (!ring) {
        ring = document.createElement('span'); ring.className = 'tier-glide'; ring.setAttribute('aria-hidden', 'true'); list.prepend(ring);
        // a ladder drawn again (a new quantity re-renders it): the ring starts where it was and glides on
        if (last && animate) { ring.style.transition = 'none'; Object.assign(ring.style, last); void ring.offsetWidth; } else animate = false;
      }
      ring.style.transition = animate && !reduceMotion ? '' : 'none';
      const pos = {width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px`, transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`};
      Object.assign(ring.style, pos); glideLast.set(key, pos);
      list.classList.add('has-glide');
    };
    new MutationObserver(() => requestAnimationFrame(() => place(true))).observe(list, {subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed']});
    addEventListener('resize', () => place(false));
    requestAnimationFrame(() => place(glideLast.has(list.className.split(' ')[0])));
  };
  const watchLadders = () => $$('.tiers__list, .pp-ladder').forEach(glide);
  watchLadders(); new MutationObserver(watchLadders).observe(document.body, {childList: true, subtree: true});

  /* a field that is missing when a form is sent shakes once: the first one, where the page scrolls to.
     Browser checks fire "invalid"; the print page's own checks set aria-invalid="true". */
  let lastShake = 0;
  const shake = el => {
    const now = performance.now();
    if (reduceMotion || !el?.animate || now - lastShake < 500) return;
    lastShake = now;
    const box = el.closest('.check, .pp-field, .pp-date, label, .field') || el;
    setTimeout(() => box.animate([{transform: 'translateX(0)'}, {transform: 'translateX(7px)'}, {transform: 'translateX(-6px)'}, {transform: 'translateX(4px)'}, {transform: 'translateX(-2px)'}, {transform: 'translateX(0)'}], {duration: 380, easing: 'ease-out'}), 240);
  };
  document.addEventListener('invalid', e => shake(e.target), true);
  new MutationObserver(list => list.forEach(m => { if (m.target.getAttribute('aria-invalid') === 'true') shake(m.target); })).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['aria-invalid']});

  /* Header shadow once the page scrolls */
  const header = $('.header');
  const onScroll = () => header && header.classList.toggle('is-scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Floating buttons step aside while the page scrolls down and come back on the way up (styled for phones) */
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - lastY) < 6) return;
    document.body.classList.toggle('is-scrolling-down', y > lastY && y > 160);
    document.body.classList.toggle('is-scrolling-up', y < lastY && y > 160);
    // phones: the header slides away while browsing down and comes back on the way up (never while a menu or search is open)
    if (!document.documentElement.classList.contains('is-locked')) document.body.classList.toggle('header-away', y > lastY && y > 220);
    lastY = y;
  }, { passive: true });

  /* Categories mega menu: hover, or the button (Enter/Space); Escape and leaving close it */
  $$('.nav__item--mega').forEach(item => {
    const btn = $('.nav__link', item);
    if (!btn) return;
    btn.setAttribute('aria-expanded', 'false');
    // the menu's pictures load when the pointer or the focus first reaches it, not with every page
    const wake = () => $$('img[data-src]', item).forEach(img => { img.src = img.dataset.src; img.removeAttribute('data-src'); });
    item.addEventListener('pointerenter', wake, {once: true}); item.addEventListener('focusin', wake, {once: true});
    const set = open => {
      if (open) wake();
      // one menu open at a time
      if (open) $$('.nav__item--mega.is-open').forEach(other => { if (other !== item) { other.classList.remove('is-open'); $('.nav__link', other)?.setAttribute('aria-expanded', 'false'); } });
      item.classList.toggle('is-open', open); btn.setAttribute('aria-expanded', String(open));
    };
    // from the keyboard the first link takes focus; a mouse click just opens it
    btn.addEventListener('click', e => { set(!item.classList.contains('is-open')); if (item.classList.contains('is-open') && e.detail === 0) setTimeout(() => $('.mega a', item)?.focus(), 60); });
    item.addEventListener('keydown', e => { if (e.key === 'Escape' && item.classList.contains('is-open')) { set(false); btn.focus(); } });
    item.addEventListener('focusout', e => { if (!item.contains(e.relatedTarget)) set(false); });
  });

  /* Overlays: menu drawer, search, mobile filters */
  let lastOpener = null;
  const setOpen = (el, open) => {
    if (!el) return;
    el.classList.toggle('is-open', open);
    document.documentElement.classList.toggle('is-locked', open);
    if (open) {
      // the search field first; a close button only when the overlay has no field
      const target = el.querySelector('input[type="search"]') || el.querySelector('[data-close]');
      setTimeout(() => target && target.focus(), 60);
    } else if (lastOpener) {
      lastOpener.setAttribute('aria-expanded', 'false');
      lastOpener.focus();
    }
  };
  $$('[data-open]').forEach(btn => btn.addEventListener('click', () => {
    lastOpener = btn;
    btn.setAttribute('aria-expanded', 'true');
    setOpen(document.getElementById(btn.dataset.open), true);
  }));
  $$('[data-close]').forEach(btn => btn.addEventListener('click', () => setOpen(btn.closest('.overlay, .filters'), false)));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') $$('.overlay.is-open, .filters.is-open').forEach(o => setOpen(o, false));
  });

  /* phones: what slides in can be swiped back out, following the finger; past a third of the way (or a quick flick) it closes */
  // a touch inside something that scrolls the same way, or in a field, is left alone
  const scrollsAlong = (el, panel, axis) => {
    for (let n = el; n && n !== panel.parentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (axis === 'x' && /(auto|scroll)/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 2) return true;
      if (axis === 'y' && n.scrollTop > 0) return true;
    }
    return false;
  };
  window.DRswipeAway = function swipeAway(panel, {axis = 'x', sign = 1, close, when = () => true}) {
    if (!panel) return;
    let from = null, d = 0, t0 = 0;
    const pos = e => axis === 'x' ? [e.touches[0].clientX, e.touches[0].clientY] : [e.touches[0].clientY, e.touches[0].clientX];
    panel.addEventListener('touchstart', e => {
      from = e.touches.length === 1 && when() && !e.target.closest('input, textarea, select, [contenteditable], canvas, [data-no-swipe]') && !scrollsAlong(e.target, panel, axis) ? pos(e) : null;
      d = 0; t0 = Date.now();
    }, {passive: true});
    panel.addEventListener('touchmove', e => {
      if (!from) return;
      const [a, c] = pos(e), along = (a - from[0]) * sign, across = c - from[1];
      if (!d && (Math.abs(across) > Math.abs(along) || along < -4)) { from = null; return; } // a scroll, or the other way
      d = Math.max(0, along);
      panel.style.transition = 'none';
      panel.style.transform = axis === 'x' ? `translateX(${d * sign}px)` : `translateY(${d * sign}px)`;
    }, {passive: true});
    const end = () => {
      if (!from) return;
      from = null;
      const size = axis === 'x' ? panel.offsetWidth : panel.offsetHeight, go = d > size / 3 || (d > 40 && Date.now() - t0 < 250);
      panel.style.transition = ''; panel.style.transform = '';
      if (go) close();
    };
    panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
  };
  // the menu comes from the right: a swipe to the right closes it; the filters come up from below; the search drops from above
  const menu = document.getElementById('drawer');
  DRswipeAway(menu?.querySelector('.drawer__panel'), {axis: 'x', sign: 1, close: () => setOpen(menu, false)});
  const filters = document.getElementById('filters');
  DRswipeAway(filters?.querySelector('.filters__panel'), {axis: 'y', sign: 1, close: () => setOpen(filters, false), when: () => matchMedia('(max-width: 1099px)').matches});
  const search = document.getElementById('search');
  DRswipeAway(search?.querySelector('.search__panel'), {axis: 'y', sign: -1, close: () => setOpen(search, false)});

  /* Carousels — RTL: "next" travels towards the left */
  $$('[data-carousel]').forEach(root => {
    const track = $('.track', root);
    if (!track) return;
    const step = () => {
      const card = track.firstElementChild;
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      return card ? card.getBoundingClientRect().width + gap : 300;
    };
    $$('[data-dir]', root).forEach(b => b.addEventListener('click', () => {
      track.scrollBy({ left: (b.dataset.dir === 'next' ? -1 : 1) * step(), behavior: reduceMotion ? 'auto' : 'smooth' });
    }));
  });


  /* Single-choice groups (option chips, swatches, sub-category pills) */
  $$('[data-choice-group]').forEach(group => group.addEventListener('click', e => {
    const btn = e.target.closest('[aria-pressed]');
    if (!btn || !group.contains(btn)) return;
    $$('[aria-pressed]', group).forEach(x => x.setAttribute('aria-pressed', String(x === btn)));
    const out = group.dataset.choiceGroup && document.getElementById(group.dataset.choiceGroup);
    if (out && btn.dataset.label) out.textContent = btn.dataset.label;
  }));

  /* Product gallery */
  const main = $('[data-gallery-main]');
  $$('[data-gallery-thumb]').forEach(t => t.addEventListener('click', () => {
    if (main) main.src = t.dataset.full;
    $$('[data-gallery-thumb]').forEach(x => x.classList.toggle('is-active', x === t));
  }));

  /* Quantity steppers */
  $$('.qty').forEach(q => {
    const out = $('output', q);
    q.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || !out) return;
      out.textContent = Math.min(999, Math.max(Number(q.dataset.min || 1), Number(out.textContent) + (b.dataset.step === '+' ? 1 : -1)));
    });
  });

  /* Character counter */
  $$('[data-count]').forEach(input => {
    const out = document.getElementById(input.dataset.count);
    const max = input.maxLength;
    const update = () => { if (out) out.textContent = `${input.value.length}/${max}`; };
    input.addEventListener('input', update);
    update();
  });

  /* Mobile sticky add-to-cart once the main button scrolls away */
  const buy = $('[data-buy]');
  const bar = $('.sticky-buy');
  if (buy && bar && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      // data-buy="before": show the bar until the real button is reached (cart); default: after it scrolls away (product)
      const mode = buy.dataset.buy;
      const show = !entry.isIntersecting && (mode === 'away' || (mode === 'before' ? entry.boundingClientRect.top > 0 : entry.boundingClientRect.top < 0));
      bar.classList.toggle('is-visible', show);
      document.body.classList.toggle('has-sticky', show && innerWidth < 1000);
    }).observe(buy);
  }

})();
