/* Ready templates for design-and-print products (business cards and magnets, flyers, invitations, thank-you and holiday
   cards, bentchers, menus, seating cards, signs, stickers, notices, letterhead and envelopes, invoice pads,
   souvenir prayer cards and magnets), drawn on a canvas.
   One drawing serves both the live preview (on screen, no bleed) and the print file (300 dpi with 3 mm bleed), so what
   the customer sees is what is printed. Sizes are in cm; text sizes are fractions of the trimmed width.
   Used by store.js (the print product page). */
(() => {
  const RUBIK = '"Rubik", "Heebo", Arial, sans-serif', SERIF = '"Frank Ruhl Libre", "David", serif';
  // the faces a customer may choose for the names and titles (print-products.json "fonts"), each in the weight it has
  const FACES = [['Suez One', '400'], ['Bellefair', '400'], ['Amatic SC', '700'], ['Secular One', '400']];
  let fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    if (!document.querySelector('link[data-print-fonts]')) document.head.insertAdjacentHTML('beforeend', '<link data-print-fonts rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700&family=Suez+One&family=Bellefair&family=Amatic+SC:wght@700&family=Secular+One&display=swap">');
    fontsReady = Promise.all(['400', '500', '700', '800'].map(w => document.fonts.load(`${w} 40px "Rubik"`, 'אבג abc').catch(() => null))
      .concat(['500', '700'].map(w => document.fonts.load(`${w} 40px "Frank Ruhl Libre"`, 'אבג').catch(() => null)))
      .concat(FACES.map(([family, w]) => document.fonts.load(`${w} 40px "${family}"`, 'אבג').catch(() => null))));
    return fontsReady;
  }
  // the names' and titles' face: the one chosen, else the template's own
  const face = (font, family = SERIF, weight = 700) => font ? {family: `"${font.family}", ${SERIF}`, weight: Number(font.weight)} : {family, weight};
  // dark ink on light colours, white on dark ones
  const ink = hex => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1F2A37' : '#FFFFFF'; };
  const isLatin = s => /^[\s\d+\-().@/:_,.a-z]*$/i.test(s) && /[\da-z@]/i.test(s);
  // inside Hebrew text, numbers with separators (9:00–20:00, 03-1234567) keep their left-to-right order
  const isolate = s => s.replace(/\d+(?:[:.,/+\-–()\s]+\d+)+/g, m => `\u2066${m}\u2069`);
  // A sample standing in for a field the customer has not filled arrives marked (store.js), and is drawn faded: the
  // card keeps its shape while it is being filled, and what is still an example reads as one. Never in a print file.
  const MARK = '\u2063', DIM = '\u2062';
  const isGhost = s => typeof s === 'string' && (s.includes(MARK) || s.includes(DIM));
  const markOf = s => typeof s !== 'string' ? '' : s.includes(DIM) ? DIM : s.includes(MARK) ? MARK : '';
  const unmark = s => typeof s === 'string' ? s.split(MARK).join('').split(DIM).join('') : s;
  const ghostIf = (src, s) => s && isGhost(src) ? markOf(src) + unmark(s) : s;
  // a date field's value, sample or not, when it is a real date
  const dateOf = v => { const c = unmark(v || ''); return c && globalThis.DR_HEBDATE?.valid(c) ? c : ''; };

  // one line of text, shrunk until it fits; latin-only text (phones, emails) is drawn left-to-right
  function line(ctx, text, x, y, {size, weight = 400, family = RUBIK, color = '#1F2A37', align = 'right', maxW = Infinity, min = size * .55, spacing = 0}) {
    if (!text) return 0;
    const mark = markOf(text); text = unmark(text);
    if (!text) return 0;
    let s = size;
    for (;;) { ctx.font = `${weight} ${s}px ${family}`; if (ctx.measureText(text).width <= maxW || s <= min) break; s *= .95; }
    ctx.save();
    // a sample at most of its strength (the card reads as a design from the first look, and a sample still reads as one);
    // the other lines while a field is typed in, dimmer
    if (mark) ctx.globalAlpha *= mark === DIM ? .38 : .66;
    const latin = isLatin(text);
    ctx.fillStyle = color; ctx.textBaseline = 'alphabetic'; ctx.direction = latin ? 'ltr' : 'rtl'; ctx.textAlign = align;
    if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing * s}px`;
    ctx.fillText(latin ? text : isolate(text), x, y);
    ctx.restore();
    return s;
  }
  // several lines, wrapped by words and on new lines
  function block(ctx, text, x, y, {size, weight = 400, family = RUBIK, color, align = 'right', maxW, lineHeight = 1.35, maxLines = 6}) {
    if (!text) return y;
    const mark = markOf(text); text = unmark(text);
    ctx.font = `${weight} ${size}px ${family}`;
    const out = [];
    for (const para of String(text).split('\n')) {
      let cur = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${word}` : word;
        if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = word; } else cur = next;
      }
      out.push(cur);
    }
    out.slice(0, maxLines).forEach((t, i) => line(ctx, mark && t ? mark + t : t, x, y + i * size * lineHeight, {size, weight, family, color, align, maxW}));
    return y + Math.min(out.length, maxLines) * size * lineHeight;
  }
  // the customer's logo inside a box (keeps its proportions), or their initial in a circle
  function mark(ctx, logo, cx, cy, box, {fill, letterColor, name}) {
    if (logo) {
      const k = Math.min(box / logo.width, box / logo.height), w = logo.width * k, h = logo.height * k;
      ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
      return;
    }
    const initial = unmark(name || '').trim().charAt(0);
    if (!initial) return;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, box / 2, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
    line(ctx, initial, cx, cy + box * .2, {size: box * .55, weight: 700, color: letterColor, align: 'center'});
  }

  /* ---------- business cards ---------- */
  function card(ctx, W, H, {template, color, f, logo, side}) {
    const m = W * .07, fg = ink(color), soft = '#5E6673';
    const contact = [f.phone, f.email, f.address].filter(Boolean);
    if (side === 'back') {
      const bg = template === 'elegant' ? '#FFFDF8' : color;
      ctx.fillStyle = bg; ctx.fillRect(-W, -H, W * 3, H * 3);
      const c = template === 'elegant' ? color : ink(color);
      if (logo || !f.role) { mark(ctx, logo, W / 2, H * .42, H * .42, {fill: c, letterColor: bg, name: f.name}); line(ctx, f.name, W / 2, H * .82, {size: W * .045, weight: 600, color: c, align: 'center', maxW: W - 2 * m}); }
      else { line(ctx, f.name, W / 2, H * .5, {size: W * .08, weight: template === 'elegant' ? 700 : 800, family: template === 'elegant' ? SERIF : RUBIK, color: c, align: 'center', maxW: W - 2 * m}); line(ctx, f.role, W / 2, H * .66, {size: W * .04, color: c, align: 'center', maxW: W - 2 * m}); }
      return;
    }
    if (template === 'full') {
      ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H * 3);
      line(ctx, f.name, W - m, m + W * .07, {size: W * .075, weight: 800, color: fg, maxW: W * .62});
      line(ctx, f.role, W - m, m + W * .125, {size: W * .04, color: fg, maxW: W * .62});
      mark(ctx, logo, m + H * .17, m + H * .17, H * .34, {fill: fg, letterColor: color, name: f.name});
      contact.forEach((t, i) => line(ctx, t, W - m, H - m - (contact.length - 1 - i) * W * .048, {size: W * .035, color: fg, maxW: W - 2 * m}));
    } else if (template === 'elegant') {
      ctx.fillStyle = '#FFFDF8'; ctx.fillRect(-W, -H, W * 3, H * 3);
      if (logo) mark(ctx, logo, W / 2, H * .2, H * .22, {name: f.name});
      line(ctx, f.name, W / 2, H * (logo ? .5 : .42), {size: W * .08, weight: 700, family: SERIF, color: '#1F2A37', align: 'center', maxW: W - 2 * m});
      line(ctx, f.role, W / 2, H * (logo ? .61 : .54), {size: W * .037, color: soft, align: 'center', maxW: W - 2 * m, spacing: .08});
      ctx.fillStyle = color; ctx.fillRect(W / 2 - W * .06, H * (logo ? .67 : .61), W * .12, W * .004);
      line(ctx, [f.phone, f.email].filter(Boolean).join('   ·   '), W / 2, H - m - W * .045, {size: W * .033, color: '#1F2A37', align: 'center', maxW: W - 2 * m});
      line(ctx, f.address, W / 2, H - m, {size: W * .031, color: soft, align: 'center', maxW: W - 2 * m});
    } else if (template === 'stripe') {
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
      const band = W * .27;
      ctx.fillStyle = color; ctx.fillRect(W - band, -H, band + W, H * 3);
      mark(ctx, logo, W - band / 2, H / 2, band * .62, {fill: fg, letterColor: color, name: f.name});
      const x = W - band - m * .9, maxW = W - band - m * 1.9;
      line(ctx, f.name, x, m + W * .07, {size: W * .07, weight: 800, maxW});
      line(ctx, f.role, x, m + W * .118, {size: W * .038, color: soft, maxW});
      contact.forEach((t, i) => line(ctx, t, x, H - m - (contact.length - 1 - i) * W * .046, {size: W * .033, maxW}));
    } else {
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
      line(ctx, f.name, W - m, m + W * .07, {size: W * .075, weight: 800, maxW: W * .62});
      line(ctx, f.role, W - m, m + W * .122, {size: W * .04, color: soft, maxW: W * .62});
      ctx.fillStyle = color; ctx.fillRect(W - m - W * .1, m + W * .145, W * .1, W * .006);
      mark(ctx, logo, m + H * .17, m + H * .17, H * .34, {fill: color, letterColor: ink(color), name: f.name});
      contact.forEach((t, i) => line(ctx, t, W - m, H - m - (contact.length - 1 - i) * W * .048, {size: W * .035, maxW: W - 2 * m}));
    }
  }

  /* ---------- flyers ---------- */
  function flyer(ctx, W, H, {template, color, f, logo, side}) {
    const u = W / 100, m = 8 * u, fg = ink(color), contact = [f.phone, f.address].filter(Boolean).join('   ·   ');
    if (side === 'back') {
      ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H * 3);
      if (logo) mark(ctx, logo, W / 2, H * .3, 30 * u, {});
      line(ctx, f.headline, W / 2, H * (logo ? .5 : .4), {size: 11 * u, weight: 800, color: fg, align: 'center', maxW: W - 2 * m});
      block(ctx, f.details, W / 2, H * (logo ? .58 : .5), {size: 4.2 * u, color: fg, align: 'center', maxW: W - 2 * m});
      line(ctx, contact, W / 2, H - m, {size: 4 * u, weight: 600, color: fg, align: 'center', maxW: W - 2 * m});
      return;
    }
    if (template === 'event') {
      ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H * 3);
      if (logo) mark(ctx, logo, W / 2, m + 9 * u, 18 * u, {});
      line(ctx, f.headline, W / 2, H * .34, {size: 15 * u, weight: 800, color: fg, align: 'center', maxW: W - 2 * m});
      line(ctx, f.sub, W / 2, H * .34 + 9 * u, {size: 5.5 * u, weight: 500, color: fg, align: 'center', maxW: W - 2 * m});
      ctx.fillStyle = fg; ctx.globalAlpha = .6; ctx.fillRect(W / 2 - 8 * u, H * .34 + 15 * u, 16 * u, .5 * u); ctx.globalAlpha = 1;
      block(ctx, f.details, W / 2, H * .34 + 25 * u, {size: 4.6 * u, color: fg, align: 'center', maxW: W - 2 * m});
      line(ctx, contact, W / 2, H - m, {size: 4.2 * u, weight: 600, color: fg, align: 'center', maxW: W - 2 * m});
    } else if (template === 'clean') {
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
      ctx.fillStyle = color; ctx.fillRect(W - 3.2 * u, -H, W, H * 3);
      const x = W - m - 2 * u, maxW = W - 2 * m - 2 * u;
      if (logo) mark(ctx, logo, m + 8 * u, m + 8 * u, 16 * u, {});
      line(ctx, f.headline, x, H * .3, {size: 13 * u, weight: 800, maxW});
      line(ctx, f.sub, x, H * .3 + 9 * u, {size: 5.4 * u, weight: 600, color, maxW});
      ctx.fillStyle = '#E6E8EC'; ctx.fillRect(m, H * .3 + 14 * u, maxW, .35 * u);
      block(ctx, f.details, x, H * .3 + 23 * u, {size: 4.6 * u, color: '#1F2A37', maxW});
      line(ctx, contact, x, H - m, {size: 4.2 * u, weight: 600, color, maxW});
    } else {
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
      const top = H * .44;
      ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + top);
      line(ctx, f.headline, W / 2, top * .55, {size: 16 * u, weight: 800, color: fg, align: 'center', maxW: W - 2 * m});
      line(ctx, f.sub, W / 2, top * .55 + 10 * u, {size: 6 * u, weight: 600, color: fg, align: 'center', maxW: W - 2 * m});
      const end = block(ctx, f.details, W / 2, top + 13 * u, {size: 4.8 * u, color: '#1F2A37', align: 'center', maxW: W - 2 * m});
      if (logo) mark(ctx, logo, W / 2, Math.min(end + 12 * u, H - 24 * u), 16 * u, {});
      const bar = 12 * u;
      ctx.fillStyle = color; ctx.fillRect(-W, H - bar, W * 3, bar + H);
      line(ctx, contact, W / 2, H - bar / 2 + 1.5 * u, {size: 4.2 * u, weight: 600, color: fg, align: 'center', maxW: W - 2 * m});
    }
  }

  /* ---------- shared by invitations and thank-you cards ---------- */
  // a colour mixed toward white (t = 0..1)
  const tint = (hex, t) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(c => Math.round(c + (255 - c) * t)).join(',')})`; };
  const wrapLines = (ctx, text, size, weight, family, maxW, max) => {
    ctx.font = `${weight} ${size}px ${family}`;
    const greedy = width => {
      const out = [];
      for (const para of String(text).split('\n')) {
        let cur = '';
        for (const word of para.split(/[ \t]+/).filter(Boolean)) { const next = cur ? `${cur} ${word}` : word; if (ctx.measureText(next).width > width && cur) { out.push(cur); cur = word; } else cur = next; }
        if (cur) out.push(cur);
      }
      return out;
    };
    let lines = greedy(maxW);
    // balanced: as narrow as the text allows without adding a line, so the lines come out even
    if (lines.length > 1 && lines.length <= max) {
      let lo = maxW * .4, hi = maxW;
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (greedy(mid).length <= lines.length) hi = mid; else lo = mid; }
      lines = greedy(hi);
    }
    return lines.slice(0, max);
  };
  /* A centred column of lines between top and bottom: shrunk together when they do not fit, and given a little more air
     (then centred) when there is room, so one layout serves 12×18, 10×20, 15×15 and 10×15.
     item: {text, size, weight, family, color, gap (space before it), wrap (most lines), spacing} or {draw(ctx, x, y, h), h, gap} */
  function flow(ctx, items, {x, top, bottom, maxW, align = 'center'}) {
    const list = items.filter(it => it && (it.draw || it.text));
    if (!list.length) return;
    const measure = k => list.map(it => {
      if (it.draw) return {it, h: it.h * k};
      const mark = markOf(it.text), text = unmark(it.text);
      const size = it.size * k, lines = (it.wrap ? wrapLines(ctx, text, size, it.weight || 400, it.family || RUBIK, maxW, it.wrap) : [text]).map(t => mark && t ? mark + t : t);
      return {it, size, lines, h: lines.length * size * (it.lh || 1.28)};
    });
    const total = (rows, k, g = 1) => rows.reduce((sum, row, i) => sum + row.h + (i ? (row.it.gap || 0) * k * g : 0), 0);
    const room = bottom - top;
    let k = 1, rows = measure(1);
    for (let i = 0; i < 6 && total(rows, k) > room; i++) { k *= Math.max(.6, room / total(rows, k)) * .98; rows = measure(k); }
    const gaps = rows.reduce((sum, row, i) => sum + (i ? (row.it.gap || 0) * k : 0), 0);
    const grow = gaps ? Math.min(.7, Math.max(0, room - total(rows, k)) / gaps) : 0;
    let y = top + Math.max(0, room - total(rows, k, 1 + grow)) * .46;
    rows.forEach((row, i) => {
      if (i) y += (row.it.gap || 0) * k * (1 + grow);
      if (row.it.draw) row.it.draw(ctx, x, y, row.h);
      else row.lines.forEach((t, j) => line(ctx, t, x, y + row.size * (.92 + j * (row.it.lh || 1.28)), {size: row.size, weight: row.it.weight || 400, family: row.it.family || RUBIK, color: row.it.color || '#2B2F36', align, maxW, spacing: row.it.spacing || 0}));
      y += row.h;
    });
  }
  // a small centred ornament: two hairlines and a diamond
  const ornament = (color, u) => ({h: 3 * u, gap: 2.2 * u, draw: (ctx, x, y, h) => {
    const cy = y + h / 2, d = h * .22;
    ctx.save(); ctx.fillStyle = color; ctx.globalAlpha = .9;
    ctx.fillRect(x - h * 3.4, cy - u * .07, h * 2.7, u * .14); ctx.fillRect(x + h * .7, cy - u * .07, h * 2.7, u * .14);
    ctx.beginPath(); ctx.moveTo(x, cy - d * 1.6); ctx.lineTo(x + d, cy); ctx.lineTo(x, cy + d * 1.6); ctx.lineTo(x - d, cy); ctx.closePath(); ctx.fill();
    ctx.restore();
  }});
  // a deterministic scatter (the same confetti in the preview and in the print file)
  const seeded = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  // a leafy sprig: a curved stem with leaves on both sides, drawn from (x, y) toward `angle`
  function sprig(ctx, x, y, len, angle, color, u, bend = 1) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.lineCap = 'round';
    const cy = -len * .14 * bend, at = t => [len * t, 2 * (1 - t) * t * cy];
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * .5, cy, len, 0); ctx.stroke();
    for (let i = 1; i <= 8; i++) {
      const t = i / 9, [px, py] = at(t), l = len * .16 * (1 - t * .5), w = l * .36;
      [-1, 1].forEach((s, j) => {
        ctx.save(); ctx.translate(px, py); ctx.rotate(s * .75 - .12 * bend); ctx.globalAlpha = (i + j) % 2 ? .95 : .55;
        ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(l * .5, -w, l, 0); ctx.quadraticCurveTo(l * .5, w, 0, 0); ctx.fill(); ctx.restore();
      });
    }
    ctx.restore();
  }
  // "נועה ויוסף" -> "נ · י"
  const initials = names => { const w = String(names || '').trim().split(/\s+/).filter(Boolean); if (!w.length) return ''; const a = w[0].charAt(0), b = w.length > 1 ? w.at(-1).replace(/^ו(?=.)/, '').charAt(0) : ''; return b ? `${a} · ${b}` : a; };
  const HD = () => globalThis.DR_HEBDATE;

  /* ---------- invitations: weddings, bar/bat mitzvah and brit, the classic cream one ---------- */
  // the texts of an invitation, in reading order, from the fields of the product it belongs to
  function invitationText(f, variant) {
    const H = HD(), date = dateOf(f.date);
    const times = [['reception', 'קבלת פנים'], ['chuppah', variant === 'cream-invitations' ? 'שעת החופה' : 'חופה וקידושין'], ['time', 'בשעה']]
      .filter(([id]) => f[id]).map(([id, label]) => `${label} ${f[id]}`).join('   ·   ');
    const pair = variant !== 'simcha-invitations';
    // a haredi wording writes the groom and the bride apart, each with a title ("יוסף נ״י · עב״ג · נועה תחי׳")
    const formal = pair && !!(f.groom || f.bride);
    // "שתתקיים אי״ה" + "ביום שלישי, ז׳ באדר ב׳ תשפ״ז"
    const lead = unmark(f.dateLead || '').trim();
    return {
      bsd: f.bsd === '1' ? 'בס״ד' : '', invite: f.invite || '', occasion: pair ? '' : f.occasion || '', names: pair ? (formal ? '' : f.names || '') : f.name || '',
      formal, groom: formal ? f.groom || '' : '', groomTitle: formal ? f.groomTitle || '' : '', bride: formal ? f.bride || '' : '', brideTitle: formal ? f.brideTitle || '' : '',
      day: date ? ghostIf(f.date, `${lead ? `${lead} ב` : ''}${nb(H.weekday(date))}, ${nb(H.hebrew(date))}`) : '', greg: date && f.greg === '1' ? ghostIf(f.date, H.gregorian(date)) : '',
      times, venue: f.venue || '', address: f.address || '', right: pair ? f.parents1 || '' : '', left: pair ? f.parents2 || '' : '', parents: pair ? '' : f.parents || '',
      elders: f.elders ? ghostIf(f.elders, `המשמחים: ${unmark(f.elders).split('\n').map(x => x.trim()).filter(Boolean).join(' · ')}`) : '', jerusalem: f.jerusalem || '',
      verse: f.verse || '', mono: !pair ? '' : formal ? ghostIf(f.groom || f.bride, [unmark(f.groom).trim().charAt(0), unmark(f.bride).trim().charAt(0)].filter(Boolean).join(' · ')) : ghostIf(f.names, initials(unmark(f.names))),
    };
  }
  // words that stay on one line (a weekday, a Hebrew date): a non-breaking space between them
  const nb = s => String(s).replace(/ /g, '\u00A0');
  // the foot of an invitation, from the bottom up: the Jerusalem line, the grandparents, the parents
  const footHeight = (t, u) => (t.parents || t.right || t.left ? 13 * u : 0) + (t.elders ? 6 * u : 0) + (t.jerusalem ? 5 * u : 0);
  function footer(ctx, t, W, y, u, o) {
    if (t.jerusalem) { line(ctx, t.jerusalem, W / 2, y, {size: 2.9 * u, family: SERIF, color: o.soft, align: 'center', maxW: o.maxW}); y -= 5 * u; }
    if (t.elders) { line(ctx, t.elders, W / 2, y, {size: 3.1 * u, family: o.family, color: o.color, align: 'center', maxW: o.maxW}); y -= 6.2 * u; }
    parentsFoot(ctx, t, W, y, u, o);
  }
  // gold foil: a metallic gold with a band of light at `shine` (0–1 across the card); in the print file the names keep
  // their colour and the foil's mask is a file of its own
  function goldFoil(ctx, W, H, shine = .35) {
    const g = ctx.createLinearGradient(-W * .2, 0, W * 1.2, H * .5), s = Math.max(.04, Math.min(.96, shine));
    [[0, '#8A6A2E'], [Math.max(0, s - .2), '#B8913F'], [Math.max(0, s - .06), '#E2C77E'], [s, '#FFF4C9'], [Math.min(1, s + .06), '#E2C77E'], [Math.min(1, s + .22), '#A8823A'], [1, '#7E6128']]
      .forEach(([o, c]) => g.addColorStop(o, c));
    return g;
  }
  // a name in the names' face with its title smaller beside it ("יוסף נ״י"), shrunk together to fit
  const titled = (name, title, color, size, gap, maxW, D) => name && ({h: size * 1.15, gap, draw: (ctx, x, y, h) => {
    const s = h / 1.15, ts = s * .4, n = unmark(name);
    ctx.font = `${D.weight} ${s}px ${D.family}`; const nw = ctx.measureText(n).width;
    ctx.font = `${D.weight} ${ts}px ${D.family}`; const tw = title ? ctx.measureText(title).width + s * .22 : 0;
    const k = Math.min(1, maxW / (nw + tw)), right = x + (nw + tw) * k / 2, base = y + s * .92;
    line(ctx, name, right, base, {size: s * k, weight: D.weight, family: D.family, color, align: 'right', maxW: Infinity});
    if (title) line(ctx, title, right - nw * k - s * .22 * k, base - s * .04, {size: ts * k, weight: D.weight, family: D.family, color, align: 'right', maxW: Infinity});
  }});
  // the parents of both sides at the foot of the card (the groom's on the right), or one line of parents
  function parentsFoot(ctx, t, W, y, u, {color, soft, maxW, labels, family = RUBIK}) {
    if (!t.parents && !t.right && !t.left) return;
    if (t.parents) return line(ctx, t.parents, W / 2, y, {size: 4.4 * u, weight: 600, family, color, align: 'center', maxW});
    const cols = [[t.right, labels[0], W * .72], [t.left, labels[1], W * .28]].filter(([v]) => v);
    cols.forEach(([v, label, x]) => {
      const cx = cols.length === 1 ? W / 2 : x;
      line(ctx, label, cx, y - 5 * u, {size: 2.9 * u, family, color: soft, align: 'center', maxW: maxW / 2.2, spacing: .06});
      line(ctx, v, cx, y, {size: 3.9 * u, weight: 600, family, color, align: 'center', maxW: maxW / 2.2});
    });
  }
  // a dark card's warm gold, or dark ink on a light colour
  const gold = c => ink(c) === '#FFFFFF' ? '#E8D3A2' : '#1F2A37';
  // the dark card itself: a light or middle colour (gold, pink) is deepened until the gold reads on it
  const deep = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255], lum = .299 * c[0] + .587 * c[1] + .114 * c[2]; if (lum <= 70) return hex; const k = 70 / lum; return '#' + c.map(v => Math.round(v * k).toString(16).padStart(2, '0')).join(''); };
  // the couple's initials (or the child's) in a fine circle
  const monogram = (text, color, u, r = 10) => ({h: r * 2 * u, gap: 0, draw: (ctx, x, y, h) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.beginPath(); ctx.arc(x, y + h / 2, h / 2, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = .55; ctx.beginPath(); ctx.arc(x, y + h / 2, h / 2 - 1.3 * u, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    line(ctx, text, x, y + h / 2 + h * .17, {size: h * .42, weight: 700, family: SERIF, color, align: 'center', maxW: h * .86});
  }});
  // a frame with flourishes in the corners
  function ornate(ctx, W, H, u, color) {
    const a = 5 * u;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(a, a, W - 2 * a, H - 2 * a);
    ctx.lineWidth = .25 * u;
    for (const [x, y, sx, sy] of [[a, a, 1, 1], [W - a, a, -1, 1], [a, H - a, 1, -1], [W - a, H - a, -1, -1]]) {
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy);
      for (const k of [1, .62]) { ctx.beginPath(); ctx.moveTo(14 * u * k, 2.2 * u); ctx.bezierCurveTo(7 * u * k, 2.2 * u, 2.2 * u, 7 * u * k, 2.2 * u, 14 * u * k); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(4.2 * u, 4.2 * u, .9 * u, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  const TRADITIONAL = ['royal', 'royal-dark', 'jerusalem', 'damask', 'ornate', 'night'];
  function invitation(ctx, W, H, {template, color: chosen, f, side, variant, tone, print, font, foil, body: textFace}) {
    const color = ['night', 'royal-dark'].includes(template) ? deep(chosen) : chosen;
    // the names (and the initials) in gold foil: a solid ink for the foil's mask, a metallic gold on screen; the print file
    // itself keeps their colour (the foil goes on from its own file)
    const foilInk = foil && (foil.ink || !print) ? foil.ink || goldFoil(ctx, W, H, foil.shine) : null;
    // foil on the frame and the flourishes too, when chosen
    const deco = c => foil?.all && foilInk ? foilInk : c;
    const u = Math.min(W, H * .78) / 100, t = invitationText(f, variant), cream = variant === 'cream-invitations';
    // the text's face: classic (serif) in a haredi wording or a traditional design, modern otherwise, or as chosen
    const B = textFace === 'serif' || (textFace !== 'sans' && (t.formal || TRADITIONAL.includes(template))) ? SERIF : RUBIK;
    const txt = cream ? color : '#2B2F36', soft = cream ? color : '#6A6F78', accent = color;
    const paper = cream ? (print ? '#FFFFFF' : tone || '#F6EEDB') : tint(color, .955);
    const lit = cream ? txt : accent, label = cream ? soft : accent;
    const labels = ['הורי החתן', 'הורי הכלה'];
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const solid = ['arch', 'modern', 'confetti', 'night', 'royal-dark'].includes(template);
    const D = face(font, ['modern', 'confetti'].includes(template) ? RUBIK : SERIF, ['modern', 'confetti'].includes(template) ? 800 : 700);
    const mono = t.mono || ghostIf(t.names, initials(unmark(t.names)));

    if (side === 'back') {
      const onColor = solid && template !== 'arch', fg = ['night', 'royal-dark'].includes(template) ? gold(color) : onColor ? ink(color) : accent;
      fill(onColor ? color : template === 'arch' ? tint(color, .82) : template === 'botanical' ? '#FFFFFF' : paper);
      if (template === 'botanical') { sprig(ctx, -3 * u, H * .2, W * .62, -.5, color, u); sprig(ctx, W + 3 * u, H * .8, W * .62, Math.PI - .5, color, u); }
      if (template === 'classic' || template === 'frame') frame(ctx, W, H, u, deco(accent));
      if (template === 'ornate' || template === 'night') ornate(ctx, W, H, u, deco(template === 'night' ? fg : accent));
      if (template === 'monogram') { ctx.save(); ctx.strokeStyle = accent; ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore(); }
      if (template === 'arch') arch(ctx, W, H, u, color);
      if (template === 'royal' || template === 'royal-dark') royal(ctx, W, H, u, deco(fg));
      if (template === 'damask') { damask(ctx, W, H, u, color); panel(ctx, W * .2, H * .2, W * .6, H * .52, u, color); }
      if (template === 'jerusalem') skyline(ctx, W, H, u, color);
      const big = t.mono || t.names || t.occasion, cy = H * .44;
      if (t.mono) { ctx.save(); ctx.strokeStyle = foilInk || fg; ctx.lineWidth = .3 * u; ctx.globalAlpha = .8; ctx.beginPath(); ctx.arc(W / 2, cy, 19 * u, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
      line(ctx, big, W / 2, cy + 5 * u, {size: 14 * u, weight: t.mono ? 700 : D.weight, family: t.mono ? SERIF : D.family, color: foilInk || fg, align: 'center', maxW: W * .76});
      line(ctx, t.verse, W / 2, cy + 33 * u, {size: 5.4 * u, family: SERIF, color: fg, align: 'center', maxW: template === 'damask' ? W * .54 : W * .8});
      return;
    }

    const names = (template === 'modern' ? unmark(t.names).split(/\s+(?=ו\S)/) : [unmark(t.names)]).map(n => ghostIf(t.names, n));
    // the couple: their names together, or the groom and the bride apart with their titles and "עב״ג" between
    const couple = (nameColor, sub, maxW, big = 13) => t.formal
      ? [titled(t.groom, t.groomTitle, foilInk || nameColor, big * u, 3 * u, maxW, D), {text: 'עב״ג', size: 3.4 * u, family: SERIF, color: deco(sub), gap: .4 * u}, titled(t.bride, t.brideTitle, foilInk || nameColor, big * u, .4 * u, maxW, D)]
      : names.map((n, i) => n && {text: n, size: (names.length > 1 ? 14 : 14.5) * u, weight: D.weight, family: D.family, color: foilInk || nameColor, gap: i ? .2 * u : 3 * u, lh: 1.12});
    const body = (fg, sub, nameColor, maxW = W * .76, line2 = fg) => [
      t.invite && {text: t.invite, size: 4.3 * u, family: B, color: sub, wrap: 3, spacing: .02},
      t.occasion && {text: t.occasion, size: 4.6 * u, weight: 500, family: B, color: fg, gap: 1.2 * u},
      ...couple(nameColor, sub, maxW),
      ornament(deco(nameColor), u),
      t.day && {text: t.day, size: 4.7 * u, weight: 500, family: SERIF, color: fg, gap: 1.6 * u, wrap: 2},
      t.greg && {text: t.greg, size: 3.8 * u, family: B, color: sub, gap: .6 * u},
      t.times && {text: t.times, size: 3.7 * u, family: B, color: line2, gap: 2.4 * u},
      t.venue && {text: t.venue, size: 4.4 * u, weight: 600, family: B, color: line2, gap: 2.4 * u},
      t.address && {text: t.address, size: 3.5 * u, family: B, color: sub, gap: .5 * u},
    ];
    const foot = footHeight(t, u);
    const bsd = (x, y, c) => line(ctx, t.bsd, x, y, {size: 3 * u, color: c, maxW: W * .3});

    if (template === 'botanical') {
      fill(tint(color, .97));
      sprig(ctx, -3 * u, 16 * u, W * .6, -.42, color, u); sprig(ctx, 12 * u, -3 * u, W * .44, .55, tint(color, .35), u, -1);
      // the bottom sprigs climb the right edge, clear of the parents' names
      sprig(ctx, W + 2 * u, H + 2 * u, H * .42, -Math.PI / 2 - .32, color, u); sprig(ctx, W + 3 * u, H + 1 * u, W * .2, Math.PI + .3, tint(color, .35), u, -1);
      bsd(W - 8 * u, 9 * u, soft);
      flow(ctx, body(txt, soft, accent, W * .76, lit), {x: W / 2, top: H * .13, bottom: H - H * .1 - foot, maxW: W * .76});
      footer(ctx, t, W, H - H * .09, u, {color: txt, soft: label, maxW: W * .8, labels, family: B});
    } else if (template === 'arch') {
      fill(tint(color, .82));
      const {x0, x1, r, top, bottom} = arch(ctx, W, H, u, color);
      line(ctx, t.bsd, W / 2, top + 9 * u, {size: 3 * u, color: soft, align: 'center', maxW: W * .3});
      flow(ctx, body(txt, soft, accent), {x: W / 2, top: top + r * .42, bottom: bottom - 5 * u - foot, maxW: (x1 - x0) * .84});
      footer(ctx, t, W, bottom - 6 * u, u, {color: txt, soft, maxW: (x1 - x0) * .9, labels, family: B});
    } else if (template === 'modern') {
      fill('#FFFFFF');
      const band = H * .36, fg = ink(color);
      ctx.fillStyle = color; ctx.fillRect(-W, H - band, W * 3, band + H);
      bsd(W - 8 * u, 9 * u, soft);
      const top = [t.invite && {text: t.invite, size: 4.2 * u, color: soft, wrap: 2, spacing: .04}, t.occasion && {text: t.occasion, size: 4.6 * u, weight: 500, color: txt, gap: 1.2 * u},
        ...(t.formal ? couple(color, soft, W * .84, 11) : names.map((n, i) => n && {text: n, size: (names.length > 1 ? 15 : 12.5) * u, weight: D.weight, family: D.family, color: foilInk || color, gap: i ? 0 : 3 * u, lh: 1.08}))];
      flow(ctx, top, {x: W / 2, top: H * .1, bottom: H - band - 5 * u, maxW: W * .84});
      const parents = [t.right, t.left].filter(Boolean).join('   ·   ') || t.parents;
      flow(ctx, [t.day && {text: t.day, size: 4.6 * u, weight: 600, color: fg}, t.greg && {text: t.greg, size: 3.7 * u, color: fg, gap: .5 * u},
        t.times && {text: t.times, size: 3.6 * u, color: fg, gap: 2 * u}, t.venue && {text: t.venue, size: 4.3 * u, weight: 700, color: fg, gap: 2 * u},
        t.address && {text: t.address, size: 3.4 * u, color: fg, gap: .4 * u}, parents && {text: parents, size: 3.4 * u, weight: 600, color: fg, gap: 2.6 * u},
        t.elders && {text: t.elders, size: 3 * u, color: fg, gap: 1.2 * u}, t.jerusalem && {text: t.jerusalem, size: 2.8 * u, family: SERIF, color: fg, gap: 1.2 * u}],
        {x: W / 2, top: H - band + 4 * u, bottom: H - 5 * u, maxW: W * .84});
    } else if (template === 'confetti') {
      fill('#FFFFFF');
      const rnd = seeded(7), colors = [color, tint(color, .45), '#FFD54A', '#33C3F5', '#FF3DA8'];
      for (let i = 0; i < 70; i++) {
        const edge = rnd() < .5, x = rnd() * W, y = edge ? rnd() * H * .16 : H - rnd() * H * .13, s = (1 + rnd() * 1.6) * u;
        ctx.save(); ctx.translate(x, y); ctx.rotate(rnd() * Math.PI); ctx.fillStyle = colors[i % colors.length]; ctx.globalAlpha = .9;
        if (i % 3) ctx.fillRect(-s, -s * .35, s * 2, s * .7); else { ctx.beginPath(); ctx.arc(0, 0, s * .7, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      line(ctx, t.bsd, W / 2, H * .2, {size: 3 * u, color: soft, align: 'center', maxW: W * .3});
      flow(ctx, body(txt, soft, color), {x: W / 2, top: H * .22, bottom: H * .85 - foot, maxW: W * .82});
      footer(ctx, t, W, H * .84, u, {color: txt, soft, maxW: W * .8, labels, family: B});
    } else if (template === 'night') {
      // a dark card, its names and flourishes in warm gold
      fill(color);
      const g = gold(color), fg = ink(color), sub = fg === '#FFFFFF' ? 'rgba(255,255,255,.78)' : '#4A515C';
      ornate(ctx, W, H, u, deco(g));
      bsd(W - 11 * u, 13 * u, sub);
      flow(ctx, body(fg, sub, g), {x: W / 2, top: 15 * u, bottom: H - 13 * u - foot, maxW: W - 30 * u});
      footer(ctx, t, W, H - 13 * u, u, {color: fg, soft: sub, maxW: W - 26 * u, labels, family: B});
    } else if (template === 'monogram') {
      // the initials in a circle at the top, a single fine line around
      fill(paper);
      ctx.save(); ctx.strokeStyle = deco(accent); ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore();
      bsd(W - 10 * u, 12 * u, soft);
      flow(ctx, [mono && monogram(mono, foilInk || accent, u, 9), ...body(txt, soft, accent, W - 26 * u, lit).map((it, i) => i === 0 && it ? {...it, gap: 4 * u} : it)], {x: W / 2, top: 10 * u, bottom: H - 10 * u - foot, maxW: W - 26 * u});
      footer(ctx, t, W, H - 11 * u, u, {color: txt, soft: label, maxW: W - 22 * u, labels, family: B});
    } else if (template === 'ornate') {
      fill(paper);
      ornate(ctx, W, H, u, deco(accent));
      bsd(W - 11 * u, 13 * u, soft);
      flow(ctx, body(txt, soft, accent, W - 30 * u, lit), {x: W / 2, top: 15 * u, bottom: H - 13 * u - foot, maxW: W - 30 * u});
      footer(ctx, t, W, H - 13 * u, u, {color: txt, soft: label, maxW: W - 26 * u, labels, family: B});
    } else if (template === 'royal') {
      // an ivory card in a gold frame with scrolled corners and a crest at the top
      fill(paper);
      royal(ctx, W, H, u, deco(accent));
      bsd(W - 23 * u, 14 * u, soft);
      flow(ctx, body(txt, soft, accent, W - 34 * u, lit), {x: W / 2, top: 19 * u, bottom: H - 18 * u - foot, maxW: W - 34 * u});
      footer(ctx, t, W, H - 17 * u, u, {color: txt, soft: label, maxW: W - 44 * u, labels, family: B});
    } else if (template === 'royal-dark') {
      // the royal frame on a deep colour: navy, wine or black with gold
      fill(color);
      const g = gold(color), fg = ink(color), sub = fg === '#FFFFFF' ? 'rgba(255,255,255,.8)' : '#4A515C';
      royal(ctx, W, H, u, deco(g));
      bsd(W - 23 * u, 14 * u, sub);
      flow(ctx, body(fg, sub, g, W - 34 * u), {x: W / 2, top: 19 * u, bottom: H - 18 * u - foot, maxW: W - 34 * u});
      footer(ctx, t, W, H - 17 * u, u, {color: fg, soft: sub, maxW: W - 44 * u, labels, family: B});
    } else if (template === 'jerusalem') {
      // the walls of Jerusalem along the bottom, the text above them
      fill(paper);
      const sky = skyline(ctx, W, H, u, color);
      bsd(W - 8 * u, 10 * u, soft);
      flow(ctx, body(txt, soft, accent, W * .8, lit), {x: W / 2, top: H * .07, bottom: sky - 4 * u - foot, maxW: W * .8});
      footer(ctx, t, W, sky - 3 * u, u, {color: txt, soft: label, maxW: W * .84, labels, family: B});
    } else if (template === 'damask') {
      // a damask paper in the chosen colour, the text on a pale panel in the middle
      fill(tint(color, .9));
      damask(ctx, W, H, u, color);
      const px = 12 * u, py = 13 * u;
      panel(ctx, px, py, W - 2 * px, H - 2 * py, u, color);
      bsd(W - px - 5 * u, py + 7 * u, soft);
      flow(ctx, body(txt, soft, accent, W - 2 * px - 10 * u, lit), {x: W / 2, top: py + 8 * u, bottom: H - py - 5 * u - foot, maxW: W - 2 * px - 10 * u});
      footer(ctx, t, W, H - py - 5 * u, u, {color: txt, soft: label, maxW: W - 2 * px - 6 * u, labels, family: B});
    } else {
      // classic, and the cream invitation: a fine double frame
      fill(paper);
      if (template !== 'plain') frame(ctx, W, H, u, deco(accent));
      const inset = template === 'plain' ? 7 * u : 11 * u;
      bsd(W - inset, inset + 2 * u, soft);
      flow(ctx, body(txt, soft, accent, W - 2 * inset - 4 * u, lit), {x: W / 2, top: inset + 6 * u, bottom: H - inset - 2 * u - foot, maxW: W - 2 * inset - 4 * u});
      footer(ctx, t, W, H - inset - 2 * u, u, {color: txt, soft: label, maxW: W - 2 * inset, labels, family: B});
    }
  }
  // a gold frame: a heavy line and a fine one, scrolls at the corners and a crest at the top
  function royal(ctx, W, H, u, color) {
    const a = 5 * u, b = a + 2.2 * u;
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = .9 * u; ctx.strokeRect(a, a, W - 2 * a, H - 2 * a);
    ctx.lineWidth = .18 * u; ctx.strokeRect(b, b, W - 2 * b, H - 2 * b);
    for (const [x, y, sx, sy] of [[b, b, 1, 1], [W - b, b, -1, 1], [b, H - b, 1, -1], [W - b, H - b, -1, -1]]) {
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.lineWidth = .28 * u;
      // a scroll in the corner: two curls and a leaf
      ctx.beginPath(); ctx.moveTo(1.2 * u, 12 * u); ctx.bezierCurveTo(1.2 * u, 5 * u, 5 * u, 1.2 * u, 12 * u, 1.2 * u); ctx.stroke();
      ctx.beginPath(); ctx.arc(4.6 * u, 4.6 * u, 2.2 * u, Math.PI * .1, Math.PI * 1.65); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6.5 * u, 6.5 * u); ctx.quadraticCurveTo(10 * u, 4.5 * u, 13.5 * u, 6.8 * u); ctx.quadraticCurveTo(10 * u, 8.6 * u, 6.5 * u, 6.5 * u); ctx.fill();
      ctx.beginPath(); ctx.arc(2.4 * u, 2.4 * u, .7 * u, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // the crest: mirrored flourishes around a diamond, cut into the top line
    const cx = W / 2, cy = a;
    ctx.save(); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = .3 * u;
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sx * 1.6 * u, cy); ctx.bezierCurveTo(cx + sx * 5 * u, cy - 3.2 * u, cx + sx * 9 * u, cy + 3.2 * u, cx + sx * 12 * u, cy); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx, cy - 2.6 * u); ctx.lineTo(cx + 1.6 * u, cy); ctx.lineTo(cx, cy + 2.6 * u); ctx.lineTo(cx - 1.6 * u, cy); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.restore();
  }
  // the walls of Jerusalem: battlements, a gate with an arch and the Tower of David, in the chosen colour, drawn as one
  // silhouette with the light falling from above, its stones and windows, and a fine outline; returns a line above it
  function skyline(ctx, W, H, u, color) {
    const base = H - 4 * u, wall = H * .1, top = base - wall, step = 3.2 * u;
    const tx = W * .74, tw = W * .1, th = wall * 1.9, lx = W * .2, lw = W * .085, lh = wall * 1.45, gx = W * .46, gw = W * .09;
    ctx.save();
    const glow = ctx.createLinearGradient(0, top - wall * 1.6, 0, base); glow.addColorStop(0, 'rgba(255,255,255,0)'); glow.addColorStop(1, tint(color, .86));
    ctx.fillStyle = glow; ctx.fillRect(-W, top - wall * 1.6, W * 3, base - top + wall * 1.6 + H);
    const shape = new Path2D();
    shape.moveTo(-W, base); shape.lineTo(-W, top);
    for (let x = 0; x < W; x += step * 2) { shape.lineTo(x, top); shape.lineTo(x, top - step * .7); shape.lineTo(x + step, top - step * .7); shape.lineTo(x + step, top); }
    shape.lineTo(W * 2, top); shape.lineTo(W * 2, base); shape.closePath();
    // the Tower of David with its cap and dome, a lower tower with battlements on the left
    shape.rect(tx - tw / 2, base - th, tw, th);
    shape.moveTo(tx - tw * .62, base - th); shape.lineTo(tx + tw * .62, base - th); shape.lineTo(tx + tw * .4, base - th - tw * .3); shape.lineTo(tx - tw * .4, base - th - tw * .3); shape.closePath();
    shape.moveTo(tx + tw * .32, base - th - tw * .3); shape.ellipse(tx, base - th - tw * .3, tw * .32, tw * .42, 0, 0, Math.PI, true);
    shape.rect(tx - .25 * u, base - th - tw * .95, .5 * u, tw * .3);
    shape.rect(lx - lw / 2, base - lh, lw, lh);
    for (let i = 0; i < 3; i++) shape.rect(lx - lw / 2 + i * lw * .4, base - lh - 1.6 * u, lw * .22, 1.6 * u);
    const light = ctx.createLinearGradient(0, base - th - tw, 0, base); light.addColorStop(0, tint(color, .62)); light.addColorStop(1, tint(color, .44));
    ctx.fillStyle = light; ctx.fill(shape, 'nonzero');
    // the stones, inside the silhouette: courses and staggered joints
    ctx.save(); ctx.clip(shape, 'nonzero'); ctx.strokeStyle = color; ctx.globalAlpha = .2; ctx.lineWidth = .14 * u;
    const course = 2.2 * u;
    for (let y = base, row = 0; y > base - th - tw; y -= course, row++) {
      ctx.beginPath(); ctx.moveTo(-W, y); ctx.lineTo(W * 2, y); ctx.stroke();
      for (let x = (row % 2) * course * 1.1; x < W; x += course * 2.2) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - course); ctx.stroke(); }
    }
    // arrow slits and arched windows
    ctx.globalAlpha = .45; ctx.fillStyle = color;
    const slit = (x, y, h) => { ctx.beginPath(); ctx.moveTo(x - .35 * u, y + h); ctx.lineTo(x - .35 * u, y + .35 * u); ctx.arc(x, y + .35 * u, .35 * u, Math.PI, 0); ctx.lineTo(x + .35 * u, y + h); ctx.closePath(); ctx.fill(); };
    slit(tx, base - th + tw * .3, tw * .5); slit(tx - tw * .25, base - th * .55, tw * .35); slit(tx + tw * .25, base - th * .55, tw * .35);
    slit(lx, base - lh + 2 * u, lw * .4);
    for (let x = step * 1.5; x < W; x += step * 6) if (Math.abs(x - gx) > gw && Math.abs(x - tx) > tw && Math.abs(x - lx) > lw) slit(x, top + wall * .25, wall * .3);
    ctx.restore();
    // the gate: an arch cut through, with its outline
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.moveTo(gx - gw / 2, base); ctx.lineTo(gx - gw / 2, top + wall * .4); ctx.arc(gx, top + wall * .4, gw / 2, Math.PI, 0); ctx.lineTo(gx + gw / 2, base); ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color; ctx.globalAlpha = .6; ctx.lineWidth = .22 * u; ctx.stroke(shape);
    ctx.beginPath(); ctx.moveTo(gx - gw / 2, base); ctx.lineTo(gx - gw / 2, top + wall * .4); ctx.arc(gx, top + wall * .4, gw / 2, Math.PI, 0); ctx.lineTo(gx + gw / 2, base); ctx.stroke();
    ctx.globalAlpha = .8; ctx.lineWidth = .25 * u; ctx.beginPath(); ctx.moveTo(-W, base); ctx.lineTo(W * 2, base); ctx.stroke();
    ctx.restore();
    return Math.min(top - wall * .9, base - th - tw * .95) - 1.5 * u;
  }
  // a damask pattern: rows of mirrored leaf and scroll motifs, with a small diamond between them, in the chosen colour
  function damask(ctx, W, H, u, color) {
    ctx.save(); ctx.fillStyle = tint(color, .6); ctx.strokeStyle = tint(color, .6); ctx.lineWidth = .24 * u;
    const sx = 13 * u, sy = 15 * u;
    for (let row = -1; row * sy < H + sy; row++) for (let col = -1; col * sx < W + sx; col++) {
      const x = col * sx + (row % 2 ? sx / 2 : 0), y = row * sy;
      ctx.save(); ctx.translate(x, y);
      for (const k of [-1, 1]) {
        ctx.save(); ctx.scale(k, 1);
        ctx.beginPath(); ctx.moveTo(0, -5.4 * u); ctx.bezierCurveTo(3.8 * u, -4.4 * u, 4.6 * u, 1 * u, 0, 5.2 * u); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(.5 * u, -1.2 * u); ctx.quadraticCurveTo(3 * u, -.4 * u, 2.4 * u, 2.2 * u); ctx.quadraticCurveTo(1 * u, 1.1 * u, .5 * u, -1.2 * u); ctx.fill();
        ctx.beginPath(); ctx.arc(2.6 * u, -3.4 * u, 1 * u, Math.PI * .9, Math.PI * 2.2); ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath(); ctx.moveTo(0, -7.2 * u); ctx.lineTo(.8 * u, -6.2 * u); ctx.lineTo(0, -5.2 * u); ctx.lineTo(-.8 * u, -6.2 * u); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 6.4 * u, .6 * u, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  // a pale panel with a fine line around it
  function panel(ctx, x, y, w, h, u, color) {
    ctx.save(); ctx.fillStyle = '#FFFEFA'; ctx.shadowColor = 'rgba(0,0,0,.08)'; ctx.shadowBlur = 2 * u;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 2 * u) : ctx.rect(x, y, w, h); ctx.fill(); ctx.restore();
    ctx.save(); ctx.strokeStyle = color; ctx.globalAlpha = .7; ctx.lineWidth = .22 * u; ctx.strokeRect(x + 2 * u, y + 2 * u, w - 4 * u, h - 4 * u); ctx.restore();
  }
  // an arched window in the middle of the card, with a fine line inside it
  function arch(ctx, W, H, u, color) {
    const x0 = W * .11, x1 = W * .89, r = (x1 - x0) / 2, top = H * .07, bottom = H * .93;
    ctx.save(); ctx.beginPath(); ctx.moveTo(x0, bottom); ctx.lineTo(x0, top + r); ctx.arc(W / 2, top + r, r, Math.PI, 0); ctx.lineTo(x1, bottom); ctx.closePath();
    ctx.fillStyle = '#FFFDFA'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.globalAlpha = .7;
    ctx.beginPath(); ctx.moveTo(x0 + 2 * u, bottom - 2 * u); ctx.lineTo(x0 + 2 * u, top + r); ctx.arc(W / 2, top + r, r - 2 * u, Math.PI, 0); ctx.lineTo(x1 - 2 * u, bottom - 2 * u); ctx.closePath(); ctx.stroke(); ctx.restore();
    return {x0, x1, r, top, bottom};
  }
  // a fine double frame with small diamonds at the corners
  function frame(ctx, W, H, u, color) {
    const a = 4.5 * u, b = a + 1.6 * u;
    ctx.save(); ctx.strokeStyle = color;
    ctx.lineWidth = .35 * u; ctx.strokeRect(a, a, W - 2 * a, H - 2 * a);
    ctx.lineWidth = .14 * u; ctx.strokeRect(b, b, W - 2 * b, H - 2 * b);
    ctx.fillStyle = color;
    for (const [x, y] of [[a, a], [W - a, a], [a, H - a], [W - a, H - a]]) { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-1.1 * u, -1.1 * u, 2.2 * u, 2.2 * u); ctx.restore(); }
    ctx.restore();
  }

  /* ---------- thank-you cards: 10×15 standing, 9×5 lying; the back is left for writing ---------- */
  function thanks(ctx, W, H, {template, color: chosen, f, logo, side, font}) {
    const color = template === 'night' && side !== 'back' ? deep(chosen) : chosen;
    const wide = W > H, u = (wide ? H * 1.6 : W) / 100, fg = ink(color), soft = '#6A6F78';
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    if (side === 'back') {
      fill('#FFFFFF');
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore();
      ctx.fillStyle = '#D9DDE2';
      for (let i = 0; i < 6; i++) ctx.fillRect(12 * u, H * .3 + i * H * .085, W - 24 * u, .18 * u);
      line(ctx, f.signature, W / 2, H - 10 * u, {size: 3.6 * u, weight: 600, color, align: 'center', maxW: W * .7});
      return;
    }
    const D = face(font);
    const text = (fgc, sub, titleColor) => [
      {text: f.title, size: 13 * u, weight: D.weight, family: D.family, color: titleColor, lh: 1.1},
      f.message && {text: f.message, size: 4.6 * u, color: sub, wrap: 3, gap: 3 * u, lh: 1.4},
      f.signature && {text: f.signature, size: 4.8 * u, weight: 600, color: fgc, gap: 4 * u},
    ];
    // the photo fills its box and runs into the bleed (cropped, never stretched); without one, a soft colour block with a heart
    const photo = (x, y, w, h) => {
      const e = W * .05, bx = x <= 0 ? -e : x, by = y <= 0 ? -e : y, bw = (x + w >= W ? W + e : x + w) - bx, bh = (y + h >= H ? H + e : y + h) - by;
      ctx.save(); ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
      if (logo) { const k = Math.max(bw / logo.width, bh / logo.height); ctx.drawImage(logo, bx + (bw - logo.width * k) / 2, by + (bh - logo.height * k) / 2, logo.width * k, logo.height * k); }
      else {
        ctx.fillStyle = tint(color, .82); ctx.fillRect(bx, by, bw, bh);
        const s = Math.min(w, h) * .16, cx = x + w / 2, cy = y + h / 2;
        ctx.fillStyle = tint(color, .45); ctx.beginPath(); ctx.moveTo(cx, cy + s);
        ctx.bezierCurveTo(cx - s * 1.6, cy - s * .2, cx - s * .6, cy - s * 1.4, cx, cy - s * .45); ctx.bezierCurveTo(cx + s * .6, cy - s * 1.4, cx + s * 1.6, cy - s * .2, cx, cy + s); ctx.fill();
      }
      ctx.restore();
    };
    if (template === 'photo') {
      fill('#FFFFFF');
      if (wide) { photo(W * .58, 0, W * .42, H); flow(ctx, text('#2B2F36', soft, color), {x: W * .29, top: 7 * u, bottom: H - 7 * u, maxW: W * .5}); }
      else { photo(0, 0, W, H * .56); flow(ctx, text('#2B2F36', soft, color), {x: W / 2, top: H * .56 + 6 * u, bottom: H - 7 * u, maxW: W * .84}); }
    } else if (template === 'band') {
      fill('#FFFFFF');
      if (wide) { ctx.fillStyle = color; ctx.fillRect(W * .62, -H, W, H * 3); line(ctx, f.title, W * .81, H / 2 + 3 * u, {size: 9 * u, ...(font ? D : {weight: 800}), color: fg, align: 'center', maxW: W * .33}); flow(ctx, text('#2B2F36', soft, color).slice(1), {x: W * .31, top: 7 * u, bottom: H - 7 * u, maxW: W * .54}); }
      else {
        ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + H * .34);
        line(ctx, f.title, W / 2, H * .34 / 2 + 5 * u, {size: 12 * u, ...(font ? D : {weight: 800}), color: fg, align: 'center', maxW: W * .84});
        flow(ctx, text('#2B2F36', soft, color).slice(1), {x: W / 2, top: H * .34 + 8 * u, bottom: H - 9 * u, maxW: W * .82});
      }
    } else if (template === 'night') {
      fill(color);
      const g = gold(color), sub = fg === '#FFFFFF' ? 'rgba(255,255,255,.8)' : '#4A515C';
      ornate(ctx, W, H, u, g);
      flow(ctx, [...text(fg, sub, g).slice(0, 1), ornament(g, u), ...text(fg, sub, g).slice(1)], {x: W / 2, top: 13 * u, bottom: H - 13 * u, maxW: W * .7});
    } else {
      fill('#FFFDFA');
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(4.5 * u, 4.5 * u, W - 9 * u, H - 9 * u); ctx.restore();
      flow(ctx, [...text('#2B2F36', soft, color).slice(0, 1), ornament(color, u), ...text('#2B2F36', soft, color).slice(1)], {x: W / 2, top: 9 * u, bottom: H - 9 * u, maxW: W * .8});
    }
  }

  /* ---------- bentchers: the cover and the dedication panel (the blessings inside are the shop's own, in the chosen nusach) ---------- */
  function bentcher(ctx, W, H, {template, color, f, side, labels = {}, font}) {
    const u = Math.min(W, H * .85) / 100, H_ = HD(), date = dateOf(f.date) ? ghostIf(f.date, H_.hebrew(dateOf(f.date))) : '', D = face(font);
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const solid = template === 'solid', fg = solid ? ink(color) : '#2B2F36', soft = solid ? fg : '#6A6F78';
    // on a dark cover the title and ornament are a warm gold; on a light one, the chosen colour
    const accent = solid ? (fg === '#FFFFFF' ? '#E8D3A2' : '#1F2A37') : color;
    const decor = () => {
      if (template === 'classic') frame(ctx, W, H, u, color);
      if (solid) { ctx.save(); ctx.strokeStyle = accent; ctx.globalAlpha = .7; ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore(); }
      if (template === 'botanical') { sprig(ctx, -3 * u, 16 * u, Math.min(W, H) * .55, -.42, color, u); sprig(ctx, W + 2 * u, H + 2 * u, Math.min(W, H) * .5, -Math.PI / 2 - .5, color, u); }
      if (template === 'monogram') { ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore(); }
      if (template === 'ornate') ornate(ctx, W, H, u, color);
    };
    fill(solid ? color : template === 'botanical' ? '#FFFFFF' : '#FFFDFA');
    decor();
    const inset = 11 * u;
    if (side === 'back') {
      flow(ctx, [f.dedication && {text: f.dedication, size: 5.6 * u, family: SERIF, color: solid ? fg : '#2B2F36', wrap: 4, lh: 1.4}, ornament(accent, u),
        f.family && {text: f.family, size: 5 * u, weight: 600, color: solid ? fg : accent, gap: 2 * u}], {x: W / 2, top: inset, bottom: H - inset - 6 * u, maxW: W - 2 * inset});
      line(ctx, labels.nusach, W / 2, H - inset, {size: 3.2 * u, color: soft, align: 'center', maxW: W * .6, spacing: .06});
      return;
    }
    if (f.bsd === '1') line(ctx, 'בס״ד', W - inset + 2 * u, inset, {size: 3 * u, color: soft, maxW: W * .3});
    const mono = template === 'monogram' && ghostIf(f.names, initials(unmark(f.names)));
    flow(ctx, [mono && monogram(mono, accent, u, 8), {text: f.title, size: 15 * u, weight: D.weight, family: D.family, color: accent, lh: 1.1, gap: 4 * u}, ornament(accent, u),
      f.occasion && {text: f.occasion, size: 4.6 * u, color: soft, gap: 2 * u}, f.names && {text: f.names, size: 10 * u, weight: D.weight, family: D.family, color: fg, gap: 1 * u, lh: 1.15},
      date && {text: date, size: 4.4 * u, family: SERIF, color: soft, gap: 1.6 * u}], {x: W / 2, top: inset + 2 * u, bottom: H - inset, maxW: W - 2 * inset});
  }

  /* ---------- menus: a title and the dishes; a line ending with ":" is a course heading ---------- */
  function menu(ctx, W, H, {template, color: chosen, f, font}) {
    const color = template === 'night' ? deep(chosen) : chosen;
    const u = Math.min(W, H * .7) / 100, H_ = HD(), date = dateOf(f.date) ? ghostIf(f.date, H_.hebrew(dateOf(f.date))) : '', D = face(font);
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const course = (headC, textC) => unmark(String(f.dishes || '')).split('\n').map(s => s.trim()).filter(Boolean).map(s => ghostIf(f.dishes, s)).map((s, i) => /:$/.test(s)
      ? {text: s.replace(/:$/, ''), size: 5.2 * u, weight: 700, color: headC, gap: i ? 5.5 * u : 0, spacing: .05}
      : {text: s, size: 5 * u, color: textC, gap: 1.6 * u});
    const dishes = course(color, '#2B2F36');
    const head = (fg, sub, titleColor) => [f.names && {text: f.names, size: 4.6 * u, weight: 600, family: SERIF, color: sub, spacing: .03}, date && {text: date, size: 3.6 * u, color: sub, gap: .6 * u},
      {text: f.title, size: 16 * u, weight: D.weight, family: D.family, color: titleColor, gap: 3 * u, lh: 1.1}];
    if (template === 'night') {
      fill(color);
      const g = gold(color), fg = ink(color), sub = fg === '#FFFFFF' ? 'rgba(255,255,255,.78)' : '#4A515C';
      ornate(ctx, W, H, u, g);
      flow(ctx, [...head(fg, sub, g), ornament(g, u), ...course(g, fg).map((d, i) => i ? d : {...d, gap: 3 * u})], {x: W / 2, top: 14 * u, bottom: H - 14 * u, maxW: W - 30 * u});
      return;
    }
    if (template === 'arch') {
      fill(tint(color, .82));
      const {x0, x1, r, top, bottom} = arch(ctx, W, H, u, color);
      flow(ctx, [...head('#2B2F36', '#6A6F78', color), ornament(color, u), ...dishes.map((d, i) => i ? d : {...d, gap: 3 * u})], {x: W / 2, top: top + r * .35, bottom: bottom - 6 * u, maxW: (x1 - x0) * .84});
      return;
    }
    if (template === 'modern') {
      fill('#FFFFFF');
      const band = H * .27; ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + band);
      flow(ctx, head(ink(color), ink(color), ink(color)), {x: W / 2, top: 8 * u, bottom: band - 6 * u, maxW: W * .84});
      flow(ctx, dishes, {x: W / 2, top: band + 9 * u, bottom: H - 10 * u, maxW: W * .82});
      return;
    }
    fill(template === 'botanical' ? '#FFFFFF' : '#FFFDFA');
    if (template === 'botanical') { sprig(ctx, -3 * u, 16 * u, W * .55, -.42, color, u); sprig(ctx, W + 3 * u, 16 * u, W * .55, Math.PI + .42, tint(color, .3), u, -1); }
    else frame(ctx, W, H, u, color);
    const inset = template === 'botanical' ? 9 * u : 12 * u;
    flow(ctx, [...head('#2B2F36', '#6A6F78', color), ornament(color, u), ...dishes.map((d, i) => i ? d : {...d, gap: 3 * u})], {x: W / 2, top: inset + (template === 'botanical' ? 10 * u : 4 * u), bottom: H - inset - 2 * u, maxW: W - 2 * inset - 4 * u});
  }

  /* ---------- seating cards: one guest per card ("משפחת כהן, שולחן 4"); the preview shows the first one ---------- */
  function seating(ctx, W, H, {template, color: chosen, f, font}) {
    const color = template === 'night' ? deep(chosen) : chosen;
    const u = Math.min(W, H * 1.6) / 100, first = unmark(String(f.guests || '')).split('\n').map(s => s.trim()).find(Boolean) || '', D = face(font);
    const cut = Math.max(first.lastIndexOf(','), first.lastIndexOf('\t'));
    const name = ghostIf(f.guests, (cut > 0 ? first.slice(0, cut) : first).trim()), table = ghostIf(f.guests, cut > 0 ? first.slice(cut + 1).trim() : '');
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    if (template === 'modern') {
      fill('#FFFFFF');
      const band = H * .3; ctx.fillStyle = color; ctx.fillRect(-W, H - band, W * 3, band + H);
      line(ctx, name, W / 2, H * .44, {size: 11 * u, ...(font ? D : {weight: 800}), color: '#2B2F36', align: 'center', maxW: W * .86});
      line(ctx, f.event, W / 2, H * .58, {size: 4.2 * u, color: '#6A6F78', align: 'center', maxW: W * .8});
      line(ctx, table, W / 2, H - band / 2 + 2.4 * u, {size: 6.4 * u, weight: 700, color: ink(color), align: 'center', maxW: W * .8});
      return;
    }
    if (template === 'night') {
      fill(color);
      const g = gold(color), fg = ink(color);
      ctx.save(); ctx.strokeStyle = g; ctx.lineWidth = .3 * u; ctx.strokeRect(4 * u, 4 * u, W - 8 * u, H - 8 * u); ctx.restore();
      flow(ctx, [{text: name, size: 11 * u, weight: D.weight, family: D.family, color: fg, lh: 1.1}, table && {text: table, size: 5.6 * u, weight: 600, color: g, gap: 2 * u},
        f.event && {text: f.event, size: 3.6 * u, color: fg === '#FFFFFF' ? 'rgba(255,255,255,.75)' : '#4A515C', gap: 2.4 * u}], {x: W / 2, top: 8 * u, bottom: H - 8 * u, maxW: W * .8});
      return;
    }
    fill(template === 'botanical' ? '#FFFFFF' : '#FFFDFA');
    if (template === 'botanical') { sprig(ctx, -2 * u, H * .2, W * .32, -.3, color, u); sprig(ctx, W + 2 * u, H * .8, W * .32, Math.PI - .3, tint(color, .3), u); }
    else { ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(4 * u, 4 * u, W - 8 * u, H - 8 * u); ctx.restore(); }
    flow(ctx, [{text: name, size: 11 * u, weight: D.weight, family: D.family, color: '#2B2F36', lh: 1.1}, table && {text: table, size: 5.6 * u, weight: 600, color, gap: 2 * u},
      f.event && {text: f.event, size: 3.6 * u, color: '#6A6F78', gap: 2.4 * u}], {x: W / 2, top: 8 * u, bottom: H - 8 * u, maxW: W * .8});
  }

  /* ---------- invoice and receipt pads: the business's header, the document's name and number, a table to fill in ----------
     The number is the first one only on screen: in the print file the numbering machine prints it. */
  const MONEY_DOCS = ['invoice-receipt', 'invoice', 'receipt', 'deal', 'exempt'];
  function pad(ctx, W, H, {template, f, side, labels = {}, logo, tone, print, doc}) {
    const u = W / 100, m = 6 * u, inkc = '#1F2A37', soft = '#5E6673', rule = '#8E979F', red = '#C8102E';
    ctx.fillStyle = !print && side === 'back' && tone ? tone : '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
    const details = [f.businessId ? `ע.מ. / ח.פ. ${f.businessId}` : '', f.address, [f.phone, f.email].filter(Boolean).join('   ·   ')].filter(Boolean);
    const head = Math.max(H * .17, (14 + details.length * 4) * u);
    const band = template === 'band', hc = band ? '#FFFFFF' : inkc;
    if (band) { ctx.fillStyle = inkc; ctx.fillRect(-W, -H, W * 3, H + head); }
    const hy = head - (details.length * 4 + 7) * u;
    line(ctx, f.business, W - m, hy + 3 * u, {size: 6.6 * u, weight: 800, color: hc, maxW: W * .6});
    details.forEach((t, i) => line(ctx, t, W - m, hy + (8.2 + i * 4) * u, {size: 3.2 * u, color: band ? 'rgba(255,255,255,.85)' : soft, maxW: W * .6}));
    if (logo) mark(ctx, logo, m + 10 * u, head * .48, Math.min(20 * u, head * .7), {});
    if (!band) { ctx.fillStyle = inkc; ctx.fillRect(m, head, W - 2 * m, .35 * u); }
    // the document's name, original or copy, and the number
    let y = head + 10 * u;
    line(ctx, labels.doc, W * .555, y, {size: 5.6 * u, weight: 800, color: inkc, align: 'center', maxW: W * .4});
    const tag = side === 'back' ? 'העתק' : 'מקור';
    ctx.save(); ctx.strokeStyle = inkc; ctx.lineWidth = .25 * u; ctx.beginPath(); ctx.roundRect?.(W - m - 15 * u, y - 4.6 * u, 15 * u, 6.4 * u, 3.2 * u); ctx.stroke(); ctx.restore();
    line(ctx, tag, W - m - 7.5 * u, y, {size: 3.4 * u, weight: 600, color: inkc, align: 'center', maxW: 13 * u});
    line(ctx, print ? 'מס׳' : `מס׳ ${f.start || ''}`, m, y, {size: 5 * u, weight: 800, color: red, align: 'left', maxW: W * .25});
    // to whom and when
    const blank = (label, x, yy, w) => { line(ctx, label, x, yy, {size: 3.4 * u, color: inkc}); ctx.font = `400 ${3.4 * u}px ${RUBIK}`; const lw = ctx.measureText(label).width + 1.5 * u; ctx.fillStyle = rule; ctx.fillRect(x - w, yy + .8 * u, w - lw, .15 * u); };
    y += 11 * u; blank('לכבוד:', W - m, y, W - 2 * m);
    y += 8 * u; blank('תאריך:', W - m, y, (W - 2 * m) * .45); blank(doc === 'delivery' || doc === 'work-order' ? 'טלפון:' : 'ע.מ. / ח.פ.:', W / 2 - 2 * u, y, (W - 2 * m) * .5 - 2 * u);
    // the table
    const money = MONEY_DOCS.includes(doc), cols = money ? [['תיאור', .55], ['כמות', .13], ['מחיר', .16], ['סה״כ', .16]] : [['תיאור', .8], ['כמות', .2]];
    const top = y + 7 * u, bottom = H - (money ? 30 : 22) * u, rowH = 6.4 * u, tw = W - 2 * m;
    ctx.fillStyle = '#EEF0F2'; ctx.fillRect(m, top, tw, rowH);
    ctx.strokeStyle = rule; ctx.lineWidth = .15 * u; ctx.strokeRect(m, top, tw, bottom - top);
    let x = W - m;
    cols.forEach(([label, k], i) => { const w = tw * k; line(ctx, label, x - w / 2, top + rowH * .68, {size: 3.2 * u, weight: 700, color: inkc, align: 'center', maxW: w}); x -= w; if (i < cols.length - 1) { ctx.fillStyle = rule; ctx.fillRect(x, top, .15 * u, bottom - top); } });
    ctx.fillStyle = rule; for (let r = top + rowH; r < bottom - 1; r += rowH) ctx.fillRect(m, r, tw, .12 * u);
    // totals and signature
    if (money) {
      const rows = doc === 'exempt' || doc === 'receipt' ? ['סה״כ'] : ['סה״כ', 'מע״מ', 'סה״כ לתשלום'], bw = tw * .44;
      rows.forEach((label, i) => { const yy = bottom + (i + 1) * 6.4 * u; line(ctx, label, m + bw, yy - 1.6 * u, {size: 3.3 * u, weight: i === rows.length - 1 ? 700 : 400, color: inkc, align: 'right', maxW: bw * .55}); ctx.fillStyle = rule; ctx.fillRect(m, yy, bw * .4, .15 * u); });
    }
    blank('חתימה:', W - m, H - m - 2 * u, (W - 2 * m) * .4);
    if (!money) blank('שם המקבל:', W - m, H - m - 10 * u, (W - 2 * m) * .4);
  }

  /* ---------- table numbers: a big number (or a table's name) for each table, in the set's look ---------- */
  function tablenum(ctx, W, H, {template, color: chosen, f, font}) {
    const color = ['night', 'royal-dark'].includes(template) ? deep(chosen) : chosen;
    const u = Math.min(W, H) / 60, D = face(font), raw = unmark(String(f.numbers || '')).split('\n').map(x => x.trim()).find(Boolean) || '';
    const value = ghostIf(f.numbers, raw), numeric = /^\d{1,4}$/.test(raw);
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const dark = ['night', 'royal-dark'].includes(template), fg = dark ? gold(color) : color, txt = dark ? ink(color) : '#2B2F36', sub = dark ? 'rgba(255,255,255,.75)' : '#6A6F78';
    fill(dark ? color : '#FFFDFA');
    if (template === 'botanical') { sprig(ctx, -2 * u, H * .25, W * .38, -.3, color, u); sprig(ctx, W + 2 * u, H * .78, W * .38, Math.PI - .3, tint(color, .3), u); }
    else if (template === 'royal' || template === 'royal-dark') royal(ctx, W, H, u * .9, fg);
    else if (template === 'night') ornate(ctx, W, H, u, fg);
    else frame(ctx, W, H, u, color);
    flow(ctx, [numeric && {text: 'שולחן', size: 6 * u, family: SERIF, color: sub, spacing: .12},
      {text: value, size: (numeric ? 30 : 11) * u, weight: D.weight, family: numeric ? SERIF : D.family, color: numeric ? fg : txt, gap: numeric ? .5 * u : 0, lh: 1.05},
      ornament(fg, u), f.event && {text: f.event, size: 4.4 * u, color: sub, gap: 1.2 * u}], {x: W / 2, top: 9 * u, bottom: H - 9 * u, maxW: W * .78});
  }

  /* ---------- the entrance sign: "ברוכים הבאים" in big letters, in the set's look ---------- */
  function welcome(ctx, W, H, {template, color: chosen, f, font}) {
    const color = ['night', 'royal-dark'].includes(template) ? deep(chosen) : chosen, u = Math.min(W, H * .72) / 100, D = face(font), H2 = HD();
    const date = dateOf(f.date), day = date ? ghostIf(f.date, H2.hebrew(date)) : '';
    const {top, bottom, fg, txt, sub} = signDecor(ctx, W, H, u, template, color);
    if (f.bsd === '1') line(ctx, 'בס״ד', W - (template.startsWith('royal') ? 24 : 11) * u, 13 * u, {size: 3.2 * u, color: sub});
    flow(ctx, [f.title && {text: f.title, size: 9 * u, family: SERIF, color: sub, spacing: .06},
      f.occasion && {text: f.occasion, size: 5.2 * u, color: txt, gap: 4 * u},
      f.names && {text: f.names, size: 17 * u, weight: D.weight, family: D.family, color: fg, gap: 2 * u, lh: 1.1, wrap: 2},
      ornament(fg, u * 1.4), day && {text: day, size: 5.4 * u, family: SERIF, color: txt, gap: 2 * u},
      f.verse && {text: f.verse, size: 4.2 * u, family: SERIF, color: sub, gap: 6 * u, wrap: 2}], {x: W / 2, top, bottom, maxW: W * .78});
  }

  /* ---------- stickers: round or rectangular, a title, a name and a small line (and a logo) ----------
     On screen a round sticker is drawn round; its print file keeps the square, the background running into the bleed,
     and the cutter cuts the circle. */
  // a colour mixed toward black (t = 0..1)
  const shadeOf = (hex, t) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(c => Math.round(c * (1 - t))).join(',')})`; };
  // small leaves along an arc (a wreath), from angle a0 to a1
  function wreath(ctx, cx, cy, R, a0, a1, color, u, size = 1) {
    const n = Math.max(6, Math.round(Math.abs(a1 - a0) * R / (4.2 * u * size)));
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .35 * u * size; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1, a1 < a0); ctx.stroke();
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n, x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R, l = 4.4 * u * size * (1 - Math.abs(i / n - .5) * .5), w = l * .4;
      for (const s of [-1, 1]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(a + (a1 > a0 ? Math.PI / 2 : -Math.PI / 2) + s * .62); ctx.globalAlpha = (i + (s > 0 ? 1 : 0)) % 2 ? .95 : .6; ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(l * .5, -w, l, 0); ctx.quadraticCurveTo(l * .5, w, 0, 0); ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }
  // confetti around the edges (the same in the preview and the print file), leaving the middle for the text
  function confetti(ctx, W, H, u, colors, seed = 3, count = 46, keep = .62) {
    const rnd = seeded(seed);
    ctx.save();
    for (let i = 0, n = 0; i < count * 6 && n < count; i++) {
      const x = rnd() * W, y = rnd() * H, dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2);
      if (dx * dx + dy * dy < keep * keep) continue;
      n++;
      ctx.fillStyle = colors[n % colors.length]; ctx.globalAlpha = .55 + rnd() * .4;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rnd() * Math.PI);
      const k = rnd();
      if (k < .4) { ctx.beginPath(); ctx.arc(0, 0, (.6 + rnd() * .9) * u, 0, Math.PI * 2); ctx.fill(); }
      else if (k < .8) ctx.fillRect(-1.2 * u, -.45 * u, 2.4 * u, .9 * u);
      else { ctx.beginPath(); ctx.moveTo(0, -1.2 * u); ctx.lineTo(1 * u, .8 * u); ctx.lineTo(-1 * u, .8 * u); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    ctx.restore();
  }
  function sticker(ctx, W, H, {template, color, f, logo, font, shape, print}) {
    const round = shape === 'circle', u = Math.min(W, H) / 100, D = face(font);
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    if (round && !print) { ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2, 0, Math.PI * 2); ctx.clip(); }
    const solid = template === 'solid', kraft = template === 'kraft';
    const bg = solid ? color : kraft ? '#C9A27A' : '#FFFFFF', fg = solid ? ink(color) : kraft ? '#3A2716' : '#2B2F36';
    const accent = solid ? (fg === '#FFFFFF' ? '#FFFFFF' : '#1F2A37') : kraft ? '#3A2716' : color, soft = solid ? fg : kraft ? '#5A4128' : '#6A6F78';
    fill(bg);
    if (kraft) { const rnd = seeded(7); ctx.save(); for (let i = 0; i < 320; i++) { ctx.fillStyle = `rgba(${rnd() > .5 ? '255,238,212' : '96,62,28'},${.06 + rnd() * .1})`; ctx.save(); ctx.translate(rnd() * W, rnd() * H); ctx.rotate((rnd() - .5) * .6); ctx.fillRect(0, 0, (.8 + rnd() * 3) * u, .22 * u); ctx.restore(); } ctx.restore(); }
    const cx = W / 2, cy = H / 2, R = W / 2;
    // the frame of each design, inside the cut so the cutter never meets it
    ctx.save(); ctx.strokeStyle = accent;
    if (template === 'ring') {
      ctx.strokeStyle = color;
      if (round) { ctx.lineWidth = 5.5 * u; ctx.beginPath(); ctx.arc(cx, cy, R - 8 * u, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = .5 * u; ctx.beginPath(); ctx.arc(cx, cy, R - 14 * u, 0, Math.PI * 2); ctx.stroke(); }
      else { ctx.lineWidth = 3.6 * u; ctx.strokeRect(6 * u, 6 * u, W - 12 * u, H - 12 * u); ctx.lineWidth = .4 * u; ctx.strokeRect(10.5 * u, 10.5 * u, W - 21 * u, H - 21 * u); }
    } else if (solid || kraft) {
      ctx.globalAlpha = .7; ctx.lineWidth = .5 * u; ctx.setLineDash(kraft ? [1.6 * u, 1.4 * u] : []);
      if (round) { ctx.beginPath(); ctx.arc(cx, cy, R - 7 * u, 0, Math.PI * 2); ctx.stroke(); } else ctx.strokeRect(6 * u, 6 * u, W - 12 * u, H - 12 * u);
    }
    ctx.restore();
    if (template === 'botanical') {
      if (round) { wreath(ctx, cx, cy, R - 9 * u, Math.PI * .92, Math.PI * .28, color, u); wreath(ctx, cx, cy, R - 9 * u, Math.PI * .08, Math.PI * .72, tint(color, .3), u); }
      else { sprig(ctx, -2 * u, H * .8, Math.min(W, H) * .62, -.5, color, u); sprig(ctx, W + 2 * u, H * .2, Math.min(W, H) * .62, Math.PI - .5, tint(color, .3), u); }
    }
    if (template === 'confetti') confetti(ctx, W, H, u, [color, tint(color, .45), '#E3B341', '#5EB6C9'], 5, round ? 40 : 54, round ? .58 : .5);
    const wide = W > H * 1.2, maxW = round ? W * .62 : wide ? W * .78 : W * .76;
    const items = [
      logo && {h: (f.title ? 18 : 30) * u, gap: 0, draw: (c, x, y, h) => mark(c, logo, x, y + h / 2, h, {})},
      f.title && {text: f.title, size: (round ? 15 : wide ? 17 : 15) * u, weight: D.weight, family: D.family, color: accent, lh: 1.1, gap: 2 * u},
      f.names && {text: f.names, size: (round ? 9 : 10) * u, weight: 600, color: fg, gap: 2.4 * u, lh: 1.15},
      f.message && {text: f.message, size: (round ? 6.2 : 6.6) * u, color: soft, gap: 1.6 * u, wrap: 2, lh: 1.25},
    ];
    flow(ctx, items, round ? {x: cx, top: H * .22, bottom: H * .8, maxW} : {x: cx, top: 13 * u, bottom: H - 13 * u, maxW});
  }

  /* ---------- holiday greeting cards: the holiday's picture drawn on the card ---------- */
  // each picture in a box of size s around (cx, cy); c: {main, leaf, light, paper, mono}
  function pomegranate(ctx, cx, cy, s, c) {
    const R = s * .34;
    ctx.save();
    // two leaves behind
    for (const [x, y, a, l] of [[cx + R * .2, cy - R * 1.05, -.45, R * 1.05], [cx - R * .1, cy - R * 1.0, -2.65, R * .8]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = c.leaf;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(l * .5, -l * .32, l, 0); ctx.quadraticCurveTo(l * .5, l * .32, 0, 0); ctx.fill();
      if (!c.mono) { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = s * .006; ctx.beginPath(); ctx.moveTo(l * .1, 0); ctx.lineTo(l * .85, 0); ctx.stroke(); }
      ctx.restore();
    }
    // the crown
    const top = cy - R * .86;
    ctx.fillStyle = c.mono ? c.main : shadeOf(c.mainHex, .25);
    ctx.beginPath(); ctx.moveTo(cx - R * .34, top + R * .16);
    [[-.36, -.22], [-.2, -.02], [-.12, -.3], [0, -.06], [.12, -.3], [.2, -.02], [.36, -.22], [.34, .16]].forEach(([x, y]) => ctx.lineTo(cx + R * x, top + R * y));
    ctx.closePath(); ctx.fill();
    // the fruit
    if (c.mono) ctx.fillStyle = c.main;
    else { const g = ctx.createRadialGradient(cx - R * .38, cy - R * .32, R * .06, cx, cy, R * 1.08); g.addColorStop(0, tint(c.mainHex, .38)); g.addColorStop(.55, c.mainHex); g.addColorStop(1, shadeOf(c.mainHex, .38)); ctx.fillStyle = g; }
    ctx.beginPath(); ctx.moveTo(cx, top + R * .1);
    ctx.bezierCurveTo(cx + R * .75, top + R * .02, cx + R * 1.06, cy - R * .25, cx + R * 1.0, cy + R * .2);
    ctx.bezierCurveTo(cx + R * .94, cy + R * .78, cx + R * .45, cy + R * 1.0, cx, cy + R * 1.0);
    ctx.bezierCurveTo(cx - R * .45, cy + R * 1.0, cx - R * .94, cy + R * .78, cx - R * 1.0, cy + R * .2);
    ctx.bezierCurveTo(cx - R * 1.06, cy - R * .25, cx - R * .75, top + R * .02, cx, top + R * .1);
    ctx.fill();
    // in one colour (gold on a dark card), the crown's edge and the fruit's roundness drawn in fine lines of the paper
    if (c.mono) {
      ctx.save(); ctx.strokeStyle = c.paper; ctx.lineWidth = s * .012; ctx.globalAlpha = .55;
      ctx.beginPath(); ctx.moveTo(cx - R * .36, top + R * .2); ctx.quadraticCurveTo(cx, top + R * .3, cx + R * .36, top + R * .2); ctx.stroke();
      ctx.globalAlpha = .35; ctx.beginPath(); ctx.arc(cx, cy + R * .05, R * .72, Math.PI * .62, Math.PI * 1.02); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy + R * .05, R * .5, Math.PI * .66, Math.PI * .98); ctx.stroke(); ctx.restore();
    }
    // light on it, and a few seeds falling beside it
    ctx.globalAlpha = c.mono ? .0 : .3; ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.ellipse(cx - R * .45, cy - R * .2, R * .14, R * .3, -.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = c.mono ? c.main : c.mainHex;
    for (const [x, y, a] of [[1.25, .7, .4], [1.42, .95, -.3], [1.15, 1.02, .9]]) { ctx.save(); ctx.translate(cx + R * x, cy + R * y); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, R * .07, R * .1, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    ctx.restore();
  }
  function menorah(ctx, cx, cy, s, c) {
    const w = s * .92, base = cy + s * .42, armY = cy - s * .02, stroke = w * .026;
    ctx.save(); ctx.strokeStyle = c.main; ctx.fillStyle = c.main; ctx.lineCap = 'round'; ctx.lineWidth = stroke;
    for (let i = 1; i <= 4; i++) { ctx.beginPath(); ctx.arc(cx, armY, w * .112 * i, 0, Math.PI); ctx.stroke(); }
    // the stem, the foot
    ctx.beginPath(); ctx.moveTo(cx, armY - s * .12); ctx.lineTo(cx, base - s * .05); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - w * .2, base); ctx.quadraticCurveTo(cx, base - s * .1, cx + w * .2, base); ctx.closePath(); ctx.fill();
    ctx.fillRect(cx - w * .22, base - stroke * .2, w * .44, stroke * .9);
    // the cups, the candles and their flames; the shammash taller, in the middle
    const cups = [...[4, 3, 2, 1].map(i => [cx - w * .112 * i, armY]), [cx, armY - s * .12], ...[1, 2, 3, 4].map(i => [cx + w * .112 * i, armY])];
    cups.forEach(([x, y]) => {
      ctx.fillStyle = c.main; ctx.fillRect(x - w * .03, y - stroke * 1.1, w * .06, stroke * 1.3);
      const ch = s * .16, cw = w * .028;
      ctx.fillStyle = c.light; ctx.fillRect(x - cw / 2, y - stroke * 1.1 - ch, cw, ch);
      const fy = y - stroke * 1.1 - ch - s * .012, fh = s * .075, fw = s * .028;
      if (c.mono) ctx.fillStyle = c.main;
      else { const g = ctx.createLinearGradient(0, fy - fh, 0, fy); g.addColorStop(0, '#FFE7A3'); g.addColorStop(.55, '#F7B733'); g.addColorStop(1, '#E26D2C'); ctx.fillStyle = g; }
      ctx.beginPath(); ctx.moveTo(x, fy - fh); ctx.bezierCurveTo(x + fw, fy - fh * .45, x + fw * .9, fy, x, fy); ctx.bezierCurveTo(x - fw * .9, fy, x - fw, fy - fh * .45, x, fy - fh); ctx.fill();
      if (!c.mono) { ctx.save(); ctx.globalAlpha = .18; ctx.fillStyle = '#F7B733'; ctx.beginPath(); ctx.arc(x, fy - fh * .45, fh * .9, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    });
    ctx.restore();
  }
  function purimMask(ctx, cx, cy, s, c) {
    const w = s * .78, h = w * .44, y = cy + s * .02;
    ctx.save();
    // feathers behind the mask
    for (const [a, l, col] of [[-2.05, s * .42, c.leaf], [-1.75, s * .5, c.accent], [-1.45, s * .4, c.leaf]]) {
      ctx.save(); ctx.translate(cx - w * .34, y - h * .2); ctx.rotate(a); ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(l * .5, -l * .16, l, 0); ctx.quadraticCurveTo(l * .5, l * .16, 0, 0); ctx.fill();
      ctx.strokeStyle = c.paper; ctx.globalAlpha = .45; ctx.lineWidth = s * .006; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(l * .95, 0); ctx.stroke(); ctx.restore();
    }
    // the stick
    ctx.strokeStyle = c.mono ? c.main : '#8C6A44'; ctx.lineWidth = s * .03; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx + w * .44, y + h * .1); ctx.lineTo(cx + w * .62, y + s * .44); ctx.stroke();
    // the mask
    const mask = new Path2D();
    mask.moveTo(cx, y - h * .18);
    mask.bezierCurveTo(cx + w * .16, y - h * .62, cx + w * .46, y - h * .6, cx + w * .52, y - h * .14);
    mask.bezierCurveTo(cx + w * .56, y + h * .38, cx + w * .3, y + h * .64, cx + w * .12, y + h * .36);
    mask.quadraticCurveTo(cx, y + h * .14, cx - w * .12, y + h * .36);
    mask.bezierCurveTo(cx - w * .3, y + h * .64, cx - w * .56, y + h * .38, cx - w * .52, y - h * .14);
    mask.bezierCurveTo(cx - w * .46, y - h * .6, cx - w * .16, y - h * .62, cx, y - h * .18);
    if (c.mono) ctx.fillStyle = c.main; else { const g = ctx.createLinearGradient(cx - w / 2, y - h / 2, cx + w / 2, y + h / 2); g.addColorStop(0, tint(c.mainHex, .25)); g.addColorStop(1, shadeOf(c.mainHex, .25)); ctx.fillStyle = g; }
    ctx.fill(mask);
    // the eyes, cut out in the paper's colour, and a row of small gold beads along the top
    ctx.fillStyle = c.paper;
    for (const k of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + k * w * .22, y + h * .02, w * .105, h * .17, k * -.28, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = c.mono ? c.paper : '#E3B341';
    for (let i = 0; i <= 10; i++) { const t = i / 10, x = cx - w * .46 + t * w * .92, yy = y - h * .36 - Math.sin(t * Math.PI) * h * .02 + Math.abs(t - .5) * h * .3 - (Math.abs(t - .5) < .08 ? -h * .1 : 0); ctx.beginPath(); ctx.arc(x, yy, s * .011, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  function kiddushCup(ctx, cx, cy, s, c) {
    const h = s * .74, w = h * .56, top = cy - h * .5, base = cy + h * .5;
    ctx.save();
    // spring branches on both sides
    sprig(ctx, cx - w * .6, base - h * .05, s * .5, -2.2, c.leaf, s / 100, -1);
    sprig(ctx, cx + w * .6, base - h * .05, s * .5, -.95, c.leaf, s / 100);
    const cup = new Path2D();
    cup.moveTo(cx - w * .5, top);
    cup.lineTo(cx + w * .5, top);
    cup.bezierCurveTo(cx + w * .5, top + h * .4, cx + w * .2, top + h * .52, cx + w * .07, top + h * .56);
    cup.lineTo(cx + w * .07, base - h * .12);
    cup.quadraticCurveTo(cx + w * .38, base - h * .06, cx + w * .38, base);
    cup.lineTo(cx - w * .38, base);
    cup.quadraticCurveTo(cx - w * .38, base - h * .06, cx - w * .07, base - h * .12);
    cup.lineTo(cx - w * .07, top + h * .56);
    cup.bezierCurveTo(cx - w * .2, top + h * .52, cx - w * .5, top + h * .4, cx - w * .5, top);
    cup.closePath();
    if (c.mono) ctx.fillStyle = c.main; else { const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0); g.addColorStop(0, shadeOf(c.mainHex, .2)); g.addColorStop(.35, tint(c.mainHex, .3)); g.addColorStop(1, shadeOf(c.mainHex, .35)); ctx.fillStyle = g; }
    ctx.fill(cup);
    // the wine, a rim of light, two engraved lines
    ctx.fillStyle = c.mono ? c.paper : '#7A1B2E'; ctx.beginPath(); ctx.ellipse(cx, top + h * .015, w * .46, h * .035, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = c.mono ? c.paper : 'rgba(255,255,255,.55)'; ctx.lineWidth = s * .008;
    ctx.beginPath(); ctx.moveTo(cx - w * .44, top + h * .14); ctx.quadraticCurveTo(cx, top + h * .19, cx + w * .44, top + h * .14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - w * .4, top + h * .24); ctx.quadraticCurveTo(cx, top + h * .29, cx + w * .4, top + h * .24); ctx.stroke();
    ctx.restore();
  }
  function sukkahDecor(ctx, cx, cy, s, c) {
    const x0 = cx - s * .5, x1 = cx + s * .5, top = cy - s * .44;
    ctx.save();
    // the roof of branches
    sprig(ctx, x0 - s * .04, top, s * .58, .06, c.leaf, s / 100, .5);
    sprig(ctx, x1 + s * .04, top, s * .58, Math.PI - .06, c.leaf, s / 100, -.5);
    // the hanging decorations: a pomegranate, a star, a ball, a lantern, at different lengths
    const hang = [[.16, .46, 'ball'], [.34, .7, 'pom'], [.5, .38, 'star'], [.66, .66, 'lamp'], [.84, .5, 'ball']];
    ctx.strokeStyle = c.mono ? c.main : 'rgba(60,60,60,.45)'; ctx.lineWidth = s * .004;
    hang.forEach(([t, len, kind], i) => {
      const x = x0 + s * t, y = top + s * len * .62 + s * .06;
      ctx.beginPath(); ctx.moveTo(x, top + s * .02); ctx.lineTo(x, y - s * .05); ctx.stroke();
      const col = c.mono ? c.main : [c.mainHex, '#E3B341', c.accent, c.mainHex, '#E3B341'][i];
      ctx.fillStyle = col;
      if (kind === 'ball') { ctx.beginPath(); ctx.arc(x, y, s * .055, 0, Math.PI * 2); ctx.fill(); if (!c.mono) { ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.arc(x - s * .018, y - s * .02, s * .015, 0, Math.PI * 2); ctx.fill(); } }
      else if (kind === 'pom') pomegranate(ctx, x, y + s * .02, s * .28, {...c, mainHex: c.mono ? c.mainHex : c.mainHex});
      else if (kind === 'star') { ctx.beginPath(); for (let k = 0; k < 12; k++) { const r = k % 2 ? s * .03 : s * .065, a = -Math.PI / 2 + k * Math.PI / 6; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
      else { ctx.fillRect(x - s * .03, y - s * .055, s * .06, s * .11); ctx.fillStyle = c.mono ? c.paper : 'rgba(255,240,200,.85)'; ctx.fillRect(x - s * .018, y - s * .035, s * .036, s * .07); }
    });
    ctx.restore();
  }
  const HOLIDAY_ART = {rosh: pomegranate, sukkot: sukkahDecor, hanukkah: menorah, purim: purimMask, pesach: kiddushCup};
  function greeting(ctx, W, H, {template, color: chosen, f, logo, side, font, options = {}}) {
    const holiday = options.holiday || 'rosh', art = HOLIDAY_ART[holiday] || pomegranate;
    const color = template === 'night' && side !== 'back' ? deep(chosen) : chosen;
    const wide = W > H, u = (wide ? H : W) / 100, D = face(font), soft = '#6A6F78';
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    if (side === 'back') {
      fill('#FFFFFF');
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .3 * u; ctx.strokeRect(5 * u, 5 * u, W - 10 * u, H - 10 * u); ctx.restore();
      ctx.fillStyle = '#D9DDE2';
      for (let i = 0; i < 6; i++) ctx.fillRect(12 * u, H * .24 + i * H * .085, W - 24 * u, .18 * u);
      if (logo && template !== 'photo') mark(ctx, logo, W / 2, H - 19 * u, 11 * u, {});
      line(ctx, f.signature, W / 2, H - 9 * u, {size: 3.8 * u, weight: 600, color, align: 'center', maxW: W * .7});
      return;
    }
    const pal = paper => ({main: color, mainHex: /^#/.test(color) ? color : chosen, leaf: '#5E7F64', light: '#FFF6E2', accent: '#E3B341', paper, mono: false});
    const text = (fg, sub, titleColor, maxW) => [
      {text: f.title, size: 11.5 * u, weight: D.weight, family: D.family, color: titleColor, lh: 1.1, wrap: 2},
      ornament(titleColor, u),
      f.message && {text: f.message, size: 4.6 * u, color: sub, wrap: 3, gap: 1 * u, lh: 1.4},
      logo && template !== 'photo' && {h: 10 * u, gap: 4 * u, draw: (c, x, y, h) => mark(c, logo, x, y + h / 2, h, {})},
      f.signature && {text: f.signature, size: 5 * u, weight: 600, color: fg, gap: logo && template !== 'photo' ? 2 * u : 4 * u},
    ];
    if (template === 'night') {
      fill(color);
      const g = gold(color), fg = ink(color), sub = fg === '#FFFFFF' ? 'rgba(255,255,255,.82)' : '#4A515C';
      ornate(ctx, W, H, u, g);
      const mono = {main: g, mainHex: g, leaf: g, light: g, accent: g, paper: color, mono: true};
      if (wide) { art(ctx, W * .76, H * .5, H * .6, mono); flow(ctx, text(fg, sub, g), {x: W * .36, top: 13 * u, bottom: H - 13 * u, maxW: W * .5}); }
      else { art(ctx, W / 2, H * .27, W * .5, mono); flow(ctx, text(fg, sub, g), {x: W / 2, top: H * .48, bottom: H - 13 * u, maxW: W * .72}); }
      return;
    }
    if (template === 'photo') {
      fill('#FFFFFF');
      const ph = (x, y, w, h) => {
        const e = W * .05, bx = x <= 0 ? -e : x, by = y <= 0 ? -e : y, bw = (x + w >= W ? W + e : x + w) - bx, bh = (y + h >= H ? H + e : y + h) - by;
        ctx.save(); ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
        if (logo) { const k = Math.max(bw / logo.width, bh / logo.height); ctx.drawImage(logo, bx + (bw - logo.width * k) / 2, by + (bh - logo.height * k) / 2, logo.width * k, logo.height * k); }
        else { ctx.fillStyle = tint(color, .86); ctx.fillRect(bx, by, bw, bh); art(ctx, x + w / 2, y + h / 2, Math.min(w, h) * .62, pal(tint(color, .86))); }
        ctx.restore();
      };
      // a round badge with the holiday's picture where the photo meets the paper
      const badge = (x, y, r) => { ctx.save(); ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 2 * u; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); art(ctx, x, y, r * 1.5, pal('#FFFFFF')); };
      if (wide) { ph(W * .55, 0, W * .45, H); if (logo) badge(W * .55, H * .5, 9 * u); flow(ctx, text('#2B2F36', soft, color), {x: W * .27, top: 8 * u, bottom: H - 8 * u, maxW: W * .46}); }
      else { ph(0, 0, W, H * .52); if (logo) badge(W / 2, H * .52, 9 * u); flow(ctx, text('#2B2F36', soft, color), {x: W / 2, top: H * .52 + (logo ? 11 : 6) * u, bottom: H - 7 * u, maxW: W * .84}); }
      return;
    }
    if (template === 'classic') {
      fill('#FFFDFA'); frame(ctx, W, H, u, color);
      const a = pal('#FFFDFA');
      if (wide) { art(ctx, W * .76, H * .5, H * .52, a); flow(ctx, text('#2B2F36', soft, color), {x: W * .36, top: 11 * u, bottom: H - 11 * u, maxW: W * .5}); }
      else flow(ctx, [{h: 30 * u, gap: 0, draw: (c, x, y, h) => art(c, x, y + h / 2, h, a)}, ...text('#2B2F36', soft, color).map((it, i) => i === 0 ? {...it, gap: 3 * u} : it)], {x: W / 2, top: 11 * u, bottom: H - 11 * u, maxW: W * .76});
      return;
    }
    // the holiday's picture big, on a soft round of its colour
    const paper = tint(color, .955); fill(paper);
    const blob = (x, y, r) => { ctx.save(); ctx.fillStyle = tint(color, .84); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); };
    const a = pal(tint(color, .84));
    if (wide) { blob(W * .76, H * .5, H * .38); art(ctx, W * .76, H * .5, H * .58, a); flow(ctx, text('#2B2F36', soft, color), {x: W * .35, top: 9 * u, bottom: H - 9 * u, maxW: W * .52}); }
    else { blob(W / 2, H * .25, W * .3); art(ctx, W / 2, H * .25, W * .48, a); flow(ctx, text('#2B2F36', soft, color), {x: W / 2, top: H * .48, bottom: H - 9 * u, maxW: W * .8}); }
  }

  // a title stays with its name when a name breaks over two lines ("ר׳ משה", "כהן ז״ל")
  const glue = s => typeof s !== 'string' ? s : s.replace(/(^|\s)(ר׳|ר'|הר׳|הרב|הרה״ג|הגאון|מרת|מרן|רבי|ד״ר|גב׳)\s+/g, '$1$2\u00A0').replace(/\s+(ז״ל|ע״ה|זצ״ל|זצוק״ל|שליט״א|הי״ו|נ״י|שיחי׳|תחי׳|ז"ל|ע"ה)(?=\s|$)/g, '\u00A0$1');
  /* ---------- the mazal tov notice for the synagogue's board ---------- */
  function notice(ctx, W, H, {template, color, f, font}) {
    const u = W / 100, D = face(font), soft = '#5E6470', txt = '#23272E';
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    let top = 12 * u, bottom = H - 12 * u, titleColor = color;
    if (template === 'band') {
      fill('#FFFFFF');
      const band = H * .22; ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + band);
      ctx.fillStyle = tint(color, .85); ctx.fillRect(-W, band, W * 3, .9 * u);
      if (f.bsd === '1') line(ctx, 'בס״ד', W - 7 * u, 7 * u, {size: 2.8 * u, color: ink(color)});
      line(ctx, f.title, W / 2, band * .62, {size: 19 * u, weight: D.weight, family: D.family, color: ink(color), align: 'center', maxW: W * .86});
      top = band + 10 * u;
    } else if (template === 'royal') { fill('#FFFDF7'); royal(ctx, W, H, u, color); top = 16 * u; bottom = H - 16 * u; }
    else if (template === 'confetti') { fill('#FFFFFF'); confetti(ctx, W, H, u * .9, [color, tint(color, .45), '#E3B341', '#5EB6C9', '#E8738F'], 9, 70, .82); }
    else { fill('#FFFFFF'); frame(ctx, W, H, u, color); }
    if (f.bsd === '1' && template !== 'band') line(ctx, 'בס״ד', W - (template === 'royal' ? 13 : 10) * u, (template === 'royal' ? 13 : 10.5) * u, {size: 2.8 * u, color: soft});
    flow(ctx, [
      template !== 'band' && f.title && {text: f.title, size: 21 * u, weight: D.weight, family: D.family, color: titleColor, lh: 1.05},
      template !== 'band' && ornament(color, u * 1.5),
      f.lead && {text: f.lead, size: 4.8 * u, family: SERIF, color: txt, wrap: 2, gap: 4 * u, lh: 1.35},
      f.name && {text: glue(f.name), size: 9.5 * u, weight: 700, family: SERIF, color: txt, gap: 3 * u, wrap: 2, lh: 1.15},
      f.occasion && {text: f.occasion, size: 6.2 * u, weight: 600, color, gap: 3 * u},
      f.blessing && {text: f.blessing, size: 4.4 * u, family: SERIF, color: soft, wrap: 2, gap: 5 * u, lh: 1.4},
      f.from && {text: f.from, size: 4.6 * u, weight: 600, color: txt, gap: 9 * u},
    ], {x: W / 2, top, bottom, maxW: W * .78});
  }

  /* ---------- the death notice: black on white, in the customary order ---------- */
  function mourning(ctx, W, H, {template, f, options = {}}) {
    const u = W / 100, K = '#111111', H_ = HD(), female = options.gender === 'f';
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
    ctx.save(); ctx.strokeStyle = K;
    if (template === 'bold') { ctx.lineWidth = 4.6 * u; ctx.strokeRect(5.5 * u, 5.5 * u, W - 11 * u, H - 11 * u); }
    else { ctx.lineWidth = 2.2 * u; ctx.strokeRect(4.6 * u, 4.6 * u, W - 9.2 * u, H - 9.2 * u); ctx.lineWidth = .35 * u; ctx.strokeRect(7.6 * u, 7.6 * u, W - 15.2 * u, H - 15.2 * u); }
    ctx.restore();
    if (f.bsd === '1') line(ctx, 'בס״ד', W - 12 * u, 13 * u, {size: 2.8 * u, color: K});
    const date = dateOf(f.died), age = unmark(f.age || '').trim();
    const died = date ? ghostIf(f.died, `נלב״ע ב${nb(H_.weekday(date))}, ${nb(H_.hebrew(date))}${age ? `, ${female ? 'בת' : 'בן'} ${age}` : ''}`) : age ? `${female ? 'בת' : 'בן'} ${age}` : '';
    const from = unmark(f.from || '').trim().replace(/^מ(?=בית|ה)/, '');
    const when = unmark(f.when || '').trim();
    const funeral = f.time || from ? ghostIf(f.from || f.time, `ההלוויה תצא${when ? ` ${when}` : ''}${unmark(f.time || '') ? ` בשעה ${unmark(f.time)}` : ''}${from ? ` מ${from}` : ''}`) : '';
    const shiva = f.shiva ? ghostIf(f.shiva, `השבעה תתקיים ${unmark(f.shiva).trim()}`) : '';
    flow(ctx, [
      f.title && {text: f.title, size: 11 * u, weight: 700, family: SERIF, color: K, lh: 1.1},
      f.announce && {text: f.announce, size: 4.9 * u, family: SERIF, color: K, wrap: 2, gap: 5 * u, lh: 1.35},
      f.name && {text: glue(f.name), size: 10.5 * u, weight: 700, family: SERIF, color: K, wrap: 2, gap: 3.4 * u, lh: 1.12},
      died && {text: died, size: 4.6 * u, family: SERIF, color: K, gap: 3.4 * u},
      {h: 1.2 * u, gap: 5 * u, draw: (c, x, y, h) => { c.fillStyle = K; c.fillRect(x - 14 * u, y + h / 2 - .12 * u, 28 * u, .24 * u); }},
      funeral && {text: funeral, size: 5.2 * u, weight: 700, family: SERIF, color: K, wrap: 2, gap: 5 * u, lh: 1.3},
      shiva && {text: shiva, size: 4.5 * u, family: SERIF, color: K, wrap: 2, gap: 2.6 * u, lh: 1.3},
      f.comfort === '1' && {text: 'המקום ינחם אתכם בתוך שאר אבלי ציון וירושלים', size: 4.3 * u, family: SERIF, color: K, gap: 6 * u, wrap: 2},
      f.family && {text: f.family, size: 5.4 * u, weight: 700, family: SERIF, color: K, gap: 6 * u},
      f.tnzbh === '1' && {text: 'תנצב״ה', size: 4.4 * u, weight: 700, family: SERIF, color: K, gap: 4 * u, spacing: .12},
    ], {x: W / 2, top: 16 * u, bottom: H - 13 * u, maxW: W * .74});
  }

  /* ---------- letterhead and logo envelopes: the business card's four looks on paper ---------- */
  const contactOf = f => [f.phone, f.email, f.address].filter(Boolean);
  function letterhead(ctx, W, H, {template, color, f, logo, print}) {
    const u = W / 100, m = 8 * u, soft = '#5E6673', txt = '#1F2A37', fg = ink(color);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
    const contact = contactOf(f), idLine = f.businessId ? `ע.מ. / ח.פ. ${f.businessId}` : '';
    const foot = [contact.join('   ·   '), idLine].filter(Boolean);
    let bodyTop = 0;
    if (template === 'full') {
      const band = 19 * u;
      ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + band);
      line(ctx, f.name, W - m, band * .5, {size: 5.6 * u, weight: 800, color: fg, maxW: W * .6});
      line(ctx, f.role, W - m, band * .5 + 4.4 * u, {size: 2.9 * u, color: fg, maxW: W * .6});
      if (logo) mark(ctx, logo, m + 8 * u, band / 2, 13 * u, {});
      ctx.fillStyle = color; ctx.fillRect(-W, H - 4 * u, W * 3, H);
      foot.forEach((t, i) => line(ctx, t, W / 2, H - 8 * u - (foot.length - 1 - i) * 3.4 * u, {size: 2.3 * u, color: soft, align: 'center', maxW: W - 2 * m}));
      bodyTop = band + 12 * u;
    } else if (template === 'elegant') {
      let y = 11 * u;
      if (logo) { mark(ctx, logo, W / 2, y + 5 * u, 11 * u, {}); y += 14 * u; }
      line(ctx, f.name, W / 2, y + 4 * u, {size: 5.4 * u, weight: 700, family: SERIF, color: txt, align: 'center', maxW: W * .8});
      line(ctx, f.role, W / 2, y + 8.4 * u, {size: 2.6 * u, color: soft, align: 'center', maxW: W * .8, spacing: .1});
      ctx.fillStyle = color; ctx.fillRect(W / 2 - 6 * u, y + 11 * u, 12 * u, .35 * u);
      ctx.fillStyle = tint(color, .5); ctx.fillRect(m, H - 13 * u, W - 2 * m, .12 * u);
      foot.forEach((t, i) => line(ctx, t, W / 2, H - 8.4 * u + i * 3.4 * u, {size: 2.3 * u, color: soft, align: 'center', maxW: W - 2 * m}));
      bodyTop = y + 20 * u;
    } else if (template === 'stripe') {
      const band = 5 * u;
      ctx.fillStyle = color; ctx.fillRect(W - band, -H, band + W, H * 3);
      const x = W - band - 6 * u;
      line(ctx, f.name, x, 14 * u, {size: 5.6 * u, weight: 800, color: txt, maxW: W * .55});
      line(ctx, f.role, x, 18.6 * u, {size: 2.9 * u, color, maxW: W * .55});
      if (logo) mark(ctx, logo, m + 7 * u, 13 * u, 13 * u, {});
      foot.forEach((t, i) => line(ctx, t, x, H - 9 * u - (foot.length - 1 - i) * 3.4 * u, {size: 2.3 * u, color: soft, maxW: W - band - 2 * m}));
      bodyTop = 32 * u;
    } else {
      line(ctx, f.name, W - m, 14 * u, {size: 5.6 * u, weight: 800, color: txt, maxW: W * .6});
      line(ctx, f.role, W - m, 18.6 * u, {size: 2.9 * u, color: soft, maxW: W * .6});
      if (logo) mark(ctx, logo, m + 7 * u, 14 * u, 14 * u, {});
      else mark(ctx, null, m + 5 * u, 14 * u, 9 * u, {fill: color, letterColor: ink(color), name: f.name});
      ctx.fillStyle = color; ctx.fillRect(m, 23.5 * u, W - 2 * m, .45 * u);
      ctx.fillStyle = '#D5D9DE'; ctx.fillRect(m, H - 13 * u, W - 2 * m, .14 * u);
      foot.forEach((t, i) => line(ctx, t, W / 2, H - 8.6 * u + i * 3.4 * u, {size: 2.3 * u, color: soft, align: 'center', maxW: W - 2 * m}));
      bodyTop = 33 * u;
    }
    // on screen only: a letter on the page, to show the page in use
    if (!print) {
      ctx.save(); ctx.fillStyle = '#E7EAEE';
      ctx.fillRect(m, bodyTop, 18 * u, 1.1 * u);
      const rows = [[.62, 0], [1, 1], [.96, 0], [1, 0], [.7, 0], [1, 1], [.92, 0], [.98, 0], [.55, 0]];
      let y = bodyTop + 10 * u;
      rows.forEach(([k, gap]) => { y += gap * 4 * u; ctx.fillRect(W - m - (W - 2 * m) * k, y, (W - 2 * m) * k, 1 * u); y += 4.2 * u; });
      ctx.fillRect(W - m - 22 * u, y + 6 * u, 22 * u, 1 * u);
      ctx.restore();
    }
  }
  function envelope(ctx, W, H, {template, color, f, logo, print, options = {}}) {
    const u = H / 100, m = 7 * u, soft = '#5E6673', txt = '#1F2A37';
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-W, -H, W * 3, H * 3);
    const contact = contactOf(f);
    let x = W - m, y = 13 * u, maxW = W * .46;
    if (template === 'stripe') { ctx.fillStyle = color; ctx.fillRect(W - 4.5 * u, -H, W, H * 3); x = W - 4.5 * u - 6 * u; }
    if (template === 'full') { ctx.fillStyle = color; ctx.fillRect(-W, H - 10 * u, W * 3, H); line(ctx, contact.join('   ·   '), W / 2, H - 3.2 * u, {size: 4 * u, color: ink(color), align: 'center', maxW: W - 2 * m}); }
    // the sender in the top corner: the logo, then the name and the details beside it
    if (logo) { mark(ctx, logo, x - 12 * u, y + 9 * u, 24 * u, {}); x -= 28 * u; }
    else if (template === 'classic') { mark(ctx, null, x - 8 * u, y + 6.5 * u, 16 * u, {fill: color, letterColor: ink(color), name: f.name}); x -= 20 * u; }
    const elegant = template === 'elegant';
    line(ctx, f.name, x, y + 6 * u, {size: 8.4 * u, weight: elegant ? 700 : 800, family: elegant ? SERIF : RUBIK, color: txt, maxW});
    line(ctx, f.role, x, y + 12.6 * u, {size: 4.8 * u, color: template === 'stripe' || elegant ? color : soft, maxW});
    const lines = template === 'full' ? [] : contact;
    lines.forEach((t, i) => line(ctx, t, x, y + (20.4 + i * 5.6) * u, {size: 4.2 * u, color: soft, maxW}));
    if (template === 'classic') { ctx.fillStyle = color; ctx.fillRect(x - 16 * u, y + 15.2 * u, 16 * u, .45 * u); }
    if (elegant) { ctx.fillStyle = color; ctx.fillRect(x - 16 * u, y + 15.2 * u, 16 * u, .35 * u); }
    // on screen only: the window, and the address where it goes
    if (!print) {
      const win = options.window === 'window';
      const bx = W * .07, bw = W * .42, bh = H * .34, by = H - bh - H * .16;
      ctx.save();
      if (win) { ctx.fillStyle = 'rgba(205,218,230,.45)'; ctx.strokeStyle = 'rgba(120,135,150,.55)'; ctx.lineWidth = .4 * u; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 1.6 * u) : ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#E2E6EB';
      [.7, .9, .55].forEach((k, i) => ctx.fillRect(bx + bw - bw * .86 * k - bw * .07, by + bh * (.28 + i * .22), bw * .86 * k, 2 * u));
      ctx.restore();
    }
  }

  /* ---------- event signs: the dessert table, the candy bar, Shabbat chatan, in the set's look ---------- */
  // the set's look on a sign: the frame of each design, and the room it leaves for the text
  function signDecor(ctx, W, H, u, template, color) {
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const dark = ['night', 'royal-dark'].includes(template), fg = dark ? gold(color) : color, txt = dark ? ink(color) : '#2B2F36', sub = dark ? 'rgba(255,255,255,.78)' : '#5E6470';
    let top = H * .09, bottom = H * .9;
    if (template === 'night') { fill(color); ornate(ctx, W, H, u, fg); }
    else if (template === 'royal-dark') { fill(color); royal(ctx, W, H, u, fg); top = H * .1; bottom = H * .88; }
    else if (template === 'botanical') { fill('#FFFFFF'); sprig(ctx, -3 * u, H * .14, W * .6, -.42, color, u); sprig(ctx, W + 3 * u, H * .9, W * .62, Math.PI - .4, tint(color, .35), u); }
    else if (template === 'arch') { fill(tint(color, .82)); const a = arch(ctx, W, H, u, color); top = a.top + a.r * .45; bottom = a.bottom - 6 * u; }
    else if (template === 'royal') { fill('#FFFCF4'); royal(ctx, W, H, u, color); top = H * .1; bottom = H * .88; }
    else if (template === 'jerusalem') { fill('#FFFDF8'); bottom = skyline(ctx, W, H, u, color) - 4 * u; }
    else { fill('#FFFDFA'); frame(ctx, W, H, u, color); }
    return {top, bottom, fg, txt, sub};
  }
  function sign(ctx, W, H, {template, color: chosen, f, font}) {
    const color = ['night', 'royal-dark'].includes(template) ? deep(chosen) : chosen, u = Math.min(W, H * .72) / 100, D = face(font), H2 = HD();
    const date = dateOf(f.date), day = date ? ghostIf(f.date, H2.hebrew(date)) : '';
    const {top, bottom, fg, txt, sub} = signDecor(ctx, W, H, u, template, color);
    flow(ctx, [f.heading && {text: f.heading, size: 19 * u, weight: D.weight, family: D.family, color: fg, lh: 1.08, wrap: 2},
      ornament(fg, u * 1.4), f.sub && {text: f.sub, size: 6.4 * u, color: txt, gap: 1.6 * u, wrap: 2},
      f.names && {text: f.names, size: 7.4 * u, weight: D.weight, family: D.family, color: fg, gap: 9 * u},
      day && {text: day, size: 4.6 * u, family: SERIF, color: sub, gap: 1.6 * u}], {x: W / 2, top, bottom, maxW: W * .76});
  }

  /* Draws one side onto a canvas sized for it. size = {w, h} in cm; bleed in cm (0 on screen, 0.3 for print).
     product = the drawing (business-cards, flyers, invitation, thanks); variant = the product id; tone = the paper's own
     colour, shown on screen and never printed (print: true). */
  /* ---------- souvenirs for the guests: a magnet or a wallet card with a prayer above, and the simcha, the names and the
     Hebrew date below (or the names alone, larger) ---------- */
  function keepsake(ctx, W, H, {template, color: chosen, f, font}) {
    const dark = template === 'gold', band = template === 'band', color = dark ? deep(chosen) : chosen;
    const u = W / 100, H_ = HD(), date = dateOf(f.date) ? ghostIf(f.date, H_.hebrew(dateOf(f.date))) : '', D = face(font);
    const fill = c => { ctx.fillStyle = c; ctx.fillRect(-W, -H, W * 3, H * 3); };
    const fg = dark ? '#FFFFFF' : '#2B2F36', soft = dark ? 'rgba(255,255,255,.78)' : '#5A6069', accent = dark ? '#E8D3A2' : color;
    fill(dark ? color : template === 'botanical' ? '#FFFFFF' : '#FFFDFA');
    if (template === 'frame') frame(ctx, W, H, u, color);
    if (dark) ornate(ctx, W, H, u, accent);
    if (template === 'botanical') { sprig(ctx, -3 * u, 20 * u, W * .5, -.42, color, u); sprig(ctx, W + 2 * u, H + 2 * u, W * .46, -Math.PI / 2 - .5, tint(color, .3), u); }
    const inset = (dark ? 11 : 10) * u, maxW = W - 2 * inset, prayer = f.blessing;
    // the coloured band carries the prayer's name (or the simcha, when there is no prayer)
    const bandH = band ? H * .13 : 0, onBand = band ? ink(color) : soft;
    if (band) { ctx.fillStyle = color; ctx.fillRect(-W, -H, W * 3, H + bandH); }
    if (f.bsd === '1') line(ctx, 'בס״ד', band ? W - 4 * u : W - inset + 2 * u, band ? 7 * u : inset + 1.5 * u, {size: 3.6 * u, color: onBand, maxW: W * .3});
    const head = prayer ? f.heading : f.occasion;
    if (band && head) line(ctx, head, W / 2, bandH / 2 + 3.4 * u, {size: 8.6 * u, ...(font ? D : {weight: 700}), color: ink(color), align: 'center', maxW: W * (f.bsd === '1' ? .66 : .8)});
    const top = band ? bandH + 6 * u : inset + 3 * u, bottom = H - inset;
    // k: the names alone fill the card, larger (the names most of all)
    const names = (k = 1) => [
      (!band || prayer) && f.occasion && {text: f.occasion, size: 4.6 * u * k, color: soft, wrap: 2, lh: 1.25},
      f.names && {text: f.names, size: 11 * u * k * k, weight: D.weight, family: D.family, color: dark ? accent : fg, gap: 1.6 * u * k, lh: 1.15, wrap: 2},
      date && {text: date, size: 4.6 * u * k, family: SERIF, color: soft, gap: 1.8 * u * k},
      f.family && {text: f.family, size: 4.4 * u * k, weight: 600, color: dark ? fg : accent, gap: 3 * u * k},
    ];
    if (!prayer) { flow(ctx, [!band && {...ornament(accent, u * 1.4), gap: 0}, ...names(1.5).map((it, i) => it && i === 0 ? {...it, gap: 4 * u} : it), {...ornament(accent, u * 1.4), gap: 5 * u}], {x: W / 2, top, bottom, maxW}); return; }
    // the longer the prayer, the more of the card it takes
    const n = unmark(prayer).length, split = top + (bottom - top) * (n > 450 ? .7 : n > 200 ? .62 : .52);
    // a prayer written a verse a line (ברכת כהנים, ברכת הבית) keeps each verse whole: as large as its longest verse allows
    let ps = 5.6 * u;
    const verses = unmark(prayer).split('\n');
    if (verses.length > 1) { ctx.font = `500 ${ps}px ${SERIF}`; const widest = Math.max(...verses.map(l => ctx.measureText(l.trim()).width)); if (widest) ps = Math.min(ps * 1.35, ps * maxW / widest * .97); }
    flow(ctx, [!band && f.heading && {text: f.heading, size: 8.4 * u, weight: D.weight, family: D.family, color: accent, lh: 1.1},
      {text: prayer, size: ps, weight: 500, family: SERIF, color: fg, wrap: 60, gap: 2.6 * u, lh: 1.5}], {x: W / 2, top, bottom: split - 2 * u, maxW});
    const o = ornament(accent, u); o.draw(ctx, W / 2, split, o.h);
    flow(ctx, names(), {x: W / 2, top: split + o.h + 3 * u, bottom, maxW});
  }
  const DRAW = {flyers: flyer, invitation, thanks, bentcher, menu, seating, pad, tablenum, welcome, sticker, greeting, notice, mourning, letterhead, envelope, sign, keepsake, magnet: card};
  function render(canvas, {product, variant = product, size, bleed = 0, template, color, fields, logo = null, side = 'front', tone = null, print = false, labels = {}, options = {}, font = null, foil = null, body = '', shape = ''}) {
    const ctx = canvas.getContext('2d'), px = canvas.width / (size.w + 2 * bleed), W = size.w * px, H = size.h * px;
    ctx.save(); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(bleed * px, bleed * px);
    const opts = {template, color, f: fields || {}, logo, side, variant, tone, print, labels, doc: options.doc, options, font, foil, body, shape};
    (DRAW[product] || card)(ctx, W, H, opts);
    ctx.restore();
  }
  /* The print file of one side: 300 dpi, with bleed, as a JPEG blob. */
  async function printFile(args) {
    await loadFonts();
    const dpi = 300, b = args.bleed ?? .3, cv = document.createElement('canvas');
    cv.width = Math.round((args.size.w + 2 * b) / 2.54 * dpi); cv.height = Math.round((args.size.h + 2 * b) / 2.54 * dpi);
    render(cv, {...args, bleed: b, print: true});
    return new Promise(res => cv.toBlob(res, 'image/jpeg', .93));
  }
  /* The gold foil's mask: black where the foil goes (the names, the initials), white elsewhere, at the print file's size.
     The card is drawn twice with the foil in black and in white; what changes between the two is the foil. */
  async function foilFile(args) {
    await loadFonts();
    const dpi = 300, b = args.bleed ?? .3, W = Math.round((args.size.w + 2 * b) / 2.54 * dpi), H = Math.round((args.size.h + 2 * b) / 2.54 * dpi);
    const shot = ink => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; render(cv, {...args, bleed: b, print: true, foil: {...(args.foil || {}), ink}}); return cv.getContext('2d').getImageData(0, 0, W, H); };
    const a = shot('#000000'), c = shot('#FFFFFF'), out = document.createElement('canvas'); out.width = W; out.height = H;
    const g = out.getContext('2d'), img = g.createImageData(W, H);
    for (let i = 0; i < img.data.length; i += 4) { const d = Math.max(Math.abs(a.data[i] - c.data[i]), Math.abs(a.data[i + 1] - c.data[i + 1]), Math.abs(a.data[i + 2] - c.data[i + 2])), v = 255 - Math.min(255, d); img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    return new Promise(res => out.toBlob(res, 'image/jpeg', .95));
  }
  window.DR_PRINT = {render, printFile, foilFile, loadFonts, MARK, DIM, TRADITIONAL};
})();
