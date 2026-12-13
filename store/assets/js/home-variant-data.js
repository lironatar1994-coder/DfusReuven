/* Curated entry points only. Product names, availability and photos come from the store catalog. */
window.DR_HOME_VARIANTS = {
  // a home-only photo for a product card, where the designer's mockup shows a different one than the catalog
  images: {'business-cards': 'assets/lifestyle/home-mockup/shelf-business-cards.webp'},
  shelves: {
    starter: {
      all: ['business-cards', 'mug-classic', 'bentchers', 'glass-thick'],
      gifts: ['mug-classic', 'bottle-steel', 'glass-thick', 'pillow-square'],
      print: ['wedding-invitations', 'business-cards', 'bentchers', 'stickers']
    },
    printing: {
      simcha: ['wedding-invitations', 'bentchers', 'event-menus', 'stickers'],
      business: ['business-cards', 'flyers', 'invoice-pads', 'letterhead'],
      holidays: ['greeting-cards', 'stickers', 'thank-you-cards', 'bentchers'],
      notices: ['mazal-tov-notice', 'event-signs', 'welcome-sign', 'flyers']
    },
    gifts: {all: ['mug-classic', 'bottle-steel', 'glass-thick', 'pillow-square']}
  },
  occasions: [
    {id: 'love', label: 'חתונה', heading: 'לחתונה שלכם', description: 'הזמנות, ברכונים ופריטים אישיים לשמחה שלכם', cover: 'wedding-invitations', picks: ['wedding-invitations', 'bentchers', 'seating-cards', 'event-menus', 'stickers']},
    {id: 'bar-mitzvah', label: 'בר ובת מצווה', heading: 'לבר ולבת המצווה', description: 'הזמנות ומזכרות עם השם שלכם, מהאירוע ועד הזיכרון שנשאר', cover: 'simcha-invitations', picks: ['simcha-invitations', 'bentchers', 'thank-you-cards', 'stickers', 'kippah']},
    {id: 'birthday', label: 'יום הולדת', heading: 'ליום ההולדת שלהם', description: 'תמונה, שם או ברכה על מתנה אישית', cover: 'pillow-square', picks: ['mug-classic', 'pillow-square', 'glass-thick', 'puzzle', 'mdf-block']},
    {id: 'holidays', label: 'חגים', heading: 'מתנות לחג', description: 'לשולחן החג, למשפחה ולצוות', cover: 'greeting-cards'},
    {id: 'school-end', label: 'סוף שנה', heading: 'תודה של סוף שנה', description: 'מתנות לגננת, למורה ולצוות, עם הקדשה אישית', cover: 'mug-classic', picks: ['mug-classic', 'notebook-premium', 'bottle-steel', 'keychain-wood', 'plaque-certificate']},
    {id: 'business', label: 'עסקים ומוסדות', heading: 'עם השם של העסק שלכם', description: 'מוצרי דפוס ומתנות עם הלוגו שלכם', cover: 'business-cards', picks: ['business-cards', 'flyers', 'letterhead', 'bottle-steel', 'plaque-desk']}
  ]
};
