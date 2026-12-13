# DfusReuven repository (the old Next.js site, not the live store)

- The live store on www.dfusreuven.co.il is the private repo `lironatar1994-coder/DfusReuven2` (local checkout:
  `..\DfusReuven2`). Read its `AGENTS.md` before changing the store, and deploy only from there.
- On 2026-12-13 a copy of the store lived here in `store/` and was deployed from here. That work moved to DfusReuven2
  (branch `claude/admin-customer-view`) and `store/` was removed. Never bring it back or deploy the store from here.
- The Next.js app here (`src/`) is the earlier brand site. Its `deploy.ps1` deploys it to the staging path
  vee-app.co.il/DfusReuven. **Never run `deploy_live.ps1`**: it targets `/root/DfusReuven-live` and would overwrite the
  live store with this old site.
