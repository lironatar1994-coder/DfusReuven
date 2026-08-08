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
            <SectionHead
              title={`מה מזמינים אצלנו מ${area.city}`}
              lead="לכל מוצר יש עמוד עם המידות, החומרים והגימורים הזמינים."
              ruled
            />
          </Reveal>
          <div className="grid grid--3">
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

      <CtaBand
        title={`עובדים מ${area.city}?`}
        text="ספרו לנו מה אתם צריכים, באיזו כמות ולמתי — ונחזור אליכם עם הצעה מדויקת."
      />

      <JsonLd data={areaServedSchema(area)} />
    </>
  );
}
