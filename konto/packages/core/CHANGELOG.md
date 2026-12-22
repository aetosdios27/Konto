# @konto-ledger/core

## 0.3.0

### Minor Changes

- 2df0623: - The core uses Zod 4, which fixes GHSA-mrhx-c7xc-m3w5. The `ZodError` thrown for an invalid payload, and the exported schemas, are now those of Zod 4. Metadata must be plain objects: an instance of a class is rejected, so spread it first.
  - `konto.config.ts` can be written with Zod 3 or Zod 4.

### Patch Changes

- 80d689d: - Two transfers no longer deadlock because the owner of one is not among its entries' accounts.
  - `commitHold` applies the same balance floor as `hold`, which `EQUITY`, `LIABILITY` and `REVENUE` accounts do not have.
  - Account ids may be in upper case. A debit from one was refused for insufficient funds.
  - Simultaneous requests with the same idempotency key get `KontoDuplicateTransactionError` instead of a unique violation from PostgreSQL.

## 0.2.0

### Minor Changes

- d00be24: Fix snapshot accounting by caching posted entries only at a locked BIGINT sequence
  cutoff. Use sequence cutoffs for every balance calculation and the snapshot daemon.
  Export transferInTx, commitHoldInTx, and rollbackHoldInTx for atomic ledger and
  application-event writes, and execute staged intents without nested transactions.

  Reject UPDATE, DELETE, and TRUNCATE on journals and entries at the database level,
  and enforce deferred zero-sum checks on deletion. Apply CLI migrations 0008 and
  0009 before deploying the updated core; old derived snapshots are discarded while
  posted entries remain intact.

  Use flat parameterized journal queries across adapters, bind Drizzle arrays and
  dates safely, and require a Neon WebSocket Pool for interactive transactions.
  Supabase remains unsupported. Add real PostgreSQL adapter integration tests and
  concurrent property tests for balance and snapshot invariants.

### Patch Changes

- c7c8cb4: ### S++ Tier CLI Overhaul
  - **Interactive Init**: Rebuilt `init` command using `@clack/prompts` wizard for seamless ORM integration.
  - **Migration Concurrency**: The `migrate` engine now supports `-- konto:no-transaction` for zero-downtime `CONCURRENTLY` indexes.
  - **Bulk Escrow Queue**: Rebuilt the `approve` command with an interactive multiselect UI for bulk queue approvals.
  - **Monorepo Output**: Added `--output` flag to `generate` for custom AST output paths.

  ### Prisma & Drizzle Adapters
  - Shipped `@konto-ledger/adapters/prisma` and `@konto-ledger/adapters/drizzle` sidecar wrappers for frictionless ORM integration.

- Updated dependencies [d00be24]
  - @konto-ledger/types@0.2.0
