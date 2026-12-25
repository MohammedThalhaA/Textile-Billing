"use server";

import { day, idOf, mail, oneOf, paise, phone, read, someDay, someId, text, yes, z } from "@/lib/fields";
import { rs } from "@/lib/format";
import { payModes } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { saveCustomer, takePayment } from "@/server/customers";
import { dropPayment } from "@/server/money";
import { importPeople, peopleSay } from "@/server/people";
import { log, once } from "@/server/shared";

const person = z.object({
  id: someId, kind: oneOf(["retail", "wholesale"], "the kind"), name: text("Name", { need: true, max: 80 }), contact: text("Contact person", { max: 80 }), phone: phone("The mobile number", { need: true }), email: mail,
  address: text("Address", { max: 300 }), shipping: text("Delivery address", { max: 300 }), birthday: someDay("Birthday"), limit: paise("Credit limit"), note: text("Note"), active: yes, opening: paise("The old amount"),
});
export async function putCustomer(form: FormData) {
  return save("people", "customers", async (tx, who) => {
    const { limit, opening, ...x } = read(person, form);
    // Sizes come as fit.Shirt, fit.Waist and so on
    const fits = [...form.entries()].filter(([k]) => k.startsWith("fit.")).map(([k, v]) => [k.slice(4), String(v).normalize("NFC").trim().slice(0, 12)]);
    const c = await saveCustomer(tx, who, { ...x, opening, ...(form.has("limit") ? { limit } : {}), ...(fits.length ? { measures: Object.fromEntries(fits) } : {}) });
    if (!x.id) await log(tx, who, "Added a customer", c.name, c.phone);
    return { say: `${c.name} is saved.`, go: c.kind === "wholesale" ? `/wholesale?tab=buyers&id=${c.id}` : `/customers?id=${c.id}`, data: { id: c.id } };
  });
}
export async function importCustomers(form: FormData) {
  return save("people", "customers", async (tx, who) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Stop("Choose a file.");
    const r = await importPeople(tx, who, "customer", file);
    await log(tx, who, "Imported customers", file.name, String(r.made));
    return { say: peopleSay(r, "customer") };
  });
}
export type Taken = { id: number; code: string; amount: number; left: number; still: number; mode: string };
export async function takeMoney(form: FormData) {
  return save<Taken>("cash", "customers", async (tx, who, set) => {
    await once(tx, form);
    const x = read(z.object({ customerId: idOf("the customer"), amount: paise("Amount", { need: true, min: 1 }), mode: oneOf(payModes, "how it is paid"), ref: text("Reference", { max: 60 }), note: text("Note"), day: day("Date"), billId: someId }), form);
    const r = await takePayment(tx, who, set.rules.needShift, x);
    return { say: `${rs(x.amount)} from ${r.customer.name} is written down.`, data: { id: r.pay.id, code: r.pay.code, amount: x.amount, left: r.left, still: r.still, mode: x.mode } };
  });
}
export async function dropMoney(form: FormData) {
  return save("cash", null, async (tx, who) => {
    const x = read(z.object({ id: idOf("the payment"), reason: text("Reason", { max: 120 }) }), form);
    const p = await dropPayment(tx, who, x.id, x.reason);
    return { say: `${p.code} is cancelled. The papers are open again.` };
  });
}
