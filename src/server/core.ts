import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { refresh } from "next/cache";
import { cache } from "react";
import { database, t, type DB, type Tx } from "@/db";
import { standard, type Module, type Right, type Settings } from "@/lib/rules";
import { Stop, type Done } from "@/lib/stop";
import { digest } from "./secret";
import { readSettings } from "./shared";
import { managerPin } from "./staff";

export type Me = {
  id: number;
  name: string;
  role: "owner" | "manager" | "cashier" | "accountant";
  bigDiscount: boolean;
  branchId: number;
  branch: { id: number; name: string; code: string };
  counterId: number | null;
  sessionId: string;
  mustChange: boolean;
  /** The manager who has typed the PIN for this one thing */
  boss?: { id: number; name: string };
};

export const SESSION = "ffb_session";
export const DEVICE = "ffb_device";

export const db = cache(async (): Promise<DB> => database());
export const settings = cache(async (): Promise<Settings> => readSettings(await db()));

export const me = cache(async (): Promise<Me | null> => {
  const token = (await cookies()).get(SESSION)?.value;
  if (!token) return null;
  const [row] = await (await db())
    .select({
      id: t.users.id, name: t.users.name, role: t.users.role, bigDiscount: t.users.bigDiscount, mustChange: t.users.mustChange,
      branchId: t.sessions.branchId, counterId: t.sessions.counterId, sessionId: t.sessions.id,
      branch: { id: t.branches.id, name: t.branches.name, code: t.branches.code },
    })
    .from(t.sessions)
    .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .innerJoin(t.branches, eq(t.branches.id, t.sessions.branchId))
    .where(and(eq(t.sessions.id, digest(token)), gt(t.sessions.until, new Date()), eq(t.users.active, true)));
  return row ?? null;
});

export const may = (who: { role: Me["role"] }, right: Right, set: Settings) => who.role === "owner" || !!set.rights[who.role]?.[right];

/** For pages: signs in, checks the right and that the part is switched on */
/** With several rights, one of them is enough */
export async function need(right?: Right | Right[], module?: Module) {
  const who = await me();
  if (!who) redirect("/login");
  if (who.mustChange) redirect("/login?change");
  const set = await settings();
  if (right && ![right].flat().some((r) => may(who, r, set))) forbidden();
  if (module && !set.modules[module]) forbidden();
  return { me: who, set, db: await db() };
}

type Work<T> = (tx: Tx, who: Me, set: Settings) => Promise<{ say?: string; go?: string; data?: T } | void>;

/** For actions: checks the right, saves everything or nothing, and turns problems into a sentence */
export async function save<T = unknown>(right: Right | null, module: Module | null, work: Work<T>, pin?: string): Promise<Done<T>> {
  const who = await me();
  if (!who) return { ok: false, error: "You were signed out. Please sign in again." };
  const set = await settings();
  if (right && !may(who, right, set)) return { ok: false, error: "You are not allowed to do this. Please ask the manager." };
  if (module && !set.modules[module]) return { ok: false, error: "This part is switched off in the settings." };
  try {
    // Looked at before the saving starts, so that a wrong PIN is counted although nothing is saved
    const boss = pin ? await managerPin(await db(), who.branchId, String(pin)).catch((e) => { throw e instanceof Stop ? new Stop(e.message, { ask: "pin" }) : e; }) : undefined;
    const by = boss ? { ...who, boss: { id: boss.id, name: boss.name } } : who;
    const out = await (await db()).transaction((tx) => work(tx as unknown as Tx, by, set));
    refresh();
    return { ok: true, ...out };
  } catch (e) {
    return problem(e);
  }
}

const taken: Record<string, string> = {
  branch_code: "Another branch has this code.", counter_code: "Another counter of this branch has this code.", user_name: "This username is taken.",
  category_name: "This category is there already.", product_code: "Another product has this article number.", variant_sku: "Two rows have the same SKU.",
  variant_barcode: "This barcode belongs to another product.", customer_phone: "A customer with this phone number is there already.",
  supplier_phone: "A supplier with this phone number is there already.", one_open_shift: "This person has an open shift already.",
  one_shift_at_counter: "Another shift is open at this counter.", close_day: "This day is closed already.",
};
export function problem(e: unknown): Done<never> {
  if (e instanceof Stop) return { ok: false, error: e.message, field: e.field, ask: e.ask };
  let c = e as { code?: string; constraint?: string; constraint_name?: string; cause?: unknown; digest?: string } | undefined;
  if (typeof c?.digest === "string" && c.digest.startsWith("NEXT_")) throw e;
  while (c?.cause && !c.code) c = c.cause as typeof c;
  if (c?.code === "23505") return { ok: false, error: taken[c.constraint ?? c.constraint_name ?? ""] ?? "This is there already." };
  if (c?.code === "23503") return { ok: false, error: "This is used somewhere else and cannot be removed. Switch it off instead." };
  console.error(e);
  return { ok: false, error: "This did not work. Nothing was saved. Please try once more." };
}

export async function setCookie(name: string, value: string, days: number) {
  const h = await headers();
  const secure = (h.get("x-forwarded-proto") ?? "http").split(",")[0] === "https";
  (await cookies()).set(name, value, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: days * 86400 });
}
export { sql, standard };
