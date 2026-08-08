import type { Metadata } from "next";
import Link from "next/link";
import ContactBlock from "@/components/ContactBlock";
import { CtaBand, Crumbs, Reveal, SectionHead } from "@/components/ui";
import { areas } from "@/data/areas";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "אזורי שירות",
  description:
    "בית הדפוס נמצא בבני ברק ומשרת גם את רמת גן, פתח תקווה וגבעת שמואל. דפוס ועיצוב לכל הארץ, מדידה והתקנת שילוט באזור.",
  alternates: { canonical: "/areas" },
};

export default function AreasPage() {
  return (
    <>
      <section className="page-hero">
        <div className="container">
          <Crumbs trail={[{ label: "אזורי שירות" }]} />
          <h1>אזורי שירות</h1>
          {/* Two different claims, kept apart on purpose. Print and design go
              anywhere in the country; only measuring and installing signage
              has a real geographic limit. Blurring the two would be the kind
              of overclaim that gets a local listing suppressed. */}
          <p>
            בית הדפוס נמצא בז'בוטינסקי 84 בבני ברק. עבודות דפוס ועיצוב אנחנו שולחים לכל הארץ — רוב
            התהליך מתנהל ממילא בוואטסאפ ובמייל. מדידה והתקנה של שילוט מתבצעות בבני ברק ובערים
            הסמוכות.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reveal>
            <SectionHead
              title="הערים שאנחנו עובדים בהן הכי הרבה"
              lead="לכל עיר יש עמוד עם מה שרלוונטי לה — לוגיסטיקה, סוגי העבודות והמוצרים הנפוצים."
              ruled
            />
          </Reveal>
          <div className="grid grid--2">
            {areas.map((area, i) => (
              <Reveal key={area.slug} delay={(i % 2) * 80}>
                <article className="card">
                  <h2 style={{ fontSize: "1.35rem", marginBottom: ".4rem" }}>
                    <Link href={`/areas/${area.slug}`}>{area.title}</Link>
                  </h2>
                  <p style={{ color: "var(--muted)" }}>{area.intro}</p>
                  <Link className="btn btn--secondary" href={`/areas/${area.slug}`}>
                    {`דפוס ב${area.city}`}
                  </Link>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section section--paper section--tight">
        <div className="container container--narrow">
          <Reveal>
            <h2>לא ברשימה?</h2>
            <p>
              הרשימה היא הערים שמהן מגיעות רוב העבודות, לא גבול. {site.name} שולח דפוס ומוצרי פרסום
              לכל הארץ בדואר שליחים. אם אתם צריכים שילוט ואתם מחוץ לאזור — תגידו לנו את הכתובת ונבדוק
              אם אנחנו מגיעים לשם למדידה ולהתקנה.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reveal>
            <SectionHead title="איפה אנחנו" center />
          </Reveal>
          <ContactBlock />
        </div>
      </section>

      <CtaBand
        title="רוצים לדעת אם אנחנו מגיעים אליכם?"
        text="תגידו לנו איפה אתם ומה אתם צריכים, ונחזור אליכם עם תשובה ועם הצעת מחיר."
      />
    </>
  );
}
