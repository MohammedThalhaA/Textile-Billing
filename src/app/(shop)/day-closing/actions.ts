"use server";

import { day, paise, read, text, z } from "@/lib/fields";
import { showDay } from "@/lib/format";
import { approveDay, closeDay, openDayAgain } from "@/server/closing";
import { save } from "@/server/core";

export async function closeTheDay(form: FormData) {
  return save("cash", "dayclose", async (tx, who) => {
    const x = read(z.object({ day: day("The day"), note: text("Note", { max: 300 }), upi: paise("UPI"), card: paise("Card") }), form);
    // An empty field means that nobody has looked. 0 means that nothing came in.
    const looked = (k: string) => String(form.get(k) ?? "").trim() !== "";
    const row = await closeDay(tx, who, { ...x, upi: looked("upi") ? x.upi : null, card: looked("card") ? x.card : null });
    return { say: row.status === "ok" ? `${showDay(row.day)} is closed.` : `${showDay(row.day)} is closed. A manager looks at it now.` };
  });
}
export async function approveTheDay(id: number) {
  return save("cash", "dayclose", async (tx, who) => ({ say: `${showDay((await approveDay(tx, who, Number(id))).day)} is approved.` }));
}
export async function openAgain(id: number, form: FormData) {
  return save("cash", "dayclose", async (tx, who) => ({ say: `${showDay((await openDayAgain(tx, who, Number(id), read(z.object({ reason: text("Reason") }), form).reason)).day)} is open again.` }));
}
