"use server";

import { idOf, paise, read, someId, text, whole, yes, z } from "@/lib/fields";
import { many } from "@/lib/format";
import { save } from "@/server/core";
import { cancelTransfer, receiveTransfer, saveTransfer, sendTransfer } from "@/server/transfers";
import { once } from "@/server/shared";

export async function putTransfer(input: { once: string; id: number | null; toId: number; note: string; send: boolean; lines: { variantId: number; qty: number }[] }) {
  return save("stock", "transfer", async (tx, who) => {
    await once(tx, input?.once);
    const x = read(z.object({ id: someId, toId: idOf("the other branch"), note: text("Note", { max: 300 }), send: yes, lines: z.array(z.object({ variantId: idOf("a piece"), qty: whole("Pieces", { max: 1e5 }) })).max(2000) }), input);
    const r = await saveTransfer(tx, who, x);
    return { say: x.send ? `${r.code}: ${many(r.pieces, "piece")} on the way to ${r.to}.` : `${r.code} is kept as a draft.`, go: `/stock/transfers?id=${r.id}` };
  });
}
export async function sendIt(id: number) {
  return save("stock", "transfer", async (tx, who) => {
    const r = await sendTransfer(tx, who, read(idOf("the transfer"), id));
    return { say: `${r.code} is on the way to ${r.to}.` };
  });
}
export async function cancelIt(id: number) {
  return save("stock", "transfer", async (tx, who) => {
    const r = await cancelTransfer(tx, who, read(idOf("the transfer"), id));
    return { say: r.status === "transit" ? `${r.code} is cancelled. The pieces are back in the stock.` : `${r.code} is cancelled.` };
  });
}
export type ReceiveSent = { id: number; lines: { id: number; received: number; reason: string; cost?: string; price?: string; mrp?: string }[] };
export async function receiveIt(input: ReceiveSent) {
  return save("stock", "transfer", async (tx, who) => {
    const money = (name: string) => paise(name).optional();
    const x = read(z.object({ id: idOf("the transfer"), lines: z.array(z.object({ id: idOf("a line"), received: whole("Received"), reason: text("Reason", { max: 100 }), cost: money("Cost"), price: money("Selling price"), mrp: money("MRP") })) }), input);
    const r = await receiveTransfer(tx, who, x);
    return { say: `${many(r.got, "piece")} from ${r.from} ${r.got === 1 ? "is" : "are"} in the stock${r.short ? `, ${r.short} missing` : ""}.`, go: `/stock/transfers?id=${r.id}` };
  });
}
