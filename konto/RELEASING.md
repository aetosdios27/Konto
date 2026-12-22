# Releasing Konto

How to publish a release, and what to know before deploying 0.2.0 or later.

---

## 1. What GitHub Actions Does

`.github/workflows/ci.yml`, at the root of the repository, runs type checks, lint, the build and the tests on every pull request and on `main`. It does not publish. Publishing is done by hand, as below.

---

## 2. Publish

Publishing is the maintainer's decision. The version bump is a pull request of its own:

```bash
cd konto
pnpm changeset version   # applies the changesets to the versions and changelogs
```

When it is merged and CI has passed on `main`, from `konto/` on `main`:

```bash
npm login
pnpm install --frozen-lockfile
pnpm build
pnpm -r publish --access public
```

Use `pnpm`, not `npm`, to publish: it replaces the `workspace:` ranges with real versions. `pnpm -r publish` goes in dependency order and skips versions that are already on npm. With two-factor authentication, add `--otp <code>`.

---

## 3. Tag

Tag each package that was published, and the release:

```bash
pnpm changeset tag
git tag v<version>
git push origin --tags
gh release create v<version> --title "Konto <version>" --notes "..."
```

---

## 4. Consuming Konto in the Yen App

Once published to npm, update dependencies in the Yen application:

```bash
# In the Yen repository root / package workspace:
pnpm add @konto-ledger/core@^0.3.0 @konto-ledger/types@^0.2.0

# If Yen utilizes adapters or the CLI:
pnpm add @konto-ledger/adapters@^0.2.0
pnpm add -D @konto-ledger/cli@^0.3.0
```

---

## 5. Deployment & Production Operational Notes

> [!IMPORTANT]
> Carefully review these requirements before upgrading your production environments to Konto 0.2.0 or later.

1. **Apply Migrations Before Upgrading Core**:
   Apply CLI migrations `0008_snapshot_sequences.sql` and `0009_ledger_immutability.sql` before running the updated core service in production.
   - Run `npx @konto-ledger/cli migrate` against your target database.
   - Migration `0008` intentionally discards old derived balance snapshots (all posted entry records remain intact) and introduces sequence-based snapshot caching.
   - Migration `0009` installs append-only rules and triggers.

2. **Database Role Privileges**:
   Application database roles connecting to Konto **must not possess DDL rights** (`ALTER TABLE`, `DROP TABLE`, `DISABLE TRIGGER`). Grant only standard DML privileges (`CONNECT`, `SELECT`, `INSERT` on tables, and `EXECUTE` on schema functions). This ensures database-level immutability cannot be circumvented by application connections.

3. **Neon Serverless Requirements**:
   When using the Neon adapter (`@konto-ledger/adapters/neon`), you **must** use the WebSocket connection Pool (`import { Pool } from '@neondatabase/serverless'`) rather than HTTP stateless fetch queries. Interactive transactions (`transferInTx`, `commitHoldInTx`, etc.) require a persistent stateful session.

4. **Supabase Status**:
   The Supabase adapter remains **experimental and unsupported** (it will throw at runtime). If connecting to Supabase Postgres, connect directly using `postgres.js` or standard TCP pooling via `@konto-ledger/core`.
