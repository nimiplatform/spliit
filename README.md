> **Independent Nimi adaptation** of [spliit-app/spliit](https://github.com/spliit-app/spliit)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Spliit (Nimi App Adaptation)

Local-first Nimi App (`managed-web` + `web`) adaptation of **[Spliit](https://github.com/spliit-app/spliit)** for group travel, roommate, and shared AA expense splitting.

- **Upstream Repository**: `https://github.com/spliit-app/spliit`
- **Upstream License**: MIT (`LICENSE`, Copyright © 2023 Sebastien Castiel — preserved verbatim)
- **Upstream Baseline Commit**: `f293974bb3f0da063c1ced76a4abeb48eddee1e3`
- **App ID**: `io.github.nimiplatform.spliit` (`public_slug: spliit`)

## What Is Preserved & Adapted

- **Authentic Spliit Core Accounting Math**: Directly imports and executes upstream `src/lib/shares.ts` (Hamilton largest-remainder apportionment + deterministic FNV-1a remainder rotation), `src/lib/balances.ts` (`getBalances`, `getSuggestedReimbursements`), `src/lib/totals.ts`, `src/lib/currency.ts` + `src/lib/currency-data.json`, `src/lib/currency-conversion.ts`, `src/lib/date-groups.ts`, `src/lib/monthly-spending.ts`, `src/lib/recurrence.ts`, `src/lib/schemas.ts`, and `src/lib/utils.ts`.
- **Zero-Database Local-First Vite SPA**: Runs completely offline in the browser with `localStorage` persistence, multi-group management, 4 split modes (`EVENLY`, `BY_SHARES`, `BY_PERCENTAGE`, `BY_AMOUNT`), 44 Spliit categories, multi-currency conversion, stats, activity log, and CSV/JSON export & import—no PostgreSQL, Prisma, S3, or OpenAI API keys required.
- **Non-Intrusive Nimi AI Integration**:
  - `assistant` (`text.generate`, required): On-demand **AI Expense Parser** (natural language -> structured Spliit split draft with one-click **Add to Group**) and **Settlement Summary** writer grounded in `getSuggestedReimbursements`.
  - `ocr` (`document.ocr`, optional): **Receipt Scanner** extracting receipt text via Nimi Document OCR into the expense parser.
  - Optional on-demand **Save/Load Nimi PC** backup (`spliit/v1/groups.json`) tucked cleanly inside Group Settings.

## Development & Verification

```bash
pnpm install
pnpm run test:app        # Upstream Spliit math (150 tests) + Nimi adapter & UI tests
pnpm run typecheck       # TypeScript strict check
pnpm run build           # Desktop managed-web build -> dist/renderer
pnpm run build:web       # Web carrier build -> dist-web
pnpm exec nimi-app check # Manifest, AST boundaries, slot & asset checks
```

## License

MIT — see [LICENSE](./LICENSE).
