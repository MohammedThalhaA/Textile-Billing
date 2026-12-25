import { and, count, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import type { Role } from "@/db/schema";
import { Stop } from "@/lib/stop";
import { digest, hide, matches, token } from "./secret";
import { log, writeSettings } from "./shared";

export async function anyone(db: DB) {
  const [r] = await db.select({ n: count() }).from(t.users);
  return r.n > 0;
}

/** Slows down guessing: after 5 wrong tries nothing works for 5 minutes */
export async function guarded(db: DB, key: string, test: () => Promise<boolean>, wrong: string) {
  const [now] = await db.select().from(t.tries).where(eq(t.tries.key, key));
  if (now?.until && now.until > new Date()) throw new Stop(`Too many wrong tries. Please wait ${Math.ceil((now.until.getTime() - Date.now()) / 60000)} minutes.`);
  if (await test()) {
    if (now) await db.delete(t.tries).where(eq(t.tries.key, key));
    return;
  }
  const n = (now?.wrong ?? 0) + 1;
  const until = n >= 5 ? new Date(Date.now() + 5 * 60000) : null;
  await db.insert(t.tries).values({ key, wrong: until ? 0 : n, until }).onConflictDoUpdate({ target: t.tries.key, set: { wrong: until ? 0 : n, until } });
  throw new Stop(until ? "Too many wrong tries. Please wait 5 minutes." : wrong);
}

export async function setUp(tx: Tx, x: { shop: string; phone: string; address: string; branch: string; code: string; counters: number; name: string; username: string; password: string; pin: string }) {
  // Two people at once: only the first one becomes the owner
  await tx.execute(sql`lock table users in exclusive mode`);
  if (await anyone(tx)) throw new Stop("This shop is set up already. Please sign in.");
  const [b] = await tx.insert(t.branches).values({ name: x.branch, code: x.code.toUpperCase(), phone: x.phone, address: x.address }).returning();
  await tx.insert(t.counters).values(Array.from({ length: x.counters }, (_, i) => ({ branchId: b.id, name: `Counter ${i + 1}`, code: `C${i + 1}` })));
  const [u] = await tx.insert(t.users).values({ name: x.name, username: x.username.toLowerCase(), role: "owner", password: await hide(x.password), pin: x.pin ? await hide(x.pin) : null, bigDiscount: true, phone: x.phone }).returning();
  await writeSettings(tx, "shop", { name: x.shop, phone: x.phone, address: x.address });
  await log(tx, { id: u.id, branchId: b.id }, "Shop was set up", x.shop);
  return { user: u, branch: b };
}

/** Looks whether name and password fit. Gives back the person. */
/** A word or an email address */
export function usernameOk(name: string) {
  if (!/^[a-z0-9._@+-]{3,}$/i.test(name)) throw new Stop("Username: at least 3 letters or numbers, or your email address. No spaces.", { field: "username" });
}
export async function byPassword(db: DB, username: string, password: string) {
  const name = username.trim().toLowerCase();
  const [u] = await db.select().from(t.users).where(or(eq(sql`lower(${t.users.username})`, name), and(eq(sql`lower(${t.users.email})`, name), isNotNull(t.users.password))))
    .orderBy(sql`case when lower(${t.users.username}) = ${name} then 0 else 1 end`).limit(1); // a username is unique, an email address in the notes of a person is not
  await guarded(db, `password:${name}`, async () => (await matches(password, u?.password)) && !!u?.active, "Username or password is not right.");
  return u;
}
export async function byPin(db: DB, userId: number, pin: string, branchId: number) {
  const [u] = await db.select().from(t.users).where(and(eq(t.users.id, userId), eq(t.users.active, true), or(eq(t.users.branchId, branchId), isNull(t.users.branchId))));
  await guarded(db, `pin:${userId}`, async () => !!u?.pin && (await matches(pin, u.pin)), "This PIN is not right.");
  return u;
}
/** An own password. Who was given one for the first day has just signed in with it, everybody else writes the current one once more. */
export async function ownPassword(db: DB, who: { id: number; branchId: number; sessionId: string }, x: { current: string; password: string }) {
  const [u] = await db.select().from(t.users).where(eq(t.users.id, who.id));
  if (!u?.username) throw new Stop("You sign in with a PIN. The owner or the manager gives you a new one.");
  if (x.password.length < 8) throw new Stop("The password needs at least 8 letters or numbers.", { field: "password" });
  if (!u.mustChange) await guarded(db, `password:${u.username.toLowerCase()}`, () => matches(x.current, u.password), "The current password is not right.");
  else if (await matches(x.password, u.password)) throw new Stop("Please choose another password than the one you were given.", { field: "password" });
  const password = await hide(x.password);
  await db.transaction(async (tx) => {
    await tx.update(t.users).set({ password, mustChange: false }).where(eq(t.users.id, u.id));
    // Signed in somewhere else with the old one: there it ends
    await tx.delete(t.sessions).where(and(eq(t.sessions.userId, u.id), ne(t.sessions.id, who.sessionId)));
    await log(tx as never, who, "Changed the own password");
  });
}
/** A way back in for an owner who forgot the password. It is open only while RESET_CODE stands in the settings of the server. */
export const wayBack = () => (process.env.RESET_CODE ?? "").trim().length >= 8;
export async function newOwnerPassword(db: DB, x: { code: string; username: string; password: string }) {
  if (!wayBack()) throw new Stop("This way is closed. The file README.md says how it is opened.");
  await guarded(db, "reset", async () => digest(x.code.trim()) === digest(process.env.RESET_CODE!.trim()), "The code is not right.");
  const name = x.username.trim().toLowerCase(), owners = await db.select().from(t.users).where(eq(t.users.role, "owner")).orderBy(t.users.id);
  const u = owners.find((o) => o.username?.toLowerCase() === name || (!!o.email && o.email.toLowerCase() === name));
  if (!u) throw new Stop(`No owner has this name. Write one of these: ${owners.map((o) => o.username).filter(Boolean).join(", ")}.`, { field: "username" });
  const [b] = await db.select({ id: t.branches.id }).from(t.branches).orderBy(t.branches.id).limit(1), password = await hide(x.password);
  await db.transaction(async (tx) => {
    await tx.update(t.users).set({ password, mustChange: false, active: true }).where(eq(t.users.id, u.id));
    // Whoever is still signed in with this name somewhere else has to sign in again
    await tx.delete(t.sessions).where(eq(t.sessions.userId, u.id));
    await tx.delete(t.tries).where(eq(t.tries.key, `password:${name}`));
    await log(tx as never, { id: u.id, branchId: u.branchId ?? b.id }, "New owner password with the reset code", u.name);
  });
  return u;
}
/** A manager stands beside the cashier and types the PIN for something the cashier may not do alone */
export async function managerPin(db: DB, branchId: number, pin: string) {
  const list = await db.select().from(t.users).where(and(eq(t.users.active, true), isNotNull(t.users.pin), or(eq(t.users.role, "owner"), and(eq(t.users.role, "manager"), eq(t.users.branchId, branchId)))));
  let found: (typeof list)[number] | undefined;
  await guarded(db, `manager:${branchId}`, async () => {
    for (const u of list) if (await matches(pin, u.pin)) found = u;
    return !!found;
  }, "This is not the PIN of a manager.");
  return found!;
}

export async function startSession(db: DB, user: { id: number }, branchId: number, counterId: number | null, days: number) {
  const key = token();
  await db.insert(t.sessions).values({ id: digest(key), userId: user.id, branchId, counterId, until: new Date(Date.now() + days * 864e5) });
  await db.delete(t.sessions).where(sql`${t.sessions.until} < now()`);
  await db.update(t.users).set({ lastLogin: new Date() }).where(eq(t.users.id, user.id));
  return key;
}

export type Person = { id?: number | null; name: string; username: string; phone: string; email: string; role: Role; branchId: number | null; password: string; pin: string; mustChange: boolean; bigDiscount: boolean; active: boolean };
export async function savePerson(tx: Tx, who: { id: number; role: Role; branchId: number }, x: Person) {
  const [old] = x.id ? await tx.select().from(t.users).where(eq(t.users.id, x.id)) : [];
  if (x.id && !old) throw new Stop("This person is not there any more.");
  if (who.role !== "owner") {
    // A manager looks after the cashiers of the own branch only
    if (x.role !== "cashier" || (old && (old.role !== "cashier" || old.branchId !== who.branchId))) throw new Stop("Only the owner can change managers, accountants and owners.");
    x.branchId = who.branchId;
  }
  if (old?.role === "owner" && (x.role !== "owner" || !x.active)) {
    const [r] = await tx.select({ n: count() }).from(t.users).where(and(eq(t.users.role, "owner"), eq(t.users.active, true)));
    if (r.n < 2) throw new Stop("The shop needs at least one owner who can sign in.");
  }
  if (x.role === "owner" || (x.role === "accountant" && !x.branchId)) x.branchId = null;
  else if (!x.branchId) throw new Stop("Choose the branch.", { field: "branchId" });
  const username = x.username.toLowerCase() || null;
  if (x.password && x.password.length < 8) throw new Stop("The password needs at least 8 letters or numbers.", { field: "password" });
  if (x.pin && !/^\d{4,6}$/.test(x.pin)) throw new Stop("The PIN needs 4 to 6 numbers.", { field: "pin" });
  if (x.password && !username) throw new Stop("A password needs a username.", { field: "username" });
  if (!old && !x.password && !x.pin) throw new Stop("Give a PIN or a password, or this person cannot sign in.", { field: "pin" });
  const row = {
    name: x.name, username, phone: x.phone, email: x.email, role: x.role, branchId: x.branchId, bigDiscount: x.bigDiscount, active: x.active, mustChange: x.mustChange && !!username, // who has only a PIN has no password to choose
    ...(x.password ? { password: await hide(x.password) } : {}), ...(x.pin ? { pin: await hide(x.pin) } : {}),
  };
  const [saved] = old ? await tx.update(t.users).set(row).where(eq(t.users.id, old.id)).returning() : await tx.insert(t.users).values(row).returning();
  // A new password, another branch or a switched off person: signed out everywhere
  if (old && (x.password || x.pin || !x.active || old.branchId !== x.branchId || old.role !== x.role) && old.id !== who.id) await tx.delete(t.sessions).where(eq(t.sessions.userId, old.id));
  await log(tx, who, old ? "Changed a person" : "Added a person", x.name, `${x.role}${x.active ? "" : ", switched off"}`);
  return saved;
}
