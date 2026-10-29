import type { Metadata } from "next";
import Image from "@/components/Img";
import Link from "next/link";
import { CtaBand, Crumbs, Reveal } from "@/components/ui";
import { services } from "@/data/catalog";

export const metadata: Metadata = {
  title: "שירותי דפוס ועיצוב",
  description:
    "דפוס לעסקים, הזמנות לאירועים, שילוט ומיתוג, מדבקות ואריזות, מוצרי פרסום ועיצוב גרפי בבני ברק.",
};

/**
 * A hub, and only a hub.
 *
 * This page used to print all six services in full — image, lead, a paragraph
 * of body copy, a chip list and two buttons each — which came to 8,628px, or
 * 10.6 phone screens, to answer the question "which of these six do I want?".
 * Every word of that body copy also exists on the service's own page, so the
 * hub was competing with the six pages it is supposed to feed and making a
 * reader scroll past all six to reach the one they wanted.
 *
 * It also carried fourteen buttons, six of them the identical "בקשת הצעת
 * מחיר". That is the same failure the homepage catalogue had and fixed: past a
 * certain count a repeated CTA stops being an invitation and becomes texture.
 * One link per service now, and one ask at the end.
 *
 * The four-step "איך זה עובד" block went too. It cost 860px to say tell us
 * what you need → get a quote → approve → we print, which is true of every
 * print shop in the country and therefore differentiates nothing. It was
 * removed from the homepage for exactly that reason; leaving it here would
 * have meant deleting a thing and keeping its copy.
 *
 * The layout is `.services-list` — a treatment that was written for this
 * problem, complete with a comment about six image cards costing 2,900px, and
 * then left in globals.css applied to nothing at all. Cards on desktop, a
 * ruled list on phones.
 */
export default function ServicesPage() {
  return (
    <>
      <section className="page-hero">
        <div className="container">
          <Crumbs trail={[{ label: "שירותים" }]} />
          <h1>מה אנחנו יודעים לעשות</h1>
          <p>
            שישה תחומים. כל אחד מהם עמוד משלו, עם החומרים, הגימורים ומה שצריך להביא מוכן.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="grid grid--3 services-list">
            {services.map((service, i) => (
              <Reveal key={service.slug} delay={(i % 3) * 60}>
                <article className="card service-card">
                  <div className="card__media">
                    <Image src={service.image} alt={service.alt} width={800} height={500} />
                  </div>
                  <div className="card__body">
                    {/* h2, not h3: these are the page's top-level sections, and
                        the link sits on the service name so a screen-reader
                        link list reads six service names rather than six
                        identical "קראו עוד". */}
                    <h2>
                      <Link className="card__link" href={`/services/${service.slug}`}>
                        {service.title}
                      </Link>
                    </h2>
                    <p>{service.short}</p>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <CtaBand
        title="לא בטוחים איזה שירות מתאים לכם?"
        text="ספרו לנו מה המטרה ואנחנו נמליץ על המוצר, החומר והכמות הנכונים."
      />
    </>
  );
}
