import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

/* Words on the site the shop changes in /admin/site without a deploy: the top bar's first line, whether the next
   holiday takes over the bar, and the home page's title with the short line above it (and, on the older home page
   with its slider, the first slide's title, list and sentence).
   Saved in DATA_DIR/site-content.json and written into the pages by the server, so search engines and the first
   paint see them. An empty field keeps the page's own words. */

const writeJson = (filename, value) => {
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1), {mode: 0o600});
  fs.renameSync(temporary, filename);
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const line = (value, label, max) => {
  const t = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (t.length > max) throw new StoreError(`${label}: עד ${max} תווים`);
  return t;
};
const EMPTY = {revision: 0, announce: {text: '', occasion: true}, slide: {title: '', items: [], text: ''}};

export function createSiteContent(folder) {
  const filename = path.join(folder, 'site-content.json');
  let book = fs.existsSync(filename) ? {...EMPTY, ...JSON.parse(fs.readFileSync(filename, 'utf8'))} : structuredClone(EMPTY);
  return {
    get: () => structuredClone(book),
    // what the shop's own script needs (the holiday line on or off)
    public: () => ({announceOccasion: book.announce.occasion !== false}),
    save(raw, revision) {
      if (revision !== book.revision) throw new StoreError('התוכן עודכן בינתיים בחלון אחר. טענו את הדף מחדש', 409);
      const items = Array.isArray(raw?.slide?.items) ? raw.slide.items.map(i => line(i, 'פריט ברשימה', 30)).filter(Boolean) : [];
      if (items.length > 5) throw new StoreError('עד 5 פריטים ברשימה');
      book = {revision: book.revision + 1, updatedAt: new Date().toISOString(),
        announce: {text: line(raw?.announce?.text, 'השורה העליונה', 90), occasion: raw?.announce?.occasion !== false},
        slide: {title: line(raw?.slide?.title, 'כותרת השקופית', 40), items, text: line(raw?.slide?.text, 'המשפט בשקופית', 160)}};
      writeJson(filename, book);
      return structuredClone(book);
    },
    // the page with the shop's words in it (route: '/' for the home page)
    inject(html, route) {
      const a = book.announce, s = book.slide;
      if (a.text) html = html.replace(/(<p class="(?:announce__msg is-active|royal-tagline)">)[^<]*(<\/p>)/, (m, open, close) => `${open}${esc(a.text)}${close}`);
      if (route === '/' && (s.title || s.items.length)) {
        if (s.title) html = html.replace(/(<h1\b[^>]*\bdata-site-title[^>]*>)[\s\S]*?(<\/h1>)/, (m, open, close) => `${open}${esc(s.title)}${close}`);
        if (s.items.length) html = html.replace(/<p data-site-items(?: hidden)?>[\s\S]*?<\/p>/, `<p data-site-items>${s.items.map(esc).join(' · ')}</p>`);
        if (s.title) html = html.replace(/(<h1 class="hero2__title"[^>]*>)[^<]*(<\/h1>)/, (m, open, close) => `${open}${esc(s.title)}${close}`);
        if (s.items.length) html = html.replace(/(<p class="hero2__eyebrow">)[^<]*(<\/p>)/, (m, open, close) => `${open}${s.items.map(esc).join(' · ')}${close}`);
      }
      if (route === '/' && (s.title || s.items.length || s.text)) {
        html = html.replace(/(<article class="slide[^"]*slide--brand[^"]*"[\s\S]*?<\/article>)/, block => {
          if (s.title) block = block.replace(/(<h2 class="slide__title">)[^<]*(<\/h2>)/, (m, open, close) => `${open}${esc(s.title)}${close}`);
          if (s.items.length) block = block.replace(/(<ul class="slide__services"[^>]*>)[\s\S]*?(<\/ul>)/, (m, open, close) => `${open}${s.items.map(i => `<li>${esc(i)}</li>`).join('')}${close}`);
          if (s.text) block = block.replace(/(<p class="slide__text">)[^<]*(<\/p>)/, (m, open, close) => `${open}${esc(s.text)}${close}`);
          return block;
        });
      }
      return html;
    },
  };
}
