"use server";

import { read } from "@/lib/fields";
import { save } from "@/server/core";
import { offerShape, pauseOffer, removeOffer, saveOffer } from "@/server/offers";
import { once } from "@/server/shared";

export async function putOffer(form: FormData) {
  return save("offers", "offers", async (tx, who) => {
    await once(tx, form);
    const { offer, also } = await saveOffer(tx, who, read(offerShape, form));
    return { say: `${offer.name} is ${offer.status === "draft" ? "kept as a draft" : "saved"}${also.length ? `, also in ${also.join(", ")}` : ""}.`, go: `/offers?id=${offer.id}` };
  });
}
export async function switchOffer(id: number) {
  return save("offers", "offers", async (tx, who) => {
    const o = await pauseOffer(tx, who, Number(id));
    return { say: o.status === "paused" ? `${o.name} is paused.` : `${o.name} goes on.` };
  });
}
export async function dropOffer(id: number) {
  return save("offers", "offers", async (tx, who) => ({ say: `${(await removeOffer(tx, who, Number(id))).name} is deleted.`, go: "/offers" }));
}
