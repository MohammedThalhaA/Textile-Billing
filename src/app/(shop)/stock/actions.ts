"use server";

import { oneOf, read, text, whole, z } from "@/lib/fields";
import { many } from "@/lib/format";
import { adjustReasons } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { log, moveStock, nextNo, once, variantsOf } from "@/server/shared";
import { t } from "@/db";
import { eq } from "drizzle-orm";

/** The counted number is sent together with the number that stood on the screen, so a sale in between is not lost */
export async function adjustStock(input: { once: string; reason: string; note: string; lines: { id: number; was: number; to: number }[] }) {
  return save("stock", "stock", async (tx, who) => {
    await once(tx, input?.once);
    const x = read(z.object({ reason: oneOf(adjustReasons as unknown as readonly string[], "a reason"), note: text("Note", { max: 300 }), lines: z.array(z.object({ id: whole("Size", { min: 1 }), was: whole("Stock", { min: -1e6 }), to: whole("Right number", { need: true, max: 1e6 }) })).min(1, "Nothing was changed.") }), input);
    const list = x.lines.filter((l) => l.to !== l.was);
    if (!list.length) throw new Stop("Nothing was changed. Write the right number beside a size.");
    if (x.reason === "Other" && !x.note) throw new Stop("Please write a note, so that everybody understands it later.", { field: "note" });
    const v = await variantsOf(tx, who.branchId, list.map((l) => l.id));
    const no = await nextNo(tx, who.branchId, "adjust");
    const [b] = await tx.select({ code: t.branches.code }).from(t.branches).where(eq(t.branches.id, who.branchId));
    const ref = `${b.code}-AD-${String(no).padStart(4, "0")}`;
    await moveStock(tx, who, who.branchId, { kind: "adjust", ref, refId: no }, list.map((l) => ({ variantId: l.id, qty: l.to - l.was, reason: x.note ? `${x.reason}: ${x.note}` : x.reason, cost: v.get(l.id)!.cost })));
    await log(tx, who, "Adjusted stock", ref, `${x.reason}, ${many(list.length, "size")}`);
    return { say: `${ref} is saved in the ledger.` };
  });
}
