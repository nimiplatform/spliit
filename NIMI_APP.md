# Spliit

Split travel, roommate, and shared group expenses with exact minor-unit settlement math—supporting isolated local groups, demo preview, and real self-hosted Spliit `/api/trpc` server sync.

## What you can do today

- **Try the isolated demo or create a real group**: Launch directly into the clearly badged **Demo Preview** (*Tokyo Weekend Trip*) or click **New Group** to create a real local group with custom participants and any ISO-4217 currency.
- **Strict Demo vs. Real Ledger Isolation**: Demo preview groups (`isDemo: true`) are strictly isolated and **fail-closed blocked** from posting settlements to `ezBookkeeping`, uploading to Nimi PC backup, or mixing into workspace backups. Create or connect a real group before syncing settlements to external ledgers.
- **Connect to a real self-hosted Spliit server**: In **Settings → Self-Hosted Spliit Server** (or **New Group → Connect Server**), enter your self-hosted Spliit URL and Group ID (or create a new shared group on the server) to read, sync, and create real expenses via Spliit's `/api/trpc` API across multiple participants.
- **Record flexible splits & settle up**: Split expenses evenly, by exact amounts, by percentages, or by weighted shares—computed with Spliit's Hamilton apportionment engine so balances always sum to zero without stranded cents. Record repayments with **Mark as Paid** or send real-group settlements to `ezBookkeeping`.
- **Use Nimi AI on demand**:
  - **AI Split Assistant**: Parse natural-language expense descriptions into structured Spliit splits or draft shareable settlement messages grounded in exact suggested transfers (`assistant` slot).
  - **Receipt Scanner (optional)**: Upload a receipt image to extract text with Nimi Document OCR (`ocr` slot) into the expense parser.

## Setup and sign-in

- No sign-in or Nimi PC connection is required to create local groups, add expenses, calculate balances, connect to a self-hosted Spliit server, or export CSV/JSON.
- AI expense parsing, settlement drafting, receipt OCR, `ezBookkeeping` ledger recording, and optional Nimi PC backup connect on demand when triggered.

## Data, account isolation, and storage

- Local groups are stored per Nimi account view (`snapshot.view.viewKey`) separately from guest preview storage—signing out or switching accounts never mixes Account A's groups into Account B's storage or Nimi PC backup, and never deletes persisted local groups on sign-out or transient disconnect.
- Only non-demo real groups can be saved to Nimi PC storage (`spliit/v1/groups.json`) or sent to `ezBookkeeping`.
- Connecting to a self-hosted Spliit instance communicates directly with the server URL you configure via standard `/api/trpc` HTTP endpoints. In browser Hosted Web mode, the self-hosted Spliit instance must permit CORS for browser requests.

## Limits and help

- Foreign-currency conversions use the exchange rate you enter per expense; live market rate fetching is not bundled so the app works reliably offline.
- Based on the MIT-licensed [Spliit](https://github.com/spliit-app/spliit) project. Report issues or request improvements on the [Nimi issue tracker](https://github.com/nimiplatform/nimi/issues).
