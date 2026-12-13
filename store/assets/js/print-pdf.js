/* Print-ready PDFs made in the browser, for the shop (admin, 16/10/2026): every seating card of a guest list, a page per
   guest, and the guests' envelopes with their names and addresses, a page per envelope. A page is a 300 dpi JPEG (the
   cards are the same drawing as the site's print files, with 3 mm bleed) inside a plain PDF; nothing is uploaded. */
(() => {
  const enc = new TextEncoder();
  const pt = cm => Math.round(cm / 2.54 * 72 * 100) / 100;
  const px = (cm, dpi = 300) => Math.round(cm / 2.54 * dpi);
  const SERIF = '"Frank Ruhl Libre", "David", serif', RUBIK = '"Rubik", "Heebo", Arial, sans-serif';

  // a PDF of JPEG pages: {jpeg: Uint8Array, px: [w, h], pt: [w, h]}
  function pdf(pages) {
    const chunks = [], offsets = [];
    let length = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); length += b.length; };
    const obj = (n, write) => { offsets[n] = length; put(`${n} 0 obj\n`); write(); put('\nendobj\n'); };
    put('%PDF-1.4\n%âãÏÓ\n');
    const kids = pages.map((_, i) => 3 + i * 3);
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${pages.length} >>`));
    pages.forEach((p, i) => {
      const page = 3 + i * 3, content = page + 1, image = page + 2, [W, H] = p.pt, draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(page, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`));
      obj(content, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
      obj(image, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.px[0]} /Height ${p.px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`); put(p.jpeg); put('\nendstream'); });
    });
    const xref = length, count = 3 + pages.length * 3;
    put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, {type: 'application/pdf'});
  }
  const jpegOf = canvas => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => resolve(new Uint8Array(a))) : reject(new Error('לא ניתן לצייר את העמוד')), 'image/jpeg', .92));
  const breathe = () => new Promise(r => setTimeout(r));

  // the site's faces (the print page loads them; the admin may not have Rubik)
  async function fonts() {
    if (!document.querySelector('link[data-pdf-fonts]')) document.head.insertAdjacentHTML('beforeend', '<link data-pdf-fonts rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;600;700;800&display=swap">');
    await Promise.all([window.DR_PRINT?.loadFonts?.(), ...['400', '700', '800'].map(w => document.fonts.load(`${w} 40px "Rubik"`, 'אבג abc').catch(() => null))]);
  }

  // every card of a guest list: the card's own drawing with each guest in turn, 3 mm bleed around
  async function cards({renderArgs, guests, onProgress}) {
    await fonts();
    const b = .3, {w, h} = renderArgs.size, pages = [];
    for (let i = 0; i < guests.length; i++) {
      const cv = document.createElement('canvas'); cv.width = px(w + 2 * b); cv.height = px(h + 2 * b);
      window.DR_PRINT.render(cv, {...renderArgs, bleed: b, print: true, fields: {...renderArgs.fields, guests: guests[i]}});
      pages.push({jpeg: await jpegOf(cv), px: [cv.width, cv.height], pt: [pt(w + 2 * b), pt(h + 2 * b)]});
      onProgress?.(i + 1, guests.length);
      if (i % 8 === 7) await breathe();
    }
    return pdf(pages);
  }

  // one envelope: the name, and the address under it ("משפחת כהן, הרצל 5, בני ברק"), centred a little below the middle
  function envelope(cv, text, {family, weight}) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    const parts = text.split(',').map(s => s.trim()).filter(Boolean);
    // each line shrinks until it fits 72% of the width
    const fit = (t, size, face) => { let s = size; do { ctx.font = face(s); if (ctx.measureText(t).width <= W * .72) break; s *= .95; } while (s > size * .45); return s; };
    const lines = parts.map((t, i) => { const face = i ? s => `400 ${s}px ${RUBIK}` : s => `${weight} ${s}px ${family}`; return {t, face, size: fit(t, H * (i ? .058 : .085), face)}; });
    const gap = H * .025, total = lines.reduce((sum, l, i) => sum + l.size + (i ? gap : 0), 0);
    let y = H * .56 - total / 2;
    ctx.fillStyle = '#1F2A37'; ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.textBaseline = 'top';
    for (const l of lines) { ctx.font = l.face(l.size); ctx.fillText(l.t, W / 2, y); y += l.size + gap; }
  }
  async function envelopes({addresses, size, font, onProgress}) {
    await fonts();
    const [w, h] = size, face = font ? {family: `"${font.family}", ${SERIF}`, weight: font.weight} : {family: SERIF, weight: 700}, pages = [];
    for (let i = 0; i < addresses.length; i++) {
      const cv = document.createElement('canvas'); cv.width = px(w, 200); cv.height = px(h, 200);
      envelope(cv, addresses[i], face);
      pages.push({jpeg: await jpegOf(cv), px: [cv.width, cv.height], pt: [pt(w), pt(h)]});
      onProgress?.(i + 1, addresses.length);
      if (i % 8 === 7) await breathe();
    }
    return pdf(pages);
  }
  window.DR_PDF = {pdf, cards, envelopes};
})();
