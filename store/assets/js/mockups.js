/* Drawn product mockups: the customer's print on the thing itself (a shirt, a pillow, a bag, a mat on a table, a block
   or a glass standing, a clock), so a design is judged on the product and not as a flat rectangle. Mugs and bottles
   keep their own wrap in designer.js. Everything is drawn on a canvas, no photos; p (0–1) is the landing animation:
   at 0 the print is flat and large, at 1 it sits on the product. Used by designer.js through window.DRMockup. */
(() => {
  'use strict';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const layer = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // which drawing a product gets; anything else stays a flat print with a shadow
  const KINDS = [
    ['shirt', /^(tshirt|tshirt-grey|tshirt-long|hoodie|tank-top)$/],
    ['pillow', /^(pillow-square|pillow-heart|pillow-heart-fur|seat-cushion)$/],
    ['bag', /^(tote-bag|canvas-bag|shopping-bag|foldable-bag|book-bag|laundry-bag|drawstring-bag)$/],
    ['clock', /^clock-(glass-round|rustic|wood-shapes|rope-black|metal-strap)$/],
    ['mat', /^(mousepad|mousepad-round|mousepad-heart|mousepad-gel|gaming-mat|placemat|placemat-round|coaster-.+|door-mat|puzzle|puzzle-wood|puzzle-wood-heart|cutting-board|cutting-board-round)$/],
    ['stand', /^(glass-wall|glass-thick|glass-mirror-frame|glass-acrylic-stand|crystal-block|crystal-heart|crystal-rounded|acrylic-photo|acrylic-stand|mdf-block|wood-block-natural|block-stand|basalt-stone|basalt-plaque|plaque-.+|alu-stand|oak-stand|leather-photo|clock-glass-desk|clock-oak-desk|clock-cube)$/],
  ];
  const kind = product => (KINDS.find(([, re]) => re.test(product?.id || '')) || [])[0] || '';

  // fabric and material tones from the option the customer chose (its swatch when the shop has one)
  const TONES = [[/שחור/, '#26282B'], [/כהה|עשן/, '#4A4F55'], [/אפור/, '#A3A7AC'], [/נייבי|כחול/, '#27395F'], [/אדום/, '#C6343E'], [/ורוד/, '#F2B9CA'],
    [/תכלת/, '#A8D5EC'], [/כתום/, '#EE9748'], [/קינמון/, '#B2723F'], [/יוטה|פשתן|קנווס|בז׳|בהיר/, '#E9DFCB'], [/זהב/, '#C9A646'], [/כסף|כסופ/, '#C3C7CB'], [/לבן/, '#FFFFFF']];
  const toneOf = (name, fallback) => (TONES.find(([re]) => re.test(name || '')) || [])[1] || fallback;
  const hex = c => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const light = c => { const [r, g, b] = hex(c); return (r * 299 + g * 587 + b * 114) / 1000 > 150; };
  const shade = (c, k) => { const [r, g, b] = hex(c).map(v => clamp(Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)), 0, 255)); return `rgb(${r},${g},${b})`; };

  // a blurred silhouette of a drawing (any shape, from its pixels): the shadow trick works in every browser
  function softShadow(g, img, x, y, w, h, blur, color, dy = 0) {
    g.save(); g.shadowColor = color; g.shadowBlur = blur; g.shadowOffsetX = 20000; g.shadowOffsetY = dy;
    g.drawImage(img, x - 20000, y, w, h); g.restore();
  }
  // darkens a drawing towards its own edges (a pillow's roundness, a fold under a seam)
  function edgeShade(cv, blur, alpha) {
    const w = cv.width, h = cv.height, e = layer(w, h), ge = e.getContext('2d');
    ge.fillStyle = `rgba(0,0,0,${alpha})`; ge.fillRect(0, 0, w, h);
    ge.globalCompositeOperation = 'destination-out'; softShadow(ge, cv, 0, 0, w, h, blur, '#000');
    const g = cv.getContext('2d'); g.save(); g.globalCompositeOperation = 'source-atop'; g.drawImage(e, 0, 0); g.restore();
  }
  // the same drawing in one flat colour (an edge, a side, a shadow)
  function tint(cv, color) { const t = layer(cv.width, cv.height), g = t.getContext('2d'); g.drawImage(cv, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height); return t; }
  const groundShadow = (g, cx, y, w, h, a = .35) => { g.save(); g.fillStyle = `rgba(21,48,71,${a})`; g.shadowColor = `rgba(21,48,71,${a})`; g.shadowBlur = h * 1.6; g.beginPath(); g.ellipse(cx, y, w / 2, h / 2, 0, 0, Math.PI * 2); g.fill(); g.restore(); };

  /* ---------- garments: a tee, a long sleeve, a hoodie, a tank top; the print on the chest ---------- */
  function shirtPath(g, id, cx, top, b) {
    const L = b * 1.38, P = (x, y) => [cx + x * b, top + y * b], M = (x, y) => g.moveTo(...P(x, y)), T = (x, y) => g.lineTo(...P(x, y)), Q = (qx, qy, x, y) => g.quadraticCurveTo(...P(qx, qy), ...P(x, y));
    const long = id === 'tshirt-long' || id === 'hoodie', tank = id === 'tank-top';
    g.beginPath();
    if (tank) {
      M(.21, 0); T(.34, 0); Q(.33, .34, .5, .42); T(.51, L / b); Q(0, L / b + .03, -.51, L / b); T(-.5, .42); Q(-.33, .34, -.34, 0); T(-.21, 0); Q(0, .42, .21, 0);
    } else {
      M(.18, 0); Q(.34, .02, .5, .08);
      if (long) { T(.74, .52); T(.83, 1.06); T(.68, 1.1); T(.58, .62); T(.5, .42); }
      else { T(.81, .31); T(.7, .48); T(.5, .37); }
      T(.51, L / b); Q(0, L / b + .03, -.51, L / b);
      if (long) { T(-.5, .42); T(-.58, .62); T(-.68, 1.1); T(-.83, 1.06); T(-.74, .52); }
      else { T(-.5, .37); T(-.7, .48); T(-.81, .31); }
      T(-.5, .08); Q(-.34, .02, -.18, 0); Q(0, .27, .18, 0);
    }
    g.closePath();
  }
  function shirt(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, id = product.id, fabric = o.color || (id === 'tshirt-grey' ? '#A3A7AC' : '#FFFFFF');
    const B = Math.max(area.w * 1.9, area.h * 1.45), long = id === 'tshirt-long' || id === 'hoodie', T = B * (long ? 1.7 : 1.62);
    const k = Math.min(S * .9 / T, S * .9 / (B * (long ? 1.48 : 1.42))), b = B * k, top = (S - b * 1.38) / 2 + b * (id === 'hoodie' ? .08 : .02), cx = S / 2;
    const pw = area.w * k, ph = area.h * k, final = {x: cx - pw / 2, y: top + b * (id === 'tank-top' ? .3 : .2), w: pw, h: ph};
    const e = ease(o.p), L = layer(S, S), gl = L.getContext('2d');
    // the garment: fabric, the inside of the back collar, the hood, then the print pressed into the cloth
    if (id === 'hoodie') { gl.fillStyle = shade(fabric, -.12); gl.beginPath(); gl.moveTo(cx - b * .26, top + b * .04); gl.quadraticCurveTo(cx - b * .3, top - b * .26, cx, top - b * .27); gl.quadraticCurveTo(cx + b * .3, top - b * .26, cx + b * .26, top + b * .04); gl.closePath(); gl.fill(); }
    shirtPath(gl, id, cx, top, b); gl.fillStyle = fabric; gl.fill();
    gl.save(); gl.fillStyle = shade(fabric, -.16); gl.beginPath(); gl.moveTo(cx - b * .18, top); gl.quadraticCurveTo(cx, top + b * .09, cx + b * .18, top); gl.quadraticCurveTo(cx, top + b * .27, cx - b * .18, top); gl.fill(); gl.restore();
    if (o.p >= 1) { gl.save(); shirtPath(gl, id, cx, top, b); gl.clip(); gl.globalCompositeOperation = light(fabric) ? 'multiply' : 'source-over'; gl.drawImage(src, final.x, final.y, final.w, final.h); gl.restore(); }
    // cloth: darker at the sides and under the arms, a soft fold, ribbing at the neck and seams at the shoulders
    gl.save(); gl.globalCompositeOperation = 'source-atop';
    const side = gl.createLinearGradient(cx - b * .55, 0, cx + b * .55, 0);
    [[0, 'rgba(0,0,0,.16)'], [.18, 'rgba(0,0,0,.03)'], [.42, 'rgba(255,255,255,.06)'], [.7, 'rgba(0,0,0,0)'], [.86, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.18)']].forEach(([s, c]) => side.addColorStop(s, c));
    gl.fillStyle = side; gl.fillRect(0, 0, S, S);
    // a soft fold low on the body, falling from the hip
    const fold = gl.createRadialGradient(cx - b * .22, top + b * 1.18, 0, cx - b * .22, top + b * 1.18, b * .32);
    fold.addColorStop(0, 'rgba(0,0,0,.07)'); fold.addColorStop(1, 'rgba(0,0,0,0)');
    gl.fillStyle = fold; gl.fillRect(0, 0, S, S);
    for (const sx of [-1, 1]) { const r = gl.createRadialGradient(cx + sx * b * .5, top + b * .42, 0, cx + sx * b * .5, top + b * .42, b * .2); r.addColorStop(0, 'rgba(0,0,0,.14)'); r.addColorStop(1, 'rgba(0,0,0,0)'); gl.fillStyle = r; gl.fillRect(0, 0, S, S); }
    gl.restore();
    gl.save(); gl.strokeStyle = shade(fabric, -.2); gl.lineCap = 'round';
    if (id !== 'tank-top') { gl.lineWidth = b * .028; gl.beginPath(); gl.moveTo(cx - b * .18, top); gl.quadraticCurveTo(cx, top + b * .27, cx + b * .18, top); gl.stroke(); gl.lineWidth = Math.max(1, b * .004); gl.globalAlpha = .55; for (const sx of [-1, 1]) { gl.beginPath(); gl.moveTo(cx + sx * b * .5, top + b * .08); gl.lineTo(cx + sx * b * .5, top + b * (long ? .42 : .37)); gl.stroke(); } }
    if (id === 'hoodie') {
      gl.globalAlpha = 1; gl.lineWidth = b * .012; gl.strokeStyle = shade(fabric, -.3);
      for (const sx of [-1, 1]) { gl.beginPath(); gl.moveTo(cx + sx * b * .06, top + b * .14); gl.lineTo(cx + sx * b * .075, top + b * .36); gl.stroke(); }
      gl.lineWidth = Math.max(1, b * .006); gl.strokeStyle = shade(fabric, -.22); gl.beginPath(); gl.moveTo(cx - b * .28, top + b * 1.25); gl.lineTo(cx - b * .22, top + b * .94); gl.lineTo(cx + b * .22, top + b * .94); gl.lineTo(cx + b * .28, top + b * 1.25); gl.stroke();
      gl.fillStyle = shade(fabric, -.07); gl.fillRect(cx - b * .51, top + b * 1.3, b * 1.02, b * .08);
    }
    gl.restore();
    g.clearRect(0, 0, S, S);
    g.save(); g.globalAlpha = clamp(o.p * 1.8, 0, 1); softShadow(g, L, 0, 0, S, S, S * .05, 'rgba(21,48,71,.28)', S * .02); g.drawImage(L, 0, 0); g.restore();
    if (o.p < 1) flyIn(g, src, S, final, e);
  }
  // the landing: the flat print shrinks from the middle of the frame onto its place on the product
  function flyIn(g, src, S, to, e) {
    const k = Math.min(S * .86 / src.width, S * .86 / src.height), from = {w: src.width * k, h: src.height * k}; from.x = (S - from.w) / 2; from.y = (S - from.h) / 2;
    g.save(); g.shadowColor = 'rgba(21,48,71,.3)'; g.shadowBlur = S * .04 * (1 - e); g.shadowOffsetY = S * .02 * (1 - e);
    g.drawImage(src, lerp(from.x, to.x, e), lerp(from.y, to.y, e), lerp(from.w, to.w, e), lerp(from.h, to.h, e)); g.restore();
  }

  /* ---------- a pillow: puffed, round at the edges, the print over its face ---------- */
  function pillowPath(g, x, y, w, h) {
    const i = w * .035, j = h * .035;
    g.beginPath(); g.moveTo(x - i * .4, y - j * .4);
    g.quadraticCurveTo(x + w / 2, y + j * 1.6, x + w + i * .4, y - j * .4);
    g.quadraticCurveTo(x + w - i * 1.6, y + h / 2, x + w + i * .4, y + h + j * .4);
    g.quadraticCurveTo(x + w / 2, y + h - j * 1.6, x - i * .4, y + h + j * .4);
    g.quadraticCurveTo(x + i * 1.6, y + h / 2, x - i * .4, y - j * .4);
    g.closePath();
  }
  function pillow(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, k = Math.min(S * .74 / area.w, S * .74 / area.h), w = area.w * k, h = area.h * k, x = (S - w) / 2, y = (S - h) / 2 - S * .02;
    const L = layer(S, S), gl = L.getContext('2d'), rect = area.shape === 'rect', rim = o.color && !/לבן|סאטן לבן/.test(o.name || '') ? o.color : null;
    if (rect) { gl.save(); pillowPath(gl, x, y, w, h); gl.clip(); gl.drawImage(src, x - w * .03, y - h * .03, w * 1.06, h * 1.06); gl.restore(); }
    else {
      // a heart or round cushion: its coloured side shows as a rim around the face
      if (rim) { const t = tint(src, rim); gl.drawImage(t, x - w * .03, y - h * .03, w * 1.06, h * 1.06); }
      gl.drawImage(src, x, y, w, h);
    }
    edgeShade(L, S * .05, .34);
    gl.save(); gl.globalCompositeOperation = 'source-atop';
    const r = gl.createRadialGradient(S * .44, S * .4, 0, S / 2, S / 2, Math.max(w, h) * .7);
    r.addColorStop(0, 'rgba(255,255,255,.2)'); r.addColorStop(.55, 'rgba(255,255,255,0)'); r.addColorStop(1, 'rgba(0,0,0,.12)');
    gl.fillStyle = r; gl.fillRect(0, 0, S, S); gl.restore();
    if (rect) { gl.save(); pillowPath(gl, x, y, w, h); gl.lineWidth = Math.max(1.5, S * .006); gl.strokeStyle = /תפר זהב/.test(o.name || '') ? '#C9A646' : /תפר כסף/.test(o.name || '') ? '#BFC3C7' : 'rgba(0,0,0,.14)'; gl.stroke(); gl.restore(); }
    g.clearRect(0, 0, S, S);
    const e = ease(o.p);
    g.save(); g.globalAlpha = clamp(o.p * 1.6, 0, 1);
    groundShadow(g, S / 2, y + h + S * .03, w * .9, S * .05, .3);
    const sq = 1 - .04 * Math.sin(Math.PI * clamp((o.p - .7) / .3, 0, 1)); // a small squash as it lands
    g.translate(S / 2, y + h); g.scale(1 / sq, sq); g.translate(-S / 2, -(y + h));
    g.drawImage(L, 0, 0); g.restore();
    if (o.p < 1) flyIn(g, src, S, {x, y, w, h}, e);
  }

  /* ---------- a cloth bag: handles, a stitched hem, the print in the middle ---------- */
  function bag(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, cord = product.id === 'drawstring-bag', fabric = o.color || toneOf(o.name, '#F1ECE1');
    const W = area.w * 1.24, H = area.h * 1.2 + 4, k = Math.min(S * .82 / W, S * .86 / (H + W * (cord ? .2 : .5))), bw = W * k, bh = H * k;
    const x = (S - bw) / 2, y = (S - bh) / 2 + bw * (cord ? .08 : .2), L = layer(S, S), gl = L.getContext('2d');
    // the handles: the back one darker, behind the bag
    gl.lineCap = 'round';
    if (!cord) for (const [d, col] of [[.04, shade(fabric, -.14)], [0, shade(fabric, -.04)]]) {
      gl.strokeStyle = col; gl.lineWidth = bw * .055;
      gl.beginPath(); gl.moveTo(x + bw * .24 + bw * d, y + 2); gl.bezierCurveTo(x + bw * .24 + bw * d, y - bw * .55, x + bw * .76 - bw * d, y - bw * .55, x + bw * .76 - bw * d, y + 2); gl.stroke();
    }
    gl.fillStyle = fabric; gl.beginPath(); gl.moveTo(x, y); gl.lineTo(x + bw, y); gl.lineTo(x + bw * 1.01, y + bh); gl.lineTo(x - bw * .01, y + bh); gl.closePath(); gl.fill();
    const pw = area.w * k, ph = area.h * k, to = {x: S / 2 - pw / 2, y: y + (bh - ph) / 2 + bh * .02, w: pw, h: ph};
    if (o.p >= 1) { gl.save(); gl.globalCompositeOperation = light(fabric) ? 'multiply' : 'source-atop'; gl.drawImage(src, to.x, to.y, to.w, to.h); gl.restore(); }
    gl.save(); gl.globalCompositeOperation = 'source-atop';
    const v = gl.createLinearGradient(x, 0, x + bw, 0);
    [[0, 'rgba(0,0,0,.14)'], [.12, 'rgba(0,0,0,.02)'], [.3, 'rgba(255,255,255,.05)'], [.62, 'rgba(0,0,0,.04)'], [.7, 'rgba(255,255,255,.04)'], [1, 'rgba(0,0,0,.16)']].forEach(([s, c]) => v.addColorStop(s, c));
    gl.fillStyle = v; gl.fillRect(0, 0, S, S);
    const base = gl.createLinearGradient(0, y + bh * .8, 0, y + bh); base.addColorStop(0, 'rgba(0,0,0,0)'); base.addColorStop(1, 'rgba(0,0,0,.1)'); gl.fillStyle = base; gl.fillRect(0, 0, S, S);
    gl.restore();
    gl.save(); gl.strokeStyle = shade(fabric, -.28); gl.globalAlpha = .55; gl.lineWidth = Math.max(1, S * .0025); gl.setLineDash([S * .01, S * .007]);
    gl.beginPath(); gl.moveTo(x + bw * .02, y + bh * .055); gl.lineTo(x + bw * .98, y + bh * .055); gl.stroke(); gl.restore();
    if (cord) {
      // a gym sack: the cords run from the bottom corners up to the gathered top
      // a gym sack: a gathered channel along the top, the cords running down both sides to the bottom corners
      gl.save(); gl.fillStyle = shade(fabric, -.08); gl.fillRect(x, y, bw, bh * .06);
      gl.strokeStyle = shade(fabric, -.2); gl.lineWidth = Math.max(1, S * .002); for (let i = 1; i < 14; i++) { gl.beginPath(); gl.moveTo(x + bw * i / 14, y); gl.lineTo(x + bw * i / 14 + bw * .01, y + bh * .06); gl.stroke(); }
      gl.strokeStyle = /שחור/.test(o.name || '') ? '#2A2A2A' : /בז׳/.test(o.name || '') ? '#CDB892' : shade(fabric, -.22); gl.lineWidth = bw * .02; gl.lineCap = 'round';
      for (const sx of [0, 1]) { const ex = x + bw * sx, ox = sx ? 1 : -1; gl.beginPath(); gl.moveTo(S / 2 + ox * bw * .04, y + bh * .03); gl.quadraticCurveTo(ex + ox * bw * .02, y - bw * .02, ex + ox * bw * .012, y + bh * .25); gl.lineTo(ex + ox * bw * .004, y + bh * .985); gl.stroke(); }
      gl.restore();
    }
    g.clearRect(0, 0, S, S);
    g.save(); g.globalAlpha = clamp(o.p * 1.6, 0, 1); groundShadow(g, S / 2, y + bh + S * .015, bw * 1.05, S * .035, .28); softShadow(g, L, 0, 0, S, S, S * .03, 'rgba(21,48,71,.22)', S * .012); g.drawImage(L, 0, 0); g.restore();
    if (o.p < 1) flyIn(g, src, S, to, ease(o.p));
  }

  /* ---------- lying on a table (mouse pads, place mats, coasters, puzzles, boards, door mats): seen from above ---------- */
  const MAT = [[/^mousepad|^gaming-mat|^door-mat/, '#2A2B2E', .012], [/cork/, '#C49A6C', .05], [/coaster-wood/, '#B98552', .06], [/coaster-leather/, '#6D4C37', .04], [/coaster-linen/, '#D9D2C4', .03],
    [/^puzzle-wood/, '#C49563', .03], [/^puzzle/, '#D8D2C4', .01], [/^cutting-board/, '#BFDCE0', .02], [/^placemat/, '#D9D3C7', .006]];
  function puzzleLines(src, product) {
    const c = layer(src.width, src.height), g = c.getContext('2d'), W = c.width, H = c.height; g.drawImage(src, 0, 0);
    const cols = Math.max(3, Math.round(Math.sqrt((/^puzzle-wood/.test(product.id) ? 19 : 30) * W / H))), rows = Math.max(3, Math.round(cols * H / W)), cw = W / cols, rh = H / rows;
    const line = (horizontal, i) => {
      g.beginPath();
      const n = horizontal ? cols : rows, step = horizontal ? cw : rh, fixed = horizontal ? i * rh : i * cw;
      for (let j = 0; j < n; j++) {
        const a = j * step, m = a + step / 2, s = ((i + j) % 2 ? 1 : -1) * step * .22, P = (u, v) => horizontal ? [u, fixed + v] : [fixed + v, u];
        if (!j) g.moveTo(...P(a, 0));
        g.lineTo(...P(m - step * .12, 0)); g.bezierCurveTo(...P(m - step * .2, s), ...P(m + step * .2, s), ...P(m + step * .12, 0)); g.lineTo(...P(a + step, 0));
      }
      g.stroke();
    };
    g.lineWidth = Math.max(1.5, W / 240);
    for (const [col, dy] of [['rgba(0,0,0,.45)', 0], ['rgba(255,255,255,.45)', Math.max(1.5, W / 320)]]) {
      g.strokeStyle = col; g.save(); g.translate(dy, dy);
      for (let i = 1; i < rows; i++) line(true, i); for (let i = 1; i < cols; i++) line(false, i);
      g.restore();
    }
    g.globalCompositeOperation = 'destination-in'; g.drawImage(src, 0, 0);
    return c;
  }
  function mat(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, [, edge, thick] = MAT.find(([re]) => re.test(product.id)) || [0, '#CFCFCF', .02];
    if (/^puzzle/.test(product.id)) src = puzzleLines(src, product);
    const e = ease(o.p), q = lerp(1, .82, e), v = lerp(1, .62, e);
    const k = Math.min(S * .86 / area.w, S * .8 / (area.h * v)), w = area.w * k, h = area.h * k * v, top = (S - h) / 2 - S * .03;
    const F = layer(S, S), gf = F.getContext('2d'), rows = Math.ceil(h);
    for (let i = 0; i < rows; i++) {
      const f = i / rows, rw = w * lerp(q, 1, f);
      gf.drawImage(src, 0, f * src.height, src.width, Math.max(1, src.height / rows), S / 2 - rw / 2, top + i, rw, 1.6);
    }
    gf.save(); gf.globalCompositeOperation = 'source-atop';
    const sheen = gf.createLinearGradient(S * .2, top, S * .8, top + h); sheen.addColorStop(0, 'rgba(255,255,255,.12)'); sheen.addColorStop(.45, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,.06)');
    gf.fillStyle = sheen; gf.fillRect(0, 0, S, S); gf.restore();
    g.clearRect(0, 0, S, S);
    const t = Math.max(1, Math.round(Math.min(w, h / v) * thick * e)), side = tint(F, edge), dark = tint(F, shade(edge, -.25));
    softShadow(g, F, 0, t + S * .01, S, S, S * .035, `rgba(21,48,71,${.32 * e})`);
    for (let d = t; d > 0; d--) g.drawImage(d > t * .5 ? dark : side, 0, d);
    g.drawImage(F, 0, 0);
  }

  /* ---------- standing (glass, crystal, acrylic, wooden and stone blocks, plaques): turned a little, its edge showing ---------- */
  const STAND = [[/^crystal/, 'rgba(232,246,249,.94)', .16, 'glass'], [/^glass|^acrylic|cutting/, 'rgba(208,236,240,.95)', .035, 'glass'], [/^mdf-block|^block-stand/, '#2C2C2C', .14],
    [/^wood-block|^oak-stand|clock-oak/, '#C69C6D', .09], [/^basalt/, '#3B3B3D', .07], [/^plaque|^honor/, '#8B5A2B', .06], [/^alu-stand/, '#C3C7CB', .02], [/^leather/, '#6D4C37', .03], [/clock-cube/, '#E6E1D8', .5]];
  function stand(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, [, edge, thick, glass] = STAND.find(([re]) => re.test(product.id)) || [0, '#DADADA', .04];
    const e = ease(o.p), k = Math.min(S * .66 / area.w, S * .66 / area.h), w0 = area.w * k, h = area.h * k, w = w0 * lerp(1, .9, e), hr = h * lerp(1, .9, e);
    const left = (S - w) / 2 + S * .03 * e, cy = S / 2 - S * .03;
    const F = layer(S, S), gf = F.getContext('2d'), cols = Math.ceil(w);
    for (let i = 0; i < cols; i++) { const f = i / cols, ch = lerp(h, hr, f); gf.drawImage(src, f * src.width, 0, Math.max(1, src.width / cols), src.height, left + i, cy - ch / 2, 1.6, ch); }
    gf.save(); gf.globalCompositeOperation = 'source-atop';
    if (glass) { const sh = gf.createLinearGradient(left, cy - h / 2, left + w, cy + h / 2); [[0, 'rgba(255,255,255,0)'], [.32, 'rgba(255,255,255,0)'], [.38, 'rgba(255,255,255,.32)'], [.46, 'rgba(255,255,255,.06)'], [.52, 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,.1)']].forEach(([s, c]) => sh.addColorStop(s, c)); gf.fillStyle = sh; gf.fillRect(0, 0, S, S); }
    const lit = gf.createLinearGradient(left, 0, left + w, 0); lit.addColorStop(0, 'rgba(255,255,255,.08)'); lit.addColorStop(1, 'rgba(0,0,0,.08)'); gf.fillStyle = lit; gf.fillRect(0, 0, S, S);
    gf.restore();
    g.clearRect(0, 0, S, S);
    const t = Math.max(1, Math.round(w0 * thick * e)), side = tint(F, edge), dark = tint(F, glass ? 'rgba(196,226,233,.94)' : shade(edge.startsWith('#') ? edge : '#999999', -.2));
    groundShadow(g, S / 2, cy + h / 2 + S * .012, w * 1.05, S * .04, .3 * e);
    // a glass reflection on the table
    if (glass && e > .5) {
      const R = layer(S, S), gr = R.getContext('2d'), base = cy + h / 2;
      gr.translate(0, base * 2 + S * .01); gr.scale(1, -1); gr.drawImage(F, 0, 0); gr.setTransform(1, 0, 0, 1, 0, 0);
      const fade = gr.createLinearGradient(0, base, 0, base + h * .4); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
      gr.globalCompositeOperation = 'destination-out'; gr.fillStyle = fade; gr.fillRect(0, base, S, S);
      g.save(); g.globalAlpha = .14 * e; g.drawImage(R, 0, 0); g.restore();
    }
    for (let d = t; d > 0; d--) g.drawImage(d > t * .6 ? dark : side, -d, d * .18);
    g.drawImage(F, 0, 0);
  }

  /* ---------- a wall clock: the print as its face, hands at ten past ten, glass catching the light ---------- */
  function clock(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, e = ease(o.p), k = Math.min(S * .78 / area.w, S * .78 / area.h), w = area.w * k, h = area.h * k, x = (S - w) / 2, y = (S - h) / 2, cx = S / 2, cy = S / 2, round = area.shape === 'circle';
    const F = layer(S, S), gf = F.getContext('2d');
    gf.drawImage(src, x, y, w, h);
    gf.save(); gf.globalCompositeOperation = 'source-atop';
    const glare = gf.createRadialGradient(x + w * .3, y + h * .22, 0, x + w * .3, y + h * .22, Math.max(w, h) * .6); glare.addColorStop(0, 'rgba(255,255,255,.28)'); glare.addColorStop(.5, 'rgba(255,255,255,0)'); gf.fillStyle = glare; gf.fillRect(0, 0, S, S);
    gf.restore();
    edgeShade(F, S * .02, .18);
    g.clearRect(0, 0, S, S);
    g.save(); g.globalAlpha = clamp(o.p * 1.6, 0, 1); softShadow(g, F, 0, 0, S, S, S * .05, 'rgba(21,48,71,.32)', S * .018); g.drawImage(F, 0, 0);
    if (round) { g.lineWidth = S * .012; g.strokeStyle = /שחור|rope|metal/.test(product.id + (o.name || '')) ? '#2A2A2A' : 'rgba(255,255,255,.75)'; g.beginPath(); g.arc(cx, cy, Math.min(w, h) / 2 - S * .006, 0, Math.PI * 2); g.stroke(); }
    // the hands sweep to ten past ten as the clock lands; dark or light by the picture under them
    const s = Math.min(w, h); let lum = 255 * 64;
    try { const px = g.getImageData(Math.round(cx - 4), Math.round(cy - 4), 8, 8).data; lum = 0; for (let i = 0; i < px.length; i += 4) lum += px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11; } catch { /* a picture from elsewhere: dark hands */ }
    const ink = lum / 64 > 140 ? '#1F2A37' : '#FFFFFF', hand = (deg, len, wid) => { const a = (deg - 90) * Math.PI / 180; g.beginPath(); g.moveTo(cx - Math.cos(a) * len * .14, cy - Math.sin(a) * len * .14); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.lineWidth = wid; g.stroke(); };
    g.strokeStyle = ink; g.lineCap = 'round'; g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = s * .012; g.shadowOffsetY = s * .006;
    hand(lerp(0, 305, e), s * .24, s * .026); hand(lerp(0, 50, e), s * .36, s * .016);
    g.strokeStyle = '#D7263D'; hand(lerp(0, 180, e), s * .38, s * .006);
    g.shadowColor = 'transparent'; g.fillStyle = ink; g.beginPath(); g.arc(cx, cy, s * .022, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // anything else: the flat print standing out from the page, landing the same way
  function flat(cv, src, product, area, o) {
    const g = cv.getContext('2d'), S = cv.width, k = Math.min(S * .78 / src.width, S * .78 / src.height), w = src.width * k, h = src.height * k, e = ease(o.p), s = lerp(1.08, 1, e);
    g.clearRect(0, 0, S, S); g.save(); g.globalAlpha = clamp(o.p * 2, 0, 1); g.shadowColor = 'rgba(21,48,71,.32)'; g.shadowBlur = 22 * S / 360; g.shadowOffsetY = 10 * S / 360;
    g.drawImage(src, (S - w * s) / 2, (S - h * s) / 2, w * s, h * s); g.restore();
  }

  const DRAW = {shirt, pillow, bag, mat, stand, clock};
  // src: the print with transparency outside round and heart shapes; o: {p, color, name}
  function draw(cv, src, product, area, o = {}) {
    const opts = {p: o.p ?? 1, name: o.name || '', color: o.color || toneOf(o.name, '')};
    (DRAW[kind(product)] || flat)(cv, src, product, area, opts);
  }
  window.DRMockup = {kind, draw};
})();
