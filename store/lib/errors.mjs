import fs from 'node:fs';
import path from 'node:path';

/* Script errors that visitors (and the admin) hit, so a broken cart or designer does not go unseen: the message, the
   file and line, the page path, how many times and when; nothing about the person. The same error is one entry
   with a count; the 200 most recent are kept (DATA_DIR/client-errors.json). onSpike is told when 10 errors arrive
   within an hour, at most once in six hours. */
export function createErrorLog(folder, {now = () => Date.now(), onSpike = () => {}} = {}) {
  const filename = path.join(folder, 'client-errors.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {entries: [], spikeAt: 0};
  let timer = null, recent = [];
  const write = () => { timer = null; const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book), {mode: 0o600}); fs.renameSync(tmp, filename); };
  const later = () => { timer ||= setTimeout(write, 5000); timer.unref?.(); };
  const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    record(raw) {
      const message = clip(raw?.message, 300), source = clip(raw?.source, 200).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, ''), page = clip(raw?.page, 120).replace(/\?.*$/, '');
      const line = Number.isInteger(raw?.line) && raw.line >= 0 ? raw.line : 0;
      if (!message || /^(Script error\.?|ResizeObserver loop)/i.test(message)) return false;
      const key = `${message}|${source}|${line}`, at = new Date(now()).toISOString();
      let entry = book.entries.find(e => e.key === key);
      if (!entry) { entry = {key, message, source, line, count: 0, first: at, pages: []}; book.entries.unshift(entry); book.entries = book.entries.slice(0, 200); }
      entry.count++; entry.last = at;
      if (page && !entry.pages.includes(page)) entry.pages = [page, ...entry.pages].slice(0, 5);
      recent = recent.filter(t => now() - t < 3600e3); recent.push(now());
      if (recent.length >= 10 && now() - (book.spikeAt || 0) > 6 * 3600e3) { book.spikeAt = now(); try { onSpike(recent.length, entry); } catch { /* the log still keeps it */ } }
      later();
      return true;
    },
    list: () => [...book.entries].sort((a, b) => b.last.localeCompare(a.last)).map(({key, ...e}) => e),
    clear() { book.entries = []; write(); },
    flush: write,
  };
}
