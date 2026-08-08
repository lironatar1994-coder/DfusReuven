/**
 * One way to put JSON-LD on a page.
 *
 * Every schema block on the site went through its own hand-rolled
 * `dangerouslySetInnerHTML={{ __html: JSON.stringify(x) }}`, which is three
 * chances per call site to get the escaping wrong. This centralises it and
 * closes the one real hazard: a `<` inside any string value — a Hebrew product
 * description could plausibly contain one — ends the script element early and
 * the rest of the JSON lands in the DOM as text.
 *
 * Server component on purpose. Structured data has to be in the HTML Google
 * receives; Google's own December 2025 JS guidance is that script-injected
 * markup gets processed late, if at all.
 */
export default function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
