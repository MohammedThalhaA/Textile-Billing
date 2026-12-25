"use server";

import { eq, sql } from "drizzle-orm";
import { t } from "@/db";
import { mail, oneOf, paise, percentOf, phone, read, text, whole, yes, z } from "@/lib/fields";
import { moduleNeeds, modules, type Module } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { keepFile } from "@/server/files";
import { log, writeSettings } from "@/server/shared";

export async function putShop(form: FormData) {
  return save("settings", null, async (tx, who) => {
    const shop = read(z.object({ name: text("Shop name", { need: true, max: 80 }), wholesaleName: text("Name for wholesale", { max: 80 }), business: text("Kind of business"), phone: phone("Phone"), email: mail, address: text("Address", { max: 300 }), exchangeDays: whole("Exchange days", { max: 365 }) }), form);
    const rules = read(z.object({ round: yes, needShift: yes, belowCost: yes, sellZero: yes }), form);
    const points = read(z.object({ on: yes, per100: whole("Points for each ₹100", { max: 100 }), worth: paise("1 point is worth") }), form);
    await writeSettings(tx, "shop", shop);
    await writeSettings(tx, "rules", rules);
    const { sellers, commission } = read(z.object({ sellers: text("Salespeople", { max: 2000 }), commission: percentOf("Commission") }), form);
    const names = [...new Set(sellers.split(/[\r\n,]+/).map((n) => n.trim()).filter(Boolean))];
    if (names.length > 60) throw new Stop("60 salespeople are the most.", { field: "sellers" });
    if (names.some((n) => n.length > 40)) throw new Stop("A name can have 40 letters.", { field: "sellers" });
    await writeSettings(tx, "points", points);
    await writeSettings(tx, "sellers", { names, percent: commission });
    await log(tx, who, "Changed the shop settings");
    return { say: "The settings are saved." };
  });
}

export async function putBill(form: FormData) {
  return save("settings", null, async (tx, who) => {
    const bill = read(z.object({ paper: oneOf(["80", "58", "A4", "A5"], "the paper"), footer: text("Words at the end", { max: 200 }), terms: text("Rules for exchange", { max: 400 }), tradeTerms: text("Terms on wholesale invoices", { max: 400 }).optional(), code: yes, maker: yes, saved: yes, points: yes, qr: yes, words: yes }), form);
    const logo = await keepFile(tx, who, form.get("logo"), { open: true });
    if (logo) await writeSettings(tx, "shop", { logoId: logo });
    else if (form.get("noLogo") === "on") await writeSettings(tx, "shop", { logoId: 0 });
    // The field for wholesale is only there while the wholesale part is switched on
    if (bill.tradeTerms === undefined) delete bill.tradeTerms;
    await writeSettings(tx, "bill", bill);
    await log(tx, who, "Changed the bill design");
    return { say: "The bill design is saved." };
  });
}

export async function putConnect(form: FormData) {
  return save("settings", null, async (tx, who) => {
    const pay = read(z.object({ upi: text("UPI ID", { max: 80 }), upiName: text("Name shown to the customer", { max: 60 }), qrAmount: yes, bank: text("Bank"), accountName: text("Account name"), account: text("Account number", { max: 24 }), ifsc: text("IFSC", { max: 11 }) }), form);
    if (pay.upi && !/^[\w.-]{2,}@[a-z][\w.-]+$/i.test(pay.upi)) throw new Stop("A UPI ID looks like name@bank.", { field: "upi" });
    if (pay.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(pay.ifsc)) throw new Stop("An IFSC has 11 letters and numbers.", { field: "ifsc" });
    const wa = read(z.object({ wa_on: yes, wa_link: yes, wa_birthday: yes, wa_dues: yes, wa_duesAfter: whole("Days", { max: 365 }), wa_bill: text("Words with a bill", { need: true, max: 600 }), wa_due: text("Words for open dues", { need: true, max: 600 }), wa_wish: text("Birthday wish", { need: true, max: 600 }) }), form);
    await writeSettings(tx, "pay", { ...pay, ifsc: pay.ifsc.toUpperCase() });
    await writeSettings(tx, "whatsapp", { on: wa.wa_on, link: wa.wa_link, birthday: wa.wa_birthday, dues: wa.wa_dues, duesAfter: wa.wa_duesAfter, bill: wa.wa_bill, due: wa.wa_due, wish: wa.wa_wish });
    await log(tx, who, "Changed payments and WhatsApp");
    return { say: "The settings are saved." };
  });
}

export async function putModules(form: FormData) {
  return save("settings", null, async (tx, who) => {
    if (who.role !== "owner") throw new Stop("Only the owner can switch parts on and off.");
    const list = Object.fromEntries((Object.keys(modules) as Module[]).map((k) => [k, form.get(k) === "on"])) as Record<Module, boolean>;
    for (const [k, needs] of Object.entries(moduleNeeds) as [Module, Module[]][]) for (const n of needs) if (list[k] && !list[n]) throw new Stop(`"${modules[k]}" needs "${modules[n]}". Switch both on or both off.`);
    await writeSettings(tx, "modules", list);
    await log(tx, who, "Switched parts on or off", "", Object.entries(list).filter(([, v]) => !v).map(([k]) => k).join(", ") || "all on");
    return { say: "Saved. The side dashboard shows it at once." };
  });
}

export async function forgetDevice(id: string) {
  return save("settings", null, async (tx, who) => {
    const [d] = await tx.delete(t.devices).where(who.role === "owner" ? eq(t.devices.id, id) : sql`${t.devices.id} = ${id} and ${t.devices.branchId} = ${who.branchId}`).returning();
    if (!d) throw new Stop("This device is not in the list any more.");
    await log(tx, who, "Removed a device", d.name);
    return { say: "PINs do not work on this device any more." };
  });
}
export async function nameDevice(form: FormData) {
  return save("settings", null, async (tx, who) => {
    const x = read(z.object({ id: text("Device", { need: true }), name: text("Name", { need: true, max: 60 }) }), form);
    await tx.update(t.devices).set({ name: x.name }).where(sql`${t.devices.id} = ${x.id} and (${who.role === "owner"} or ${t.devices.branchId} = ${who.branchId})`);
    return { say: "Saved." };
  });
}
