"use server";

import { and, count, eq, ne } from "drizzle-orm";
import { t } from "@/db";
import { idOf, mail, oneOf, paise, percentOf, phone, read, someId, text, yes, z } from "@/lib/fields";
import { rights, type Right, type RightTable } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { log, writeSettings } from "@/server/shared";
import { savePerson } from "@/server/staff";

export async function putPerson(form: FormData) {
  return save("users", null, async (tx, who) => {
    const x = read(
      z.object({
        id: someId, name: text("Full name", { need: true, max: 60 }), username: text("Username", { max: 40 }), phone: phone("Mobile"), email: mail, role: oneOf(["owner", "manager", "cashier", "accountant"], "the work"),
        branchId: someId, password: text("Password"), pin: text("PIN"), mustChange: yes, bigDiscount: yes, active: yes,
      }),
      form,
    );
    if (x.username && !/^[a-z0-9._-]{3,}$/i.test(x.username)) throw new Stop("Username: at least 3 letters or numbers, no spaces.", { field: "username" });
    const p = await savePerson(tx, who, x);
    return { say: `${p.name} is saved.`, go: `/users?id=${p.id}` };
  });
}

export async function putBranch(form: FormData) {
  return save("settings", null, async (tx, who) => {
    if (who.role !== "owner") throw new Stop("Only the owner can change branches.");
    const x = read(z.object({ id: someId, name: text("Branch name", { need: true, max: 60 }), code: text("Code", { need: true, max: 5 }), managerId: someId, phone: phone("Phone"), address: text("Address"), active: yes }), form);
    if (!/^[a-z0-9]+$/i.test(x.code)) throw new Stop("Code: only letters and numbers.", { field: "code" });
    const { id, ...row } = { ...x, code: x.code.toUpperCase() };
    if (id && !row.active) {
      const [r] = await tx.select({ n: count() }).from(t.branches).where(and(eq(t.branches.active, true), ne(t.branches.id, id)));
      if (!r.n) throw new Stop("The shop needs at least one branch.");
      if (id === who.branchId) throw new Stop("You are in this branch now. Go to another branch first.");
      await tx.delete(t.sessions).where(eq(t.sessions.branchId, id));
    }
    const [b] = id ? await tx.update(t.branches).set(row).where(eq(t.branches.id, id)).returning() : await tx.insert(t.branches).values(row).returning();
    if (!b) throw new Stop("This branch is not there any more.");
    if (!id) await tx.insert(t.counters).values({ branchId: b.id, name: "Counter 1", code: "C1" });
    await log(tx, who, id ? "Changed a branch" : "Added a branch", b.name);
    return { say: `${b.name} is saved.`, go: `/users/branches?id=${b.id}` };
  });
}

export async function putCounter(form: FormData) {
  return save("users", null, async (tx, who) => {
    const x = read(z.object({ id: someId, branchId: idOf("the branch"), name: text("Counter name", { need: true, max: 40 }), code: text("Code", { need: true, max: 8 }), paper: oneOf(["80", "58", "A4", "A5"], "the paper"), active: yes }), form);
    if (who.role !== "owner") x.branchId = who.branchId;
    const { id, ...row } = x;
    if (id) {
      const [open] = await tx.select().from(t.shifts).where(and(eq(t.shifts.counterId, id), eq(t.shifts.status, "open")));
      if (open && !row.active) throw new Stop("A shift is open at this counter. Close it first.");
      const [c] = await tx.update(t.counters).set(row).where(and(eq(t.counters.id, id), eq(t.counters.branchId, row.branchId))).returning();
      if (!c) throw new Stop("A counter cannot move to another branch.");
    } else await tx.insert(t.counters).values(row);
    await log(tx, who, id ? "Changed a counter" : "Added a counter", x.name);
    return { say: `${x.name} is saved.` };
  });
}

export async function putRights(form: FormData) {
  return save("settings", null, async (tx, who) => {
    if (who.role !== "owner") throw new Stop("Only the owner can change what people may do.");
    const table: RightTable = { manager: {}, cashier: {}, accountant: {} };
    for (const r of ["manager", "cashier", "accountant"] as const) for (const k of Object.keys(rights) as Right[]) table[r][k] = form.get(`${r}.${k}`) === "on";
    await writeSettings(tx, "rights", table);
    const x = read(z.object({ maxDiscount: percentOf("Discount without a PIN"), maxReturn: paise("Return without a PIN"), belowCost: yes, priceChange: yes, creditPin: yes, cashierProfit: yes }), form);
    await writeSettings(tx, "rules", x);
    await log(tx, who, "Changed what people may do");
    return { say: "Saved. It counts from the next click." };
  });
}
