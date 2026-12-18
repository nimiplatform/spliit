# Spliit

Split travel, roommate, and shared group expenses with exact minor-unit settlement math—completely local-first with zero account wall.

## What you can do today

- **Open and split right away**: Launch straight into an interactive starter group (*Tokyo Weekend Trip*) or create your own group with custom participants and any ISO-4217 currency.
- **Record flexible splits**: Split expenses evenly, by exact amounts, by percentages, or by weighted shares—all computed with Spliit's Hamilton apportionment engine so balances always sum to zero without stranded cents.
- **Settle up cleanly**: Inspect net balances and minimal suggested reimbursements, then record repayments in one click with **Mark as Paid**.
- **Track stats & export**: Review spending totals, category breakdowns, per-participant contributions, and monthly trends, or export any group to CSV or JSON.
- **Use Nimi AI on demand**:
  - **AI Split Assistant**: Describe an expense in plain language (for example, *"Alice paid ¥18,600 for izakaya dinner for Alice, Bob, and Carol; Bob didn't drink so Alice and Carol split ¥4,200 sake"*) to draft a structured Spliit split ready to add in one click.
  - **Settlement Summary**: Generate a friendly, shareable group-chat settlement message grounded directly in the exact suggested reimbursements.
  - **Receipt Scanner (optional)**: Upload a receipt image to extract text with Nimi Document OCR into the expense parser.

## Setup and sign-in

- No sign-in or Nimi PC connection is required to create groups, add expenses, calculate balances, view stats, or export CSV/JSON.
- AI expense parsing, settlement drafting, receipt OCR, and optional Nimi PC backup connect on demand when you trigger those actions. Model choices are managed in Nimi Center (`assistant` text slot required for AI drafting; `ocr` slot optional for receipt scanning).

## Data and storage

- Groups, expenses, and activity logs are stored locally in your browser's `localStorage` so your books stay intact offline and across reloads.
- If you choose **Save to Nimi PC** or **Load from Nimi PC** in Group Settings, your group archive is written to or read from Nimi Runtime private JSON storage (`spliit/v1/groups.json`) only when you click those actions.
- No third-party analytics, telemetry, or external PostgreSQL/S3 servers are used.

## Limits and help

- Foreign-currency conversions use the exchange rate you enter per expense; live market rate fetching is not bundled so the app works reliably offline.
- Based on the MIT-licensed [Spliit](https://github.com/spliit-app/spliit) project. Report issues or request improvements at [nimiplatform/spliit](https://github.com/nimiplatform/spliit/issues).
