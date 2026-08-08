import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "@/components/Img";
import ProductCard from "@/components/ProductCard";
import JsonLd from "@/components/JsonLd";
import { CtaBand, Crumbs, Faq, Marker, Reveal, SectionHead } from "@/components/ui";
import { products, services } from "@/data/catalog";
import { getServicePage, servicePages } from "@/data/service-pages";
import { serviceSchema } from "@/lib/schema";
import { absoluteUrl, site } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return servicePages.map((page) => ({ slug: page.slug }));
}

/** The catalog entry and the page copy are two halves of the same service. */
function getService(slug: string) {
  const service = services.find((s) => s.slug === slug);
  const page = getServicePage(slug);
  return service && page ? { service, page } : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const found = getService(slug);
  if (!found) return { title: "השירות לא נמצא" };
  const { service, page } = found;

  return {
    // Absolute, not the "%s | דפוס ראובן" template. These titles already carry
    // the city and are written to a 60-character budget; letting the template
    // append the shop name a second time would push the keyword past where
    // Google truncates.
    title: { absolute: page.metaTitle },
    description: page.metaDescription,
    alternates: { canonical: `/services/${slug}` },
    openGraph: {
      title: `${page.heading} | ${site.name}`,
      description: page.lead,
      url: absoluteUrl(`/services/${slug}`),
      type: "website",
      images: [{ url: absoluteUrl(service.image), width: 800, height: 500, alt: service.alt }],
    },
  };
}

export default async function ServicePage({ params }: Params) {
  const { slug } = await params;
  const found = getService(slug);
  if (!found) notFound();
  const { service, page } = found;

  // The service slugs are the CategoryKey values, so a service page can show
  // its own products without a second mapping table to keep in sync.
  const related = products.filter((product) => product.category === slug);

  return (
    <>
      <section className="page-hero">
        <div className="container">
          <Crumbs trail={[{ label: "שירותים", href: "/services" }, { label: service.title }]} />
          <h1>{page.heading}</h1>
          <p>{page.lead}</p>
        </div>
      </section>

      <section className="section">
        <div className="container split">
          <Reveal className="media-stack">
            <Image src={service.image} alt={service.alt} width={800} height={500} priority />
          </Reveal>
          <Reveal delay={100}>
            <Marker label={service.title} />
            <h2>{service.title}</h2>
            <p>{service.body}</p>
            <ul className="chips" style={{ margin: "20px 0 26px" }}>
              {service.chips.map((chip) => (
                <li key={chip}>{chip}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn btn--primary" href="/quote">
                בקשת הצעת מחיר
              </Link>
              <Link className="btn btn--secondary" href="/contact">
                דברו איתנו
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {page.sections.map((block, i) => (
        <section className={`section${i % 2 === 0 ? " section--paper" : ""}`} key={block.heading}>
          <div className="container container--narrow">
            <Reveal>
              <h2>{block.heading}</h2>
              <p>{block.body}</p>
            </Reveal>
          </div>
        </section>
      ))}

      {related.length > 0 ? (
        <section className="section">
          <div className="container">
            <Reveal>
              <SectionHead
                title={`מוצרים ב${service.title}`}
                lead="לכל מוצר יש עמוד עם המידות, החומרים והגימורים הזמינים."
                ruled
              />
            </Reveal>
            <div className="grid grid--3">
              {related.map((product, i) => (
                <Reveal key={product.slug} delay={(i % 3) * 70}>
                  <ProductCard product={product} />
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section section--tight">
        <div className="container">
          <Reveal>
            <SectionHead title={`שאלות על ${service.title}`} center />
          </Reveal>
          <Reveal>
            <Faq items={page.faq} />
          </Reveal>
        </div>
      </section>

      <CtaBand
        title={`צריכים ${service.title}?`}
        text="ספרו לנו מה אתם צריכים, באיזו כמות ולמתי — ונחזור אליכם עם הצעה מדויקת."
      />

      <JsonLd data={serviceSchema(service)} />
    </>
  );
}
