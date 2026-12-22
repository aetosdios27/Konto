---
"@konto-ledger/core": patch
"@konto-ledger/cli": patch
---

- Transfers no longer deadlock when their owner is not one of the entries' accounts.
- `commitHold` applies the same balance floor as `hold`, so holds on `EQUITY`, `LIABILITY` and `REVENUE` accounts can always be committed.
- Simultaneous requests with the same idempotency key get `KontoDuplicateTransactionError` instead of a unique violation from PostgreSQL.
