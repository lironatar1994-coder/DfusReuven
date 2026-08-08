/**
 * Area pages — four, not forty.
 *
 * The temptation with local SEO is to generate one page per city in the
 * country and let the template fill in the name. That pattern has a name
 * (doorway pages) and a well-documented outcome: Google's March 2024 core
 * update wiped out entire location-page sets built that way. The test Google
 * effectively applies is the swap test — if you can replace the city name
 * throughout and the page still reads correctly, the page has no reason to
 * exist and neither do its siblings.
 *
 * So every page here has to survive that test, and the only way to do that
 * honestly is to write about something that genuinely differs by city. Two
 * things do:
 *
 *   1. Logistics. Where the city sits relative to ז'בוטינסקי 84, whether the
 *      signage crew drives there to measure and install, whether collecting in
 *      person is realistic or delivery makes more sense.
 *   2. The local business mix, restricted to facts anyone can check — the
 *      Bursa office district in רמת גן, קרית אריה in פתח תקווה, בר-אילן next
 *      to גבעת שמואל. These are public geography, not claims about this shop.
 *
 * Everything said about the shop itself stays constant across the four,
 * because it is the same shop. What changes is what it means for that city.
 *
 * If a fifth city is ever added, it needs its own real reason. "It is nearby
 * too" is not one.
 */

export type Area = {
  slug: string;
  /** The city name on its own, for schema and for inline sentences. */
  city: string;
  /** H1. */
  title: string;
  metaTitle: string;
  metaDescription: string;
  /** Page lead, and the schema description. */
  intro: string;
  /** The city-specific substance. This is the part that must not be swappable. */
  sections: { heading: string; body: string }[];
  /** Product slugs worth surfacing for this city, in order. */
  products: string[];
};

