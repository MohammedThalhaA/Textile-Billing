"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { t } from "@/db";
import { idOf, phone, read, text, whole, yes, z } from "@/lib/fields";
import { Stop, type Done } from "@/lib/stop";
import { db, DEVICE, me, problem, SESSION, setCookie } from "@/server/core";
import { digest, token } from "@/server/secret";
import { anyone, byPassword, byPin, guarded, newOwnerPassword, ownPassword, setUp, startSession } from "@/server/staff";
import { addSample } from "@/server/sample";

async function trust(userId: number, branchId: number) {
  const d = await db();
  const old = (await cookies()).get(DEVICE)?.value;
  if (old) {
    const [there] = await d.update(t.devices).set({ branchId, userId, seen: new Date() }).where(eq(t.devices.id, digest(old))).returning();
    if (there) return there.counterId;
  }
  const key = token();
  await d.insert(t.devices).values({ id: digest(key), name: "Computer or phone", branchId, userId });
  await setCookie(DEVICE, key, 400);
  return null;
}

export async function signIn(form: FormData): Promise<Done> {
  try {
    const x = read(z.object({ username: text("Username", { need: true }), password: text("Password", { need: true }), trust: yes }), form);
    const d = await db();
    const u = await byPassword(d, x.username, x.password);
    let branchId = u.branchId;
    if (!branchId) {
      const [first] = await d.select().from(t.branches).where(eq(t.branches.active, true)).orderBy(t.branches.id).limit(1);
      branchId = first.id;
    }
    const counter = x.trust && (u.role === "owner" || u.role === "manager") ? await trust(u.id, branchId) : null;
    await setCookie(SESSION, await startSession(d, u, branchId, counter, 30), 30);
    return { ok: true, go: u.mustChange ? "/login?change=1" : "/" };
  } catch (e) {
    return problem(e);
  }
}

export async function pinIn(form: FormData): Promise<Done> {
  try {
    const x = read(z.object({ who: idOf("your name"), pin: text("PIN", { need: true }) }), form);
    const d = await db();
    const key = (await cookies()).get(DEVICE)?.value;
    const [device] = key ? await d.select().from(t.devices).where(eq(t.devices.id, digest(key))) : [];
    if (!device) throw new Stop("This device is new. The owner or a manager has to sign in here once.");
    const u = await byPin(d, x.who, x.pin, device.branchId);
    await d.update(t.devices).set({ seen: new Date() }).where(eq(t.devices.id, device.id));
    await setCookie(SESSION, await startSession(d, u, device.branchId, device.counterId, 1), 1);
    return { ok: true, go: u.mustChange ? "/login?change=1" : "/" };
  } catch (e) {
    return problem(e);
  }
}

export async function changePassword(form: FormData): Promise<Done> {
  try {
    const who = await me();
    if (!who) throw new Stop("Please sign in first.");
    const x = read(z.object({ current: text("Current password", { need: !who.mustChange }), password: text("New password", { need: true }), again: text("New password", { need: true }) }), form);
    if (x.password !== x.again) throw new Stop("The two passwords are not the same.", { field: "again" });
    await ownPassword(await db(), who, x);
    return { ok: true, go: "/", say: "The new password is saved." };
  } catch (e) {
    return problem(e);
  }
}

export async function wayBackIn(form: FormData): Promise<Done> {
  try {
    const x = read(z.object({ code: text("Reset code", { need: true }), username: text("Username", { need: true }), password: text("New password", { need: true }), again: text("New password", { need: true }) }), form);
    if (x.password.length < 8) throw new Stop("The password needs at least 8 letters or numbers.", { field: "password" });
    if (x.password !== x.again) throw new Stop("The two passwords are not the same.", { field: "again" });
    await newOwnerPassword(await db(), x);
    return { ok: true, go: "/login?owner=1", say: "The new password is saved. Please sign in with it." };
  } catch (e) {
    return problem(e);
  }
}

export async function leave() {
  const key = (await cookies()).get(SESSION)?.value;
  if (key) await (await db()).delete(t.sessions).where(eq(t.sessions.id, digest(key)));
  (await cookies()).delete(SESSION);
  redirect("/login");
}

export async function changeBranch(id: number) {
  const who = await me();
  if (!who) redirect("/login");
  const d = await db();
  const [u] = await d.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, who.id));
  const [b] = await d.select().from(t.branches).where(eq(t.branches.id, Number(id) || 0));
  // Only people who belong to no single branch may look into others
  if (b?.active && u.branchId === null) await d.update(t.sessions).set({ branchId: b.id, counterId: null }).where(eq(t.sessions.id, who.sessionId));
  redirect("/");
}

export async function setUpShop(form: FormData): Promise<Done> {
  try {
    const x = read(
      z.object({
        shop: text("Shop name", { need: true, max: 80 }), phone: phone("Phone number"), address: text("Address"), branch: text("Branch name", { need: true, max: 60 }),
        code: text("Short code", { need: true, max: 5 }), counters: whole("Counters", { min: 1, max: 20 }), name: text("Your name", { need: true, max: 60 }),
        username: text("Username", { need: true, max: 40 }), password: text("Password", { need: true }), again: text("Password", { need: true }), pin: text("PIN"), sample: yes, setup: text("Setup code"),
      }),
      form,
    );
    if (!/^[a-z0-9]+$/i.test(x.code)) throw new Stop("Short code: only letters and numbers.", { field: "code" });
    if (!/^[a-z0-9._-]{3,}$/i.test(x.username)) throw new Stop("Username: at least 3 letters or numbers, no spaces.", { field: "username" });
    if (x.password.length < 8) throw new Stop("The password needs at least 8 letters or numbers.", { field: "password" });
    if (x.password !== x.again) throw new Stop("The two passwords are not the same.", { field: "again" });
    if (x.pin && !/^\d{4,6}$/.test(x.pin)) throw new Stop("The PIN needs 4 to 6 numbers.", { field: "pin" });
    const d = await db(), code = process.env.SETUP_CODE;
    if (await anyone(d)) return { ok: true, go: "/login" };
    if (code) await guarded(d, "setup", async () => digest(x.setup.trim()) === digest(code.trim()), "The setup code is not right.");
    const { user, branch } = await d.transaction(async (tx) => {
      const made = await setUp(tx as never, x);
      if (x.sample) await addSample(tx as never, { id: user_(made), branchId: made.branch.id });
      return made;
    });
    await trust(user.id, branch.id);
    await setCookie(SESSION, await startSession(d, user, branch.id, null, 30), 30);
    return { ok: true, go: "/" };
  } catch (e) {
    return problem(e);
  }
}
const user_ = (m: { user: { id: number } }) => m.user.id;
