---
"@konto-ledger/core": patch
"@konto-ledger/cli": patch
---

- Two transfers no longer deadlock because the owner of one is not among its entries' accounts.
- `commitHold` applies the same balance floor as `hold`, which `EQUITY`, `LIABILITY` and `REVENUE` accounts do not have.
- Account ids may be in upper case. A debit from one was refused for insufficient funds.
- Simultaneous requests with the same idempotency key get `KontoDuplicateTransactionError` instead of a unique violation from PostgreSQL.
