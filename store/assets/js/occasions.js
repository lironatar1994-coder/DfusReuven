/* Shopping by occasion. Seasonal occasions carry a Hebrew-calendar date, so the site always shows the next one first;
   the product lists are curated from the catalog. On the home page `cover` is the photo on the occasion's tile (else the
   first product), `short`/`tile` are the tile's short text and name, and `prints` are the photos on the next holiday's card. Used by store.js (home, category filter, search, product page). */
(() => {
  const OCCASIONS = [
    {id: 'hanukkah', short: 'לגננות ולמשפחה', prints: ['candle-mug', 'mug-classic', 'tin-round'], name: 'חנוכה', lead: 'מתנות לגננות, למורים ולמשפחה', heb: ['Kislev', 25],
      ids: ['candle-mug', 'candle-pair', 'greeting-cards', 'stickers', 'magic-mirror', 'night-lamp', 'mug-classic', 'mug-magic', 'glass-wall', 'glass-thick', 'mdf-block', 'crystal-block', 'tin-round', 'money-box', 'kids-plastic-mug', 'plush-friends', 'keychain-wood', 'glass-ornament', 'puzzle', 'snow-globe', 'led-frame', 'paint-case']},
    {id: 'purim', short: 'משלוחי מנות', cover: 'tin-round', prints: ['tin-rect', 'gift-pouch', 'wine-bag'], name: 'פורים', lead: 'משלוחי מנות עם השם שלכם', heb: ['Adar', 14],
      ids: ['stickers', 'greeting-cards', 'tin-round', 'tin-heart', 'dream-box', 'money-box', 'treasure-chest', 'tote-bag', 'canvas-bag', 'mug-classic', 'mug-inner-color', 'kids-cup', 'chaser', 'shot-glass', 'wine-goblet', 'button-pin', 'glitter-pouch', 'tin-rect', 'gift-pouch', 'wine-bag', 'wine-box']},
    {id: 'pesach', short: 'לשולחן החג', prints: ['gift-pouch', 'wine-box', 'placemat'], cover: 'gift-pouch', name: 'פסח', lead: 'לשולחן החג ולבית', heb: ['Nisan', 15],
      ids: ['wine-goblet', 'espresso-set', 'greeting-cards', 'candle-pair', 'wood-hamsa', 'glass-wall', 'welcome-key', 'door-sign', 'mug-classic', 'insta-board', 'gift-pouch', 'wine-box', 'wine-bag', 'kippah', 'table-runner', 'placemat', 'coaster-leather', 'cutting-board-round']},
    {id: 'school-end', short: 'תודה לגננת', prints: ['notebook-premium', 'mug-classic', 'medal'], cover: 'notebook-premium', name: 'סוף שנה', lead: 'תודה לגננת ולמורה', civil: [6, 15],
      ids: ['mug-classic', 'mug-magic', 'travel-mug', 'bottle-steel', 'tote-bag', 'pencil-case', 'plaque-certificate', 'crystal-block', 'glass-acrylic-stand', 'keychain-wood', 'whiteboard', 'mdf-block', 'notebook-premium', 'notebook', 'bookmark', 'medal', 'apron-color', 'pillow-square', 'shopping-bag']},
    {id: 'rosh-hashana', short: 'שי לחג', prints: ['wine-box', 'challah-cover-round', 'coaster-leather'], cover: 'wine-box', name: 'ראש השנה', lead: 'שי לחג לעובדים ולמשפחה', heb: ['Tishri', 1],
      ids: ['mug-classic', 'mug-metallic', 'greeting-cards', 'stickers', 'travel-mug', 'bottle-steel', 'tote-bag', 'plaque-desk', 'alu-stand', 'espresso-set', 'wine-goblet', 'candle-pair', 'welcome-key', 'clock-oak-desk', 'challah-cover-round', 'challah-cover', 'wine-box', 'coaster-leather', 'coaster-wood', 'placemat', 'cutting-board-round', 'tin-rect', 'notebook-premium', 'power-bank']},
    {id: 'birthday', short: 'מתנה עם תמונה', cover: 'pillow-square', name: 'יום הולדת', lead: 'מתנה עם התמונה שלהם',
      ids: ['mug-classic', 'mug-glitter', 'mug-magic', 'mug-magic-heart', 'numbers', 'letters', 'glass-wall', 'crystal-block', 'mdf-block', 'teddy', 'plush-friends', 'kids-cup', 'bottle-glitter', 'insta-board', 'magic-mirror', 'night-lamp', 'makeup-bag', 'compact-mirror', 'pillow-square', 'puzzle', 'tshirt', 'snow-globe', 'pillow-heart-fur', 'led-frame', 'speaker']},
    {id: 'birth', short: 'לתינוק החדש', cover: 'onesie', name: 'לידה וברית', lead: 'לתינוק החדש ולמשפחה',
      ids: ['simcha-invitations', 'thank-you-cards', 'mazal-tov-notice', 'souvenir-prayers', 'stickers', 'wood-block-natural', 'mdf-block', 'glass-thick', 'crystal-block', 'dream-box', 'money-box', 'teddy', 'plush-friends', 'letters', 'night-lamp', 'clock-wood-shapes', 'storage-box', 'kids-chair', 'insta-kit', 'onesie', 'onesie-long', 'baby-hat', 'pacifier-clip', 'baby-towel', 'crib-sheet', 'fleece-blanket']},
    {id: 'bar-mitzvah', short: 'מזכרת לשנים', cover: 'kippah', name: 'בר ובת מצווה', lead: 'מזכרת לשנים',
      ids: ['simcha-invitations', 'bentchers', 'souvenir-prayers', 'thank-you-cards', 'event-signs', 'mazal-tov-notice', 'stickers', 'glass-wall', 'crystal-block', 'crystal-rounded', 'basalt-stone', 'clock-glass-round', 'clock-rustic', 'wood-cutout-word', 'plaque-shield', 'plaque-certificate', 'letters', 'numbers', 'insta-board', 'glass-mirror-frame', 'travel-mug', 'kippah', 'tie', 'notebook-premium', 'speaker', 'power-bank', 'led-frame']},
    {id: 'love', short: 'מתנות לזוג', cover: 'magic-mirror-heart', name: 'חתונה ואהבה', lead: 'לזוג ולמי שאוהבים',
      ids: ['wedding-invitations', 'cream-invitations', 'bentchers', 'souvenir-prayers', 'event-menus', 'seating-cards', 'table-numbers', 'welcome-sign', 'thank-you-cards', 'event-signs', 'stickers', 'mazal-tov-notice', 'love-sign', 'love-symbol', 'love-frame', 'love-light-frame', 'crystal-heart', 'heart-mirror-frame', 'metal-frame-love', 'love-lock', 'keychain-pair', 'mug-magic-heart', 'iron-heart', 'decorated-heart', 'glass-wall', 'magic-mirror-heart', 'pillow-heart', 'pillow-heart-fur', 'jewelry-box', 'puzzle-wood-heart', 'mousepad-heart', 'fleece-blanket', 'leather-photo']},
    {id: 'soldiers', short: 'לחיילים ולחיילות', name: 'גיוס ושחרור', lead: 'לחיילים ולחיילות',
      ids: ['dog-tag', 'car-flag', 'basalt-plaque', 'patch-round', 'patch-flag', 'patch-name', 'bottle-alu-sport', 'keychain-wood', 'travel-mug', 'bracelet', 'plaque-desk', 'card-wallet', 'power-bank', 'tshirt', 'socks', 'travel-pillow', 'lit-cable']},
    {id: 'business', tile: 'לעסקים', short: 'אירועי חברה', cover: 'button-pin', name: 'עסקים ומוסדות', lead: 'אירועי חברה, כנסים ומיתוג',
      ids: ['business-cards', 'flyers', 'invoice-pads', 'logo-design', 'magnets', 'letterhead', 'business-envelopes', 'stickers', 'greeting-cards', 'event-menus', 'button-pin', 'pennant', 'name-tag-leather', 'name-tag-alu', 'patch-round', 'plaque-certificate', 'plaque-quality', 'plaque-triple', 'alu-stand', 'tote-bag', 'mug-classic', 'bottle-steel', 'thermos-cup', 'umbrella', 'car-sunshade', 'mousepad', 'usb-drive', 'power-bank', 'notebook-premium', 'folder-a4', 'tshirt', 'apron-color', 'work-coat', 'glasses-cloth', 'tape-measure', 'trophy', 'honor-plate', 'shopping-bag', 'hand-fan']},
  ];
  const fmt = new Intl.DateTimeFormat('en-u-ca-hebrew', {day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem'});
  const DAY = 864e5;
  // Next date of an occasion from today; Purim falls in Adar II in a leap year.
  function nextDate(o, from = new Date()) {
    const start = new Date(from); start.setHours(12, 0, 0, 0);
    if (o.civil) {
      const [m, d] = o.civil; let date = new Date(start.getFullYear(), m - 1, d, 12);
      if (date < start) date = new Date(start.getFullYear() + 1, m - 1, d, 12);
      return date;
    }
    if (!o.heb) return null;
    for (let i = 0; i < 400; i++) {
      const date = new Date(start.getTime() + i * DAY);
      const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
      const month = parts.month === 'Adar II' ? 'Adar' : parts.month;
      if (month === o.heb[0] && Number(parts.day) === o.heb[1]) return date;
    }
    return null;
  }
  const daysUntil = o => { const d = nextDate(o); return d ? Math.round((d - new Date().setHours(12, 0, 0, 0)) / DAY) : null; };
  // "בעוד 7 שבועות" for the next few months, nothing for occasions that are far away or have no date.
  function countdown(o) {
    const days = daysUntil(o);
    if (days === null || days > 120) return '';
    if (days <= 1) return days === 0 ? 'היום' : 'מחר';
    if (days < 14) return `בעוד ${days} ימים`;
    const weeks = Math.round(days / 7);
    return weeks < 9 ? `בעוד ${weeks} שבועות` : `בעוד כ־${Math.round(days / 30)} חודשים`;
  }
  // Seasonal occasions by how soon they come, then the ones that happen all year.
  function ordered() {
    const seasonal = OCCASIONS.filter(o => o.heb || o.civil).map(o => ({o, days: daysUntil(o)})).sort((a, b) => a.days - b.days).map(x => x.o);
    return [...seasonal, ...OCCASIONS.filter(o => !o.heb && !o.civil)];
  }
  const forProduct = id => OCCASIONS.filter(o => o.ids.includes(id));
  window.DR_OCCASIONS = {list: OCCASIONS, ordered, nextDate, daysUntil, countdown, forProduct, byId: id => OCCASIONS.find(o => o.id === id)};
})();
