import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createTestDatabase } from "./database";
import { v4 as uuidv4 } from "uuid";
import * as fs from "fs";
import * as path from "path";
import { transfer } from "../src/transfer";
import {
  KontoInsufficientFundsError,
  KontoUnbalancedTransactionError,
  KontoDuplicateTransactionError,
  KontoInvalidEntryError,
} from "../src/errors";
import { getJournals } from "../src/read";

describe("Konto Core Engine", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let sql: ReturnType<typeof postgres>;

  beforeAll(async () => {
    database = await createTestDatabase(5);
    sql = database.sql;

    const schemaPath = path.resolve(__dirname, "../schema.sql");
    const schemaSql = fs.readFileSync(schemaPath, "utf-8");
    await sql.unsafe(schemaSql);
  }, 120000);

  afterAll(async () => {
    await database?.close();
  });

  async function setupAccounts(startingBalance: bigint = 1000n) {
    const a = uuidv4();
    const b = uuidv4();
    const external = uuidv4();

    await sql`
      INSERT INTO konto_accounts (id, name, currency, account_type)
      VALUES 
        (${a}, ${'Alice-' + a}, 'INR', 'ASSET'), 
        (${b}, ${'Bob-' + b}, 'INR', 'ASSET'), 
        (${external}, ${'Bank-' + external}, 'INR', 'EQUITY')
    `;

    await transfer(sql as any, {
      accountId: external,
      entries: [
        { accountId: external, amount: -startingBalance },
        { accountId: a, amount: startingBalance },
      ],
    });

    return { a, b, external };
  }

  // ── THE TESTS ────────────────────────────────────────────────────────────

  it("should successfully execute a valid zero-sum transfer", async () => {
    const { a, b } = await setupAccounts(1000n);

    const { journalId } = await transfer(sql as any, {
      accountId: a,
      entries: [
        { accountId: a, amount: -300n },
        { accountId: b, amount: 300n },
      ],
      metadata: { note: "payment for services" },
    });

    expect(journalId).toBeDefined();

    const [aliceRow] =
      await sql`SELECT SUM(amount) as bal FROM konto_entries WHERE account_id = ${a}`;
    const [bobRow] =
      await sql`SELECT SUM(amount) as bal FROM konto_entries WHERE account_id = ${b}`;

    expect(BigInt(aliceRow.bal)).toBe(700n);
    expect(BigInt(bobRow.bal)).toBe(300n);
  });

  it("should throw KontoInsufficientFundsError when debit exceeds balance", async () => {
    const { a, b } = await setupAccounts(500n);

    await expect(
      transfer(sql as any, {
        accountId: a,
        entries: [
          { accountId: a, amount: -600n },
          { accountId: b, amount: 600n },
        ],
      }),
    ).rejects.toThrow(KontoInsufficientFundsError);

    const [aliceRow] =
      await sql`SELECT SUM(amount) as bal FROM konto_entries WHERE account_id = ${a}`;
    expect(BigInt(aliceRow.bal)).toBe(500n);
  });

  it("should throw KontoUnbalancedTransactionError if math is wrong", async () => {
    const { a, b } = await setupAccounts(1000n);

    await expect(
      transfer(sql as any, {
        accountId: a,
        entries: [
          { accountId: a, amount: -100n },
          { accountId: b, amount: 90n },
        ],
      }),
    ).rejects.toThrow(KontoUnbalancedTransactionError);
  });

  it("should prevent duplicate transfers via idempotencyKey", async () => {
    const { a, b } = await setupAccounts(1000n);
    const key = `idemp-${Date.now()}`;

    await transfer(sql as any, {
      accountId: a,
      idempotencyKey: key,
      entries: [
        { accountId: a, amount: -50n },
        { accountId: b, amount: 50n },
      ],
    });

    await expect(
      transfer(sql as any, {
        accountId: a,
        idempotencyKey: key,
        entries: [
          { accountId: a, amount: -50n },
          { accountId: b, amount: 50n },
        ],
      }),
    ).rejects.toThrow(KontoDuplicateTransactionError);
  });

  it("should reject transfers with an amount of zero", async () => {
    const { a, b } = await setupAccounts(100n);

    await expect(
      transfer(sql as any, {
        accountId: a,
        entries: [
          { accountId: a, amount: 0n },
          { accountId: b, amount: 0n },
        ],
      }),
    ).rejects.toThrow(KontoInvalidEntryError);
  });

  it("should reject transfers to the same account in a single ledger event", async () => {
    const { a } = await setupAccounts(100n);

    await expect(
      transfer(sql as any, {
        accountId: a,
        entries: [
          { accountId: a, amount: -50n },
          { accountId: a, amount: 50n },
        ],
      }),
    ).rejects.toThrow(KontoInvalidEntryError);
  });

  it("should handle 50 concurrent transfers gracefully (CI Concurrency Check)", async () => {
    const { a, b } = await setupAccounts(5000n);
    const CONCURRENCY = 50;

    const promises = Array.from({ length: CONCURRENCY }, (_, i) =>
      transfer(sql as any, {
        accountId: a,
        idempotencyKey: `ci-concurrent-${Date.now()}-${i}`,
        entries: [
          { accountId: a, amount: -10n },
          { accountId: b, amount: 10n },
        ],
      }),
    );

    await Promise.all(promises);

    const [aliceRow] =
      await sql`SELECT SUM(amount) as bal FROM konto_entries WHERE account_id = ${a}`;
    const [bobRow] =
      await sql`SELECT SUM(amount) as bal FROM konto_entries WHERE account_id = ${b}`;

    expect(BigInt(aliceRow.bal)).toBe(4500n);
    expect(BigInt(bobRow.bal)).toBe(500n);
  });

  it("does not deadlock when the owner is not one of the entries", async () => {
    const { a, b, external } = await setupAccounts(3000n);
    const c = uuidv4();
    await sql`INSERT INTO konto_accounts (id, name, currency) VALUES (${c}, ${"Carol-" + c}, 'INR')`;
    for (const accountId of [b, c]) {
      await transfer(sql as any, {
        accountId: external,
        entries: [{ accountId: external, amount: -3000n }, { accountId, amount: 3000n }],
      });
    }

    // Each account is the owner of transfers between the other two.
    const ids = [a, b, c];
    const results = await Promise.allSettled(Array.from({ length: 150 }, (_, i) => {
      const [owner, from, to] = [ids[i % 3]!, ids[(i + 1) % 3]!, ids[(i + 2) % 3]!];
      return transfer(sql as any, {
        accountId: owner,
        entries: [{ accountId: from, amount: -1n }, { accountId: to, amount: 1n }],
      });
    }));

    expect(results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason.message)).toEqual([]);
  });

  it("allows an owner with another currency, as it takes no part in the transfer", async () => {
    const { a, b } = await setupAccounts(100n);
    const owner = uuidv4();
    await sql`INSERT INTO konto_accounts (id, name, currency) VALUES (${owner}, ${"Owner-" + owner}, 'USD')`;

    await expect(transfer(sql as any, {
      accountId: owner,
      entries: [{ accountId: a, amount: -1n }, { accountId: b, amount: 1n }],
    })).resolves.toHaveProperty("journalId");
  });

  it("accepts an owner and a debit spelled in upper case", async () => {
    const { a, b } = await setupAccounts(100n);
    await expect(transfer(sql as any, {
      accountId: a.toUpperCase(),
      entries: [{ accountId: a.toUpperCase(), amount: -1n }, { accountId: b, amount: 1n }],
    })).resolves.toHaveProperty("journalId");
  });

  it("accepts any id that PostgreSQL does, not only RFC 9562 ones", async () => {
    const { a } = await setupAccounts(100n);
    const id = "00000000-0000-0000-0000-000000000001";
    await sql`INSERT INTO konto_accounts (id, name, currency) VALUES (${id}, 'genesis', 'INR')`;

    await expect(transfer(sql as any, {
      accountId: a,
      entries: [{ accountId: a, amount: -1n }, { accountId: id, amount: 1n }],
    })).resolves.toHaveProperty("journalId");
    expect(await getJournals(sql as any, id)).toHaveLength(1);
  });

  it("rejects an account listed twice, also when it is spelled in two ways", async () => {
    const { a, b } = await setupAccounts(100n);
    await expect(transfer(sql as any, {
      accountId: a,
      entries: [
        { accountId: a, amount: -100n },
        { accountId: b, amount: 50n },
        { accountId: b.toUpperCase(), amount: 50n },
      ],
    })).rejects.toThrow("duplicate account id");
  });

  it.each(["simultaneous", ""])("rejects all but one of several simultaneous transfers with the key %j", async (idempotencyKey) => {
    const { a, b } = await setupAccounts(1000n);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () =>
      transfer(sql as any, {
        accountId: a,
        idempotencyKey,
        entries: [{ accountId: a, amount: -50n }, { accountId: b, amount: 50n }],
      })));

    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected).toHaveLength(4);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(KontoDuplicateTransactionError);
  });
});
