<h1 align="center">Konto</h1>

<p align="center">
  A double-entry ledger that lives inside your PostgreSQL database.
  <br><br>
  <a href="#getting-started">Getting started</a>
  ·
  <a href="#design">Design</a>
  ·
  <a href="#guarantees">Guarantees</a>
  ·
  <a href="#agents">Agents</a>
  ·
  <a href="#limits">Limits</a>
</p>

<br>

Most applications start by keeping money in a column. The code reads the balance, checks it, and writes back the new one:

```ts
const { balance } = await getUser(id);                                 // two requests both read 100
await sql`UPDATE users SET balance = ${balance + 50} WHERE id = ${id}`; // and both write 150
```

One of the two deposits is gone, and nothing in the database shows that it ever existed.

Konto has no balance column. Money moves between accounts as entries that sum to zero, entries are never changed, and a balance is the sum of an account's entries. PostgreSQL enforces the first two itself, so a stray script cannot break them either.

## Getting started

```console
$ npm install @konto-ledger/core @konto-ledger/cli postgres zod@3
$ export DATABASE_URL=postgres://...
$ npx @konto-ledger/cli migrate
```

```ts
import postgres from "postgres";
import { createAccount, getBalance, transfer } from "@konto-ledger/core";

const sql = postgres(process.env.DATABASE_URL!);

const bank = await createAccount(sql, { name: "bank", currency: "INR", account_type: "EQUITY" });
const alice = await createAccount(sql, { name: "alice", currency: "INR" });
const bob = await createAccount(sql, { name: "bob", currency: "INR" });

// Amounts are bigints in the smallest unit, here paise. Negative leaves an account.
await transfer(sql, {
  accountId: bank.id,
  entries: [
    { accountId: bank.id, amount: -100_000n },
    { accountId: alice.id, amount: 100_000n },
  ],
});

await transfer(sql, {
  accountId: alice.id,         // whose transfer this is
  idempotencyKey: "INV-0042",  // a retry with the same key is rejected
  entries: [
    { accountId: alice.id, amount: -5_000n },
    { accountId: bob.id, amount: 5_000n },
  ],
  metadata: { invoice: "INV-0042" },
});

console.log((await getBalance(sql, alice.id)).balance); // 95000n
```

`npx @konto-ledger/cli init` does the setup interactively. To write to your own tables in the same transaction, use `transferInTx`.

## Design

**Entries are the only record.** A transfer writes one journal and two or more entries. The balance you can spend is computed when you ask for it:

```text
available = latest snapshot + entries since then − pending holds
```

Snapshots only shorten the sum. They are optional, and can be recomputed from the entries at any time. `SELECT take_snapshot(account_id)` takes one.

**Locks come before checks.** A transfer locks all its accounts, in the order of their ids, and only then reads balances. Two transfers from the same account cannot both spend the same money, and A → B does not deadlock with B → A.

**Holds reserve money without moving it.** `hold` lowers what the sender can spend. `commitHold` turns it into a transfer, `rollbackHold` releases it, and a hold with a `ttlMs` stops counting once it expires.

**Any driver.** The engine needs parameterized queries, JSON parameters, and transactions that stay open between queries. `postgres` works as it is. There are adapters for Neon, Vercel Postgres, Prisma and Drizzle in [`packages/adapters`](konto/packages/adapters). See [adapters](konto/docs/adapters.md).

**Typed metadata.** Describe your metadata with Zod in `konto.config.ts`, and `npx @konto-ledger/cli generate` writes a client that types it, and validates it when you pass any. See [client generation](konto/docs/client-generation.md).

The schema and the concurrency model are described in [docs/architecture.md](konto/docs/architecture.md).

## Guarantees

Enforced by PostgreSQL, whoever is writing:

* A journal's entries sum to zero, or the transaction does not commit.
* Journals and entries cannot be updated, deleted or truncated.
* An idempotency key is used at most once per account for transfers, and once per account for holds.

Enforced by the engine, for writes that go through it:

* `ASSET` and `EXPENSE` accounts do not go below zero, pending holds included.
* The accounts that a transfer moves money between have the same currency.
* Amounts are `bigint` from end to end. Numbers are rejected.

The tests run random transfers, holds, commits, releases and snapshots from eight connections at once against a real PostgreSQL, then recompute every balance and every snapshot from the entries. Others try to edit history, and to get an unbalanced journal past the check, as roles that are not superusers.

## Agents

[`apps/mcp-server`](konto/apps/mcp-server) lets an AI agent read the ledger over MCP, and propose changes to it. Its write tools do not move money. They store an intent, which a person then runs or lets expire:

```console
$ npx @konto-ledger/cli approve
```

An intent expires after 24 hours unless told otherwise, and after 7 days at most.

## Limits

* **One transfer per transaction, if you can.** Several `transferInTx` calls in one transaction lock their accounts one transfer after another. Two such transactions can deadlock. PostgreSQL then aborts one of them, and you have to retry it.
* **A busy account is a queue.** Transfers that touch the same account run one after another.
* **Snapshots are off until you turn them on.** Without them, reading a balance sums all of the account's entries. [`snapshot-daemon.ts`](konto/packages/core/scripts/snapshot-daemon.ts) is a script that takes them.
* **One currency per transfer.** There is no exchange.
* **`READ COMMITTED` only.** Stricter isolation levels are not supported.
* **The generated client is behind the core.** It has no functions for intents, and its type for `createAccount` lacks `name` and `currency`. Use the core for both.
* **There is no Supabase adapter yet.** Connect with `postgres` and the connection string.

## Repository

Everything is in [`konto/`](konto):

* `packages/core/`: the engine.
* `packages/cli/`: migrations, client generation, and approving intents.
* `packages/adapters/`: database drivers.
* `apps/studio/`: a dashboard for accounts, transfers, holds and intents.
* `apps/stripe-ledger/`: records Stripe webhooks as journal entries.
* `apps/mcp-server/`: the server for agents.

The tests start PostgreSQL in Docker:

```console
$ cd konto && pnpm install && pnpm test
```

[Contributing](konto/CONTRIBUTING.md) · [Security](konto/SECURITY.md)

## License

[MIT](konto/LICENSE)
