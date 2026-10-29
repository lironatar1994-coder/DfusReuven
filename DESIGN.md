---
name: Dfus Reuven — Homepage
description: Contemporary print showroom for Hebrew print enquiries
colors:
  showroom-blue: "#193ec9"
  blue-hover: "#102c9c"
  paper-yellow: "#f7dd38"
  yellow-hover: "#fbe86b"
  ink: "#162747"
  white: "#ffffff"
  muted: "#556075"
  field-placeholder: "#657087"
  quiet-surface: "#f1f4f9"
  chip-surface: "#f1f3f7"
  field-surface: "#f5f6f9"
  field-border: "#c6cdd8"
typography:
  display:
    fontFamily: "Heebo, sans-serif"
    fontSize: "clamp(3rem,5.65vw,5.6rem)"
    fontWeight: 900
    lineHeight: 1.1
    letterSpacing: "normal"
  headline:
    fontFamily: "Heebo, sans-serif"
    fontSize: "clamp(2rem,3.25vw,3.2rem)"
    fontWeight: 800
    lineHeight: 1.15
  collection-title:
    fontFamily: "Heebo, sans-serif"
    fontSize: "1.4rem"
    fontWeight: 700
    lineHeight: 1.22
  body:
    fontFamily: "Heebo, sans-serif"
    fontSize: "17px"
    lineHeight: 1.8
  action:
    fontFamily: "Heebo, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
rounded:
  control: "6px"
  button: "8px"
  product-image: "12px"
  panel: "16px"
  hero: "18px"
spacing:
  control-gap: "8px"
  action-gap: "16px"
  section: "94px"
  section-mobile: "58px"
components:
  button-primary:
    backgroundColor: "{colors.showroom-blue}"
    textColor: "{colors.white}"
    rounded: "{rounded.button}"
    padding: "15px 25px"
  button-primary-hover:
    backgroundColor: "{colors.blue-hover}"
  button-yellow:
    backgroundColor: "{colors.paper-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "15px 25px"
  finish-chip:
    backgroundColor: "{colors.chip-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  finish-chip-selected:
    backgroundColor: "{colors.showroom-blue}"
    textColor: "{colors.white}"
---

# Design System: Dfus Reuven Homepage

## Overview

**Creative North Star: "Contemporary print showroom"**

Tangible product compositions, large Hebrew headings and saturated blue/yellow make print choices immediately recognizable. White and pale surfaces keep the surrounding interface quiet; the product materials supply the texture.

This identity applies to the homepage only. `src/app/homepage.css` scopes content to `.dr-home` and shell overrides to `body:has(.dr-home)`. The existing global inner-page system, including its Miriam Libre display face, remains authoritative outside this scope. The original R logo remains.

**Key Characteristics:**
- Product-led imagery with explicit illustration labels.
- Heavy Heebo hierarchy, RTL flow and left-pointing action arrows.
- Flat surfaces, restrained rounding and high-contrast enquiry actions.

## Colors

Primary showroom blue anchors actions, selected finishes and the signage panel. Paper yellow marks the hero image field, contrasting signage action and quote section. Ink supports readable text and the six-link service strip; white and pale neutral surfaces frame products. Muted text supports descriptions without competing with headlines.

**The Contrast Rule.** Use white focus outlines inside the blue signage panel and ink service strip; use blue outlines on light surfaces. Keep blue text links explicitly blue and yellow buttons explicitly ink-colored.

## Typography

The homepage uses Heebo through `--font-body` for headings and body/UI. Body paragraphs inherit the global 17px base unless overridden; product descriptions use .94rem, the hero lead 1.12rem and supporting notes .74rem. Section headings balance their lines; the hero preserves deliberate line breaks without automatic balancing.

At 760px and below, the hero changes to `clamp(2.6rem,9.7vw,4.6rem)` with 1.12 line height. The mobile quote heading is 2.8rem. Avoid letter spacing in Hebrew; preserve `dir="ltr"` for phone numbers inside the RTL document.

## Layout

The desktop container is `min(1320px,calc(100% - 80px))`. At 1100px and below it becomes `calc(100% - 48px)`; at 760px and below, `calc(100% - 36px)`. Regular vertical section padding follows the frontmatter spacing values.

Desktop uses a .9fr/1.1fr hero with 36px gap; three product columns with 26px gaps; equal signage columns; 1fr/.95fr finishes with 80px gap; .9fr/1fr reassurance columns with 100px gap; equal quote columns with 100px gap; .8fr/1.2fr FAQ with 70px gap. At 1100px, finishes, reassurance and quote gaps reduce to 42px. At 760px all these become single-column; the finishes image follows its text. The service strip changes from six columns to three columns across two rows.

Hero images use a 540px cover height (590px above 1500px, 490px at 1100px and below), then a 1.35 aspect ratio on mobile. Collection images change from 1.2 to 1.4; finishes from 1.1 to 1.4. Mobile quote fields and actions stack. Homepage header minimum height changes from 92px to 72px. Existing shell navigation and mobile contact controls retain their functionality.

## Elevation & Depth

Flat by default: no decorative panel shadows. Product photography conveys physical depth; color blocks and thin dividers separate sections. Finish-chip hover uses `inset 0 -3px 0 #a2b4ff`. Buttons lift by 2px; product imagery scales to 1.04 on hover, contained within its rounded crop.

## Shapes

Controls and image captions use compact rounding; buttons are gently rounded rectangles. Product images and large panels have more generous corners. Only the product-image arrow affordance is circular (43px). Rows and FAQs use hairline dividers rather than enclosing cards.

## Components

- **Actions:** Primary and yellow buttons have 56px minimum height; the mobile hero uses 50px. Text actions have a 44px minimum height and underline on hover. Arrows move 4px left over .22s. Button transitions take .2s; image zoom takes .45s with `cubic-bezier(.2,.7,.2,1)`.
- **Finish selector:** Three native buttons with 44px minimum height, `aria-pressed` selection and a polite live description. Selected finish is passed to the existing quote route as `spec`. Description space reserves 130px, or 125px on mobile.
- **Quote form:** Existing short form in a white panel with 36px padding, reducing to 26px and then 25px 20px. Light filled inputs use the field border and a 2px blue focus outline, offset 2px. Validation/submission and full upload flow remain existing functionality.
- **Service navigation:** Ink strip, white labels, subtle vertical separators; hover labels become yellow. Links retain existing service routes.
- **FAQ:** Native details/summary with thin separators and a plus becoming a minus. No JavaScript is required to expand answers.
- **Product collections:** Six original illustrations cover hero, business, events, packaging, signage and finishes. Original assets live in `assets/homepage-v2`; delivery WebPs in `public/images/homepage-v2`; prompts in `homepage-image-prompts.json`. Captions and alt text identify illustration boundaries. These are product styling, not evidence of customer projects, premises or actual production samples.

All homepage focusable elements receive a 3px outline offset by 5px, except the form's specific focus treatment. Reduced-motion preference removes homepage transitions and animations. Existing quote/upload, phone, WhatsApp, catalogue, situation, contact, legal and reorder routes remain; verified-data-only portfolio/proof/testimonial/stat sections remain conditional.

## Do's and Don'ts

- **Do** keep the homepage identity scoped and preserve the existing inner-page system.
- **Do** retain illustration disclosures and verified business facts.
- **Do** preserve RTL flow, visible keyboard focus and reduced-motion behavior.
- **Don't** present generated compositions as actual customer work or factory photography.
- **Don't** introduce prices, testimonials, statistics or delivery promises without verified source data.
- **Don't** replace preserved enquiry functionality with decorative controls.
