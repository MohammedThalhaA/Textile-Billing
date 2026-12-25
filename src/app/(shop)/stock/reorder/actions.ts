"use server";

import { idOf, read, text, whole, z } from "@/lib/fields";
import { Stop } from "@/lib/stop";
import { may, save } from "@/server/core";
import { forgetOrder, markOrdered } from "@/server/moving";

export async function noteOrder(list: { id: number; qty: number }[], supplier: string) {
  return save(null, null, async (tx, who, set) => {
    if (!may(who, "stock", set) && !may(who, "buy", set)) throw new Stop("You are not allowed to do this. Please ask the manager.");
    await markOrdered(tx, who, read(z.array(z.object({ id: idOf("a piece"), qty: whole("Pieces", { max: 1e5 }) })).max(1000), list), read(text("Supplier"), supplier));
    return { say: `The order${supplier ? ` to ${supplier}` : ""} is noted.` };
  });
}
export async function forgetIt(id: number) {
  return save(null, null, async (tx, who, set) => {
    if (!may(who, "stock", set) && !may(who, "buy", set)) throw new Stop("You are not allowed to do this. Please ask the manager.");
    await forgetOrder(tx, who, read(idOf("the piece"), id));
    return { say: "The order is taken out of the list." };
  });
}
