"use server";

import { idOf, oneOf, paise, read, text, z } from "@/lib/fields";
import { rs } from "@/lib/format";
import { endShift, moveCash, reviewShift, startShift } from "@/server/cash";
import { save } from "@/server/core";
import { once } from "@/server/shared";

export async function openMyShift(form: FormData) {
  return save("cash", null, async (tx, who) => {
    const s = await startShift(tx, who, read(z.object({ opening: paise("Opening cash", { need: true }), counterId: idOf("the counter"), note: text("Note") }), form));
    return { say: `Shift ${s.no} is open. Good sales!` };
  });
}
export async function putCash(form: FormData) {
  return save("cash", null, async (tx, who) => {
    await once(tx, form);
    const x = read(z.object({ dir: oneOf(["in", "out"], "in or out"), amount: paise("Amount", { need: true, min: 1 }), reason: text("Reason", { need: true, max: 80 }), note: text("Note") }), form);
    await moveCash(tx, who, x);
    return { say: `${rs(x.amount)} ${x.dir === "in" ? "went into" : "came out of"} the drawer.` };
  });
}
export async function closeShift(form: FormData) {
  return save("cash", null, async (tx, who) => {
    const x = read(z.object({ id: idOf("the shift"), counted: paise("Counted cash", { need: true }), notes: z.string().default("{}"), reason: text("Reason", { max: 200 }) }), form);
    let notes: Record<string, number> = {};
    try { notes = z.record(z.string().regex(/^\d+$/), z.number().int().min(0)).parse(JSON.parse(x.notes)); } catch {}
    const s = await endShift(tx, who, { ...x, notes });
    return { say: s.diff ? `Shift ${s.no} is closed, ${rs(Math.abs(s.diff))} ${s.diff < 0 ? "short" : "too much"}.` : `Shift ${s.no} is closed. The cash matches.` };
  });
}
export async function approveShift(id: number) {
  return save("cash", null, async (tx, who) => ({ say: `Shift ${(await reviewShift(tx, who, Number(id))).no} is approved.` }));
}
