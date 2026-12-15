# Spendly

Local-first personal spending tracker that runs entirely in the browser. Bank and card statements are parsed on-device and stored persistently in IndexedDB (Dexie) — nothing is uploaded to a server.

## Features

- **Import & Review:** Drag-and-drop or pick PDF (`pdfjs-dist`), Excel (`.xlsx`/`.xls` via SheetJS), or CSV statements with multi-file queuing, password-protected PDF unlocking, editable as-is review grid, column mapping, deterministic 11-char Base62 transaction IDs for duplicate detection, and persisted drafts.
- **Dashboard:** Period presets (`All time`, `This month`, `Last 3 months`, `This year`, `Custom`) and account filtering, prior-period KPI deltas, interactive Recharts spending chart with table views, category breakdown, top merchants, upcoming charges, and click-through deep links.
- **Transactions:** Searchable, filterable, sortable ledger synced to the URL with a responsive detail drawer for merchant/category/note editing, merchant categorization rules, internal-transfer account ignoring (preventing checking ↔ savings double counting), and source-file provenance.
- **Subscriptions & Budgets:** Automatic recurring-charge detection (with price-change and possibly-cancelled flags), manual subscription tracking, repeating monthly category budgets, inline limit editing, and 3-month spending limit suggestions.
- **Data Controls:** Full JSON backup export, restore, undo import, ignored-account management, storage usage monitoring, and light/dark themes.

## Scripts

```bash
npm install
npm run dev      # Start Vite dev server
npm run build    # Type-check and build production bundle
npm run lint     # Run ESLint
npm run preview  # Preview production build
```