export const areas: Area[] = [
  {
    slug: "bnei-brak",
    city: "בני ברק",
    title: "בית דפוס בבני ברק",
    metaTitle: "בית דפוס בבני ברק | דפוס ראובן, ז'בוטינסקי 84",
    metaDescription:
      "בית דפוס בבני ברק בז'בוטינסקי 84: כרטיסי ביקור, פליירים, הזמנות, מדבקות ושילוט. אפשר לאסוף במקום בשעות הפעילות.",
    intro:
      "אנחנו בז'בוטינסקי 84 בבני ברק. זו לא עיר שאנחנו נוסעים אליה — זו העיר שבה בית הדפוס עומד, ולכן היא היחידה שבה אפשר לקפוץ אלינו, לראות דוגמאות נייר וגימור ביד ולצאת עם העבודה.",
    sections: [
      {
        heading: "לבוא, לראות, לאסוף",
        body: "רוב מה שנסגר בדפוס נסגר טוב יותר כשרואים את הנייר. ההבדל בין כרומו 300 ל-400 גרם, בין למינציה מטית לסופט-טאץ׳, בין פויל זהב לכסף — כל אלה נראים אחרת במסך ואחרת ביד. אתם מוזמנים להיכנס בשעות הפעילות ולראות דוגמאות. אם אתם רוצים לשבת עם מעצב, עדיף לתאם מראש כדי שנקצה לכם זמן. איסוף העבודה המוגמרת נעשה מכאן, בלי לחכות לשליח.",
      },
      {
        heading: "עבודות דחופות",
        body: "כשבית הדפוס נמצא באותה עיר, יום המשלוח יורד מהלוח זמנים. זה לא הופך כל עבודה לדחופה — אופסט, פויל, הבלטה וכריכה לוקחים את הזמן שהם לוקחים — אבל בעבודות דיגיטליות זה לעיתים ההבדל בין היום למחר. אם יש לכם תאריך יעד, תגידו אותו מראש ונגיד בכנות אם הוא אפשרי.",
      },
      {
        heading: "שילוט בבני ברק",
        body: "לשילוט אנחנו מגיעים למדוד באתר ומתקינים בעצמנו, ובבני ברק זה קורה בלי תיאום נסיעה ארוכה. שימו לב ששלט חזית דורש רישוי מהרשות המקומית, והדרישות משתנות לפי סוג השלט ומיקומו — תבדקו מול העירייה לפני ההזמנה, ואנחנו נספק את המידות ואת פרטי השלט שצריך לבקשה.",
      },
    ],
    products: ["business-cards", "flyers", "business-signs", "receipt-books", "stickers", "invitations"],
  },
  {
    slug: "ramat-gan",
    city: "רמת גן",
    title: "דפוס ועיצוב גרפי ברמת גן",
    metaTitle: "בית דפוס לרמת גן | כרטיסי ביקור, ניירת ושילוט",
    metaDescription:
      "שירותי דפוס ועיצוב לעסקים ברמת גן: כרטיסי ביקור, ניירת משרדית, קטלוגים, שילוט ומדבקות. ז'בוטינסקי מחבר בין שתי הערים.",
    intro:
      "רמת גן גובלת בבני ברק, וז'בוטינסקי — הרחוב שבו אנחנו יושבים — ממשיך ישירות אליה. מבחינת לוגיסטיקה זו למעשה אותה נסיעה, בין אם מדובר באיסוף עצמי, במשלוח או במדידה לשילוט.",
    sections: [
      {
        heading: "ניירת לעסקים במגדלי הבורסה",
        body: "אזור הבורסה ברמת גן הוא ריכוז משרדים — עורכי דין, רואי חשבון, יהלומנים, חברות פיננסים ומשרדי היי-טק. הצרכים שם חוזרים על עצמם: כרטיסי ביקור שנראים רציניים, נייר מכתבים ומעטפות ממותגות, תיקיות מצגת ללקוחות וקטלוגים. לסוג העבודה הזה מתאימים ניירות כבדים וגימורים שקטים — סופט-טאץ׳, לכה מקומית UV על הלוגו בלבד, הטבעה עיוורת. אלה גימורים שמורגשים ביד בלי לצעוק.",
      },
      {
        heading: "חנויות ובתי עסק ברחוב",
        body: "לצד המשרדים יש ברמת גן רחובות מסחריים עם עסקים קטנים — קליניקות, מספרות, מסעדות וחנויות שכונתיות. שם מה שעובד הוא שילוט חזית, מדבקות לחלון, פליירים לחלוקה בסביבה ותפריטים או כרטיסי שירות. אפשר להזמין את כל הערכה יחד באותו עיצוב, וזה גם יוצא זול יותר מלהזמין כל פריט בנפרד.",
      },
      {
        heading: "מדידה והתקנה",
        body: "רמת גן נמצאת בתוך אזור השירות שלנו למדידת שילוט והתקנה. אנחנו מגיעים למדוד את החזית, ממליצים על החומר והתאורה שמתאימים לה ולתקציב, ומתקינים בעצמנו. רישוי שלט חזית נעשה מול עיריית רמת גן והדרישות שלה — תבדקו מולה לפני ההזמנה.",
      },
    ],
    products: ["business-cards", "office-stationery", "books-booklets", "business-signs", "stickers", "flyers"],
  },
  {
    slug: "petah-tikva",
    city: "פתח תקווה",
    title: "שירותי דפוס לעסקים בפתח תקווה",
    metaTitle: "בית דפוס לפתח תקווה | דפוס לעסקים, אריזות ושילוט",
    metaDescription:
      "דפוס לעסקים בפתח תקווה: תוויות ומדבקות מוצר, אריזות ממותגות, קטלוגים, שילוט ומוצרי פרסום. משלוח או איסוף מבני ברק.",
    intro:
      "פתח תקווה נמצאת מזרחית לנו, והדרך אליה קצרה. ההבדל המעשי מול הערים הצמודות הוא שרוב העבודות לשם יוצאות במשלוח ולא באיסוף עצמי — אלא אם אתם ממילא עוברים באזור.",
    sections: [
      {
        heading: "אזורי התעשייה — תוויות, אריזות וקטלוגים",
        body: "בפתח תקווה יש אזורי תעשייה ותעסוקה גדולים, קרית אריה ביניהם, ועם זה מגיע סוג עבודה אחר מזה של חנות רחוב. יצרנים ומפיצים צריכים תוויות מוצר בגלילים למכונת תיוג, מדבקות עמידות במים ובקירור, קופסאות קרטון עם סכין חיתוך ייעודית, שקיות ממותגות וקטלוגים למכירה. אלה עבודות שמוגדרות לפי המוצר עצמו — תגידו לנו על מה המדבקה נדבקת ובאילו תנאים היא חיה, ונתאים את החומר והדבק.",
      },
      {
        heading: "כמויות גדולות יוצאות באופסט",
        body: "עבודות בהיקף של אלפי יחידות — קטלוגים, עלונים, אריזות — יוצאות נכון בדפוס אופסט: יש עלות הכנה קבועה, ולכן ככל שהכמות עולה המחיר ליחידה יורד. אופסט הוא גם הדרך לצבע פנטון מדויק, מה שמשנה כשלמותג יש צבע קבוע שחייב לצאת זהה בכל הדפסה. תגידו לנו את הכמות ואת התאריך ונגיד באיזו שיטה זה יוצא נכון.",
      },
      {
        heading: "משלוח ומדידה",
        body: "העבודה המוגמרת נשלחת בדואר שליחים עד המשרד או המפעל. חלק גדול מהתהליך — קבצים, הדמיות, אישורים — מתנהל ממילא בוואטסאפ ובמייל, כך שאין צורך להגיע אלינו פיזית. לשילוט נדרשת מדידה באתר; פתח תקווה בתוך אזור השירות, תגידו לנו את הכתובת ונאשר.",
      },
    ],
    products: ["stickers", "packaging", "printed-mailers", "books-booklets", "promotional", "business-signs"],
  },
  {
    slug: "givat-shmuel",
    city: "גבעת שמואל",
    title: "דפוס והזמנות בגבעת שמואל",
    metaTitle: "בית דפוס לגבעת שמואל | הזמנות, כרטיסי ביקור ושילוט",
    metaDescription:
      "דפוס לגבעת שמואל: הזמנות לחתונה ולאירועים, כרטיסי ביקור, פליירים ושילוט לעסקים. קרובים, עם מדידה והתקנה באתר.",
    intro:
      "גבעת שמואל צמודה לנו ממזרח והיא מהערים הקרובות ביותר לבית הדפוס. היא גם קטנה וצפופה יחסית, כך שהעבודות שמגיעות ממנה נוטות להיות אחרות מאלה של אזורי תעשייה.",
    sections: [
      {
        heading: "אירועים ומשפחות",
        body: "גבעת שמואל היא עיר צעירה עם הרבה משפחות, וסמוכה לאוניברסיטת בר-אילן. חלק ניכר מהפניות משם הן סביב אירועים: הזמנות לחתונה, לבר ולבת מצווה ולברית, כרטיסי אישור הגעה, שילוט לכניסה ולשולחנות וכרטיסי תודה לאחרי. הדרך הנכונה להזמין היא את הסדרה כולה יחד — זה יוצא באותה שפה עיצובית וזול יותר מלפצל בין ספקים.",
      },
      {
        heading: "עסקים קטנים ועצמאים",
        body: "לצד האירועים יש עסקים קטנים, קליניקות ועצמאים שעובדים מהבית או ממשרד קטן. הערכה הבסיסית שם היא כרטיסי ביקור, פנקס קבלות, מדבקות ממותגות ופליירים לחלוקה מקומית. גם 100 יחידות זו הזמנה ומקבלת את אותו יחס — אין כאן מינימום שמסנן עסקים קטנים החוצה.",
      },
      {
        heading: "קרוב מספיק כדי לבוא",
        body: "מהמרחק הזה איסוף עצמי מבני ברק הוא ריאלי, וזה משנה כששוקלים גימור: אפשר להיכנס אלינו, לראות דוגמאות נייר, פויל והבלטה ביד, ולהחליט על סמך משהו אמיתי במקום על סמך מסך. לשילוט אנחנו מגיעים למדוד ולהתקין — גבעת שמואל בתוך אזור השירות.",
      },
    ],
    products: ["invitations", "thank-you-cards", "business-cards", "receipt-books", "stickers", "business-signs"],
  },
];

export function getArea(slug: string): Area | undefined {
  return areas.find((area) => area.slug === slug);
}
