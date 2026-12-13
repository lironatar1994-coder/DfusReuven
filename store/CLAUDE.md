# Dfus Reuven store (www.dfusreuven.co.il)

This folder is the live storefront and its admin: plain Node 22+ (`server.mjs`, `lib/*.mjs`), static HTML, and browser
JS in `assets/js`. No build step. The full documentation, in Hebrew, is `README.md`.

## Rule: keep the admin's "customer view" working

The admin can open any order line on the real product page exactly as the customer left it ("כך הלקוח ראה את זה באתר",
README section "תצוגת ניהול"). Any change to one of these must keep that view showing what the customer approved:

- the product page (`productPage`, `printPage` in `assets/js/store.js`)
- the designer (`assets/js/designer.js`): its state shape, the summary step, or how it exports the print file
- what an order line stores (`designData`/`quote` in `lib/store.mjs`, `line` in `lib/printshop.mjs`)

The pieces involved: `adminViewPage`, `editorStateOf`, `previewOf` and `printStateOf` in store.js; `viewOnly` in
designer.js; `GET /api/admin/orders/view` in server.mjs; `viewAsLink` in admin.js. In view mode nothing may be saved:
no cart, no draft, no upload, no visit counted. If the stored shape of `design` or `print` changes, the rebuild
functions must handle it, and must still read orders saved in the old shape.

After such a change: run `npm test` (`tests/admin-view.test.mjs`), then open a flat gift, a mug and a print product
from an order in the admin locally, and compare each with the designer's summary.

## Working here

- Local server: `node scripts/dev.mjs` (or "dfus-store-local" in the repo's `.claude/launch.json`), port 5810, with
  its own data folder `.dev-data/` and a local test admin in `.dev-admin.env` (both gitignored, never deployed).
- The server does not reload by itself: restart it after changing `server.mjs` or `lib/`.
- Deploy: `.\deploy.ps1 -CommitMessage "…"` from this folder. It commits, pushes, tests, packs (`scripts/package.mjs`) and
  runs `deploy/release.sh` on the server, which rolls back by itself if a step fails.
- The admin is light by default. Dark is opt-in (`html.theme-dark`, chosen in the admin's "מראה" picker).
