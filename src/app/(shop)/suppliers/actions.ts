"use server";

import { mail, oneOf, paise, phone, read, someId, text, yes, z } from "@/lib/fields";
import { rs } from "@/lib/format";
import { payModes } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { saveSupplier } from "@/server/buying";
import { save } from "@/server/core";
import { paySupplier } from "@/server/money";
import { importPeople, peopleSay } from "@/server/people";
import { log, once } from "@/server/shared";

const supplier = z.object({ id: someId, name: text("Name", { need: true, max: 80 }), phone: phone("Phone"), email: mail, address: text("Address", { max: 300 }), limit: paise("Credit limit"), note: text("Note"), active: yes, opening: paise("Open from before") });
export async function putSupplier(form: FormData) {
  return save("people", "buying", async (tx, who) => {
    await once(tx, form);
    const s = await saveSupplier(tx, who, read(supplier, form));
    return { say: `${s.name} is saved.`, go: `/suppliers?id=${s.id}`, data: { id: s.id, name: s.name } };
  });
}
/** The same, from inside a purchase: it stays on its page */
export async function addSupplier(form: FormData) {
  const r = await putSupplier(form);
  return r.ok ? { ...r, go: undefined } : r;
}
export async function putPayment(form: FormData) {
  return save("buy", "buying", async (tx, who) => {
    await once(tx, form);
    const x = read(z.object({ supplierId: someId, purchaseId: someId, amount: paise("Amount", { need: true, min: 1 }), mode: oneOf(payModes, "how it is paid"), ref: text("Reference", { max: 60 }), note: text("Note"), drawer: yes, advance: yes }), form);
    if (!x.supplierId) throw new Stop("Choose the supplier.");
    const { pay, supplier: s, more } = await paySupplier(tx, who, { ...x, supplierId: x.supplierId });
    await log(tx, who, "Paid a supplier", `${s.name}, ${pay.code}`, rs(x.amount));
    return { say: `${rs(x.amount)} to ${s.name} is written down as ${pay.code}.${more ? ` ${rs(more)} of it is an advance.` : ""}` };
  });
}
export async function importSuppliers(form: FormData) {
  return save("people", "buying", async (tx, who) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Stop("Choose a file.");
    const r = await importPeople(tx, who, "supplier", file);
    await log(tx, who, "Imported suppliers", file.name, String(r.made));
    return { say: peopleSay(r, "supplier") };
  });
}
