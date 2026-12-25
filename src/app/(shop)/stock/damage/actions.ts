"use server";

import { day, idOf, oneOf, read, someId, text, whole, z } from "@/lib/fields";
import { many, rs } from "@/lib/format";
import { save } from "@/server/core";
import { closeReturn, gotReplacement, noteDamage, sendBack, settleDamage } from "@/server/damage";
import { keepFile } from "@/server/files";
import { once } from "@/server/shared";

export async function putDamage(form: FormData) {
  return save("stock", "damage", async (tx, who) => {
    await once(tx, form);
    const x = read(z.object({ kind: oneOf(["damaged", "defective"], "damaged or defective"), variantId: idOf("the piece: scan or type it"), qty: whole("Pieces", { need: true, min: 1, max: 1e5 }), reason: text("Reason", { need: true, max: 120 }), supplierId: someId, day: day("Date"), note: text("Note", { max: 300 }) }), form);
    const d = await noteDamage(tx, who, { ...x, fileId: await keepFile(tx, who, form.get("photo")) });
    return { say: `${d.code}: ${many(d.qty, "piece")} of ${d.name} left the stock.` };
  });
}
export async function settleIt(id: number, to: "fixed" | "written") {
  return save("stock", "damage", async (tx, who) => {
    const d = await settleDamage(tx, who, read(idOf("the piece"), id), read(oneOf(["fixed", "written"], "what happened"), to));
    return { say: to === "fixed" ? `${many(d.qty, "piece")} back in the stock.` : `${d.code} is written off, ${rs(d.qty * d.cost)}.` };
  });
}
export async function sendGoods(input: { once: string; supplierId: number; want: string; note: string; damageIds: number[]; lines: { variantId: number; qty: number; reason: string }[] }) {
  return save("stock", "damage", async (tx, who) => {
    await once(tx, input?.once);
    const x = read(z.object({ supplierId: idOf("the supplier"), want: oneOf(["replace", "credit"], "what you want"), note: text("Note", { max: 300 }), damageIds: z.array(idOf("a piece")).max(500), lines: z.array(z.object({ variantId: idOf("a piece"), qty: whole("Pieces", { need: true, min: 1, max: 1e5 }), reason: text("Reason", { max: 120 }) })).max(500) }), input);
    const r = await sendBack(tx, who, x);
    return { say: x.want === "credit" ? `${r.code}: ${rs(r.value)} comes off what you owe ${r.supplier}.` : `${r.code}: ${many(r.pieces, "piece")} go back to ${r.supplier}.`, go: `/stock/damage?back=${r.id}`, data: { id: r.id } };
  });
}
export async function gotIt(form: FormData) {
  return save("stock", "damage", async (tx, who) => {
    await once(tx, form);
    const r = await gotReplacement(tx, who, read(z.object({ lineId: idOf("a line"), qty: whole("Pieces", { need: true, min: 1, max: 1e5 }) }), form));
    return { say: `The new pieces are in the stock${r.more ? `, ${r.more} more than were sent` : ""}.` };
  });
}
export async function closeIt(form: FormData) {
  return save("stock", "damage", async (tx, who) => {
    const x = read(z.object({ id: idOf("the return"), how: oneOf(["credit", "lost"], "what happens with it") }), form), r = await closeReturn(tx, who, x);
    return { say: x.how === "credit" ? `${r.code} is closed. ${rs(r.value)} comes off what you owe.` : `${r.code} is closed. ${rs(r.value)} is lost.` };
  });
}
