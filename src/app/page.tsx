import { Suspense } from "react";
import Link from "next/link";
import Image from "@/components/Img";
import QuoteForm from "@/components/QuoteForm";
import FinishSelector from "@/components/FinishSelector";
import PortfolioGallery from "@/components/PortfolioGallery";
import WhatsAppProofStrip from "@/components/WhatsAppProof";
import { CheckIcon, PhoneIcon, PinIcon, WhatsAppIcon } from "@/components/icons";
import { clientTypes, portfolio, productFaq, stats, testimonials } from "@/data/content";
import { whatsappProof } from "@/data/proof";
import { services } from "@/data/catalog";
import { situations } from "@/data/situations";
import { site, waLink } from "@/lib/site";
import "./homepage.css";

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg className="dr-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={diagonal ? "M18 18 6 6m0 10V6h10" : "M20 12H4m7-7-7 7 7 7"} /></svg>;
}
const collections = [
  { image: "business", title: "לעסק שמשאיר רושם", text: "מכרטיס הביקור הראשון ועד לקטלוג הבא.", href: "/services/business", alt: "הדמיית כרטיסי ביקור וניירת עסקית בכחול ולבן", links: [["כרטיסי ביקור", "business-cards"], ["פליירים", "flyers"], ["פנקסי קבלות", "receipt-books"]] },
  { image: "events", title: "לרגעים שמתרגשים לקראתם", text: "הזמנות, מעטפות וגימורים שעושים את ההבדל.", href: "/services/events", alt: "הדמיית הזמנות מובלטות על נייר שנהב עם מעטפה בגוון בורדו", links: [["הזמנות לאירועים", "invitations"], ["כרטיסי תודה", "thank-you-cards"]] },
  { image: "packaging", title: "לכל מה שיוצא מהעסק", text: "מדבקות ואריזות שממשיכות את השפה שלכם.", href: "/services/stickers", alt: "הדמיית קופסת קרטון כתומה, שקית נייר וגליל מדבקות", links: [["מדבקות", "stickers"], ["אריזות ממותגות", "packaging"]] },
];
export default function HomePage() {
  return <div className="dr-home">
    <section className="dr-hero" aria-labelledby="home-title"><div className="dr-hero-layout dr-container">
      <div className="dr-hero-copy"><h1 id="home-title">הרעיון שלכם.<br /><span>מודפס בגדול.</span></h1>
        <p className="dr-hero-lead">דפוס ראובן — בית דפוס וגרפיקה בבני ברק.<br />כרטיסי ביקור, הזמנות, מדבקות ושילוט.<br />מה שמדמיינים, מתחילים להדפיס.</p>
        <div className="dr-actions"><Link className="dr-button" href="#quote">בואו נדפיס משהו <Arrow /></Link><Link className="dr-text-link" href="#products">גלו מה אפשר להדפיס <Arrow /></Link></div>
        <div className="dr-hero-contact"><PinIcon /><span>{site.address}</span><a href={`tel:${site.phoneHref}`} dir="ltr">{site.phoneDisplay}</a></div>
      </div>
      <figure className="dr-hero-image"><Image src="/images/homepage-v2/hero.webp" alt="הדמיית קולקציית מוצרי דפוס: קטלוג, כרטיסי ביקור, אריזה ושקית בכחול על רקע צהוב" width={1536} height={1024} sizes="(max-width: 760px) 100vw, 58vw" priority /><figcaption><span>נייר. צבע. אינסוף אפשרויות.</span><span className="dr-image-note">הדמיית מוצרים</span></figcaption></figure>
    </div></section>
    <nav className="dr-service-nav" aria-label="תחומי הדפוס שלנו"><div className="dr-container">{services.map(service => <Link href={`/services/${service.slug}`} key={service.slug}>{service.title}<Arrow diagonal /></Link>)}</div></nav>
    <section className="dr-clients dr-container" aria-labelledby="clients-title"><h2 id="clients-title">בין הלקוחות שלנו</h2><ul>{clientTypes.map(client => <li key={client}>{client}</li>)}</ul></section>
    <section className="dr-collections dr-section dr-container" id="products">
      <div className="dr-section-head"><div><h2>מה תרצו להדפיס?</h2><p>רעיון לעסק, הזמנה לאירוע או משהו שעוד לא עשיתם.</p></div><Link className="dr-text-link" href="/products">לכל המוצרים <Arrow /></Link></div>
      <div className="dr-collection-grid">{collections.map(collection => <article className="dr-collection" key={collection.image}>
        <Link className="dr-collection-image" href={collection.href} aria-label={collection.title}><Image src={`/images/homepage-v2/${collection.image}.webp`} alt={collection.alt} width={1100} height={733} sizes="(max-width: 760px) 100vw, 33vw" /><span className="dr-circle-arrow"><Arrow diagonal /></span></Link>
        <h3><Link href={collection.href}>{collection.title}</Link></h3><p>{collection.text}</p><div className="dr-product-links">{collection.links.map(([label, slug]) => <Link href={`/products/${slug}`} key={slug}>{label}</Link>)}</div>
      </article>)}</div><p className="dr-imagery-note">התמונות מציגות הדמיות להמחשת מוצרים וגימורים.</p>
    </section>
    <section className="dr-signage dr-container" aria-labelledby="signage-title"><div className="dr-signage-copy"><h2 id="signage-title">יש דברים שצריך<br /><span>להדפיס בגדול.</span></h2><p>שלט לחזית, רולאפ לכנס או שמשונית לפתיחה.<br />תנו לעסק שלכם נוכחות גם מעבר למסך.</p><Link className="dr-button dr-button--yellow" href="/services/signage">לשילוט ופורמט רחב <Arrow /></Link><div className="dr-signage-links"><Link href="/products/roll-ups">רולאפים</Link><Link href="/products/business-signs">שלטים לעסקים</Link><Link href="/products/banners">שמשוניות</Link></div></div><Image src="/images/homepage-v2/signage.webp" alt="הדמיית רולאפ, שלט קשיח ופוסטרים בכחול וכתום" width={1100} height={733} sizes="(max-width: 760px) 100vw, 50vw" /></section>
    <section className="dr-finishes dr-container dr-section" id="finishes"><figure><Image src="/images/homepage-v2/finishes.webp" alt="הדמיית ניירות עם הבלטה ופויל זהב בתאורת צד המדגישה את המרקם" width={1100} height={733} sizes="(max-width: 760px) 100vw, 50vw" /><figcaption>הדמיית גימורים · את הנייר האמיתי בוחרים ביד</figcaption></figure><div className="dr-finishes-copy"><h2>ההבדל נמצא<br />בפרטים הקטנים.</h2><p>הנייר, המרקם, הגימור. אלה הדברים שהופכים עיצוב על המסך למוצר שכיף להחזיק.</p><FinishSelector /></div></section>
    <section className="dr-situations" id="situations"><div className="dr-container dr-section"><div className="dr-section-head"><h2>מה בתכנון שלכם?</h2><p>לפעמים צריך יותר ממוצר אחד.<br />ריכזנו את מה שבדרך כלל מזמינים יחד.</p></div><div className="dr-situation-list">{situations.map(situation => <Link href={`/for/${situation.slug}`} key={situation.slug}><h3>{situation.title}</h3><span>{situation.tagline}</span><Arrow diagonal /></Link>)}</div></div></section>
    <section className="dr-care dr-container dr-section" id="why"><div><h2>לפני שמדפיסים,<br />{" "}מדברים.</h2><p>לא בטוחים איזה נייר לבחור או איך להכין את הקובץ? בשביל זה אנחנו כאן.</p><Link className="dr-text-link" href="/about">נעים להכיר, דפוס ראובן <Arrow /></Link></div><div className="dr-care-list">
      <article><CheckIcon /><div><h3>בודקים את הקובץ לפני ההדפסה</h3><p>אם משהו ייצא מטושטש — תדעו לפני, לא אחרי.</p></div></article>
      <article><CheckIcon /><div><h3>גם 100 יחידות זו הזמנה</h3><p>מכמות קטנה ועד הפקה גדולה, מתאימים את ההדפסה לצורך.</p></div></article>
      <article><CheckIcon /><div><h3>אפשר לבוא לראות ולגעת</h3><p>נייר בוחרים ביד. נשמח להראות לכם את האפשרויות בבית הדפוס.</p></div></article>
    </div></section>
    {portfolio.length > 0 && <section className="dr-section dr-container" id="portfolio"><h2>עבודות שמדברות בעד עצמן</h2><PortfolioGallery items={portfolio} /><Link className="dr-text-link" href="/portfolio">לתיק העבודות המלא <Arrow /></Link></section>}
    {whatsappProof.length > 0 && <section className="dr-section dr-container"><h2>מה לקוחות כותבים לנו</h2><WhatsAppProofStrip /></section>}
    {testimonials.length > 0 && <section className="dr-section dr-container"><h2>לקוחות מספרים</h2>{testimonials.map(item => <figure key={item.quote}><blockquote>{item.quote}</blockquote><figcaption>{item.name} · {item.business}</figcaption></figure>)}</section>}
    {stats.length > 0 && <div className="dr-container stats">{stats.map(stat => <div key={stat.label}><strong>{stat.value}</strong><span>{stat.label}</span></div>)}</div>}
    <section className="dr-quote" id="quote"><div className="dr-container dr-quote-layout"><div className="dr-quote-copy"><h2>יש לכם רעיון?<br /><span>בואו נוציא<br />{" "}אותו לדפוס.</span></h2><p>ספרו לנו מה תרצו להדפיס.<br />נחזור אליכם עם המלצה והצעת מחיר.</p><a className="dr-quote-phone" href={`tel:${site.phoneHref}`}><PhoneIcon /><span dir="ltr">{site.phoneDisplay}</span></a><a className="dr-text-link" href={waLink()} target="_blank" rel="noopener noreferrer"><WhatsAppIcon /> אפשר גם בוואטסאפ <Arrow /></a></div><div className="dr-quote-form"><h3>נתחיל בכמה פרטים</h3><Suspense fallback={<p>טוענים את טופס הבקשה…</p>}><QuoteForm short /></Suspense></div></div></section>
    <section className="dr-faq dr-container dr-section"><h2>טוב לדעת לפני שמתחילים.</h2><div>{productFaq.slice(0, 4).map(faq => <details key={faq.q}><summary>{faq.q}<span aria-hidden="true" className="dr-faq-mark" /></summary><p>{faq.a}</p></details>)}</div></section>
    <section className="dr-visit dr-container" id="contact"><div><PinIcon /><div><h2>נפגשים בבית הדפוס.</h2><p>{site.address} · {site.hours.map(h => `${h.days} ${h.time}`).join(" · ")}</p></div></div><a className="dr-text-link" href={`https://waze.com/ul?q=${encodeURIComponent(site.address)}&navigate=yes`} target="_blank" rel="noopener noreferrer">קחו אותי לשם <Arrow /></a><Link className="dr-text-link" href="/contact">לכל פרטי הקשר <Arrow /></Link></section>
  </div>;
}
