"use server";

import type { z } from "zod";
import { read } from "@/lib/fields";
import { save } from "@/server/core";
import { dropQuote, quoteShape, saveQuote } from "@/server/wholesale";

export type QuoteSent = z.input<typeof quoteShape>;
export async function putQuote(x: QuoteSent) {
  return save<{ id: number; code: string }>("wholesale", "wholesale", async (tx, who, set) => {
    const q = await saveQuote(tx, who, set, read(quoteShape, x));
    return { say: `Quotation ${q.code} is saved.`, data: { id: q.id, code: q.code } };
  });
}
export async function deleteQuote(id: number) {
  return save("wholesale", "wholesale", async (tx, who) => ({ say: `Quotation ${(await dropQuote(tx, who, Number(id))).code} is deleted.`, go: "/wholesale?tab=quotes" }));
}
