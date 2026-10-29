import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import ProductCard from "@/components/ProductCard";
import ContactBlock from "@/components/ContactBlock";
import JsonLd from "@/components/JsonLd";
import { CtaBand, Crumbs, Reveal, SectionHead } from "@/components/ui";
import { getProduct } from "@/data/catalog";
import { areas, getArea } from "@/data/areas";
import { areaServedSchema } from "@/lib/schema";
import { absoluteUrl, site } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

/** The two adjacent cities the shop delivers across as one zone. */
const LOCAL_DELIVERY = ["bnei-brak", "ramat-gan"];

export function generateStaticParams() {
  return areas.map((area) => ({ slug: area.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const area = getArea(slug);
  if (!area) return { title: "הדף לא נמצא" };

  return {
    title: { absolute: area.metaTitle },
    description: area.metaDescription,
    alternates: { canonical: `/areas/${area.slug}` },
    openGraph: {
      title: `${area.title} | ${site.name}`,
      description: area.intro,
      url: absoluteUrl(`/areas/${area.slug}`),
      type: "website",
      images: [
        {
          url: absoluteUrl(site.socialImage),
          width: 1200,
          height: 630,
          alt: `${site.name} — ${area.city}`,
        },
      ],
    },
  };
}

export default async function AreaPage({ params }: Params) {
  const { slug } = await params;
  const area = getArea(slug);
  if (!area) notFound();

  const items = area.products.map(getProduct).filter((p) => p !== undefined);

  return (
    <>
      <section className="page-hero">
        <div className="container">
          <Crumbs trail={[{ label: "אזורי שירות", href: "/areas" }, { label: area.city }]} />
          <h1>{area.title}</h1>
          <p>{area.intro}</p>
        </div>
      </section>

      {area.sections.map((block, i) => (
        <section className={`section${i % 2 === 0 ? " section--paper" : ""}`} key={block.heading}>
          <div className="container container--narrow">
            <Reveal>
              <h2>{block.heading}</h2>
              <p>{block.body}</p>
            </Reveal>
          </div>
        </section>
      ))}

      <section className="section">
        <div className="container">
          <Reveal>
            {/* Lead removed — it described the links rather than the work, and
                sat on nine of the ten service and area pages. See the note on
                the same cut in services/[slug]/page.tsx. */}
            <SectionHead title={`מה מזמינים אצלנו מ${area.city}`} ruled />
          </Reveal>
          {/* Scroll row on phones — see the note in services/[slug]. */}
          <div className="grid grid--catalog">
            {items.map((product, i) => (
              <Reveal key={product.slug} delay={(i % 3) * 70}>
                <ProductCard product={product} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* The address, phone and hours repeated on the page a visitor from this
          city actually lands on. NAP that only exists in the footer is NAP a
          local searcher has to go hunting for. */}
      <section className="section section--tint">
        <div className="container">
          <Reveal>
            <SectionHead title="איפה אנחנו ואיך מגיעים" center />
          </Reveal>
          <ContactBlock />
        </div>
      </section>

      <section className="section section--tight">
        <div className="container container--narrow">
          <Reveal>
            <h2>אזורי שירות נוספים</h2>
            <p>
              {areas
                .filter((other) => other.slug !== area.slug)
                .map((other, i, list) => (
                  <span key={other.slug}>
                    <Link href={`/areas/${other.slug}`}>{other.title}</Link>
                    {i < list.length - 1 ? " · " : ""}
                  </span>
                ))}
            </p>
          </Reveal>
        </div>
      </section>

      {/* בני ברק and רמת גן are the local delivery zone — adjacent cities on
          the same street — so both pages name the zone rather than the one
          city. The templated line offered בני ברק "משלוח לבני ברק", the same
          city on both sides of the או; the replacement first tried "ממילא אתם
          במרחק הליכה", which was an invented fact about a whole city and got
          corrected by the owner. The cities further out keep the per-city line. */}
      <CtaBand
        title={`עובדים מ${area.city}?`}
        text={`כמות, מידה ותאריך — ונחזור אליכם עם מחיר. איסוף מז'בוטינסקי 84 או משלוח ל${
          LOCAL_DELIVERY.includes(area.slug) ? "רחבי בני ברק ורמת גן" : area.city
        }.`}
      />

      <JsonLd data={areaServedSchema(area)} />
    </>
  );
}
