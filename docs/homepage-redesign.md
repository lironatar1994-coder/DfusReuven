# Homepage redesign — 14 September 2026

## Brief and scope
Completely redesign the homepage with original generated imagery, after researching actual Israeli printing businesses. User clarified that branding studios are not the appropriate references. Work is local; deployment is a separate action.

## Research
- https://graphosprint.co.il/ — visually inspected. Strong Hebrew identity and navigation organized around business printing, conferences and finishes. Borrow task-based discovery, not its illustrated factory scene.
- https://www.graf-print.co.il/ — visually inspected. Clear printing/signage categories and direct quotation routes. Hero media did not appear in the inspection; do not infer its visual treatment from an unloaded region.
- https://www.dfus-dana.co.il/ — visually inspected. Product-specific navigation and tangible invitation/greeting/office stationery categories. Its initial media area was blank during inspection; not selected as a visual-quality benchmark.
- https://www.touchp.co.il/ — read for commercial print-service grouping and direct contact.
- https://www.moo.com/us/ — international print reference, visually inspected: product photography makes paper, finishing and merchandise immediately tangible.
- OPEN was removed from the active reference direction following the user's correction.

This is a focused design-reference review, not a measured ranking of Israel's best-performing sites.

## Direction contract
Mode: Persuade. World: contemporary print showroom. Product arrangements lead, large Hebrew headings carry the promise, saturated blue/yellow provide contrast, and pale surfaces let the papers' details stay visible. Original R logo and contact facts remain.

Grounded candidates considered: paper sample library; retail catalogue; street-poster wall; invitation folio; printer's order counter; exhibition display; contemporary print showroom. Seed f515f447 assigned candidate 7. Fold geometry and record-sleeve systems have print relevance, but showroom photography provides clearer product recognition across this actual catalogue. Cosmic and live-code metaphors are inappropriate for the user's explicit print-business correction. Their useful disciplines—contrast, clear hierarchy, dense/quiet rhythm—are delivered through the showroom's own visual language.

Homepage: hero → six service links → confirmed client types → three product collections → signage → interactive finish selector → situation routes → practical reassurances → existing quote form → FAQ → address/navigation → existing footer.

No fabricated customer jobs, testimonials, metrics or workshop images. Every new raster is an illustrative product composition. Generated originals stay under assets/homepage-v2; optimized delivery assets under public/images/homepage-v2. Exact prompts and original source paths are in homepage-image-prompts.json.

## Behavior
All catalogue links use existing routes. Finish selection updates description and carries the selected finish into the existing quote form via `spec`. Native FAQ details work without JavaScript. Existing quote submission, file-upload, phone, WhatsApp, reorder, legal and contact routes remain. Homepage CSS is scoped to `.dr-home`; shell changes use `body:has(.dr-home)`.

## Constraints
No public pricing. No claim that all design and manufacturing happens in one location. Preserve conditional portfolio, proof, testimonials and statistics for future verified data. No customer lead was submitted during verification.

## Verification result
- Final production build succeeds and generates 51 static pages.
- Existing automated suite: 17 tests passed.
- TypeScript check passed; no new tests added for styling.
- Checked 15 main linked routes, all returned HTTP 200.
- Browser: 1294px desktop and 390px mobile, no horizontal overflow; all six homepage images loaded.
- Mobile navigation opens/closes; FAQ expands; empty short form shows name/phone validation errors without sending a lead.
- Finish selector carries the selected value into the full quote form (verified: מפרט: סופט־טאץ׳).
- Keyboard focus on signage CTA is white and matches :focus-visible.
- Independent bounded design review: ship; all listed contrast, focus, spacing and icon fixes resolved.
- Asset provenance scan: 12 original/delivery rasters, none missing prompt metadata.
- Preview: http://127.0.0.1:3015/ (local only). No production deployment performed.
