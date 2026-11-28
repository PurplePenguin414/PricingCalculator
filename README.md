# NextWave Pricing

Pricing, cost analysis and financial model for NextWave Technologies. Replaces the hand-built master plan spreadsheet.

- Plans, prices, what each plan includes, tool costs and add-ons are all editable.
- Operating cost scenarios (Current, Future, Future with employees) with payroll.
- Breakevens, 1/3/5/10 year projections, mixed-plan scenarios, add-on margins.
- Node.js/Express, SQLite (better-sqlite3), Chart.js, Docker. Data lives in `data/pricing.db`.
- First visit creates the single account (12+ character password). Set `SESSION_SECRET` in `.env`.
- Backup: Settings > Download all data (JSON), or copy a nightly `sqlite3 .backup` of `data/pricing.db`.
