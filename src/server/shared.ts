import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { standard, type Settings } from "@/lib/rules";
import { Stop } from "@/lib/stop";

export async function readSettings(db: DB): Promise<Settings> {
  const rows = await db.select().from(t.settings);
  const kept = Object.fromEntries(rows.map((r) => [r.key, r.value as object]));
  const out = Object.fromEntries(Object.entries(standard).map(([k, v]) => [k, { ...v, ...kept[k] }])) as Settings;
  return out;
}
export async function writeSettings<K extends keyof Settings>(tx: Tx, key: K, value: Partial<Settings[K]>) {
  const now = (await readSettings(tx))[key];
  const next = { ...now, ...value };
  await tx.insert(t.settings).values({ key, value: next }).onConflictDoUpdate({ target: t.settings.key, set: { value: next } });
}

/** Money or goods must not count twice when the internet breaks off: the same form with the same key is saved only once */
export async function once(tx: Tx, from: FormData | string | undefined) {
  const key = from instanceof FormData ? from.get("once") : from;
  if (typeof key !== "string" || !/^[a-z0-9]{8,60}$/.test(key)) return;
  await tx.delete(t.sent).where(lt(t.sent.at, sql`now() - interval '3 days'`));
  const [first] = await tx.insert(t.sent).values({ key }).onConflictDoNothing().returning({ key: t.sent.key });
  if (!first) throw new Stop("This was saved already, only the answer got lost on the way. Please look at the list.", { ask: "saved" });
}

/** The next number of a branch: bills, returns, purchases and so on, each on its own, without gaps */
export async function nextNo(tx: Tx, branchId: number, kind: string): Promise<number> {
  const [r] = await tx
    .insert(t.series)
    .values({ branchId, kind, next: 2 })
    .onConflictDoUpdate({ target: [t.series.branchId, t.series.kind], set: { next: sql`${t.series.next} + 1` } })
    .returning({ next: t.series.next });
  return r.next - 1;
}
const letters: Record<string, string> = {
  bill: "", wholesale: "W", return: "R", receipt: "RC", voucher: "PV", purchase: "P", expense: "EX", count: "C", damage: "D", supplierReturn: "SR", shift: "S", refund: "RF", opening: "OB", transfer: "TR", quote: "Q",
};
/** SM-1042, SM-W-114 */
export async function nextCode(tx: Tx, branchId: number, kind: string) {
  const [b] = await tx.select({ code: t.branches.code }).from(t.branches).where(eq(t.branches.id, branchId));
  const no = await nextNo(tx, branchId, kind);
  const mark = letters[kind] ?? "";
  return { no, code: [b.code, mark, String(no).padStart(4, "0")].filter(Boolean).join("-") };
}

export async function log(tx: Tx, who: { id: number; branchId: number }, action: string, about = "", detail = "") {
  await tx.insert(t.audit).values({ branchId: who.branchId, userId: who.id, action, about, detail });
}

export type Change = { variantId: number; qty: number; reason?: string; cost?: number };
/**
 * The only place where a stock number changes. Each change leaves one row in the ledger.
 * allowBelow is for shops that sell although the number says zero.
 */
export async function moveStock(
  tx: Tx,
  who: { id: number },
  branchId: number,
  about: { kind: string; ref?: string; refId?: number; allowBelow?: boolean },
  changes: Change[],
) {
  // Always in the same order, so that two counters never wait for each other
  const list = changes.filter((c) => c.qty !== 0).sort((a, b) => a.variantId - b.variantId);
  for (const c of list) {
    const [now] = await tx
      .update(t.variants)
      // Pieces of a former price are out of sight as soon as the last one is gone, and back when one comes back
      .set({ stock: sql`${t.variants.stock} + ${c.qty}`, active: sql`case when ${t.variants.old} then ${t.variants.stock} + ${c.qty} <> 0 else ${t.variants.active} end` })
      .where(and(eq(t.variants.id, c.variantId), eq(t.variants.branchId, branchId)))
      .returning({ stock: t.variants.stock, cost: t.variants.cost, size: t.variants.size, colour: t.variants.colour, productId: t.variants.productId });
    if (!now) throw new Stop("One of the products does not belong to this branch.");
    if (now.stock < 0 && c.qty < 0 && !about.allowBelow) {
      const [p] = await tx.select({ name: t.products.name }).from(t.products).where(eq(t.products.id, now.productId));
      const left = now.stock - c.qty;
      const what = [p.name, now.colour, now.size].filter(Boolean).join(", ");
      throw new Stop(left > 0 ? `Only ${left} left of ${what}.` : `${what} is out of stock.`);
    }
    await tx.insert(t.moves).values({
      branchId, variantId: c.variantId, qty: c.qty, before: now.stock - c.qty, after: now.stock, kind: about.kind, ref: about.ref ?? "", refId: about.refId,
      reason: c.reason ?? "", cost: c.cost ?? now.cost, userId: who.id,
    });
  }
}

/** Gives back the rows of this branch, and stops when one of them belongs to another */
export async function variantsOf(tx: Tx, branchId: number, ids: number[]) {
  const all = [...new Set(ids)];
  if (!all.length) return new Map<number, never>();
  const rows = await tx
    .select({
      id: t.variants.id, productId: t.variants.productId, size: t.variants.size, colour: t.variants.colour, sku: t.variants.sku, cost: t.variants.cost, price: t.variants.price,
      mrp: t.variants.mrp, wholesale: t.variants.wholesale, wholesaleMin: t.variants.wholesaleMin, stock: t.variants.stock, name: t.products.name, code: t.products.code, offer: t.products.offer,
      categoryId: t.products.categoryId, subcategoryId: t.products.subcategoryId, active: t.products.active, supplierId: t.products.supplierId,
    })
    .from(t.variants)
    .innerJoin(t.products, eq(t.products.id, t.variants.productId))
    .where(and(eq(t.variants.branchId, branchId), inArray(t.variants.id, all)));
  if (rows.length !== all.length) throw new Stop("One of the products is not there any more. Please search it again.");
  return new Map(rows.map((r) => [r.id, r]));
}
export type VariantRow = Awaited<ReturnType<typeof variantsOf>> extends Map<number, infer V> ? V : never;

export const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** Shares an amount over the lines in whole paise. The parts always add up to the amount. */
export function share(amount: number, weights: number[]) {
  const all = total(weights);
  if (!all) return weights.map(() => 0);
  let left = amount, rest = all;
  return weights.map((w) => {
    const part = rest ? Math.round((left * w) / rest) : 0;
    left -= part;
    rest -= w;
    return part;
  });
}
export const sumOf = (column: unknown) => sql<number>`coalesce(sum(${column}), 0)::float8`.mapWith(Number);
