import type { Metadata } from "next";
import Image from "@/components/Img";
import Link from "next/link";
import { CtaBand, Crumbs, Marker, Reveal, SectionHead } from "@/components/ui";
import { services } from "@/data/catalog";
import { processSteps } from "@/data/content";

export const metadata: Metadata = {
  title: "שירותי דפוס ועיצוב בבני ברק",
  description:
    "דפוס לעסקים, הזמנות לאירועים, שילוט ומיתוג, מדבקות ואריזות, מוצרי פרסום ועיצוב גרפי — בבית דפוס אחד בבני ברק.",
  alternates: { canonical: "/services" },
};

export default function ServicesPage() {
  return (
    <>
      <section className="page-hero">
        <div className="container">
          <Crumbs trail={[{ label: "שירותים" }]} />
          {/* Was "כל שירותי הדפוס והעיצוב במקום אחד" over a lead ending
              "תחת קורת גג אחת" — the same idea twice, in two dead idioms. */}
          <h1>מה אנחנו יודעים לעשות</h1>
          {/* "שישה תחומים, אותו בניין, אותו איש קשר" — the middle clause is the
              one-building claim and is not true, so the trio came out. */}
          <p>
            עיצוב גרפי, דפוס אופסט ודיגיטלי, שילוט, מדבקות, אריזות ומוצרי פרסום.
          </p>
        </div>
      </section>

      {/* This page is now the hub, not the destination. Each block links to the
          service's own page, which is where that service actually competes —
          "שילוט לעסקים" and "הזמנות לחתונה" are different queries and cannot
          both be won by one URL with six anchors on it.

          The copy block used to be written out twice, once per side of the
          alternating layout, so every edit had to be made in two places or the
          two halves drifted. It is one variable now and the layout decides
          which column it lands in. */}
      {services.map((service, i) => {
        const flipped = i % 2 === 1;
        const media = <Image src={service.image} alt={service.alt} width={800} height={500} />;
        const copy = (
          <div>
            <Marker label={service.title} num={String(i + 1).padStart(2, "0")} />
            <h2>
              <Link href={`/services/${service.slug}`}>{service.title}</Link>
            </h2>
            <p style={{ color: "var(--muted)", fontSize: "1.04rem" }}>{service.short}</p>
            <p>{service.body}</p>
            <ul className="chips" style={{ margin: "20px 0 26px" }}>
              {service.chips.map((chip) => (
                <li key={chip}>{chip}</li>
              ))}
            </ul>
            <div className="btn-row">
              {/* Descriptive anchor text, not "קראו עוד" six times. The link
                  text is the only thing telling a crawler what sits on the
                  other end. */}
              <Link className="btn btn--primary" href={`/services/${service.slug}`}>
                הכול על {service.title}
              </Link>
              <Link className="btn btn--secondary" href="/quote">
                בקשת הצעת מחיר
              </Link>
            </div>
          </div>
        );

        return (
          <section
            className={`section${flipped ? " section--paper" : ""}`}
            id={service.slug}
            key={service.slug}
          >
            <div className="container split">
              <Reveal className={flipped ? "media-stack" : undefined}>
                {flipped ? media : copy}
              </Reveal>
              <Reveal delay={100} className={flipped ? undefined : "media-stack"}>
                {flipped ? copy : media}
              </Reveal>
            </div>
          </section>
        );
      })}

      <section className="section section--tint">
        <div className="container">
          <Reveal>
            <SectionHead title="איך זה עובד?" center />
          </Reveal>
          <Reveal>
            <ol className="steps">
              {processSteps.map((step, i) => (
                <li className="step" key={step.title}>
                  <div className="step__num" aria-hidden>
                    {String(i + 1).padStart(2, "0")}
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      <CtaBand
        title="לא בטוחים איזה שירות מתאים לכם?"
        text="ספרו לנו מה המטרה ואנחנו נמליץ על המוצר, החומר והכמות הנכונים."
      />
    </>
  );
}
