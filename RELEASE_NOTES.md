# Release Notes — Spliit 0.1.0

- Delivered Spliit (adapted from `spliit-app/spliit`, MIT) for Nimi Managed Web and Hosted Web carriers with Hamilton apportionment settlement math, multi-currency conversion, local group management, and real self-hosted Spliit `/api/trpc` server sync (supporting upstream Spliit 1.30 nested `paidBy`/`paidFor`/`category` response shapes and remote group/expense updates).
- Enforced strict Demo vs. Real ledger isolation at both UI and service layers: demo preview groups (`isDemo: true`) are fail-closed blocked from `ezBookkeeping` ledger recording, Nimi PC backup, and real workspace JSON exports.
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with per-view local storage isolation (`snapshot.view.viewKey`), canonical `snapshot.revoked` handling, on-demand AI Split Assistant (`assistant`), optional Receipt Scanner (`ocr`), and `integration.consume` support for `ezBookkeeping`.
