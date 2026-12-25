"use server";

import { and, eq } from "drizzle-orm";
import { t } from "@/db";
import { phone, read, someDay, someId, text, paise, z } from "@/lib/fields";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { buyerOf, saveCustomer, type Buyer } from "@/server/customers";
import { returnOnly, returnShape, saleShape, sell, type ReturnIn, type SaleSent, type Sold } from "@/server/selling";
import { once } from "@/server/shared";

export async function saveBill(x: SaleSent, pin?: string) {
  const whole = x?.kind === "wholesale";
  return save<Sold>(whole ? "wholesale" : "bill", whole ? "wholesale" : null, async (tx, who, set) => ({ data: await sell(tx, who, set, read(saleShape, x)) }), pin);
}
export async function saveReturn(x: ReturnIn, pin?: string) {
  return save<{ id: number; code: string; total: number; left: number; how: string; mode: string }>("return", "returns", async (tx, who, set) => {
    const { once: key, ...r } = read(returnShape, x);
    await once(tx, key);
    return { data: await returnOnly(tx, who, set, r) };
  }, pin);
}

const heldShape = z.object({ kind: z.enum(["retail", "wholesale"]).default("retail"), label: text("Name", { max: 60 }), cart: z.record(z.string(), z.unknown()), pieces: z.number().int().min(0), total: z.number().int(), phone: z.boolean().default(false) });
/** Puts a bill aside. Every counter of the branch can go on with it. */
export async function holdBill(x: z.input<typeof heldShape>) {
  return save(x?.kind === "wholesale" ? "wholesale" : "bill", null, async (tx, who) => {
    const { cart, ...h } = read(heldShape, x);
    if (JSON.stringify(cart).length > 400_000) throw new Stop("This bill is too long to be put aside.");
    await tx.insert(t.held).values({ ...h, cart, label: h.label || (h.phone ? `${who.name.split(" ")[0]}'s phone` : "On hold"), branchId: who.branchId, userId: who.id });
    return { say: h.phone ? "The counter has it now." : "The bill is on hold." };
  });
}
/** Takes a bill from the list. The first counter gets it. */
export async function takeHeld(id: number) {
  return save<unknown>(null, null, async (tx, who) => {
    const [h] = await tx.delete(t.held).where(and(eq(t.held.id, Number(id)), eq(t.held.branchId, who.branchId))).returning();
    if (!h) throw new Stop("Another counter has taken this bill already.");
    return { data: h.cart };
  });
}
export async function askPrinter(billId: number) {
  return save("bill", null, async (tx, who) => {
    const [b] = await tx.select({ id: t.bills.id }).from(t.bills).where(and(eq(t.bills.id, Number(billId)), eq(t.bills.branchId, who.branchId)));
    if (!b) throw new Stop("This bill is not there.");
    await tx.insert(t.prints).values({ branchId: who.branchId, billId: b.id });
    return { say: "Sent to the counter. It prints there in a few seconds." };
  });
}

/** A customer, without leaving the bill */
export async function quickCustomer(form: FormData) {
  return save<Buyer>("people", "customers", async (tx, who) => {
    const x = read(z.object({ id: someId, kind: z.enum(["retail", "wholesale"]).default("retail"), name: text("Name", { need: true, max: 80 }), contact: text("Contact person", { max: 80 }), phone: phone("The mobile number", { need: true }), shirt: text("Shirt", { max: 10 }), waist: text("Waist", { max: 10 }), birthday: someDay("Birthday"), limit: paise("Credit limit"), address: text("Address", { max: 300 }) }), form);
    const { shirt, waist, limit, contact, address, ...c } = x;
    const saved = await saveCustomer(tx, who, { ...c, ...(form.has("limit") ? { limit } : {}), ...(form.has("contact") ? { contact } : {}), ...(form.has("address") ? { address } : {}), measures: { Shirt: shirt, Waist: waist } });
    return { say: `${saved.name} is saved.`, data: (await buyerOf(tx, who.branchId, saved.id))! };
  });
}
