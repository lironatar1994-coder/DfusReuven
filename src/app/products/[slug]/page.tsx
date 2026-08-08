import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import ProductCard from "@/components/ProductCard";
import ProductGallery from "@/components/ProductGallery";
import QuoteForm from "@/components/QuoteForm";
import PricePanel from "@/components/PricePanel";
import { getPricedProduct } from "@/data/pricing";
import { Crumbs, Marker, Reveal, SectionHead, SpecLine } from "@/components/ui";
import { TruckIcon } from "@/components/icons";
import JsonLd from "@/components/JsonLd";
import { getProduct, products, relatedProducts } from "@/data/catalog";
import { productSchema } from "@/lib/schema";
import { absoluteUrl, site } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return products.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const product = getProduct(slug);
  if (!product) return { title: "המוצר לא נמצא" };

  return {
    // The city goes in the title because that is what the query contains.
    // "הדפסת כרטיסי ביקור" is a national head term this shop will not win;
    // "הדפסת כרטיסי ביקור בבני ברק" is one it can.
    title: `הדפסת ${product.name} ב${site.city}`,
    // Was `product.description.slice(0, 160)`, which cut a Hebrew sentence
    // mid-word — the snippet Google showed ended on half a word with no
    // ellipsis. `short` is already a written, complete sentence of the right
    // length, so it is used whole and the specifics are appended rather than
    // a longer string being chopped.
    description: `${product.short} ${product.sizes.length} מידות, הדפסה דיגיטלית ואופסט. הצעת מחיר מ${site.name} ב${site.city}.`,
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: {
      title: `הדפסת ${product.name} | ${site.name}`,
      description: product.short,
      url: absoluteUrl(`/products/${product.slug}`),
      type: "website",
      images: [{ url: absoluteUrl(product.image), width: 800, height: 600, alt: product.alt }],
    },
  };
}

export default async function ProductPage({ params }: Params) {
  const { slug } = await params;
  const product = getProduct(slug);
  if (!product) notFound();
  const priced = getPricedProduct(slug);

  const related = relatedProducts(slug);

  return (
    <>
      <section className="section" style={{ paddingBlock: "28px 0" }}>
        <div className="container">
          {/* The category step is a link now, not just a label. `category` is
              the service slug, so every product page passes authority up to
              its service page and a visitor on "פנקסי קבלות" has a one-click
              route to the rest of דפוס לעסקים. Both the visible trail and the
              BreadcrumbList markup get it, because Crumbs emits both. */}
          <Crumbs
            trail={[
              { label: "מוצרים", href: "/products" },
              { label: product.categoryLabel, href: `/services/${product.category}` },
              { label: product.name },
            ]}
          />
        </div>
      </section>

      <section className="section" style={{ paddingBlock: "16px 0" }}>
        <div className="container split split--wide-media" style={{ alignItems: "start" }}>
          <Reveal>
            <ProductGallery shots={product.gallery} />
          </Reveal>

          <Reveal delay={80}>
            <Marker label={product.categoryLabel} />
            <h1 style={{ fontSize: "clamp(1.9rem, 5vw, 2.8rem)" }}>הדפסת {product.name}</h1>
            <p style={{ color: "var(--ink-soft)", fontSize: "1.05rem" }}>{product.description}</p>

            {/* Three of seventeen products have a price the shop actually
                published. The other fourteen render exactly as they always
                have — the spec chips below — and never learn this exists.
                Priced or not is derived from whether a file in data/pricing
                claims the slug, so there is no flag to keep in sync. */}
            {priced ? <PricePanel product={priced} quoteHref="#quote-form" /> : null}

            <h2 className="pd-spec-heading">מפרט המוצר</h2>

            <div className="spec-block">
              <h3>מידות זמינות</h3>
              <ul className="chips">
                {product.sizes.map((size) => (
                  <li key={size}>{size}</li>
                ))}
              </ul>
            </div>

            <div className="spec-block">
              <h3>חומרים</h3>
              <ul className="chips">
                {product.materials.map((material) => (
                  <li key={material}>{material}</li>
                ))}
              </ul>
            </div>

            <div className="spec-block">
              <h3>אפשרויות הדפסה</h3>
              <ul className="chips">
                {product.printing.map((option) => (
                  <li key={option}>{option}</li>
                ))}
              </ul>
            </div>

            <div className="spec-block">
              <h3>גימורים</h3>
              <ul className="chips">
                {product.finishes.map((finish) => (
                  <li key={finish}>{finish}</li>
                ))}
              </ul>
            </div>

            <div className="note">
              <TruckIcon />
              <span>
                <strong>אספקה ואיסוף:</strong> {product.leadTime}. אפשר לאסוף מבית הדפוס בשעות
                הפעילות או לקבל משלוח עד הבית או המשרד.
              </span>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="section section--tint" id="quote-form">
        <div className="container container--narrow">
          <Reveal>
            <SectionHead
              title={`בקשת הצעת מחיר ל${product.name}`}
              // A product with a published price is not being asked for one —
              // it is being ordered, and the form is where the file and the
              // details arrive. Saying "נחזור אליכם עם מחיר" under a printed
              // price would read as though the number above were provisional.
              lead={
                priced
                  ? "שלחו את הפרטים והקובץ, ונחזור אליכם לאישור המפרט ומועד האספקה."
                  : "מלאו כמה פרטים ונחזור אליכם עם מחיר מדויק לעבודה שלכם."
              }
              center
            />
          </Reveal>
          <div className="form-wrap">
            <Suspense fallback={null}>
              <QuoteForm
                presetProduct={product.name}
                compact
                waMessage={`היי, מעוניין בהצעת מחיר ל${product.name}`}
              />
            </Suspense>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reveal>
            <SectionHead
              title="מוצרים משלימים"
              center
            />
          </Reveal>
          <div className="grid grid--3">
            {related.map((item, i) => (
              <Reveal key={item.slug} delay={i * 70}>
                <ProductCard product={item} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <JsonLd data={productSchema(product)} />
    </>
  );
}
