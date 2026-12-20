# Kiểm Thuế Shop

Browser-only tool for Vietnamese online sellers: import Shopee / TikTok Shop / Lazada revenue reports
(.xlsx/.csv), get 2026 revenue per channel, marketplace-withheld VAT/PIT, the 1bn-VND threshold status,
an estimated refundable amount for Form 01/TKN-CNKD, and an S1a-HKD revenue ledger (.xlsx).
No backend: files never leave the browser.

```bash
npm install
npm test        # vitest (core + io)
npm run dev     # http://localhost:5173
npm run build   # static output in dist/
```

- Tax parameters: `src/core/config.ts` (threshold, rates, deadline) — update when the law changes.
- Column detection: `src/core/detect.ts` (`SYNONYMS`) — add header names when a marketplace changes its export.
- `test/fixtures/` contains SYNTHETIC data only (regenerate with `node test/fixtures/mkfixture.mjs <out.xlsx>`).

Deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`.

© 2026. All rights reserved.
