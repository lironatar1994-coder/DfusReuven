/* "בתמונה" for design-and-print products: the customer's own design (front, and back when there is one) set in a
   drawn scene. An invitation or a thank-you card lies on a wooden table by its open envelope with a branch of
   eucalyptus; business cards on dark stone; seating cards and table numbers stand on a table; the entrance sign stands on
   an easel; stickers on a sheet and on a gift bag; a mazal tov notice pinned to a board, a death notice on a stone wall; a
   magnet on a fridge (a souvenir magnet too; souvenir wallet cards fanned on a tablecloth); letterhead and envelopes on a desk with a pen, and the business set together; anything else lies
   flat. All on a canvas, no photos. p (0–1) lets the paper settle onto the table.
   Used by store.js (the print product page) through window.DR_SCENE. */
(() => {
  'use strict';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const seeded = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const shade = (hex, k) => { const n = parseInt(String(hex).slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => clamp(Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)), 0, 255)); return `rgb(${c.join(',')})`; };

  /* ---------- surfaces ---------- */
  function wood(g, W, H) {
    const rnd = seeded(11), base = g.createLinearGradient(0, 0, W * .3, H);
    base.addColorStop(0, '#BC9266'); base.addColorStop(1, '#A57A4F'); g.fillStyle = base; g.fillRect(0, 0, W, H);
    const plank = Math.max(70, H * .32);
    for (let y = -plank * .4, i = 0; y < H; y += plank, i++) {
      g.fillStyle = `rgba(${i % 2 ? '255,236,210' : '70,40,15'},${.05 + rnd() * .05})`; g.fillRect(0, y, W, plank);
      g.fillStyle = 'rgba(55,32,14,.4)'; g.fillRect(0, y, W, Math.max(1, H * .003));
    }
    g.lineWidth = 1;
    for (let i = 0; i < 90; i++) {
      const y = rnd() * H, a = 2 + rnd() * 7, f = .003 + rnd() * .012, ph = rnd() * 6;
      g.strokeStyle = `rgba(70,38,16,${.06 + rnd() * .1})`; g.beginPath();
      for (let x = 0; x <= W; x += 8) { const yy = y + Math.sin(x * f + ph) * a; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
      g.stroke();
    }
    const light = g.createRadialGradient(W * .32, H * .25, 0, W * .5, H * .5, Math.max(W, H) * .85);
    light.addColorStop(0, 'rgba(255,244,226,.26)'); light.addColorStop(1, 'rgba(35,18,6,.32)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }
  function slate(g, W, H) {
    const rnd = seeded(5), base = g.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, '#3A4046'); base.addColorStop(1, '#262A2F'); g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 260; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * .05})`; g.fillRect(rnd() * W, rnd() * H, 1.5, 1.5); }
    const light = g.createRadialGradient(W * .3, H * .2, 0, W * .5, H * .5, Math.max(W, H) * .8);
    light.addColorStop(0, 'rgba(255,255,255,.12)'); light.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }
  function linen(g, W, H) {
    const base = g.createLinearGradient(0, 0, W, H); base.addColorStop(0, '#F3EFE8'); base.addColorStop(1, '#E4DED3'); g.fillStyle = base; g.fillRect(0, 0, W, H);
    g.globalAlpha = .06; g.fillStyle = '#6B5B45';
    for (let x = 0; x < W; x += 3) g.fillRect(x, 0, 1, H);
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    g.globalAlpha = 1;
    const light = g.createRadialGradient(W * .35, H * .3, 0, W * .5, H * .5, Math.max(W, H) * .8);
    light.addColorStop(0, 'rgba(255,255,255,.3)'); light.addColorStop(1, 'rgba(60,45,25,.16)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }
  function studio(g, W, H, horizon = .64) {
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#F2F3F3'); bg.addColorStop(horizon - .01, '#E5E7E8'); bg.addColorStop(horizon, '#DADDDE'); bg.addColorStop(1, '#CED2D3');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
  }

  /* ---------- things on the table ---------- */
  // a sheet of paper (the design), turned, lying on the surface with its shadow and a light across it; e: settling
  function sheet(g, img, cx, cy, w, h, rot, e = 1, depth = 1) {
    g.save(); g.translate(cx, cy - (1 - e) * h * .1); g.rotate(rot + (1 - e) * .05);
    g.globalAlpha = clamp(e * 1.5, 0, 1);
    g.shadowColor = 'rgba(18,20,26,.38)'; g.shadowBlur = h * (.045 + (1 - e) * .12) * depth; g.shadowOffsetX = h * .012; g.shadowOffsetY = h * (.022 + (1 - e) * .06) * depth;
    g.fillStyle = '#FFFFFF'; g.fillRect(-w / 2, -h / 2, w, h);
    g.shadowColor = 'transparent';
    g.drawImage(img, -w / 2, -h / 2, w, h);
    const l = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); l.addColorStop(0, 'rgba(255,255,255,.12)'); l.addColorStop(.55, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(0,0,0,.07)');
    g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h);
    g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1; g.strokeRect(-w / 2 + .5, -h / 2 + .5, w - 1, h - 1);
    g.restore();
  }
  // an envelope with its flap open, in the chosen colour
  function envelope(g, cx, cy, w, h, rot, color, e = 1) {
    g.save(); g.translate(cx, cy - (1 - e) * h * .08); g.rotate(rot); g.globalAlpha = clamp(e * 1.6, 0, 1);
    // the open flap above the body, its paper and its liner
    g.fillStyle = shade(color, -.07);
    g.beginPath(); g.moveTo(-w / 2, -h / 2); g.lineTo(0, -h / 2 - h * .52); g.lineTo(w / 2, -h / 2); g.closePath();
    g.shadowColor = 'rgba(18,20,26,.3)'; g.shadowBlur = h * .06; g.shadowOffsetY = h * .03; g.fill(); g.shadowColor = 'transparent';
    g.fillStyle = shade(color, -.15); g.beginPath(); g.moveTo(-w / 2 + w * .05, -h / 2); g.lineTo(0, -h / 2 - h * .44); g.lineTo(w / 2 - w * .05, -h / 2); g.closePath(); g.fill();
    // the body, the pocket's folds and a light across it
    g.shadowColor = 'rgba(18,20,26,.32)'; g.shadowBlur = h * .07; g.shadowOffsetY = h * .035;
    g.fillStyle = color; g.fillRect(-w / 2, -h / 2, w, h); g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(0,0,0,.1)'; g.lineWidth = Math.max(1, h * .006);
    g.beginPath(); g.moveTo(-w / 2, h / 2); g.lineTo(-w * .06, h * .02); g.moveTo(w / 2, h / 2); g.lineTo(w * .06, h * .02); g.moveTo(-w / 2, -h / 2); g.lineTo(-w * .08, h * .02); g.lineTo(w * .08, h * .02); g.lineTo(w / 2, -h / 2); g.stroke();
    const l = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); l.addColorStop(0, 'rgba(255,255,255,.14)'); l.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h);
    g.restore();
  }
  // an envelope face up, addressed to the first guest on the list (the envelopes are printed with the addresses)
  function addressed(g, cx, cy, w, h, rot, color, address, e = 1) {
    g.save(); g.translate(cx, cy - (1 - e) * h * .08); g.rotate(rot); g.globalAlpha = clamp(e * 1.6, 0, 1);
    g.shadowColor = 'rgba(18,20,26,.32)'; g.shadowBlur = h * .07; g.shadowOffsetY = h * .035;
    g.fillStyle = color; g.fillRect(-w / 2, -h / 2, w, h); g.shadowColor = 'transparent';
    // the stamp in the corner
    const sw = w * .11, sh = sw * 1.2, sx = -w / 2 + w * .06, sy = -h / 2 + h * .1;
    g.fillStyle = '#FFFFFF'; g.fillRect(sx, sy, sw, sh); g.fillStyle = '#7FA7C9'; g.fillRect(sx + sw * .14, sy + sh * .12, sw * .72, sh * .62);
    g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 1; g.strokeRect(sx, sy, sw, sh);
    // the name on the first line, the address under it, in the middle of the envelope
    const [name, ...rest] = String(address).split(/,\s*/), ink = '#2B2F36';
    g.fillStyle = ink; g.textAlign = 'center'; g.direction = 'rtl'; g.textBaseline = 'middle';
    let size = h * .085; g.font = `600 ${size}px "Frank Ruhl Libre", serif`; while (g.measureText(name).width > w * .7 && size > h * .04) { size *= .92; g.font = `600 ${size}px "Frank Ruhl Libre", serif`; }
    g.fillText(name, w * .06, -h * .02);
    if (rest.length) { g.font = `400 ${size * .78}px Rubik, sans-serif`; g.fillStyle = '#5E6470'; g.fillText(rest.join(', ').slice(0, 60), w * .06, h * .1); }
    const l = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); l.addColorStop(0, 'rgba(255,255,255,.14)'); l.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h);
    g.restore();
  }
  // a branch of eucalyptus: round leaves along a curved stem
  function eucalyptus(g, x, y, len, rot, e = 1) {
    g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = clamp(e * 1.4, 0, 1);
    g.shadowColor = 'rgba(20,30,20,.3)'; g.shadowBlur = len * .05; g.shadowOffsetY = len * .02;
    g.strokeStyle = '#6E7F60'; g.lineWidth = Math.max(1.5, len * .014); g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * .5, -len * .12, len, -len * .02); g.stroke();
    for (let i = 1; i <= 10; i++) {
      const t = i / 11, px = len * t, py = -len * .24 * t * (1 - t), r = len * (.085 - t * .035);
      [-1, 1].forEach((sd, j) => {
        const lx = px + (j ? r * .25 : -r * .2), ly = py + sd * r * .95;
        const leaf = g.createRadialGradient(lx - r * .3, ly - r * .3, 0, lx, ly, r);
        leaf.addColorStop(0, (i + j) % 2 ? '#B4C3AF' : '#A9BBA6'); leaf.addColorStop(1, (i + j) % 2 ? '#7F9579' : '#748B70');
        g.fillStyle = leaf; g.beginPath(); g.ellipse(lx, ly, r, r * .9, sd * .3, 0, Math.PI * 2); g.fill();
      });
    }
    g.restore();
  }
  // a folded card standing on the table, turned a little
  function tent(g, face, cx, base, w, yaw, e = 1) {
    const h = w * face.height / face.width, hr = h * (1 - yaw), top = base - h, lean = h * .04;
    g.save(); g.globalAlpha = clamp(e * 1.5, 0, 1); g.translate(0, -(1 - e) * h * .08);
    g.fillStyle = '#E9E7E2'; g.beginPath(); g.moveTo(cx - w / 2, top); g.lineTo(cx + w / 2, base - hr); g.lineTo(cx + w / 2 + w * .06, base - hr - h * .04); g.lineTo(cx - w / 2 + w * .06, top - h * .04); g.closePath(); g.fill();
    g.save(); g.fillStyle = 'rgba(30,40,50,.3)'; g.shadowColor = 'rgba(30,40,50,.5)'; g.shadowBlur = h * .12;
    g.beginPath(); g.moveTo(cx - w / 2, base); g.lineTo(cx + w / 2, base); g.lineTo(cx + w / 2 + w * .2, base + h * .12); g.lineTo(cx - w / 2 + w * .2, base + h * .12); g.closePath(); g.fill(); g.restore();
    const cols = Math.ceil(w);
    for (let i = 0; i < cols; i++) { const f = i / cols, ch = h + (hr - h) * f; g.drawImage(face, f * face.width, 0, face.width / cols + 1, face.height, cx - w / 2 + i, base - ch + lean * (1 - f), 1.6, ch - lean * (1 - f)); }
    const sh = g.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0); sh.addColorStop(0, 'rgba(255,255,255,.06)'); sh.addColorStop(1, 'rgba(0,0,0,.09)'); g.fillStyle = sh; g.fillRect(cx - w / 2, top, w, h);
    g.restore();
  }

  // a pen lying on the desk
  function pen(g, x, y, len, rot, e = 1) {
    g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = clamp(e * 1.4, 0, 1);
    const w = len * .055;
    g.shadowColor = 'rgba(15,15,20,.4)'; g.shadowBlur = w * 1.4; g.shadowOffsetY = w * .6;
    const body = g.createLinearGradient(0, -w / 2, 0, w / 2); body.addColorStop(0, '#3A3F47'); body.addColorStop(.45, '#20242A'); body.addColorStop(1, '#0E1013');
    g.fillStyle = body; g.beginPath(); g.roundRect ? g.roundRect(0, -w / 2, len * .82, w, w / 2) : g.rect(0, -w / 2, len * .82, w); g.fill();
    g.shadowColor = 'transparent';
    const tip = g.createLinearGradient(0, -w / 2, 0, w / 2); tip.addColorStop(0, '#E6E1D3'); tip.addColorStop(.5, '#B9B19C'); tip.addColorStop(1, '#8E8672');
    g.fillStyle = tip; g.beginPath(); g.moveTo(len * .82, -w * .42); g.lineTo(len, 0); g.lineTo(len * .82, w * .42); g.closePath(); g.fill();
    g.fillStyle = '#C9C2AE'; g.fillRect(len * .12, -w / 2 - w * .12, len * .3, w * .22);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(len * .02, -w * .3, len * .78, w * .12);
    g.restore();
  }
  // a sticker stuck on: its own shape (round or not), with a thin shadow
  function stuck(g, img, cx, cy, w, h, rot, round, e = 1, lift = 0) {
    g.save(); g.translate(cx, cy - (1 - e) * h * .1); g.rotate(rot); g.globalAlpha = clamp(e * 1.5, 0, 1);
    g.shadowColor = `rgba(20,20,25,${.28 + lift * .2})`; g.shadowBlur = h * (.025 + lift * .08); g.shadowOffsetY = h * (.012 + lift * .06);
    g.beginPath(); if (round) g.arc(0, 0, w / 2, 0, Math.PI * 2); else g.rect(-w / 2, -h / 2, w, h);
    g.fillStyle = '#FFFFFF'; g.fill(); g.shadowColor = 'transparent'; g.clip();
    g.drawImage(img, -w / 2, -h / 2, w, h);
    const l = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); l.addColorStop(0, 'rgba(255,255,255,.16)'); l.addColorStop(1, 'rgba(0,0,0,.06)'); g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h);
    g.restore();
  }
  function cork(g, W, H) {
    const rnd = seeded(21); g.fillStyle = '#B98B5E'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 40; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '90,55,25' : '235,200,150'},${.1 + rnd() * .25})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2.4, 1 + rnd() * 2.4); }
    const light = g.createRadialGradient(W * .35, H * .25, 0, W * .5, H * .5, Math.max(W, H) * .8); light.addColorStop(0, 'rgba(255,240,215,.22)'); light.addColorStop(1, 'rgba(40,20,5,.35)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }
  function stone(g, W, H) {
    const rnd = seeded(31); g.fillStyle = '#CDBB9B'; g.fillRect(0, 0, W, H);
    const rowH = Math.max(40, H / 7);
    for (let y = 0, r = 0; y < H; y += rowH, r++) {
      for (let x = -(r % 2) * rowH * .9; x < W; ) {
        const w = rowH * (1.3 + rnd() * 1.1), v = rnd();
        g.fillStyle = `rgb(${Math.round(214 - v * 26)},${Math.round(198 - v * 24)},${Math.round(166 - v * 22)})`;
        g.fillRect(x + 2, y + 2, w - 4, rowH - 4);
        for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '120,100,70' : '250,240,220'},${.08 + rnd() * .12})`; g.fillRect(x + rnd() * w, y + rnd() * rowH, 1.5 + rnd() * 3, 1.5 + rnd() * 3); }
        x += w;
      }
      g.fillStyle = 'rgba(110,95,70,.5)'; g.fillRect(0, y, W, 2);
    }
    const light = g.createLinearGradient(0, 0, W, H); light.addColorStop(0, 'rgba(255,248,230,.25)'); light.addColorStop(1, 'rgba(60,45,25,.28)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }
  function fridge(g, W, H) {
    const base = g.createLinearGradient(0, 0, W, 0); base.addColorStop(0, '#E9ECEE'); base.addColorStop(.5, '#F7F8F9'); base.addColorStop(1, '#DDE1E4'); g.fillStyle = base; g.fillRect(0, 0, W, H);
    const rnd = seeded(41); g.globalAlpha = .05; g.fillStyle = '#7A8590'; for (let x = 0; x < W; x += 2) if (rnd() > .55) g.fillRect(x, 0, 1, H); g.globalAlpha = 1;
    // the handle on the right, the gap between the doors
    const hx = W * .9, hg = g.createLinearGradient(hx - W * .02, 0, hx + W * .02, 0); hg.addColorStop(0, '#B6BDC3'); hg.addColorStop(.5, '#F2F4F5'); hg.addColorStop(1, '#9AA3AA');
    g.save(); g.shadowColor = 'rgba(30,40,50,.3)'; g.shadowBlur = W * .02; g.shadowOffsetX = -W * .006; g.fillStyle = hg; g.beginPath(); g.roundRect ? g.roundRect(hx - W * .016, H * .08, W * .032, H * .62, W * .016) : g.rect(hx - W * .016, H * .08, W * .032, H * .62); g.fill(); g.restore();
    g.fillStyle = 'rgba(80,90,100,.35)'; g.fillRect(0, H * .82, W, 3);
    const light = g.createRadialGradient(W * .3, H * .2, 0, W * .5, H * .5, Math.max(W, H) * .9); light.addColorStop(0, 'rgba(255,255,255,.3)'); light.addColorStop(1, 'rgba(40,50,60,.14)'); g.fillStyle = light; g.fillRect(0, 0, W, H);
  }

  /* ---------- the scenes ---------- */
  // fits a paper of the design's proportions in a box of the scene
  const fit = (img, longest) => { const r = img.height / img.width; return r >= 1 ? {w: longest / r, h: longest} : {w: longest, h: longest * r}; };
  const SCENES = {
    // a sheet of stickers on linen, one of them stuck on a kraft gift bag
    stickers(g, W, H, {front, e}) {
      linen(g, W, H);
      const S = Math.min(W, H * 1.2), round = Math.abs(front.width - front.height) < 2, r = front.height / front.width;
      // the sheet
      const sw = S * .5, sh = sw * 1.32, sx = W / 2 + S * .2, sy = H / 2 + S * .02;
      g.save(); g.translate(sx, sy); g.rotate(.06); g.globalAlpha = clamp(e * 1.5, 0, 1);
      g.shadowColor = 'rgba(18,20,26,.3)'; g.shadowBlur = sh * .04; g.shadowOffsetY = sh * .02; g.fillStyle = '#FFFFFF'; g.fillRect(-sw / 2, -sh / 2, sw, sh); g.shadowColor = 'transparent';
      const cols = round ? 2 : 2, rows = round ? 3 : 4, cw = sw * .4, ch = round ? cw : cw * r, gx = (sw - cols * cw) / (cols + 1), gy = (sh - rows * ch) / (rows + 1);
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { if (i === 0 && j === 1) continue; g.save(); g.translate(-sw / 2 + gx + j * (cw + gx) + cw / 2, -sh / 2 + gy + i * (ch + gy) + ch / 2); g.beginPath(); if (round) g.arc(0, 0, cw / 2, 0, Math.PI * 2); else g.rect(-cw / 2, -ch / 2, cw, ch); g.clip(); g.drawImage(front, -cw / 2, -ch / 2, cw, ch); g.restore(); }
      // the empty place of the one that was taken
      g.save(); g.translate(-sw / 2 + gx * 2 + cw * 1.5, -sh / 2 + gy + ch / 2); g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 1; g.beginPath(); if (round) g.arc(0, 0, cw / 2, 0, Math.PI * 2); else g.rect(-cw / 2, -ch / 2, cw, ch); g.stroke(); g.restore();
      g.restore();
      // the kraft bag, its folded top, and the sticker on it
      const bw = S * .42, bh = bw * 1.25, bx = W / 2 - S * .2, by = H / 2 + S * .04;
      g.save(); g.translate(bx, by); g.rotate(-.05); g.globalAlpha = clamp(e * 1.5, 0, 1);
      g.shadowColor = 'rgba(30,20,10,.32)'; g.shadowBlur = bh * .05; g.shadowOffsetY = bh * .025;
      const kraft = g.createLinearGradient(-bw / 2, 0, bw / 2, 0); kraft.addColorStop(0, '#B98E5F'); kraft.addColorStop(.5, '#CDA374'); kraft.addColorStop(1, '#B08455');
      g.fillStyle = kraft; g.fillRect(-bw / 2, -bh / 2, bw, bh); g.shadowColor = 'transparent';
      g.fillStyle = 'rgba(70,45,20,.18)'; g.fillRect(-bw / 2, -bh / 2, bw, bh * .16);
      g.fillStyle = 'rgba(255,240,215,.25)'; g.fillRect(-bw / 2, -bh / 2 + bh * .16, bw, 2);
      g.restore();
      const kw = bw * (round ? .62 : .74), kh = round ? kw : kw * r;
      stuck(g, front, bx, by + bh * .06, kw, kh, -.05, round, e);
      // one more, lifted off the sheet
      stuck(g, front, sx + sw * .18, sy - sh * .5, sw * .4, round ? sw * .4 : sw * .4 * r, .2, round, e, 1);
    },
    // the notice pinned to the synagogue's board
    board(g, W, H, {front, e}) {
      cork(g, W, H);
      const S = Math.min(W, H), c = fit(front, S * .86), cx = W / 2, cy = H / 2 + S * .02;
      sheet(g, front, cx, cy, c.w, c.h, -.02, e, .6);
      for (const k of [-1, 1]) { const x = cx + k * c.w * .38, y = cy - c.h * .46; g.save(); g.globalAlpha = clamp(e * 1.5, 0, 1); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = S * .012; g.shadowOffsetY = S * .006; const pin = g.createRadialGradient(x - S * .006, y - S * .006, 0, x, y, S * .016); pin.addColorStop(0, '#F07A8A'); pin.addColorStop(1, '#B8243A'); g.fillStyle = pin; g.beginPath(); g.arc(x, y, S * .016, 0, Math.PI * 2); g.fill(); g.restore(); }
    },
    // the notice pasted on a stone wall
    wall(g, W, H, {front, e}) {
      stone(g, W, H);
      const S = Math.min(W, H), c = fit(front, S * .84);
      sheet(g, front, W / 2, H / 2 + S * .01, c.w, c.h, .008, e, .35);
    },
    // the magnet on the fridge, by a child's drawing
    fridge(g, W, H, {front, e}) {
      fridge(g, W, H);
      const S = Math.min(W, H * 1.3), c = fit(front, S * .5);
      // the drawing, held by a round magnet
      const dw = S * .3, dh = dw * 1.3, dx = W * .27, dy = H * .3;
      g.save(); g.translate(dx, dy); g.rotate(-.08); g.globalAlpha = clamp(e * 1.5, 0, 1); g.shadowColor = 'rgba(30,40,50,.25)'; g.shadowBlur = dh * .04; g.shadowOffsetY = dh * .02; g.fillStyle = '#FFFFFF'; g.fillRect(-dw / 2, -dh / 2, dw, dh); g.shadowColor = 'transparent';
      g.lineWidth = dw * .03; g.lineCap = 'round'; g.strokeStyle = '#F2B233'; g.beginPath(); g.arc(-dw * .22, -dh * .26, dw * .1, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#E2574C'; g.beginPath(); g.moveTo(-dw * .25, dh * .2); g.lineTo(0, -dh * .02); g.lineTo(dw * .25, dh * .2); g.stroke(); g.strokeRect(-dw * .2, dh * .2, dw * .4, dh * .2);
      g.strokeStyle = '#4FA36B'; g.beginPath(); g.moveTo(-dw * .42, dh * .42); g.quadraticCurveTo(0, dh * .36, dw * .42, dh * .42); g.stroke();
      const m = g.createRadialGradient(-dw * .02, -dh * .47, 0, 0, -dh * .45, dw * .08); m.addColorStop(0, '#6FB7E8'); m.addColorStop(1, '#1F6FAE'); g.fillStyle = m; g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = dw * .04; g.shadowOffsetY = dw * .02; g.beginPath(); g.arc(0, -dh * .45, dw * .075, 0, Math.PI * 2); g.fill();
      g.restore();
      sheet(g, front, W * .6, H * .55, c.w, c.h, .05, e, .45);
    },
    // souvenirs: a magnet on the fridge; wallet cards in a little fan on a tablecloth, as they wait on the guests' table
    keepsake(g, W, H, opts) {
      if (opts.cm.w >= 6) return SCENES.fridge(g, W, H, opts);
      const {front, e} = opts, S = Math.min(W, H), c = fit(front, S * .62);
      linen(g, W, H);
      [[-.2, -S * .2, .03, .7], [.17, S * .2, .02, .8], [-.02, 0, -.01, 1]].forEach(([rot, dx, dy, depth]) => sheet(g, front, W / 2 + dx, H / 2 + S * dy, c.w, c.h, rot, e, depth));
    },
    // letterhead on the desk with a pen; an envelope lies with a letter half out of it
    desk(g, W, H, {front, e}) {
      wood(g, W, H);
      const S = Math.min(W, H * 1.15);
      if (front.width > front.height) {
        const c = fit(front, S * .82), r = c.h / c.w;
        sheet(g, front, W / 2 + S * .02, H / 2 + S * .04, c.w, c.h, -.05, e);
        pen(g, W / 2 - S * .28, H / 2 + S * .3, S * .5, -.28, e);
        return;
      }
      const c = fit(front, S * .86);
      sheet(g, front, W / 2 - S * .04, H / 2 + S * .01, c.w, c.h, -.03, e);
      pen(g, W / 2 + c.w * .3, H / 2 + c.h * .38, S * .5, -.9, e);
    },
    // the business set: letterhead, an envelope, two business cards and a magnet, with a pen
    brand(g, W, H, {set, e}) {
      slate(g, W, H);
      const S = Math.min(W, H * 1.3), cx = W / 2, cy = H / 2;
      if (set.letter) { const c = fit(set.letter, S * .74); sheet(g, set.letter, cx - S * .18, cy, c.w, c.h, -.06, e, .9); }
      if (set.envelope) { const c = fit(set.envelope, S * .52); sheet(g, set.envelope, cx + S * .18, cy + S * .22, c.w, c.h, .08, e, .9); }
      if (set.cardBack) { const c = fit(set.cardBack, S * .3); sheet(g, set.cardBack, cx + S * .25, cy - S * .26, c.w, c.h, .2, e); }
      if (set.card) { const c = fit(set.card, S * .3); sheet(g, set.card, cx + S * .2, cy - S * .14, c.w, c.h, -.1, e); }
      if (set.magnet) { const c = fit(set.magnet, S * .28); sheet(g, set.magnet, cx + S * .38, cy + S * .02, c.w, c.h, .14, e, .7); }
      pen(g, cx - S * .38, cy + S * .36, S * .42, -.42, e);
    },
    // the invitation by its open envelope, its back peeking out beneath it, a branch of eucalyptus
    invite(g, W, H, {front, back, env, cm, e}) {
      wood(g, W, H);
      // addressed: the envelope lies face up beside the invitation, so the address shows
      if (env?.address) {
        const S = Math.min(W, H * 1.15), c = fit(front, S * .6), k = c.w / cm.w, ew = env.w * k, eh = env.h * k;
        addressed(g, W / 2 + S * .2, H / 2 - S * .04, ew, eh, .07, env.color, env.address, e);
        if (back) sheet(g, back, W / 2 - S * .3, H / 2 + S * .06, c.w, c.h, -.18, e, .8);
        sheet(g, front, W / 2 - S * .2, H / 2 + S * .02, c.w, c.h, -.06, e);
        eucalyptus(g, W / 2 - S * .02, H / 2 + c.h * .42, S * .3, .2, e);
        return;
      }
      const S = Math.min(W, H * 1.15), c = fit(front, S * .7), cx = W / 2 - S * .02, cy = H / 2 + S * .02, k = c.w / cm.w;
      if (env) { const ew = env.w * k, eh = env.h * k; if (env.address) addressed(g, cx + S * .2, cy - S * .14, ew, eh, .12, env.color, env.address, e); else envelope(g, cx + S * .2, cy - S * .14, ew, eh, .14, env.color, e); }
      if (back) sheet(g, back, cx - S * .15, cy + S * .07, c.w, c.h, -.22, e, .8);
      sheet(g, front, cx, cy, c.w, c.h, -.07, e);
      eucalyptus(g, cx + c.w * .36, cy + c.h * .4, S * .34, .18, e);
    },
    // two business cards, front and back, on dark stone
    cards(g, W, H, {front, back, e}) {
      slate(g, W, H);
      const S = Math.min(W, H * 1.3), c = fit(front, S * .52), cx = W / 2, cy = H / 2;
      sheet(g, back || front, cx + S * .13, cy - S * .08, c.w, c.h, .16, e, .8);
      sheet(g, front, cx - S * .07, cy + S * .07, c.w, c.h, -.1, e);
    },
    // a sheet (a flyer, a menu, a bentcher, a pad) lying flat on linen, its back beneath it
    flat(g, W, H, {front, back, e}) {
      linen(g, W, H);
      const S = Math.min(W, H * 1.15), c = fit(front, S * .76), cx = W / 2, cy = H / 2;
      if (back) sheet(g, back, cx + S * .12, cy - S * .03, c.w, c.h, .1, e, .8);
      sheet(g, front, cx - S * .03, cy + S * .01, c.w, c.h, -.05, e);
    },
    // the set: the invitation by its envelope, the menu lying beside it, a table number standing behind, a seating card in front
    suite(g, W, H, {set, env, cm, e}) {
      wood(g, W, H);
      const S = Math.min(W, H * 1.3), cx = W / 2, cy = H / 2;
      const inv = fit(set.invite, S * .5), k = inv.w / cm.w;
      if (set.table) tent(g, set.table, cx + S * .08, cy - S * .06, S * .3, .08, e);
      if (env) envelope(g, cx - S * .28, cy - S * .12, env.w * k, env.h * k, -.12, env.color, e);
      if (set.menu) { const m = fit(set.menu, S * .56); sheet(g, set.menu, cx + S * .28, cy + S * .02, m.w, m.h, .06, e, .9); }
      sheet(g, set.invite, cx - S * .12, cy + S * .03, inv.w, inv.h, -.06, e);
      if (set.seat) tent(g, set.seat, cx + S * .08, cy + S * .33, S * .19, .1, e);
      eucalyptus(g, cx - S * .42, cy + S * .38, S * .3, -.4, e);
    },
    // a card standing on the table
    stand(g, W, H, {front, e}) {
      wood(g, W, H);
      const S = Math.min(W, H * 1.2), w = front.width >= front.height ? S * .62 : S * .42;
      tent(g, front, W / 2 + S * .04, H * .7, w, .08, e);
      eucalyptus(g, W / 2 - w * .62, H * .78, S * .3, -.3, e);
    },
    // the entrance sign on a wooden easel against a warm wall
    easel(g, W, H, {front, e}) {
      const wall = g.createLinearGradient(0, 0, W, H); wall.addColorStop(0, '#F5EFE6'); wall.addColorStop(1, '#E8DFD2'); g.fillStyle = wall; g.fillRect(0, 0, W, H);
      const floor = g.createLinearGradient(0, H * .82, 0, H); floor.addColorStop(0, '#D9CDBB'); floor.addColorStop(1, '#CBBDA8'); g.fillStyle = floor; g.fillRect(0, H * .82, W, H * .18);
      const bh = H * .74, bw = bh * front.width / front.height, bx = W / 2 - bw / 2, by = H * .06 - (1 - e) * H * .04;
      const leg = (x1, y1, x2, y2, c) => { g.save(); g.strokeStyle = c; g.lineWidth = Math.max(4, bw * .045); g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.restore(); };
      leg(W / 2, by + bh * .05, W / 2 + bw * .1, H * .95, '#8C6A44');
      g.save(); g.fillStyle = 'rgba(60,40,20,.22)'; g.shadowColor = 'rgba(60,40,20,.4)'; g.shadowBlur = H * .05; g.beginPath(); g.ellipse(W / 2, H * .95, bw * .7, H * .025, 0, 0, Math.PI * 2); g.fill(); g.restore();
      leg(W / 2 - bw * .35, H * .96, W / 2 - bw * .12, by + bh * .1, '#A07A4E'); leg(W / 2 + bw * .35, H * .96, W / 2 + bw * .12, by + bh * .1, '#A07A4E');
      g.save(); g.globalAlpha = clamp(e * 1.5, 0, 1); g.shadowColor = 'rgba(40,30,20,.35)'; g.shadowBlur = H * .04; g.shadowOffsetY = H * .015; g.fillStyle = '#FFFFFF'; g.fillRect(bx, by, bw, bh); g.restore();
      g.save(); g.globalAlpha = clamp(e * 1.5, 0, 1); g.drawImage(front, bx, by, bw, bh); g.restore();
      g.save(); g.fillStyle = '#8C6A44'; g.shadowColor = 'rgba(40,30,20,.3)'; g.shadowBlur = 8; g.shadowOffsetY = 3; g.fillRect(bx - bw * .06, by + bh - 3, bw * 1.12, Math.max(6, bh * .03)); g.restore();
    },
  };
  // which scene a product's drawing gets (print-templates.js renderer names)
  const sceneOf = renderer => ({invitation: 'invite', thanks: 'invite', greeting: 'invite', 'business-cards': 'cards', seating: 'stand', tablenum: 'stand', welcome: 'easel', sign: 'easel',
    sticker: 'stickers', notice: 'board', mourning: 'wall', magnet: 'fridge', keepsake: 'keepsake', letterhead: 'desk', envelope: 'desk'}[renderer] || 'flat');
  function draw(cv, {renderer, front, back = null, envelope: env = null, cm, p = 1, set = null}) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.save(); g.clearRect(0, 0, W, H);
    SCENES[set ? (set.letter ? 'brand' : 'suite') : sceneOf(renderer)](g, W, H, {front, back, env, set, cm: cm || {w: 10, h: 15}, e: ease(p)});
    g.restore();
  }
  window.DR_SCENE = {draw, sceneOf};
})();
