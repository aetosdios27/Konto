---
"@konto-ledger/core": minor
"@konto-ledger/cli": minor
---

- The core uses Zod 4, which fixes GHSA-mrhx-c7xc-m3w5. The `ZodError` thrown for an invalid payload, and the exported schemas, are now those of Zod 4. Metadata must be plain objects: an instance of a class is rejected, so spread it first.
- `konto.config.ts` can be written with Zod 3 or Zod 4.
