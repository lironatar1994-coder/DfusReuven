/* Full-screen product designer: options → design → summary → added.
   One canvas renderer draws the screen, the saved print file and the preview, so what the customer sees
   is what the print shop receives. Opened by store.js through window.DRDesigner.open(). */
(() => {
  'use strict';
  const FONTS = [
    {id: 'rubik', name: 'מודרני', family: 'Rubik', weight: 700},
    {id: 'secular', name: 'בולט', family: 'Secular One', weight: 400},
    {id: 'frank', name: 'קלאסי', family: 'Frank Ruhl Libre', weight: 700},
    {id: 'amatic', name: 'כתב יד', family: 'Amatic SC', weight: 700},
    {id: 'suez', name: 'חגיגי', family: 'Suez One', weight: 400},
  ];
  const COLORS = ['#FFFFFF', '#1F2A37', '#D7263D', '#0A9590', '#F7931E', '#7E57C2', '#D4AF37', '#F48FB1'];
  const BACKGROUNDS = ['#FFFFFF', '#1F2A37', '#E3F8F7', '#FDECEF', '#FFF6DA', '#F3F5F7', '#E5EFFA', '#F48FB1'];
  const PHRASES = ['מזל טוב!', 'יום הולדת שמח', 'לאבא הכי טוב בעולם', 'לאמא באהבה', 'המשפחה שלנו', 'תודה רבה!', 'אוהבים אותך', 'שנה טובה ומתוקה', 'חג שמח', 'הבית שלנו'];
  const EFFECTS = [['none', 'ללא'], ['stroke', 'מסגרת'], ['shadow', 'צל']];
  const MAX_PHOTOS = 12;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  // keep "20×30" and "1–4" left to right inside Hebrew text
  const bidi = v => esc(v).replace(/\d+(?:\.\d+)?(?:\s*[×–]\s*\d+(?:\.\d+)?)+/g, m => `<bdi dir="ltr">${m}</bdi>`);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clone = v => JSON.parse(JSON.stringify(v));
  const icon = (id, cls = 'i') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const DIM = /(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)/;
  const NUM = /(\d+(?:\.\d+)?)\s*(ס״מ|מ״מ)/;

  let fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    if (!$('link[data-designer-fonts]')) document.head.insertAdjacentHTML('beforeend', '<link data-designer-fonts rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amatic+SC:wght@700&family=Frank+Ruhl+Libre:wght@700&family=Secular+One&family=Suez+One&display=swap">');
    fontsReady = Promise.all(FONTS.map(f => document.fonts.load(`${f.weight} 40px "${f.family}"`, 'אבג abc').catch(() => null)));
    return fontsReady;
  }

  // Print area in cm for the chosen size; sizes like "3 תמונות 73×30 ס״מ" also suggest a photo count.
  function printArea(product, sizeId, turned) {
    const base = product.print || {w: 10, h: 10, shape: 'rect'};
    let {w, h} = base;
    const size = product.sizes?.find(s => s.id === sizeId) || product.sizes?.[0];
    if (base.fromSize && size) {
      const dims = DIM.exec(size.label), num = NUM.exec(size.label);
      if (dims) [w, h] = [Number(dims[1]), Number(dims[2])];
      else if (num) w = h = Number(num[1]) / (num[2] === 'מ״מ' ? 10 : 1);
    }
    if (turned && base.turn) [w, h] = [h, w];
    return {...base, w, h};
  }
  const photosInLabel = label => /תמונה אחת/.test(label || '') ? 1 : Number((/(\d+)\s*תמונות/.exec(label || '') || [])[1]) || 0;

  // Collage layouts as [x, y, w, h] fractions; the first cell is on the right (Hebrew reading order).
  function layoutCells(count, wide) {
    const cols = (n, rows = 1) => Array.from({length: n * rows}, (_, i) => { const c = i % n, r = Math.floor(i / n); return [1 - (c + 1) / n, r / rows, 1 / n, 1 / rows]; });
    if (count <= 1) return [[0, 0, 1, 1]];
    if (count === 2) return wide ? cols(2) : [[0, 0, 1, .5], [0, .5, 1, .5]];
    if (count === 3) return wide ? cols(3) : [[.4, 0, .6, 1], [0, 0, .4, .5], [0, .5, .4, .5]];
    if (count === 4) return cols(2, 2);
    if (count <= 6) return wide ? cols(3, 2) : cols(2, 3);
    return cols(3, 3);
  }
  const layoutChoices = max => [1, 2, 3, 4, 6, 9].filter(n => n <= Math.max(1, max));

  function emptyState(product, options) {
    const label = product.sizes?.find(s => s.id === options.size)?.label;
    const photos = photosInLabel(label);
    return {v: 1, turned: false, layout: photos || 1, bg: '#FFFFFF', photos: [], cells: [], texts: []};
  }

  /* ---------- rendering ---------- */
  function shapePath(ctx, shape, W, H) {
    ctx.beginPath();
    if (shape === 'circle') ctx.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, Math.PI * 2);
    else if (shape === 'heart') {
      const s = Math.min(W, H), x = (W - s) / 2, y = (H - s) / 2;
      ctx.moveTo(x + s / 2, y + s * .92);
      ctx.bezierCurveTo(x + s * .08, y + s * .62, x - s * .02, y + s * .28, x + s * .22, y + s * .12);
      ctx.bezierCurveTo(x + s * .36, y + s * .02, x + s * .48, y + s * .1, x + s / 2, y + s * .22);
      ctx.bezierCurveTo(x + s * .52, y + s * .1, x + s * .64, y + s * .02, x + s * .78, y + s * .12);
      ctx.bezierCurveTo(x + s * 1.02, y + s * .28, x + s * .92, y + s * .62, x + s / 2, y + s * .92);
    } else ctx.rect(0, 0, W, H);
    ctx.closePath();
  }
  function cellRects(state, area, W, H) {
    const gap = state.layout > 1 ? Math.round(Math.min(W, H) * .018) : 0;
    return layoutCells(state.layout, area.w / area.h >= 1.6).map(([x, y, w, h]) => ({x: x * W + gap / 2, y: y * H + gap / 2, w: w * W - gap, h: h * H - gap}));
  }
  // How the photo sits in its cell: scale (canvas px per photo px) and the top-left of the drawn photo.
  function placement(cell, photo, r) {
    const rot = (cell.rotate || 0) % 360, sideways = rot % 180 !== 0;
    const pw = sideways ? photo.h : photo.w, ph = sideways ? photo.w : photo.h;
    const base = cell.fit === 'fit' ? Math.min(r.w / pw, r.h / ph) : Math.max(r.w / pw, r.h / ph);
    const scale = base * (cell.zoom || 1), dw = pw * scale, dh = ph * scale;
    return {scale, dw, dh, cx: r.x + r.w / 2 + (cell.x || 0) * r.w, cy: r.y + r.h / 2 + (cell.y || 0) * r.h, rot};
  }
  // Keep a filled photo covering its cell when it is moved or zoomed.
  function clampCell(cell, photo, r) {
    if (!photo) return;
    const p = placement(cell, photo, r);
    const mx = cell.fit === 'fit' ? .5 : Math.max(0, (p.dw - r.w) / 2 / r.w), my = cell.fit === 'fit' ? .5 : Math.max(0, (p.dh - r.h) / 2 / r.h);
    cell.x = clamp(cell.x || 0, -mx, mx); cell.y = clamp(cell.y || 0, -my, my);
  }
  function fontOf(t) { return FONTS.find(f => f.id === t.font) || FONTS[0]; }
  // Text wraps inside the print area and shrinks until it fits, so nothing is cut off in the print file.
  function wrapLines(ctx, text, maxW) {
    const lines = [];
    for (const para of String(text).split('\n')) {
      const words = para.split(/\s+/).filter(Boolean); let line = '';
      if (!words.length) { lines.push(''); continue; }
      for (const word of words) { const test = line ? `${line} ${word}` : word; if (!line || ctx.measureText(test).width <= maxW) line = test; else { lines.push(line); line = word; } }
      lines.push(line);
    }
    return lines;
  }
  function textBox(ctx, t, W, H, shape = 'rect') {
    const f = fontOf(t), inset = shape === 'rect' ? .92 : .7, maxW = W * inset, maxH = H * inset, floor = Math.max(6, H * .03);
    let px = Math.max(6, t.size * H), lines = [];
    for (let tries = 0; tries < 40; tries++) {
      ctx.font = `${f.weight} ${px}px "${f.family}", Rubik, sans-serif`;
      lines = wrapLines(ctx, t.text, maxW);
      const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
      if ((widest <= maxW && px * 1.18 * lines.length <= maxH) || px <= floor) break;
      px = Math.max(floor, px * .93);
    }
    const width = Math.max(...lines.map(l => ctx.measureText(l).width), px * .5), height = px * 1.18 * lines.length;
    const x = t.x * W - width / 2, y = t.y * H - height / 2, turn = (t.rotate || 0) * Math.PI / 180;
    const ex = Math.abs(width / 2 * Math.cos(turn)) + Math.abs(height / 2 * Math.sin(turn)), ey = Math.abs(width / 2 * Math.sin(turn)) + Math.abs(height / 2 * Math.cos(turn));
    return {px, lines, w: width, h: height, x, y, ex, ey, shrunk: px < t.size * H * .97, out: t.x * W - ex < -2 || t.y * H - ey < -2 || t.x * W + ex > W + 2 || t.y * H + ey > H + 2};
  }
  const EMOJI = /\p{Extended_Pictographic}/u;
  // The print bent around a mug or bottle, seen from the front: curl 0 is the flat print, 1 the finished wrap.
  function drawWrap(cv, src, product, area, curl = 1) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const handle = product.category === 'mugs' && !/shot|chaser|beer-glass|cutlery|lid|gift-box|goblet/.test(product.id);
    const coverage = handle ? .8 : .92, sw = src.width, sh = src.height;
    const diameter = area.w / coverage / Math.PI, bodyH = area.h * 1.12;
    const k = Math.min(W * (handle ? .58 : .66) / diameter, H * .78 / bodyH);
    const cylW = diameter * k, cylH = bodyH * k;
    const flatW = Math.min(W * .9, H * .78 * sw / sh), flatH = flatW * sh / sw;
    const c = 1 - Math.pow(1 - Math.max(0, Math.min(1, curl)), 3);
    const bw = flatW + (cylW - flatW) * c, bh = flatH + (cylH - flatH) * c;
    const cx = W / 2 - (handle ? cylW * .16 * c : 0), left = cx - bw / 2, top = (H - bh) / 2 + bw * .02 * c;
    const ell = Math.max(.001, bw * .11 * c), printH = bh * (1 - c + c * area.h / bodyH), printTop = top + (bh - printH) / 2;
    if (c > .02) { g.save(); g.globalAlpha = .55 * c; g.filter = `blur(${Math.round(bw * .04)}px)`; g.fillStyle = 'rgba(21,48,71,.55)'; g.beginPath(); g.ellipse(cx, top + bh + ell * .9, bw * .5, ell * 1.1 + 4, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.save();
    g.beginPath(); g.moveTo(left, top); g.lineTo(left, top + bh);
    g.ellipse(cx, top + bh, bw / 2, ell, 0, Math.PI, 0, true);
    g.lineTo(left + bw, top);
    g.ellipse(cx, top, bw / 2, ell, 0, 0, Math.PI, true);
    g.closePath(); g.fillStyle = '#FFFFFF'; g.fill(); g.clip();
    const cols = Math.ceil(bw);
    for (let i = 0; i < cols; i++) {
      const u = (i + .5) / cols * 2 - 1, flat = u / 2, wrapped = Math.asin(u) / (2 * Math.PI) / coverage;
      const frac = flat + (wrapped - flat) * c;
      if (Math.abs(frac) > .5) continue;
      g.drawImage(src, Math.min(sw - 1, (frac + .5) * sw), 0, Math.max(1, sw / cols * (1 - c) + c), sh, left + i, printTop + ell * Math.sqrt(1 - u * u), 1.4, printH);
    }
    if (c > .02) {
      const shade = g.createLinearGradient(left, 0, left + bw, 0);
      [[0, 'rgba(0,0,0,.32)'], [.1, 'rgba(0,0,0,.1)'], [.32, 'rgba(255,255,255,.24)'], [.48, 'rgba(255,255,255,0)'], [.8, 'rgba(0,0,0,.07)'], [1, 'rgba(0,0,0,.34)']].forEach(([o, col]) => shade.addColorStop(o, col));
      g.globalAlpha = c; g.fillStyle = shade; g.fillRect(left, top - ell, bw, bh + ell * 2);
    }
    g.restore();
    if (c > .02) {
      g.save(); g.globalAlpha = c;
      g.beginPath(); g.ellipse(cx, top, bw / 2, ell, 0, 0, Math.PI * 2);
      const rim = g.createLinearGradient(0, top - ell, 0, top + ell); rim.addColorStop(0, '#cfd4d4'); rim.addColorStop(1, '#f6f7f7');
      g.fillStyle = rim; g.fill(); g.lineWidth = Math.max(1, bw * .014); g.strokeStyle = '#FFFFFF'; g.stroke();
      if (handle) {
        const hx = left + bw * .985, hy = top + bh * .2, hh = bh * .52, hw = bw * .34;
        g.lineCap = 'round'; g.shadowColor = 'rgba(21,48,71,.28)'; g.shadowBlur = bw * .05; g.shadowOffsetX = bw * .02;
        g.lineWidth = bw * .11; g.strokeStyle = '#E9EBEB';
        g.beginPath(); g.moveTo(hx, hy); g.bezierCurveTo(hx + hw * 1.2, hy - hh * .06, hx + hw * 1.2, hy + hh * 1.06, hx, hy + hh); g.stroke();
        g.shadowColor = 'transparent'; g.lineWidth = bw * .035; g.strokeStyle = 'rgba(255,255,255,.85)';
        g.beginPath(); g.moveTo(hx + hw * .1, hy + hh * .05); g.bezierCurveTo(hx + hw * 1.02, hy, hx + hw * 1.02, hy + hh * .55, hx + hw * .92, hy + hh * .6); g.stroke();
      }
      g.restore();
    }
  }
  function draw(ctx, state, area, W, H, images, ui = null) {
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    shapePath(ctx, area.shape, W, H);
    ctx.save(); ctx.clip();
    ctx.fillStyle = state.bg || '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    const rects = cellRects(state, area, W, H);
    rects.forEach((r, i) => {
      const cell = state.cells[i], photo = cell && state.photos[cell.photo], img = photo && images.get(photo.key);
      ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      // a newly placed photo is printed in, right to left, behind a moving ink line
      const sweep = ui?.reveal?.index === i && ui.reveal.p < 1 ? ui.reveal.p : 1;
      if (sweep < 1) { ctx.beginPath(); ctx.rect(r.x + r.w * (1 - sweep), r.y, r.w * sweep, r.h); ctx.clip(); }
      if (img && img.complete && img.naturalWidth) {
        const p = placement(cell, photo, r);
        ctx.translate(p.cx, p.cy); ctx.rotate(p.rot * Math.PI / 180);
        ctx.drawImage(img, -photo.w * p.scale / 2, -photo.h * p.scale / 2, photo.w * p.scale, photo.h * p.scale);
      } else if (ui && (state.layout > 1 || !state.texts.some(t => String(t.text).trim()))) {
        // an empty photo spot invites a tap; once a design is text only, the background shows instead
        ctx.fillStyle = 'rgba(63,212,207,.12)'; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = '#4F6B70'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const s = Math.min(r.w, r.h);
        ctx.font = `600 ${clamp(s * .1, 11, 18)}px Rubik, sans-serif`;
        ctx.fillText(photo ? 'טוען…' : 'הוספת תמונה', r.x + r.w / 2, r.y + r.h / 2 + clamp(s * .12, 14, 26));
        ctx.font = `300 ${clamp(s * .22, 20, 44)}px Rubik, sans-serif`;
        ctx.fillText('+', r.x + r.w / 2, r.y + r.h / 2 - clamp(s * .04, 4, 10));
      }
      ctx.restore();
      if (sweep < 1) {
        const x = r.x + r.w * (1 - sweep), trail = ctx.createLinearGradient(x, 0, x + 26 * ui.dpr, 0);
        trail.addColorStop(0, 'rgba(63,212,207,.6)'); trail.addColorStop(1, 'rgba(63,212,207,0)');
        ctx.fillStyle = trail; ctx.fillRect(x, r.y, 26 * ui.dpr, r.h); ctx.fillStyle = '#0A8FC4'; ctx.fillRect(x - 1.5 * ui.dpr, r.y, 3 * ui.dpr, r.h);
      }
    });
    for (const t of state.texts) {
      if (!String(t.text).trim()) continue;
      const b = textBox(ctx, t, W, H, area.shape);
      ctx.save();
      ctx.translate(t.x * W, t.y * H); if (t.rotate) ctx.rotate(t.rotate * Math.PI / 180);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
      ctx.fillStyle = t.color;
      if (t.effect === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = b.px * .18; ctx.shadowOffsetY = b.px * .06; }
      b.lines.forEach((line, i) => {
        const y = -b.h / 2 + b.px * 1.18 * (i + .5);
        if (t.effect === 'stroke') { ctx.lineJoin = 'round'; ctx.lineWidth = b.px * .16; ctx.strokeStyle = isLight(t.color) ? '#1F2A37' : '#FFFFFF'; ctx.strokeText(line, 0, y); }
        ctx.fillText(line, 0, y);
      });
      ctx.restore();
    }
    ctx.restore();
    if (ui) {
      // print edge, the selected element and photo quality marks; never part of the print file
      ctx.save();
      shapePath(ctx, area.shape, W, H);
      ctx.lineWidth = 1.5 * ui.dpr; ctx.setLineDash([6 * ui.dpr, 5 * ui.dpr]); ctx.strokeStyle = 'rgba(18,163,158,.9)'; ctx.stroke();
      ctx.setLineDash([]);
      if (ui.selected?.type === 'cell' && rects[ui.selected.index] && state.layout > 1) {
        const r = rects[ui.selected.index]; ctx.lineWidth = 2.5 * ui.dpr; ctx.strokeStyle = '#0A8FC4'; ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
      state.texts.forEach(t => {
        if (!String(t.text).trim()) return; const b = textBox(ctx, t, W, H, area.shape); if (!b.out) return;
        ctx.save(); ctx.translate(t.x * W, t.y * H); ctx.rotate((t.rotate || 0) * Math.PI / 180);
        ctx.setLineDash([5 * ui.dpr, 4 * ui.dpr]); ctx.lineWidth = 2 * ui.dpr; ctx.strokeStyle = '#B42318'; ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
      });
      // alignment guides while dragging: the centre of the print, of a photo spot, or of another text
      ctx.setLineDash([]); ctx.lineWidth = 1.2 * ui.dpr; ctx.strokeStyle = '#E0218A';
      (ui.guides || []).forEach(g => { ctx.beginPath(); if (g.x != null) { ctx.moveTo(g.x * W, (g.from ?? 0) * H); ctx.lineTo(g.x * W, (g.to ?? 1) * H); } else { ctx.moveTo((g.from ?? 0) * W, g.y * H); ctx.lineTo((g.to ?? 1) * W, g.y * H); } ctx.stroke(); });
      ctx.restore();
    }
  }
  function shaped(src, a) {
    if (a.shape === 'rect') return src;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d'); shapePath(g, a.shape, c.width, c.height); g.clip(); g.drawImage(src, 0, 0); return c;
  }
  const Mock = () => window.DRMockup;
  function isLight(hex) { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; }
  // Effective resolution of a photo in its cell, in pixels per inch of the real print.
  function quality(state, area, index) {
    const cell = state.cells[index], photo = cell && state.photos[cell.photo];
    if (!photo) return null;
    const W = 1000, H = 1000 * area.h / area.w, r = cellRects(state, area, W, H)[index], p = placement(cell, photo, r);
    const dpi = (r.w / p.scale) / (r.w / W * area.w / 2.54);
    return {dpi: Math.round(dpi), level: dpi < 100 ? 'low' : dpi < 150 ? 'mid' : 'good'};
  }

  // A photo on a product as it will print: the mug or bottle wrapped, other products as their print shape with a shadow.
  function photoOn(cv, product, img) {
    const a = printArea(product, product.sizes?.[0]?.id, false), g = cv.getContext('2d');
    const photo = {key: 'on', w: img.naturalWidth || img.width, h: img.naturalHeight || img.height};
    const temp = {layout: 1, bg: '#FFFFFF', texts: [], photos: [photo], cells: [{photo: 0, x: 0, y: 0, zoom: 1, fit: 'fill', rotate: 0}]};
    const off = document.createElement('canvas'); off.width = 600; off.height = Math.round(600 * a.h / a.w);
    draw(off.getContext('2d'), temp, a, off.width, off.height, new Map([['on', img]]));
    if (a.wrap) { drawWrap(cv, off, product, a, 1); return; }
    if (Mock()?.kind(product)) { Mock().draw(cv, off, product, a, {p: 1, name: product.colors?.[0]}); return; }
    g.clearRect(0, 0, cv.width, cv.height);
    const k = Math.min(cv.width * .78 / off.width, cv.height * .78 / off.height), w = off.width * k, h = off.height * k;
    g.save(); g.shadowColor = 'rgba(21,48,71,.32)'; g.shadowBlur = 22; g.shadowOffsetY = 10;
    g.drawImage(off, (cv.width - w) / 2, (cv.height - h) / 2, w, h); g.restore();
  }

  /* ---------- the designer ---------- */
  function open(config) {
    const {product, fileUrl, upload, currency, pricing} = config;
    let options = {...config.options};
    let state = config.state ? clone(config.state) : emptyState(product, options);
    // A name explicitly chosen in a homepage preview starts an editable design; saved edits keep their own text.
    const seedText = !config.state ? String(config.seedText || '').trim().slice(0, 40) : '';
    if (seedText) state.texts.push({text: seedText, font: 'suez', color: '#CC0077', size: .16, x: .5, y: .5, effect: 'none'});
    /* the admin's view of an order line (store.js adminViewPage): the customer's own design and the print file they approved,
       opened on the summary; it can be looked through, nothing is saved (config.view = {exported, label}) */
    const viewOnly = !!config.view;
    let step = config.startStep || ((product.sizes?.length || product.colors.length > 1) && !config.state ? 'options' : 'design');
    if (viewOnly && step === 'summary' && !config.view.exported) step = 'design';
    let tab = seedText ? 'text' : 'photos', selected = seedText ? {type: 'text', index: 0} : null, quantity = config.quantity || product.minQty, addons = new Set();
    let exported = null, exportKey = '', busy = false, uploadsRunning = 0, prevStep = null, reveal = null, liveQueued = false;
    let guides = [], ctxMore = '', typing = false, zoomM = 1, typeFitTimer = 0;
    // phones type in a bar on the keyboard, with the print zoomed in on the text; computers use the side panel
    const phoneUI = matchMedia('(max-width: 900px)'), vv = window.visualViewport;
    const fitRoot = () => { if (!typing || !vv) return; root.style.top = `${vv.offsetTop}px`; root.style.height = `${vv.height}px`; };
    vv?.addEventListener('resize', fitRoot); vv?.addEventListener('scroll', fitRoot);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ORDER = ['options', 'design', 'summary', 'added'];
    const history = [], future = [];
    const images = new Map();
    const area = () => printArea(product, options.size, state.turned);
    const maxCells = Math.max(1, product.maxFiles || 1);
    // a drawing of the product itself (shirt, pillow, mat…), next to the mug's wrap
    const mockKind = Mock()?.kind(product) || '', onProduct = () => area().wrap || !!mockKind;
    const mockLook = p => ({p, name: options.color, color: config.swatch?.(options.color) || ''});
    state.layout = Math.min(state.layout, layoutChoices(maxCells).at(-1));
    const root = document.createElement('div');
    root.className = 'dz';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `עיצוב ${product.name}`);
    // the page behind is out of reach for keyboard and screen readers while the designer is open
    const behind = [...document.body.children].filter(el => !el.inert && !el.classList.contains('store-toast'));
    behind.forEach(el => { el.inert = true; });
    document.body.append(root);
    document.documentElement.classList.add('dz-open');
    const previousFocus = document.activeElement;
    loadFonts().then(() => paint());

    function photoImage(photo) {
      if (images.has(photo.key)) return images.get(photo.key);
      const img = new Image();
      img.onload = () => paint();
      img.src = photo.local || fileUrl(photo.ref);
      images.set(photo.key, img);
      return img;
    }
    state.photos.forEach(p => { p.key = p.key || p.ref.id; photoImage(p); });
    function ensureCells() {
      while (state.cells.length < state.layout) state.cells.push({photo: -1, x: 0, y: 0, zoom: 1, fit: 'fill', rotate: 0});
      state.cells.length = Math.max(state.layout, 0);
    }
    ensureCells();
    // opened from "your photo on…": start with the photo the customer just used
    if (!config.state && config.seedPhoto?.ref && !state.photos.length) {
      state.photos.push({ref: config.seedPhoto.ref, w: config.seedPhoto.w, h: config.seedPhoto.h, name: config.seedPhoto.name, key: config.seedPhoto.ref.id});
      photoImage(state.photos[0]); state.cells[0].photo = 0;
    }
    const recentList = () => (config.recentPhotos?.() || []).filter(r => r?.ref && !state.photos.some(p => p.ref?.id === r.ref.id)).slice(0, 8);
    // a newly placed photo prints in; reduced motion places it at once
    function startReveal(index) {
      if (reduced || index < 0) return;
      const t0 = performance.now();
      const tick = now => { const p = Math.min(1, (now - t0) / 720); reveal = {index, p: 1 - Math.pow(1 - p, 3)}; paint(); if (p < 1) requestAnimationFrame(tick); else { reveal = null; paint(); } };
      requestAnimationFrame(tick);
    }
    function commit() { history.push(JSON.stringify(state)); if (history.length > 40) history.shift(); future.length = 0; changed(); }
    function changed() { exportKey = ''; config.onChange?.(saveable(), options); renderChrome(); }
    // Only uploaded photos can be saved; cells pointing at a photo still uploading are saved empty.
    function saveable() {
      const keep = state.photos.map((p, i) => p.ref ? i : -1).filter(i => i >= 0), at = new Map(keep.map((i, n) => [i, n]));
      return {v: 1, turned: !!state.turned, layout: state.layout, bg: state.bg, texts: clone(state.texts),
        photos: keep.map(i => { const {ref, w, h, key} = state.photos[i]; return {ref, w, h, key}; }),
        cells: state.cells.map(c => ({...c, photo: at.has(c.photo) ? at.get(c.photo) : -1}))};
    }
    const hasDesign = () => state.cells.some(c => state.photos[c.photo]) || state.texts.some(t => t.text.trim());
    const pendingUploads = () => state.photos.some(p => !p.ref);

    /* --- layout --- */
    const hasSizes = () => (product.sizes?.length || 0) > 0, hasColors = () => product.colors.length > 1;
    const needsSize = () => product.sizeLabel === 'מידה' && hasSizes() && !options.size;
    const optionsLabel = () => hasSizes() && hasColors() ? 'אפשרויות' : hasSizes() ? (product.sizeLabel || 'גודל') : (product.optionLabel || 'צבע');
    function frame() {
      const steps = [...(product.sizes?.length || product.colors.length > 1 ? [['options', optionsLabel()]] : []), ['design', 'עיצוב'], ['summary', 'סיכום']];
      root.innerHTML = `
        <header class="dz__head">
          <button class="dz__icon" type="button" data-dz="close" aria-label="סגירת העיצוב">${icon('i-x')}</button>
          <div class="dz__title"><b>${esc(product.name)}</b><span class="dz__meta" data-dz-meta></span></div>
          <ol class="dz__steps">${steps.map(([id, label], i) => `<li data-step="${id}"><span>${i + 1}</span>${label}</li>`).join('')}</ol>
          <a class="dz__help" href="help.html#photo" target="_blank" rel="noopener" aria-label="טיפים לתמונה שתודפס יפה (נפתח בלשונית חדשה)">${icon('i-help', 'i i--sm')}<span>עזרה</span></a>
        </header>
        ${viewOnly ? `<div class="dz-viewbar" role="note"><b>${esc(config.view.label || 'תצוגת ניהול')}</b><span>${esc(config.view.note || 'כך הלקוח ראה את העיצוב. אפשר לעבור בין השלבים; שום שינוי לא נשמר.')}</span></div>` : ''}
        <div class="dz__body" data-dz-body></div>
        <footer class="dz__foot" data-dz-foot></footer>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-dz-file>`;
      $('[data-dz-file]', root).addEventListener('change', e => { addFiles([...e.target.files], pendingCell); e.target.value = ''; });
    }
    let pendingCell = null;
    function render() {
      typing = false; root.classList.remove('is-typing'); root.style.top = root.style.height = '';
      frame();
      root.dataset.step = step;
      $$('.dz__steps li', root).forEach(li => li.classList.toggle('is-on', li.dataset.step === step));
      const order = $$('.dz__steps li', root).map(li => li.dataset.step);
      $$('.dz__steps li', root).forEach(li => li.classList.toggle('is-done', step === 'added' || order.indexOf(li.dataset.step) < order.indexOf(step)));
      ({options: renderOptions, design: renderDesign, summary: renderSummary, added: renderAdded})[step]();
      const view = $('[data-dz-body] > *', root);
      if (view && prevStep && prevStep !== step) view.classList.add('dz-enter', ORDER.indexOf(step) > ORDER.indexOf(prevStep) ? 'dz-enter--fwd' : 'dz-enter--back');
      prevStep = step;
      renderChrome();
      root.focus?.();
    }
    function renderChrome() {
      const meta = $('[data-dz-meta]', root);
      if (meta) {
        const size = product.sizes?.find(s => s.id === options.size);
        meta.innerHTML = bidi([size?.label, product.colors.length > 1 ? options.color : '', currency(pricing.unitPrice(product, options, quantity))].filter(Boolean).join(' · '));
      }
      if (step === 'design') {
        const next = $('[data-dz="to-summary"]', root);
        if (next) { next.disabled = !hasDesign() || busy || uploadsRunning > 0; next.querySelector('span').textContent = uploadsRunning ? 'מעלים תמונות…' : viewOnly ? 'לסיכום' : hasDesign() ? 'לתצוגה ולהזמנה' : 'הוסיפו תמונה או טקסט'; }
        const saved = $('[data-dz-saved]', root); if (saved) saved.textContent = viewOnly ? 'תצוגת ניהול: שינויים לא נשמרים' : hasDesign() ? 'העיצוב נשמר אוטומטית' : 'אפשר להתחיל מתמונה, מטקסט או משניהם';
        const undo = $('[data-dz="undo"]', root), redo = $('[data-dz="redo"]', root);
        if (undo) undo.disabled = !history.length; if (redo) redo.disabled = !future.length;
      }
    }

    /* --- step: options --- */
    function renderOptions() {
      const sizes = product.sizes || [];
      const size = sizes.find(sz => sz.id === options.size);
      const swatchOf = c => config.swatch?.(c) || null;
      // draw each size to scale against the largest, so the difference between sizes is visible
      const longest = Math.max(...sizes.map(sz => { const a = printArea(product, sz.id, false); return Math.max(a.w, a.h); }), 1);
      const tier = (product.tiers || []).filter(t => t.min > quantity).sort((a,b) => a.min-b.min)[0];
      const unit = pricing.unitPrice(product, options, quantity);
      const title = hasSizes() && hasColors() ? `בחרו ${esc(product.sizeLabel || 'גודל')} ו${esc(product.optionLabel || 'צבע')}` : `בחרו ${esc(optionsLabel())}`;
      const picked = [hasSizes() ? `<span>${esc(product.sizeLabel || 'גודל')}: <b>${size ? bidi(size.label) : 'עוד לא נבחרה'}</b></span>` : '',
        hasColors() ? `<span>${swatchOf(options.color) ? `<i class="dz-dot" style="--c:${esc(swatchOf(options.color))}"></i>` : ''}${esc(product.optionLabel || 'צבע')}: <b>${esc(options.color)}</b></span>` : ''].filter(Boolean).join('');
      $('[data-dz-body]', root).innerHTML = `<div class="dz-options">
        <figure class="dz-options__product"><div class="dz-options__photo"><img src="${esc(product.image)}" alt="${esc(product.name)}"></div>
          <figcaption><b>${esc(product.name)}</b><span>${bidi(product.description)}</span>${picked ? `<p class="dz-options__picked">${picked}</p>` : ''}</figcaption></figure>
        <div class="dz-options__main">
          <header class="dz-options__intro"><h2>${title}</h2></header>
          ${sizes.length ? `<section>${hasColors() ? `<h3>${esc(product.sizeLabel || 'גודל')}</h3>` : ''}<div class="dz-cards">${sizes.map(sz => {
            const a = printArea(product, sz.id, false), scale = Math.max(.42, Math.max(a.w, a.h) / longest), box = 84 * scale;
            const w = Math.round(a.w >= a.h ? box : box * a.w / a.h), h = Math.round(a.w >= a.h ? box * a.h / a.w : box);
            return `<button type="button" class="dz-card" data-size="${sz.id}" aria-pressed="${sz.id === options.size}"><span class="dz-card__shape"><i style="width:${w}px;height:${h}px" class="${a.shape !== 'rect' ? 'is-' + a.shape : ''}"></i></span><b>${bidi(sz.label)}</b><em>${currency(sz.price)}</em></button>`;
          }).join('')}</div></section>` : ''}
          ${hasColors() ? `<section>${hasSizes() ? `<h3>${esc(product.optionLabel || 'צבע')}</h3>` : ''}<div class="dz-colors${product.colors.some(swatchOf) ? '' : ' dz-colors--text'}" role="group" aria-label="${esc(product.optionLabel || 'צבע')}">${product.colors.map(c => `<button type="button" class="dz-color" data-color="${esc(c)}" aria-pressed="${c === options.color}">${swatchOf(c) ? `<i class="dz-color__swatch" style="--c:${esc(swatchOf(c))}"></i>` : ''}<span>${esc(c)}</span>${icon('i-check', 'i dz-color__check')}</button>`).join('')}</div></section>` : ''}
          <div class="dz-options__buy">
            <p class="dz-options__price"><small>${quantity === 1 ? 'מחיר ליחידה' : `מחיר ליחידה בהזמנת ${quantity} יחידות`}</small><b>${currency(unit)}</b>${tier ? `<span>קונים יותר, משלמים פחות: מ-${tier.min} יחידות ${tier.off}% הנחה</span>` : ''}</p>
            <button class="dz-btn dz-btn--primary" type="button" data-dz="to-design"><span>${needsSize() ? 'בחרו מידה' : 'המשך לעיצוב'}</span>${icon('i-chev-left', 'i i--sm')}</button>
          </div>
        </div>
      </div>`;
      $('[data-dz-foot]', root).innerHTML = `<span class="dz-foot__price"><small>מחיר ליחידה</small><b>${currency(unit)}</b></span><button class="dz-btn dz-btn--primary" type="button" data-dz="to-design"><span>${needsSize() ? 'בחרו מידה' : 'המשך לעיצוב'}</span>${icon('i-chev-left', 'i i--sm')}</button>`;
    }

    /* --- step: design --- */
    let canvas, ctx, dpr = 1, cssW = 0, cssH = 0, resizeObserver;
    function renderDesign() {
      ensureCells();
      const a = area(), choices = layoutChoices(maxCells);
      $('[data-dz-body]', root).innerHTML = `<div class="dz-design">
        <div class="dz-stage" data-dz-stage>
          <div class="dz-tools">
            <button type="button" class="dz-tool" data-dz="undo" aria-label="ביטול פעולה">${icon('i-undo')}</button>
            <button type="button" class="dz-tool" data-dz="redo" aria-label="חזרה על פעולה">${icon('i-redo')}</button>
            ${a.turn ? `<button type="button" class="dz-tool dz-tool--text" data-dz="turn">${icon('i-turn')}<span>${state.turned ? 'לאורך' : 'לרוחב'}</span></button>` : ''}
          </div>
          <canvas class="dz-canvas" data-dz-canvas aria-label="אזור ההדפסה. גוררים תמונה או טקסט כדי להזיז"></canvas>
          <div class="dz-sel" data-dz-sel hidden><i class="dz-sel__stem" aria-hidden="true"></i><span class="dz-sel__h dz-sel__h--rot" data-handle="rot" aria-hidden="true"></span><span class="dz-sel__h dz-sel__h--size" data-handle="size" aria-hidden="true"></span></div>
          <div class="dz-ctx" data-dz-ctx role="toolbar" aria-label="הפריט שנבחר" hidden></div>
          ${onProduct() ? '<button type="button" class="dz-live" data-dz="mock" aria-label="איך זה ייראה על המוצר"><canvas data-dz-live width="300" height="300" aria-hidden="true"></canvas><span>על המוצר</span></button>' : ''}
          <p class="dz-stage__note" data-dz-note></p>
        </div>
        <aside class="dz-panel">
          <div class="dz-tabs" role="tablist">
            <button role="tab" type="button" data-tab="photos" aria-selected="${tab === 'photos'}">${icon('i-image')}תמונות</button>
            <button role="tab" type="button" data-tab="text" aria-selected="${tab === 'text'}">${icon('i-type')}טקסט</button>
            <button role="tab" type="button" data-tab="layout" aria-selected="${tab === 'layout'}">${icon('i-grid')}${choices.length > 1 ? 'פריסה ורקע' : 'רקע'}</button>
          </div>
          <div class="dz-panel__body" data-dz-panel></div>
        </aside>
        <div class="dz-type" data-dz-type hidden></div>
      </div>`;
      $('[data-dz-foot]', root).innerHTML = `${step === 'design' && (product.sizes?.length || product.colors.length > 1) ? `<button class="dz-btn" type="button" data-dz="to-options">${icon('i-chev-right', 'i i--sm')}<span>${esc(optionsLabel())}</span></button>` : '<span></span>'}<span></span><button class="dz-btn dz-btn--primary" type="button" data-dz="to-summary"><span>לתצוגה ולהזמנה</span>${icon('i-chev-left', 'i i--sm')}</button>`;
      canvas = $('[data-dz-canvas]', root); ctx = canvas.getContext('2d');
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(() => fitCanvas()); resizeObserver.observe($('[data-dz-stage]', root));
      fitCanvas(); bindCanvas(); renderPanel();
    }
    function fitCanvas() {
      const stage = $('[data-dz-stage]', root); if (!stage || !canvas) return;
      const a = area(), box = stage.getBoundingClientRect(), padX = box.width < 600 ? 10 : 28, padTop = typing ? 14 : 64, padBottom = typing ? 14 : 44;
      const maxW = Math.max(120, box.width - padX * 2), maxH = Math.max(typing ? 60 : 120, box.height - padTop - padBottom);
      const ratio = a.w / a.h;
      cssW = Math.min(maxW, maxH * ratio); cssH = cssW / ratio;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const t = typing && selected?.type === 'text' ? state.texts[selected.index] : null;
      let m = 1, tx = 0, ty = 0;
      if (t && String(t.text).trim()) {
        const H = 1000 * a.h / a.w, b = textBox(measure, t, 1000, H, a.shape);
        m = clamp(Math.min(box.width * .66 / (b.ex * 2 / 1000 * cssW), (box.height - 28) * .5 / (b.ey * 2 / H * cssH)), 1, 2.2);
        const room = (size, view) => size * m > view ? (size * m - view) / 2 + 12 : 0;
        tx = clamp((.5 - t.x) * cssW * m, -room(cssW, box.width), room(cssW, box.width)); ty = clamp((.5 - t.y) * cssH * m, -room(cssH, box.height), room(cssH, box.height));
      }
      zoomM = m;
      canvas.style.width = `${cssW}px`; canvas.style.height = `${cssH}px`; canvas.classList.toggle('is-shaped', a.shape !== 'rect');
      canvas.style.transform = m > 1.01 ? `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${m.toFixed(3)})` : '';
      canvas.width = Math.round(cssW * dpr * m); canvas.height = Math.round(cssH * dpr * m);
      paint();
    }
    // the small mug in the corner follows every change
    const liveSource = document.createElement('canvas');
    function renderLive() {
      liveQueued = false;
      const live = $('[data-dz-live]', root), a = area(); if (!live || !onProduct()) return;
      liveSource.width = 700; liveSource.height = Math.round(700 * a.h / a.w);
      draw(liveSource.getContext('2d'), state, a, liveSource.width, liveSource.height, images);
      if (a.wrap) drawWrap(live, liveSource, product, a, 1); else Mock().draw(live, liveSource, product, a, mockLook(1));
    }
    function paint() {
      if (step !== 'design' || !canvas) return;
      draw(ctx, state, area(), canvas.width, canvas.height, images, {dpr, selected, reveal, guides});
      placeOverlay();
      if (onProduct() && !liveQueued) { liveQueued = true; requestAnimationFrame(renderLive); }
      const a = area(), notes = [];
      if (textChecks().some(b => b.out)) notes.push('חלק מהטקסט יוצא מאזור ההדפסה');
      const checks = state.cells.slice(0, state.layout).map((c, i) => ({i, q: quality(state, a, i)})).filter(x => x.q && x.q.level !== 'good');
      const low = checks.filter(x => x.q.level === 'low'), mid = checks.filter(x => x.q.level === 'mid');
      if (low.length) notes.push(low.length === 1 ? `${state.layout > 1 ? `תמונה ${low[0].i + 1}: ` : ''}קטנה מדי לגודל הזה, עלולה לצאת מטושטשת` : `${low.length} תמונות קטנות מדי לגודל הזה`);
      if (mid.length) notes.push(mid.length === 1 ? `${state.layout > 1 ? `תמונה ${mid[0].i + 1}: ` : ''}תצא טוב, אבל לא חדה לגמרי` : `${mid.length} תמונות יצאו טוב, אבל לא חדות לגמרי`);
      const note = $('[data-dz-note]', root);
      if (note) { note.innerHTML = bidi(notes.join(' · ') || `${fmt(a.w)}×${fmt(a.h)} ס״מ`); note.classList.toggle('is-warn', low.length > 0 || notes.some(n => n.includes('יוצא'))); }
    }
    // the selected item: a box with a corner handle (size) and a handle above it (turn) for a text, and a small toolbar
    // of its own next to it; placed over the canvas on every paint, hidden while typing
    function placeOverlay() {
      const sel = $('[data-dz-sel]', root), bar = $('[data-dz-ctx]', root), stage = $('[data-dz-stage]', root); if (!sel || !bar || !canvas) return;
      const sr = stage.getBoundingClientRect(), cr = canvas.getBoundingClientRect(), k = cr.width / canvas.width;
      const t = selected?.type === 'text' ? state.texts[selected.index] : null, cell = selected?.type === 'cell' ? state.cells[selected.index] : null;
      let box = null;
      if (t && String(t.text).trim()) {
        const b = textBox(ctx, t, canvas.width, canvas.height, area().shape), pad = 8;
        box = {cx: cr.left - sr.left + t.x * cr.width, cy: cr.top - sr.top + t.y * cr.height, w: b.w * k + pad * 2, h: b.h * k + pad * 2, ex: b.ex * k + pad, ey: b.ey * k + pad, rot: t.rotate || 0};
      } else if (cell && state.photos[cell.photo]) {
        const r = cellRects(state, area(), canvas.width, canvas.height)[selected.index];
        if (r) box = {cx: cr.left - sr.left + (r.x + r.w / 2) * k, cy: cr.top - sr.top + (r.y + r.h / 2) * k, ex: r.w * k / 2, ey: r.h * k / 2, cell: true};
      }
      sel.hidden = typing || !box || box.cell;
      if (!sel.hidden) Object.assign(sel.style, {left: `${box.cx}px`, top: `${box.cy}px`, width: `${box.w}px`, height: `${box.h}px`, transform: `translate(-50%, -50%) rotate(${box.rot}deg)`});
      bar.hidden = typing || !box || !bar.innerHTML;
      if (bar.hidden) return;
      const bw = bar.offsetWidth, bh = bar.offsetHeight;
      // a text's toolbar sits above it (clear of the turn handle), or under it near the top; a photo's inside its spot, at the bottom
      let top = box.cell ? box.cy + box.ey - bh - 10 : box.cy - box.ey - 56 - bh;
      if (!box.cell && top < 54) top = box.cy + box.ey + 14; // under the text when the row of undo / redo is in the way
      bar.style.top = `${clamp(top, 8, sr.height - bh - 8)}px`; bar.style.left = `${clamp(box.cx - bw / 2, 8, Math.max(8, sr.width - bw - 8))}px`;
    }
    function renderCtx() {
      const bar = $('[data-dz-ctx]', root); if (!bar) return;
      const t = selected?.type === 'text' ? state.texts[selected.index] : null, cell = selected?.type === 'cell' ? state.cells[selected.index] : null;
      if (t && String(t.text).trim()) bar.innerHTML = `<button type="button" data-ctx="edit" aria-label="עריכת הטקסט">${icon('i-pen', 'i i--sm')}</button>
        <button type="button" data-ctx="fonts" aria-expanded="${ctxMore === 'fonts'}" aria-label="גופן"><span class="dz-ctx__aa" style="font-family:'${fontOf(t).family}'">אב</span></button>
        <button type="button" data-ctx="colors" aria-expanded="${ctxMore === 'colors'}" aria-label="צבע"><i class="dz-ctx__dot" style="--c:${t.color}"></i></button>
        <button type="button" class="dz-ctx__del" data-dz="remove-text" aria-label="מחיקת הטקסט">${icon('i-trash', 'i i--sm')}</button>
        ${ctxMore ? `<div class="dz-ctx__more">${ctxMore === 'fonts'
          ? FONTS.map(f => `<button type="button" data-font="${f.id}" aria-pressed="${t.font === f.id}" style="font-family:'${f.family}';font-weight:${f.weight}">${esc(f.name)}</button>`).join('')
          : COLORS.map(c => `<button type="button" class="dz-ctx__sw" data-color-text="${c}" aria-pressed="${t.color === c}" style="--c:${c}" aria-label="צבע ${c}"></button>`).join('')}</div>` : ''}`;
      else if (cell && state.photos[cell.photo]) bar.innerHTML = `<button type="button" data-dz="replace" aria-label="החלפת התמונה">${icon('i-upload', 'i i--sm')}</button>
        <button type="button" data-dz="rotate" aria-label="סיבוב התמונה">${icon('i-rotate', 'i i--sm')}</button>
        <button type="button" data-dz="fit" aria-pressed="${cell.fit === 'fit'}" aria-label="${cell.fit === 'fit' ? 'מילוי המשבצת' : 'התמונה כולה'}">${icon('i-crop', 'i i--sm')}</button>
        <button type="button" class="dz-ctx__del" data-dz="remove-photo" aria-label="הסרת התמונה מהעיצוב">${icon('i-trash', 'i i--sm')}</button>`;
      else bar.innerHTML = '';
      placeOverlay();
    }

    /* --- typing on a phone: a bar on the keyboard (fonts, colours, the words), the print zoomed in on the text --- */
    function startTyping(selectAll = false) {
      const t = selected?.type === 'text' ? state.texts[selected.index] : null; if (!t) return;
      if (!phoneUI.matches) { const input = $('[data-dz-text]', root); if (input) { input.focus(); if (selectAll) input.select(); else input.setSelectionRange(input.value.length, input.value.length); } return; }
      const bar = $('[data-dz-type]', root); if (!bar) return;
      typing = true; ctxMore = ''; root.classList.add('is-typing');
      bar.hidden = false;
      bar.innerHTML = `<div class="dz-type__row">${FONTS.map(f => `<button type="button" class="dz-type__font" data-font="${f.id}" aria-pressed="${t.font === f.id}" style="font-family:'${f.family}';font-weight:${f.weight}">${esc(f.name)}</button>`).join('')}<i class="dz-type__sep" aria-hidden="true"></i>${COLORS.map(c => `<button type="button" class="dz-type__sw" data-color-text="${c}" aria-pressed="${t.color === c}" style="--c:${c}" aria-label="צבע ${c}"></button>`).join('')}</div>
        <div class="dz-type__edit"><textarea class="dz-input" data-dz-typein rows="1" maxlength="80" dir="auto" enterkeyhint="done" aria-label="הטקסט"></textarea><button type="button" class="dz-btn dz-btn--primary" data-dz="type-done">סיום</button></div>`;
      const input = $('[data-dz-typein]', bar); input.value = t.text;
      input.focus({preventScroll: true});
      if (selectAll) input.select(); else { const n = input.value.length; input.setSelectionRange(n, n); }
      grow(input); fitRoot(); fitCanvas();
    }
    function stopTyping() {
      if (!typing) return;
      typing = false; root.classList.remove('is-typing'); root.style.top = root.style.height = '';
      const bar = $('[data-dz-type]', root); if (bar) { bar.hidden = true; bar.innerHTML = ''; }
      // a text emptied while typing goes away
      const i = selected?.type === 'text' ? selected.index : -1;
      if (i >= 0 && state.texts[i] && !String(state.texts[i].text).trim()) { commitBefore(); state.texts.splice(i, 1); selected = null; changed(); }
      fitCanvas(); renderPanel();
    }
    function syncTypeBar() {
      const t = selected?.type === 'text' ? state.texts[selected.index] : null, bar = $('[data-dz-type]', root); if (!t || !bar || !typing) return;
      $$('[data-font]', bar).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.font === t.font)));
      $$('[data-color-text]', bar).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.colorText === t.color)));
    }
    const grow = el => { el.style.height = 'auto'; el.style.height = `${Math.min(96, el.scrollHeight + 2)}px`; };

    // text layout measured on a fixed-size canvas, so checks do not depend on the screen
    const measure = document.createElement('canvas').getContext('2d');
    const textChecks = () => { const a = area(), W = 1000, H = 1000 * a.h / a.w; return state.texts.filter(t => String(t.text).trim()).map(t => ({...textBox(measure, t, W, H, a.shape), text: t.text})); };
    // keep a text block inside the print area whenever its words, size or font change
    function fitInside(t) {
      if (!t || !String(t.text).trim()) return;
      const a = area(), W = 1000, H = 1000 * a.h / a.w, b = textBox(measure, t, W, H, a.shape), hw = b.ex / W + .02, hh = b.ey / H + .02;
      t.x = clamp(t.x, Math.min(.5, hw), Math.max(.5, 1 - hw)); t.y = clamp(t.y, Math.min(.5, hh), Math.max(.5, 1 - hh));
    }
    function textWarning(t) {
      if (!t || !String(t.text).trim()) return '';
      const a = area(), b = textBox(measure, t, 1000, 1000 * a.h / a.w, a.shape);
      return [b.out ? 'חלק מהטקסט יוצא מאזור ההדפסה. גררו אותו פנימה.' : '', b.shrunk ? 'הטקסט ארוך, אז הקטנו אותו כדי שייכנס.' : '', EMOJI.test(t.text) ? 'אימוג׳י מודפסים כפי שהם נראים במכשיר שלכם, ועשויים להיראות אחרת.' : ''].filter(Boolean).join(' ');
    }
    const fmt = n => String(Math.round(n * 10) / 10);

    let mockRun = 0;
    function openMock() {
      const stage = $('[data-dz-stage]', root); if (!stage || !onProduct()) return;
      if (typing) stopTyping();
      const a = area(), box = stage.getBoundingClientRect(), size = Math.round(Math.min(box.width, box.height - 70) * Math.min(2, window.devicePixelRatio || 1));
      const view = document.createElement('div'); view.className = 'dz-mockview'; view.dataset.dzMockview = '';
      view.innerHTML = `<canvas width="${size}" height="${size}" role="img" aria-label="העיצוב על ${esc(product.name)}"></canvas><button type="button" class="dz-btn" data-dz="mock-close">${icon('i-pen', 'i i--sm')}<span>חזרה לעריכה</span></button>`;
      stage.append(view); stage.classList.add('is-mock');
      const src = document.createElement('canvas'); src.width = 1000; src.height = Math.round(1000 * a.h / a.w);
      draw(src.getContext('2d'), state, a, src.width, src.height, images);
      const cv = $('canvas', view), run = ++mockRun, paintAt = p => a.wrap ? drawWrap(cv, src, product, a, p) : Mock().draw(cv, src, product, a, mockLook(p));
      if (reduced) return paintAt(1);
      const t0 = performance.now(), hold = 160, dur = 900;
      const tick = now => { if (run !== mockRun || !cv.isConnected) return; const p = clamp((now - t0 - hold) / dur, 0, 1); paintAt(p); if (p < 1) requestAnimationFrame(tick); };
      paintAt(0); requestAnimationFrame(tick);
      $('[data-dz="mock-close"]', view).focus({preventScroll: true});
    }
    function closeMock() { mockRun++; $('[data-dz-mockview]', root)?.remove(); $('[data-dz-stage]', root)?.classList.remove('is-mock'); $('[data-dz="mock"]', root)?.focus({preventScroll: true}); }

    /* --- canvas interaction: drag photos and texts, pinch or wheel to zoom --- */
    function bindCanvas() {
      const pointers = new Map();
      let drag = null, moved = false;
      const local = e => { const r = canvas.getBoundingClientRect(); return {x: (e.clientX - r.left) / r.width * canvas.width, y: (e.clientY - r.top) / r.height * canvas.height}; };
      function hit(pt) {
        const W = canvas.width, H = canvas.height;
        for (let i = state.texts.length - 1; i >= 0; i--) {
          const t = state.texts[i]; if (!t.text.trim()) continue;
          // the point turned back into the text's own frame, so a turned text is hit where it is drawn
          const b = textBox(ctx, t, W, H, area().shape), pad = 10 * dpr, turn = -(t.rotate || 0) * Math.PI / 180, dx = pt.x - t.x * W, dy = pt.y - t.y * H;
          if (Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn)) <= b.w / 2 + pad && Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn)) <= b.h / 2 + pad) return {type: 'text', index: i};
        }
        const rects = cellRects(state, area(), W, H);
        const i = rects.findIndex(r => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h);
        return i >= 0 ? {type: 'cell', index: i} : null;
      }
      canvas.addEventListener('pointerdown', e => {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, local(e));
        if (pointers.size === 2 && drag) { const [p1, p2] = [...pointers.values()]; drag.pinch = Math.hypot(p1.x - p2.x, p1.y - p2.y); drag.startZoom = drag.target.type === 'cell' ? state.cells[drag.target.index].zoom : state.texts[drag.target.index].size; return; }
        const target = hit(local(e)); moved = false;
        if (typing && target?.type !== 'text') stopTyping();
        if (!target) { selected = null; ctxMore = ''; paint(); renderPanel(); return; }
        const again = selected?.type === target.type && selected.index === target.index;
        if (!again) ctxMore = '';
        selected = target; tab = target.type === 'text' ? 'text' : 'photos';
        // typing, a tap on another text moves the bar to it
        if (typing && !again) { const input = $('[data-dz-typein]', root); if (input) { input.value = state.texts[target.index].text; grow(input); } syncTypeBar(); fitCanvas(); }
        const start = local(e), item = target.type === 'text' ? state.texts[target.index] : state.cells[target.index];
        drag = {target, start, x: item.x || 0, y: item.y || 0, snapshot: JSON.stringify(state), again};
        $('[data-dz-stage]', root).classList.add('is-dragging');
        paint(); renderPanel();
      });
      canvas.addEventListener('pointermove', e => {
        if (!pointers.has(e.pointerId) || !drag) return;
        pointers.set(e.pointerId, local(e));
        const W = canvas.width, H = canvas.height;
        if (pointers.size === 2 && drag.pinch) {
          const [p1, p2] = [...pointers.values()], factor = Math.hypot(p1.x - p2.x, p1.y - p2.y) / drag.pinch;
          if (drag.target.type === 'cell') setZoom(drag.target.index, drag.startZoom * factor, false); else state.texts[drag.target.index].size = clamp(drag.startZoom * factor, .03, .6);
          moved = true; paint(); return;
        }
        const pt = local(e), dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        if (Math.abs(dx) + Math.abs(dy) > 3 * dpr) moved = true;
        guides = [];
        if (drag.target.type === 'text') {
          // a text snaps to the centre lines of the print and to other texts' centres, and a guide shows it
          const t = state.texts[drag.target.index], bx = textBox(ctx, t, W, H, area().shape), hw = bx.ex / W, hh = bx.ey / H, near = 7 * dpr;
          const others = state.texts.filter((o, i) => i !== drag.target.index && String(o.text).trim());
          let nx = drag.x + dx / W, ny = drag.y + dy / H;
          const sx = [.5, ...others.map(o => o.x)].sort((p, q) => Math.abs(nx - p) - Math.abs(nx - q))[0], sy = [.5, ...others.map(o => o.y)].sort((p, q) => Math.abs(ny - p) - Math.abs(ny - q))[0];
          if (Math.abs(nx - sx) * W < near) { nx = sx; guides.push({x: sx}); }
          if (Math.abs(ny - sy) * H < near) { ny = sy; guides.push({y: sy}); }
          t.x = clamp(nx, Math.min(.5, hw), Math.max(.5, 1 - hw)); t.y = clamp(ny, Math.min(.5, hh), Math.max(.5, 1 - hh));
        }
        else {
          const cell = state.cells[drag.target.index], photo = state.photos[cell.photo];
          if (!photo) return;
          const r = cellRects(state, area(), W, H)[drag.target.index], near = 7 * dpr;
          cell.x = drag.x + dx / r.w; cell.y = drag.y + dy / r.h; clampCell(cell, photo, r);
          // a photo snaps back to the middle of its spot
          if (cell.x && Math.abs(cell.x) * r.w < near) { cell.x = 0; guides.push({x: (r.x + r.w / 2) / W, from: r.y / H, to: (r.y + r.h) / H}); }
          if (cell.y && Math.abs(cell.y) * r.h < near) { cell.y = 0; guides.push({y: (r.y + r.h / 2) / H, from: r.x / W, to: (r.x + r.w) / W}); }
        }
        const snapKey = guides.map(g => g.x ?? `y${g.y}`).join();
        if (snapKey && snapKey !== drag.snapKey) navigator.vibrate?.(6);
        drag.snapKey = snapKey;
        paint();
      });
      const end = e => {
        pointers.delete(e.pointerId);
        if (pointers.size || !drag) return;
        $('[data-dz-stage]', root)?.classList.remove('is-dragging');
        guides = [];
        if (moved) { history.push(drag.snapshot); if (history.length > 40) history.shift(); future.length = 0; changed(); paint(); }
        else if (drag.target.type === 'cell' && !state.photos[state.cells[drag.target.index].photo]) pickFor(drag.target.index);
        // a second tap on a text opens it for typing (on the click that follows, so a phone opens its keyboard)
        else if (drag.target.type === 'text' && drag.again && !typing) { typeOnClick = true; paint(); }
        else paint();
        drag = null;
      };
      canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('mousedown', e => { if (typing) e.preventDefault(); });
      let typeOnClick = false;
      canvas.addEventListener('click', () => { if (typeOnClick) { typeOnClick = false; startTyping(); } });
      // the handles: the corner one sizes the text from its centre, the top one turns it (snapping to straight angles)
      const sel = $('[data-dz-sel]', root);
      let handle = null;
      sel.addEventListener('pointerdown', e => {
        const h = e.target.closest('[data-handle]'); if (!h || selected?.type !== 'text') return;
        e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
        const t = state.texts[selected.index], cr = canvas.getBoundingClientRect(), c = {x: cr.left + t.x * cr.width, y: cr.top + t.y * cr.height};
        handle = {kind: h.dataset.handle, c, snapshot: JSON.stringify(state), size: t.size, rot: t.rotate || 0, d0: Math.max(8, Math.hypot(e.clientX - c.x, e.clientY - c.y)), a0: Math.atan2(e.clientY - c.y, e.clientX - c.x), moved: false, snapped: false};
        $('[data-dz-stage]', root).classList.add('is-dragging');
      });
      sel.addEventListener('pointermove', e => {
        if (!handle || selected?.type !== 'text') return;
        const t = state.texts[selected.index]; handle.moved = true;
        if (handle.kind === 'size') t.size = clamp(handle.size * Math.hypot(e.clientX - handle.c.x, e.clientY - handle.c.y) / handle.d0, .03, .6);
        else {
          let deg = handle.rot + (Math.atan2(e.clientY - handle.c.y, e.clientX - handle.c.x) - handle.a0) * 180 / Math.PI;
          deg = ((deg % 360) + 540) % 360 - 180;
          const straight = Math.round(deg / 90) * 90, snap = Math.abs(deg - straight) < 5;
          if (snap) deg = straight === -180 ? 180 : straight;
          if (snap && !handle.snapped) navigator.vibrate?.(6);
          handle.snapped = snap; t.rotate = Math.round(deg * 10) / 10;
        }
        fitInside(t); paint();
      });
      const handleEnd = () => {
        if (!handle) return;
        $('[data-dz-stage]', root).classList.remove('is-dragging');
        if (handle.moved) { history.push(handle.snapshot); if (history.length > 40) history.shift(); future.length = 0; changed(); renderPanel(); }
        handle = null; paint();
      };
      sel.addEventListener('pointerup', handleEnd); sel.addEventListener('pointercancel', handleEnd);
      canvas.addEventListener('wheel', e => {
        if (!selected) return; e.preventDefault();
        const f = Math.exp(-e.deltaY * .0015);
        if (selected.type === 'cell') setZoom(selected.index, state.cells[selected.index].zoom * f);
        else { state.texts[selected.index].size = clamp(state.texts[selected.index].size * f, .03, .6); paint(); clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, 400); }
      }, {passive: false});
      // keyboard: arrows move the selected photo or text, + and - resize it
      canvas.tabIndex = 0;
      canvas.addEventListener('keydown', e => {
        if (!selected) return;
        const step = e.shiftKey ? .05 : .01, moves = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
        if (moves[e.key]) {
          e.preventDefault(); const [dx, dy] = moves[e.key];
          if (selected.type === 'text') { const t = state.texts[selected.index]; t.x = clamp(t.x + dx, 0, 1); t.y = clamp(t.y + dy, 0, 1); }
          else { const cell = state.cells[selected.index], photo = state.photos[cell.photo]; if (!photo) return; cell.x = (cell.x || 0) + dx * 2; cell.y = (cell.y || 0) + dy * 2; clampCell(cell, photo, cellRects(state, area(), canvas.width, canvas.height)[selected.index]); }
          paint(); clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, 400);
        } else if ((e.key === '[' || e.key === ']') && selected.type === 'text') {
          e.preventDefault(); const t = state.texts[selected.index]; t.rotate = clamp(Math.round((t.rotate || 0) + (e.key === ']' ? 5 : -5)), -180, 180); fitInside(t);
          paint(); clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, 400);
        } else if (e.key === '+' || e.key === '=' || e.key === '-') {
          e.preventDefault(); const f = e.key === '-' ? 1 / 1.08 : 1.08;
          if (selected.type === 'cell') setZoom(selected.index, state.cells[selected.index].zoom * f);
          else { state.texts[selected.index].size = clamp(state.texts[selected.index].size * f, .03, .6); paint(); clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, 400); }
        }
      });
      canvas.addEventListener('focus', () => { if (!selected) { const i = state.cells.findIndex((c, k) => k < state.layout && state.photos[c.photo]); selected = i >= 0 ? {type: 'cell', index: i} : state.texts.length ? {type: 'text', index: 0} : null; paint(); renderPanel(); } });
      canvas.addEventListener('dragover', e => e.preventDefault());
      canvas.addEventListener('drop', e => { e.preventDefault(); const t = hit(local(e)); addFiles([...e.dataTransfer.files], t?.type === 'cell' ? t.index : null); });
    }
    let wheelTimer;
    function setZoom(index, zoom, record = true) {
      const cell = state.cells[index], photo = state.photos[cell.photo]; if (!photo) return;
      cell.zoom = clamp(zoom, cell.fit === 'fit' ? .4 : 1, 4);
      clampCell(cell, photo, cellRects(state, area(), canvas.width, canvas.height)[index]);
      paint(); syncZoom();
      if (record) { clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, 400); }
    }
    function syncZoom() { const range = $('[data-dz-zoom]', root); if (range && selected?.type === 'cell') range.value = state.cells[selected.index].zoom; }

    /* --- photos --- */
    function pickFor(index) { pendingCell = index; $('[data-dz-file]', root).click(); }
    async function addFiles(files, cellIndex) {
      files = files.filter(f => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type));
      if (!files.length) { config.toast?.('אפשר להעלות תמונות JPG, PNG או WebP'); return; }
      const room = MAX_PHOTOS - state.photos.length;
      if (room <= 0) { config.toast?.(`אפשר עד ${MAX_PHOTOS} תמונות בעיצוב אחד`); return; }
      const snapshot = JSON.stringify(state);
      files = files.slice(0, room);
      const added = [];
      for (const file of files) {
        if (file.size > 25 * 1024 * 1024) { config.toast?.(`${file.name}: עד 25MB לתמונה`); continue; }
        const local = URL.createObjectURL(file), key = 'local-' + Math.random().toString(36).slice(2);
        const dims = await new Promise(res => { const img = new Image(); img.onload = () => res({w: img.naturalWidth, h: img.naturalHeight, img}); img.onerror = () => res(null); img.src = local; });
        if (!dims) { config.toast?.(`${file.name}: לא ניתן לקרוא את התמונה`); continue; }
        images.set(key, dims.img);
        const photo = {key, local, w: dims.w, h: dims.h, name: file.name, file};
        state.photos.push(photo); added.push(state.photos.length - 1);
      }
      if (!added.length) return;
      // fill the chosen cell first, then empty cells in order
      const targets = [];
      if (cellIndex != null && cellIndex < state.layout) targets.push(cellIndex);
      state.cells.forEach((c, i) => { if (i < state.layout && !state.photos[c.photo] && !targets.includes(i)) targets.push(i); });
      const replacing = !targets.length;
      if (replacing) targets.push(selected?.type === 'cell' ? selected.index : Math.max(0, state.cells.findIndex((c, i) => i < state.layout && state.photos[c.photo])));
      added.forEach((p, n) => { const i = targets[n]; if (i == null) return; Object.assign(state.cells[i], {photo: p, x: 0, y: 0, zoom: 1, rotate: 0}); });
      if (replacing || (cellIndex != null && JSON.parse(snapshot).cells[cellIndex]?.photo >= 0)) config.toast?.('התמונה הוחלפה', {label: 'ביטול', run: () => $('[data-dz="undo"]', root)?.click()});
      if (!selected && targets.length) selected = {type: 'cell', index: targets[0]};
      history.push(snapshot); future.length = 0;
      paint(); renderPanel(); changed(); startReveal(targets[0] ?? -1);
      for (const index of added) await sendPhoto(state.photos[index]);
    }
    async function sendPhoto(photo) {
      uploadsRunning++; renderChrome(); renderPanel();
      try { photo.ref = await upload(photo.file); delete photo.file; config.rememberPhoto?.({ref: photo.ref, w: photo.w, h: photo.h, name: photo.name}); changed(); }
      catch (error) {
        config.toast?.(error.message || 'העלאת התמונה נכשלה');
        const index = state.photos.indexOf(photo);
        state.cells.forEach(c => { if (c.photo === index) c.photo = -1; else if (c.photo > index) c.photo--; });
        state.photos.splice(index, 1); paint();
      } finally { uploadsRunning--; renderChrome(); renderPanel(); }
    }

    /* --- side panel --- */
    function renderPanel() {
      const body = $('[data-dz-panel]', root); if (!body) return;
      $$('[data-tab]', root).forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
      if (tab === 'photos') body.innerHTML = photosPanel();
      if (tab === 'text') body.innerHTML = textPanel();
      if (tab === 'layout') body.innerHTML = layoutPanel();
      renderCtx(); syncTypeBar();
      renderChrome();
    }
    function photosPanel() {
      const cellIndex = selected?.type === 'cell' ? selected.index : state.cells.findIndex((c, i) => i < state.layout && state.photos[c.photo]);
      const cell = state.cells[cellIndex], photo = cell && state.photos[cell.photo], q = cellIndex >= 0 ? quality(state, area(), cellIndex) : null;
      const used = new Set(state.cells.slice(0, state.layout).map(c => c.photo));
      return `
        <button type="button" class="dz-upload" data-dz="pick">${icon('i-upload')}<span><b>${state.photos.length ? 'הוספת תמונות' : 'העלאת תמונה'}</b></span></button>
        ${!state.photos.length && !state.texts.length ? `<button type="button" class="dz-upload dz-upload--text" data-dz="add-text">${icon('i-type')}<span><b>התחלה עם טקסט</b></span></button>` : ''}
        ${uploadsRunning ? `<p class="dz-progress" role="status"><img class="dz-progress__r" src="assets/brand/loader.svg" alt="" width="18" height="20">מעלים ${uploadsRunning === 1 ? 'תמונה' : `${uploadsRunning} תמונות`}…</p>` : ''}
        ${state.photos.length ? `<div class="dz-library">${state.photos.map((p, i) => `<button type="button" class="dz-thumb${used.has(i) ? ' is-used' : ''}" data-photo="${i}" aria-label="הצבת תמונה ${i + 1}${state.layout > 1 ? ' במשבצת המסומנת' : ''}"><img src="${esc(p.local || fileUrl(p.ref))}" alt="">${p.ref ? '' : '<span class="dz-thumb__busy"></span>'}</button>`).join('')}</div>` : ''}
        ${recentList().length ? `<p class="dz-label">תמונות שהעליתם לאחרונה</p><div class="dz-library dz-library--recent">${recentList().map((r, i) => `<button type="button" class="dz-thumb" data-recent="${i}" aria-label="שימוש בתמונה ${esc(r.name || i + 1)}"><img src="${esc(fileUrl(r.ref))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
        ${photo ? `<div class="dz-group">
          <p class="dz-label">${state.layout > 1 ? `משבצת ${cellIndex + 1}` : 'התמונה'}${q ? `<span class="dz-q dz-q--${q.level}"><span class="dz-meter" aria-hidden="true"><i></i><i></i><i></i></span>${{good: 'חדה, מתאימה להדפסה', mid: 'תצא טוב, לא חדה לגמרי', low: 'קטנה מדי לגודל הזה'}[q.level]}</span>` : ''}</p>
          <label class="dz-range">${icon('i-zoom-out', 'i i--sm')}<input type="range" min="${cell.fit === 'fit' ? .4 : 1}" max="4" step="0.01" value="${cell.zoom}" data-dz-zoom aria-label="הגדלה">${icon('i-zoom-in', 'i i--sm')}</label>
          <div class="dz-row">
            <button type="button" class="dz-mini" data-dz="rotate">${icon('i-rotate', 'i i--sm')}סיבוב</button>
            <button type="button" class="dz-mini" data-dz="fit" aria-pressed="${cell.fit === 'fit'}">${cell.fit === 'fit' ? 'מילוי המשבצת' : 'התמונה כולה'}</button>
            <button type="button" class="dz-mini" data-dz="center">מרכוז</button>
            <button type="button" class="dz-mini dz-mini--danger" data-dz="remove-photo" aria-label="הסרת התמונה מהעיצוב">${icon('i-trash', 'i i--sm')}</button>
          </div>
          ${q && q.level !== 'good' ? `<div class="dz-warn"><button type="button" class="dz-mini" data-dz="replace">${icon('i-upload', 'i i--sm')}החלפת התמונה</button></div>` : ''}
        </div>` : ''}`;
    }
    function textPanel() {
      const t = selected?.type === 'text' ? state.texts[selected.index] : null;
      return `
        ${state.texts.length ? `<div class="dz-texts">${state.texts.map((x, i) => `<button type="button" class="dz-textitem" data-text="${i}" aria-pressed="${selected?.type === 'text' && selected.index === i}"><span style="font-family:'${fontOf(x).family}'">${esc(x.text.trim() || 'טקסט ריק')}</span></button>`).join('')}</div>` : ''}
        <button type="button" class="dz-upload dz-upload--text" data-dz="add-text">${icon('i-plus')}<span><b>הוספת טקסט</b></span></button>
        ${t ? `<div class="dz-group">
          <label class="dz-label" for="dz-text">הטקסט</label>
          <textarea id="dz-text" class="dz-input" rows="2" maxlength="80" dir="auto" data-dz-text aria-describedby="dz-count">${esc(t.text)}</textarea>
          <small class="dz-count" id="dz-count" data-dz-count>${t.text.length}/80</small>
          <p class="dz-warn" data-dz-textwarn${textWarning(t) ? '' : ' hidden'}>${esc(textWarning(t))}</p>
          <p class="dz-label">גופן</p>
          <div class="dz-fonts">${FONTS.map(f => `<button type="button" class="dz-font" data-font="${f.id}" aria-pressed="${t.font === f.id}" style="font-family:'${f.family}';font-weight:${f.weight}"><span>${esc(t.text.trim().slice(0, 14) || 'שלום')}</span><small>${f.name}</small></button>`).join('')}</div>
          <p class="dz-label">צבע</p>
          <div class="dz-swatches">${COLORS.map(c => `<button type="button" class="dz-swatch" data-color-text="${c}" aria-pressed="${t.color === c}" style="--c:${c}" aria-label="צבע ${c}"></button>`).join('')}</div>
          <p class="dz-label">גודל</p>
          <label class="dz-range">${icon('i-type', 'i i--xs')}<input type="range" min="0.03" max="0.45" step="0.005" value="${t.size}" data-dz-size aria-label="גודל הטקסט">${icon('i-type', 'i i--sm')}</label>
          <p class="dz-label">סיבוב</p>
          <label class="dz-range">${icon('i-undo', 'i i--xs')}<input type="range" min="-180" max="180" step="1" value="${Math.round(t.rotate || 0)}" data-dz-rot aria-label="סיבוב הטקסט">${icon('i-redo', 'i i--xs')}</label>
          <p class="dz-label">הדגשה</p>
          <div class="dz-row">${EFFECTS.map(([id, label]) => `<button type="button" class="dz-mini" data-effect="${id}" aria-pressed="${(t.effect || 'none') === id}">${label}</button>`).join('')}<button type="button" class="dz-mini dz-mini--danger" data-dz="remove-text" aria-label="מחיקת הטקסט">${icon('i-trash', 'i i--sm')}</button></div>
        </div>` : ''}
        <p class="dz-label">משפטים מוכנים</p>
        <div class="dz-phrases">${PHRASES.map(p => `<button type="button" class="dz-phrase" data-phrase="${esc(p)}">${esc(p)}</button>`).join('')}</div>`;
    }
    function layoutPanel() {
      const choices = layoutChoices(maxCells), a = area();
      return `
        ${choices.length > 1 ? `<p class="dz-label">כמה תמונות</p><div class="dz-layouts">${choices.map(n => `<button type="button" class="dz-layout" data-layout="${n}" aria-pressed="${state.layout === n}" aria-label="${n === 1 ? 'תמונה אחת' : `${n} תמונות`}"><svg viewBox="0 0 ${Math.round(40 * Math.min(2, a.w / a.h))} 40">${layoutCells(n, a.w / a.h >= 1.6).map(([x, y, w, h]) => `<rect x="${x * 40 * Math.min(2, a.w / a.h) + 1}" y="${y * 40 + 1}" width="${w * 40 * Math.min(2, a.w / a.h) - 2}" height="${h * 40 - 2}" rx="2"/>`).join('')}</svg><span>${n}</span></button>`).join('')}</div>` : ''}
        ${a.turn ? `<p class="dz-label">כיוון</p><div class="dz-row"><button type="button" class="dz-mini" data-orient="0" aria-pressed="${!state.turned}">${product.print.w < product.print.h ? 'לאורך' : 'לרוחב'}</button><button type="button" class="dz-mini" data-orient="1" aria-pressed="${state.turned}">${product.print.w < product.print.h ? 'לרוחב' : 'לאורך'}</button></div>` : ''}
        <p class="dz-label">צבע רקע</p>
        <div class="dz-swatches">${BACKGROUNDS.map(c => `<button type="button" class="dz-swatch" data-bg="${c}" aria-pressed="${state.bg === c}" style="--c:${c}" aria-label="רקע ${c}"></button>`).join('')}</div>
        <p class="dz-label">שטח ההדפסה <bdi dir="ltr">${fmt(a.w)}×${fmt(a.h)}</bdi> ס״מ</p>`;
    }

    /* --- step: summary --- */
    async function exportDesign() {
      const key = JSON.stringify({s: saveable(), o: options});
      if (exported && exportKey === key) return exported;
      await loadFonts();
      await Promise.all(state.photos.map(p => { const img = photoImage(p); return img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }); }));
      const a = area(), longest = Math.min(3000, Math.round(Math.max(a.w, a.h) / 2.54 * 300));
      const W = Math.round(a.w >= a.h ? longest : longest * a.w / a.h), H = Math.round(a.w >= a.h ? longest * a.h / a.w : longest);
      const out = document.createElement('canvas'); out.width = W; out.height = H;
      const octx = out.getContext('2d');
      draw(octx, state, a, W, H, images);
      // JPEG has no transparency: put white behind round and heart shapes
      octx.globalCompositeOperation = 'destination-over'; octx.fillStyle = '#FFFFFF'; octx.fillRect(0, 0, W, H);
      const blob = await new Promise(res => out.toBlob(res, 'image/jpeg', .92));
      const file = new File([blob], `עיצוב-${product.sku || product.id}.jpg`, {type: 'image/jpeg'});
      const ref = await upload(file);
      exported = {ref, url: URL.createObjectURL(blob), w: W, h: H, canvas: out, blob};
      exportKey = key;
      return exported;
    }
    async function toSummary() {
      if (!hasDesign() || busy) return;
      if (needsSize()) { step = 'options'; return render(); }
      if (pendingUploads()) { config.toast?.('רגע, התמונות עוד עולות'); return; }
      busy = true; renderChrome();
      const btn = $('[data-dz="to-summary"]', root); if (btn) btn.querySelector('span').textContent = 'מכינים תצוגה…';
      try { await exportDesign(); step = 'summary'; render(); }
      catch (error) { config.toast?.(error.message || 'לא הצלחנו להכין את העיצוב. נסו שוב'); }
      finally { busy = false; renderChrome(); }
    }
    function mockup() {
      const a = area(), src = esc(exported.url);
      if (onProduct()) return `<div class="dz-mock dz-mock--wrap"><canvas data-dz-mock width="760" height="760" role="img" aria-label="העיצוב על ${esc(product.name)}"></canvas></div>`;
      return `<div class="dz-mock dz-mock--flat${a.shape !== 'rect' ? ' is-' + a.shape : ''}"><img src="${src}" alt="העיצוב שלכם"></div>`;
    }
    // the flat print curls onto the mug: the moment the customer sees the real thing
    function mountMockup(back = false) {
      const cv = $('[data-dz-mock]', root), a = area(); if (!cv || !exported?.canvas) return;
      if (back) { const src = exported.canvas, s = document.createElement('canvas'), off = Math.round(src.width / 2); s.width = src.width; s.height = src.height; const g = s.getContext('2d'); g.drawImage(src, -off, 0); g.drawImage(src, src.width - off, 0); drawWrap(cv, s, product, a, 1); return; }
      const src = a.wrap ? exported.canvas : shaped(exported.canvas, a), paintAt = p => a.wrap ? drawWrap(cv, src, product, a, p) : Mock().draw(cv, src, product, a, mockLook(p));
      if (reduced) { paintAt(1); return; }
      const t0 = performance.now(), hold = 260, run = 900;
      const tick = now => { const p = Math.min(1, Math.max(0, (now - t0 - hold) / run)); paintAt(p); if (p < 1 && cv.isConnected) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
    async function shareDraft() {
      if (!exported?.blob) return;
      const file = new File([exported.blob], `${product.name}.jpg`, {type: 'image/jpeg'});
      const text = `מה דעתכם על העיצוב שהכנתי ל${product.name}?`;
      if (navigator.canShare?.({files: [file]})) { try { await navigator.share({files: [file], text}); } catch { /* the customer closed the share sheet */ } return; }
      // computers: save the picture and open WhatsApp with the message ready
      const a = document.createElement('a'); a.href = exported.url; a.download = file.name; document.body.append(a); a.click(); a.remove();
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} (התמונה נשמרה במחשב, צרפו אותה להודעה)`)}`, '_blank', 'noopener');
    }
    function renderSummary() {
      const a = area(), addonProducts = (product.addons || []).map(id => config.productById(id)).filter(Boolean);
      const warnings = state.cells.slice(0, state.layout).map((c, i) => quality(state, a, i)).filter(q => q && q.level !== 'good');
      const ladder = pricing.ladder(product, options);
      $('[data-dz-body]', root).innerHTML = `<div class="dz-summary">
        <div class="dz-summary__preview">
          <div class="dz-views" role="group" aria-label="תצוגה">${a.wrap ? '<button type="button" data-view="mock" aria-pressed="true">מקדימה</button><button type="button" data-view="back" aria-pressed="false">מאחור</button><button type="button" data-view="flat" aria-pressed="false">קובץ ההדפסה</button>' : mockKind ? '<button type="button" data-view="mock" aria-pressed="true">על המוצר</button><button type="button" data-view="flat" aria-pressed="false">קובץ ההדפסה</button>' : ''}</div>
          <div data-dz-preview>${mockup()}</div>
          ${viewOnly ? '' : `<button type="button" class="dz-share" data-dz="share">${icon('i-whatsapp', 'i i--sm')}שליחה לחוות דעת</button>`}
        </div>
        <div class="dz-summary__side">
          <h2>${viewOnly ? 'העיצוב שהלקוח אישר' : 'בדקו את העיצוב'}</h2>
          <ul class="dz-checks">
            <li class="${warnings.length ? 'is-warn' : 'is-ok'}">${warnings.length ? `${warnings.length === 1 ? 'תמונה אחת באיכות' : `${warnings.length} תמונות באיכות`} ${warnings.some(w => w.level === 'low') ? 'נמוכה' : 'גבולית'} לגודל ההדפסה` : 'איכות התמונות מתאימה לגודל ההדפסה'}</li>
            ${(() => { const tc = textChecks(); if (tc.some(b => b.out)) return '<li class="is-warn">חלק מהטקסט יוצא מאזור ההדפסה. חזרו לעריכה וגררו אותו פנימה</li>'; if (tc.some(b => b.shrunk)) return '<li class="is-info">הטקסט הוקטן כדי להיכנס לשטח ההדפסה. בדקו שהוא עדיין קריא</li>'; return ''; })()}
          </ul>
          ${ladder.length > 1 ? `<p class="dz-label">מחיר ליחידה לפי כמות</p><div class="dz-ladder">${ladder.map(s => `<button type="button" data-qty="${s.min}" aria-pressed="${quantity >= s.min && (s.max === null || quantity <= s.max)}"><span>${s.max ? `<bdi dir="ltr">${s.min}–${s.max}</bdi>` : `מ־${s.min}`}</span><b>${currency(s.price)}</b></button>`).join('')}</div>` : ''}
          <div class="dz-qty"><span class="dz-label">כמות</span><div class="dz-stepper"><button type="button" data-step="-1" aria-label="הפחתה">−</button><input type="number" inputmode="numeric" min="${product.minQty}" max="999" value="${quantity}" data-dz-qty aria-label="כמות"><button type="button" data-step="1" aria-label="הוספה">+</button></div></div>
          ${addonProducts.length && !config.editing ? `<div class="dz-addons">${addonProducts.map(p => `<label class="dz-addon"><input type="checkbox" data-addon="${p.id}" ${addons.has(p.id) ? 'checked' : ''}><img src="${esc(p.image)}" alt=""><span><b>${esc(p.name)}</b><small>${esc(p.description)}</small></span><em>+${currency(p.price)}</em></label>`).join('')}</div>` : ''}
          <div class="dz-total" data-dz-total></div>
        </div>
      </div>`;
      $('[data-dz-foot]', root).innerHTML = viewOnly
        ? `<button class="dz-btn" type="button" data-dz="to-design">${icon('i-chev-right', 'i i--sm')}<span>לעריכה כמו שהלקוח ראה</span></button><span class="dz-foot__price" data-dz-foot-total></span><button class="dz-btn dz-btn--primary" type="button" data-dz="close">סגירה</button>`
        : `<button class="dz-btn" type="button" data-dz="to-design">${icon('i-chev-right', 'i i--sm')}<span>חזרה לעריכה</span></button><span class="dz-foot__price" data-dz-foot-total></span><button class="dz-btn dz-btn--primary" type="button" data-dz="add">${icon('i-bag', 'i i--sm')}<span>${config.editing ? 'שמירת השינויים בסל' : 'הוספה לסל'}</span></button>`;
      totals(); mountMockup();
    }
    function totals() {
      const unit = pricing.unitPrice(product, options, quantity), list = pricing.basePrice(product, options);
      const extras = [...addons].map(id => config.productById(id)).filter(Boolean);
      const extrasTotal = extras.reduce((sum, p) => sum + pricing.unitPrice(p, {}, quantity) * quantity, 0);
      const total = unit * quantity + extrasTotal;
      const next = (product.tiers || []).filter(t => t.min > quantity).sort((x, y) => x.min - y.min)[0];
      const el = $('[data-dz-total]', root);
      if (el) el.innerHTML = `<div><span>${quantity === 1 ? 'יחידה אחת' : `${quantity} יחידות`} × ${currency(unit)}${unit < list ? ` <s>${currency(list)}</s>` : ''}</span><b>${currency(unit * quantity)}</b></div>${extras.map(p => `<div><span>${esc(p.name)} × ${quantity}</span><b>${currency(pricing.unitPrice(p, {}, quantity) * quantity)}</b></div>`).join('')}<div class="dz-total__sum"><span>סה״כ<small>כולל מע״מ</small></span><b>${currency(total)}</b></div>${unit < list ? `<p class="dz-save">חסכתם ${currency((list - unit) * quantity)} בהנחת כמות</p>` : ''}${next ? `<p class="dz-next">מ־${next.min} יחידות: ${currency(pricing.unitPrice(product, options, next.min))} ליחידה</p>` : ''}`;
      const foot = $('[data-dz-foot-total]', root); if (foot) foot.innerHTML = `<small>סה״כ</small><b>${currency(total)}</b>`;
      $$('[data-qty]', root).forEach(b => { const s = pricing.ladder(product, options).find(x => x.min === Number(b.dataset.qty)); b.setAttribute('aria-pressed', String(quantity >= s.min && (s.max === null || quantity <= s.max))); });
      const input = $('[data-dz-qty]', root); if (input && document.activeElement !== input) input.value = quantity;
      renderChrome();
    }
    async function add() {
      if (busy) return;
      busy = true;
      const btn = $('[data-dz="add"]', root); btn.disabled = true;
      try {
        const design = await exportDesign();
        const usedIdx = [...new Set(state.cells.slice(0, state.layout).map(c => c.photo).filter(i => state.photos[i]?.ref))];
        const files = usedIdx.map(i => state.photos[i].ref);
        const saved = saveable();
        let thumb = '';
        try { const a = area(), t = document.createElement('canvas'); t.width = t.height = 200; const g = t.getContext('2d'); g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, 200, 200);
          if (a.wrap) { const m = document.createElement('canvas'); m.width = m.height = 200; drawWrap(m, design.canvas, product, a, 1); g.drawImage(m, 0, 0); }
          else if (mockKind) { const m = document.createElement('canvas'); m.width = m.height = 200; Mock().draw(m, shaped(design.canvas, a), product, a, mockLook(1)); g.drawImage(m, 0, 0); }
          else { const k = Math.min(184 / design.w, 184 / design.h), w = design.w * k, h = design.h * k; g.drawImage(design.canvas, (200 - w) / 2, (200 - h) / 2, w, h); }
          thumb = t.toDataURL('image/jpeg', .82); } catch {}
        const payload = {thumb,
          options: {...options, layout: 'cover', sizeLabel: product.sizes?.find(s => s.id === options.size)?.label || ''},
          quantity, files, addons: [...addons],
          text: state.texts.map(t => t.text.trim()).filter(Boolean).join(' · ').slice(0, 200),
          design: {v: 1, preview: design.ref, print: {w: area().w, h: area().h, shape: area().shape, turned: !!state.turned}, layout: state.layout, bg: state.bg,
            cells: state.cells.slice(0, state.layout).map(c => ({file: usedIdx.indexOf(c.photo), x: +(c.x || 0).toFixed(4), y: +(c.y || 0).toFixed(4), zoom: +(c.zoom || 1).toFixed(3), fit: c.fit === 'fit' ? 'fit' : 'fill', rotate: c.rotate || 0})),
            texts: state.texts.filter(t => t.text.trim()).map(t => ({text: t.text.trim().slice(0, 80), font: t.font, color: t.color, size: +t.size.toFixed(4), x: +t.x.toFixed(4), y: +t.y.toFixed(4), effect: t.effect || 'none', ...(t.rotate ? {rotate: +(+t.rotate).toFixed(1)} : {})}))},
          editorState: saved,
        };
        await config.onAdd(payload);
        usedIdx.slice().reverse().forEach(i => { const ph = state.photos[i]; config.rememberPhoto?.({ref: ph.ref, w: ph.w, h: ph.h, name: ph.name}); });
        step = 'added'; render();
      } catch (error) { config.toast?.(error.message || 'לא ניתן להוסיף לסל'); }
      finally { busy = false; const b = $('[data-dz="add"]', root); if (b) b.disabled = false; }
    }
    function renderAdded() {
      const firstPhoto = state.cells.slice(0, state.layout).map(c => state.photos[c.photo]).find(ph => ph?.ref);
      const onOthers = firstPhoto ? (config.photoProducts?.(product) || []).slice(0, 4) : [];
      const related = onOthers.length ? [] : (config.related || []).slice(0, 4);
      $('[data-dz-body]', root).innerHTML = `<div class="dz-added">
        <div class="dz-added__card"><span class="dz-added__check">${icon('i-check')}</span><img src="${esc(exported?.url || product.image)}" alt=""><div><h2>${config.editing ? 'העיצוב עודכן בסל' : 'נוסף לסל!'}</h2><p>${esc(product.name)} · ${quantity === 1 ? 'יחידה אחת' : `${quantity} יחידות`}</p></div></div>
        ${onOthers.length ? `<h3>התמונה שלכם תיראה מעולה גם על</h3><div class="dz-related dz-related--photo">${onOthers.map((p, i) => `<a href="product.html?id=${encodeURIComponent(p.id)}&design=1&photo=last" class="dz-rel"><canvas data-photo-on="${i}" width="360" height="360" aria-hidden="true"></canvas><b>${esc(p.name)}</b><span>${currency(p.price)}</span></a>`).join('')}</div>` : ''}
        ${related.length ? `<h3>אולי יתאים גם</h3><div class="dz-related">${related.map(p => `<a href="product.html?id=${encodeURIComponent(p.id)}&design=1" class="dz-rel"><img src="${esc(p.image)}" alt=""><b>${esc(p.name)}</b><span>${currency(p.price)}</span></a>`).join('')}</div>` : ''}
      </div>`;
      // each tile: the customer's photo in that product's real print shape
      onOthers.forEach((p, i) => {
        const cv = $(`[data-photo-on="${i}"]`, root), img = photoImage(firstPhoto);
        if (img.complete) photoOn(cv, p, img); else img.addEventListener('load', () => photoOn(cv, p, img), {once: true});
      });
      $('[data-dz-foot]', root).innerHTML = `<button class="dz-btn" type="button" data-dz="close">להמשיך לקנות</button><a class="dz-btn dz-btn--primary" href="cart.html">${icon('i-bag', 'i i--sm')}<span>מעבר לסל</span></a>`;
    }

    /* --- events --- */
    root.addEventListener('click', e => {
      const b = e.target.closest('button, a'); if (!b) return;
      const action = b.dataset.dz;
      if (action === 'close') return close();
      if (action === 'to-design') { if (needsSize()) { config.toast?.('בחרו מידה כדי להמשיך'); $('[data-size]', root)?.focus(); return; } step = 'design'; return render(); }
      if (action === 'to-options') { step = 'options'; return render(); }
      if (action === 'to-summary') return toSummary();
      if (action === 'add') return viewOnly ? undefined : add();
      if (b.dataset.size) { options.size = b.dataset.size; const n = photosInLabel(product.sizes.find(s => s.id === options.size)?.label); if (n) { state.layout = Math.min(n, layoutChoices(maxCells).at(-1)); ensureCells(); } changed(); return render(); }
      if (b.dataset.color) { options.color = b.dataset.color; changed(); return render(); }
      if (b.dataset.tab) { tab = b.dataset.tab; return renderPanel(); }
      if (action === 'undo' && history.length) { future.push(JSON.stringify(state)); state = restore(history.pop()); selected = null; paint(); renderPanel(); return changed(); }
      if (action === 'redo' && future.length) { history.push(JSON.stringify(state)); state = restore(future.pop()); selected = null; paint(); renderPanel(); return changed(); }
      if (action === 'turn' || b.dataset.orient) { commitBefore(); state.turned = b.dataset.orient ? b.dataset.orient === '1' : !state.turned; state.cells.forEach(c => Object.assign(c, {x: 0, y: 0})); state.texts.forEach(fitInside); changed(); return render(); }
      if (action === 'pick') return pickFor(selected?.type === 'cell' ? selected.index : null);
      if (action === 'replace') return pickFor(selected?.type === 'cell' ? selected.index : Math.max(0, state.cells.findIndex((c, i) => i < state.layout && state.photos[c.photo])));
      if (b.dataset.photo) {
        const i = selected?.type === 'cell' ? selected.index : Math.max(0, state.cells.findIndex((c, k) => k < state.layout && !state.photos[c.photo]));
        commitBefore(); Object.assign(state.cells[i], {photo: Number(b.dataset.photo), x: 0, y: 0, zoom: 1, rotate: 0}); selected = {type: 'cell', index: i}; paint(); renderPanel(); startReveal(i); return changed();
      }
      if (b.dataset.recent) {
        const r = recentList()[Number(b.dataset.recent)]; if (!r) return;
        const i = selected?.type === 'cell' ? selected.index : Math.max(0, state.cells.findIndex((c, k) => k < state.layout && !state.photos[c.photo]));
        commitBefore(); state.photos.push({ref: r.ref, w: r.w, h: r.h, name: r.name, key: r.ref.id}); photoImage(state.photos.at(-1));
        Object.assign(state.cells[i], {photo: state.photos.length - 1, x: 0, y: 0, zoom: 1, rotate: 0}); selected = {type: 'cell', index: i}; tab = 'photos';
        paint(); renderPanel(); startReveal(i); return changed();
      }
      if (action === 'share') return shareDraft();
      if (action === 'type-done') return stopTyping();
      if (action === 'mock') return openMock();
      if (action === 'mock-close') return closeMock();
      if (b.dataset.ctx) { if (b.dataset.ctx === 'edit') return startTyping(); ctxMore = ctxMore === b.dataset.ctx ? '' : b.dataset.ctx; return renderCtx(); }
      const cellIndex = selected?.type === 'cell' ? selected.index : state.cells.findIndex((c, i) => i < state.layout && state.photos[c.photo]);
      const cell = state.cells[cellIndex];
      if (action === 'rotate' && cell) { commitBefore(); cell.rotate = ((cell.rotate || 0) + 90) % 360; cell.x = cell.y = 0; paint(); renderPanel(); return changed(); }
      if (action === 'fit' && cell) { commitBefore(); cell.fit = cell.fit === 'fit' ? 'fill' : 'fit'; cell.zoom = 1; cell.x = cell.y = 0; paint(); renderPanel(); return changed(); }
      if (action === 'center' && cell) { commitBefore(); cell.x = cell.y = 0; paint(); return changed(); }
      if (action === 'remove-photo' && cell) { commitBefore(); cell.photo = -1; paint(); renderPanel(); return changed(); }
      if (b.dataset.layout) { commitBefore(); state.layout = Number(b.dataset.layout); ensureCells(); selected = null; fitCanvas(); renderPanel(); return changed(); }
      if (b.dataset.bg) { commitBefore(); state.bg = b.dataset.bg; paint(); renderPanel(); return changed(); }
      if (action === 'add-text' || b.dataset.phrase) {
        commitBefore();
        const a = area(), lighter = state.cells.some(c => state.photos[c.photo]);
        state.texts.push({text: b.dataset.phrase || 'הטקסט שלכם', font: 'rubik', color: lighter ? '#FFFFFF' : '#1F2A37', size: a.w / a.h > 1.6 ? .16 : .09, x: .5, y: state.texts.length ? clamp(.5 + state.texts.length * .14, .1, .9) : (lighter ? .82 : .5), effect: lighter ? 'shadow' : 'none'});
        fitInside(state.texts.at(-1)); selected = {type: 'text', index: state.texts.length - 1}; tab = 'text'; paint(); renderPanel(); changed();
        if (!b.dataset.phrase) startTyping(true);
        return;
      }
      if (b.dataset.text) { selected = {type: 'text', index: Number(b.dataset.text)}; paint(); return renderPanel(); }
      const t = selected?.type === 'text' ? state.texts[selected.index] : null;
      if (t && b.dataset.font) { commitBefore(); t.font = b.dataset.font; fitInside(t); paint(); renderPanel(); return changed(); }
      if (t && b.dataset.colorText) { commitBefore(); t.color = b.dataset.colorText; paint(); renderPanel(); return changed(); }
      if (t && b.dataset.effect) { commitBefore(); t.effect = b.dataset.effect; paint(); renderPanel(); return changed(); }
      if (t && action === 'remove-text') { commitBefore(); state.texts.splice(selected.index, 1); selected = null; paint(); renderPanel(); return changed(); }
      if (b.dataset.qty) { quantity = Math.max(product.minQty, Number(b.dataset.qty)); return totals(); }
      if (b.dataset.step) { quantity = clamp(quantity + Number(b.dataset.step), product.minQty, 999); return totals(); }
      if (b.dataset.view) { $$('[data-view]', root).forEach(x => x.setAttribute('aria-pressed', String(x === b))); $('[data-dz-preview]', root).innerHTML = b.dataset.view === 'flat' ? `<div class="dz-mock dz-mock--flat"><img src="${esc(exported.url)}" alt="קובץ ההדפסה"></div>` : mockup(); if (b.dataset.view !== 'flat') mountMockup(b.dataset.view === 'back'); }
    });
    let typingTimer, typingSnapshot = null;
    root.addEventListener('input', e => {
      const el = e.target;
      if (el.matches('[data-dz-zoom]') && selected?.type === 'cell') { setZoom(selected.index, Number(el.value)); return; }
      const t = selected?.type === 'text' ? state.texts[selected.index] : null;
      if (t && el.matches('[data-dz-text], [data-dz-typein], [data-dz-size], [data-dz-rot]')) {
        if (!typingSnapshot) typingSnapshot = JSON.stringify(state);
        if (el.matches('[data-dz-rot]')) { t.rotate = Number(el.value); fitInside(t); }
        else if (el.matches('[data-dz-text], [data-dz-typein]')) {
          if (el.matches('[data-dz-typein]')) { grow(el); clearTimeout(typeFitTimer); typeFitTimer = setTimeout(fitCanvas, 260); } t.text = el.value; fitInside(t); $$('.dz-font span', root).forEach(s => { s.textContent = el.value.trim().slice(0, 14) || 'שלום'; }); const item = $(`[data-text="${selected.index}"] span`, root); if (item) item.textContent = el.value.trim() || 'טקסט ריק'; }
        else { t.size = Number(el.value); fitInside(t); }
        const count = $('[data-dz-count]', root); if (count) { count.textContent = `${t.text.length}/80`; count.classList.toggle('is-full', t.text.length >= 80); }
        paint(); const warn = $('[data-dz-textwarn]', root); if (warn) { warn.textContent = textWarning(t); warn.hidden = !warn.textContent; }
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => { history.push(typingSnapshot); if (history.length > 40) history.shift(); typingSnapshot = null; future.length = 0; changed(); }, 500);
        return;
      }
      if (el.matches('[data-dz-qty]')) { const v = Number(el.value); if (Number.isInteger(v) && v >= product.minQty && v <= 999) { quantity = v; totals(); } }
    });
    root.addEventListener('focusin', e => { if (phoneUI.matches && !typing && e.target.matches('[data-dz-text]')) startTyping(); });
    // typing: the bar's own buttons keep the keyboard up
    root.addEventListener('mousedown', e => { if (typing && e.target.closest('.dz-type__row, [data-dz="type-done"]')) e.preventDefault(); });
    root.addEventListener('change', e => {
      if (e.target.matches('[data-addon]')) { if (e.target.checked) addons.add(e.target.dataset.addon); else addons.delete(e.target.dataset.addon); totals(); }
      if (e.target.matches('[data-dz-qty]')) { quantity = clamp(Math.round(Number(e.target.value)) || product.minQty, product.minQty, 999); totals(); }
    });
    function commitBefore() { history.push(JSON.stringify(state)); if (history.length > 40) history.shift(); future.length = 0; }
    function restore(json) { const next = JSON.parse(json); next.photos.forEach((p, i) => { const live = state.photos.find(x => x.key === p.key); if (live) next.photos[i] = live; }); return next; }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); if (typing) stopTyping(); else if ($('[data-dz-mockview]', root)) closeMock(); else close(); return; }
      if (e.key === 'Enter' && e.target.matches?.('[data-dz-typein]')) { e.preventDefault(); stopTyping(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && step === 'design' && !e.target.matches('textarea, input')) { e.preventDefault(); $(`[data-dz="${e.shiftKey ? 'redo' : 'undo'}"]`, root)?.click(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && step === 'design' && selected && !e.target.matches('textarea, input')) { e.preventDefault(); $(selected.type === 'text' ? '[data-dz="remove-text"]' : '[data-dz="remove-photo"]', root)?.click(); }
    }
    document.addEventListener('keydown', onKey);
    // the phone's back button closes the designer instead of leaving the page
    let closed = false;
    window.history.pushState({dz: true}, '');
    const onPop = () => { if (!closed) close(true); };
    window.addEventListener('popstate', onPop);
    function close(fromHistory = false) {
      if (closed) return;
      closed = true;
      window.removeEventListener('popstate', onPop);
      if (!fromHistory && window.history.state?.dz) window.history.back();
      resizeObserver?.disconnect();
      vv?.removeEventListener('resize', fitRoot); vv?.removeEventListener('scroll', fitRoot);
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('dz-open');
      behind.forEach(el => { el.inert = false; });
      root.remove();
      previousFocus?.focus?.();
      config.onClose?.(step === 'added');
    }
    root.tabIndex = -1;
    // the admin's view starts from the very file the customer approved; it is re-drawn only if something is changed here
    if (viewOnly && config.view.exported) { exported = config.view.exported; exportKey = JSON.stringify({s: saveable(), o: options}); }
    render();
    return {close};
  }
  window.DRDesigner = {open, printArea, photoOn};
})();
