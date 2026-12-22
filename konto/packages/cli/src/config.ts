import type { z } from "zod";

export interface LedgerSchema {
  transfer?: z.ZodObject<any>;
  hold?: z.ZodObject<any>;
  journal?: z.ZodObject<any>;
  account?: z.ZodObject<any>;
}

export function defineLedger<const T extends LedgerSchema>(schema: T): T {
  return schema;
}
