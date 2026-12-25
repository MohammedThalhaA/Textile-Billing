import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { oldestFirst } from "@/lib/bill";
import { many, rs, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { dayOpen } from "./money";
import { log, moveStock, nextCode, total, variantsOf } from "./shared";

type Who = { id: number; branchId: number };
const D = t.damages, R = t.supplierReturns, L = t.supplierReturnLines;
export type DamageIn = { kind: "damaged" | "defective"; variantId: number; qty: number; reason: string; supplierId: number | null; day: string; note: string; fileId?: number | null };
/** The pieces leave the stock that can be sold, and wait in this list */
export async function noteDamage(tx: Tx, who: Who, x: DamageIn) {
  if (x.day > today()) throw new Stop("The day cannot be in the future.", { field: "day" });
  await dayOpen(tx, who.branchId, x.day);
  const v = (await variantsOf(tx, who.branchId, [x.variantId])).get(x.variantId)!;
  const [p] = await tx.select({ supplierId: t.products.supplierId }).from(t.products).where(eq(t.products.id, v.productId));
  const { no, code } = await nextCode(tx, who.branchId, "damage");
  const [row] = await tx.insert(D).values({ ...x, supplierId: x.supplierId ?? p.supplierId, no, code, branchId: who.branchId, cost: v.cost, userId: who.id }).returning();
  await moveStock(tx, who, who.branchId, { kind: "damage", ref: code, refId: row.id }, [{ variantId: x.variantId, qty: -x.qty, reason: x.reason, cost: v.cost }]);
  return { ...row, name: [v.name, v.colour, v.size].filter(Boolean).join(", ") };
}
/** "fixed": repaired, it goes back on the shelf. "written": nobody can use it, it is a loss. */
export async function settleDamage(tx: Tx, who: Who, id: number, to: "fixed" | "written") {
  const [d] = await tx.select().from(D).where(and(eq(D.id, id), eq(D.branchId, who.branchId))).for("update");
  if (!d || d.status !== "kept") throw new Stop("This piece is not in the shop any more.");
  if (to === "fixed") await moveStock(tx, who, who.branchId, { kind: "fixed", ref: d.code, refId: d.id }, [{ variantId: d.variantId, qty: d.qty, reason: "Repaired", cost: d.cost }]);
  await tx.update(D).set({ status: to }).where(eq(D.id, id));
  await log(tx, who, to === "fixed" ? "Repaired pieces" : "Wrote off pieces", d.code, `${many(d.qty, "piece")}, ${rs(d.qty * d.cost)}`);
  return d;
}

/** Credit for goods: open purchases get smaller, the oldest first. What is left is used for the next purchase. */
async function credit(tx: Tx, supplierId: number, amount: number) {
  const open = await tx.select({ id: t.purchases.id, due: t.purchases.due }).from(t.purchases).where(and(eq(t.purchases.supplierId, supplierId), eq(t.purchases.cancelled, false), gt(t.purchases.due, 0))).orderBy(asc(t.purchases.day), asc(t.purchases.id)).for("update");
  const { parts, left } = oldestFirst(open, amount);
  for (const p of parts) await tx.update(t.purchases).set({ credited: sql`${t.purchases.credited} + ${p.amount}`, due: sql`${t.purchases.due} - ${p.amount}` }).where(eq(t.purchases.id, p.id));
  if (left) await tx.update(t.suppliers).set({ advance: sql`${t.suppliers.advance} + ${left}` }).where(eq(t.suppliers.id, supplierId));
}
export type SendIn = { supplierId: number; want: "replace" | "credit"; note: string; damageIds: number[]; lines: { variantId: number; qty: number; reason: string }[] };
export async function sendBack(tx: Tx, who: Who, x: SendIn) {
  const [s] = await tx.select().from(t.suppliers).where(and(eq(t.suppliers.id, x.supplierId), eq(t.suppliers.branchId, who.branchId)));
  if (!s) throw new Stop("Choose the supplier.", { field: "supplierId" });
  const broken = x.damageIds.length ? await tx.select().from(D).where(and(eq(D.branchId, who.branchId), inArray(D.id, x.damageIds))).for("update") : [];
  if (broken.length !== new Set(x.damageIds).size || broken.some((d) => d.status !== "kept")) throw new Stop("One of the damaged pieces is not in the shop any more.");
  const good = x.lines.filter((l) => l.qty > 0), v = await variantsOf(tx, who.branchId, good.map((l) => l.variantId));
  if (!broken.length && !good.length) throw new Stop("Choose what goes back.");
  const rows = [...broken.map((d) => ({ damageId: d.id, variantId: d.variantId, qty: d.qty, reason: d.reason, cost: d.cost })), ...good.map((l) => ({ damageId: null, variantId: l.variantId, qty: l.qty, reason: l.reason || "Not needed", cost: v.get(l.variantId)!.cost }))];
  const value = total(rows.map((r) => r.qty * r.cost)), { no, code } = await nextCode(tx, who.branchId, "supplierReturn");
  const [ret] = await tx.insert(R).values({ branchId: who.branchId, no, code, supplierId: s.id, day: today(), want: x.want, status: x.want === "credit" ? "done" : "open", note: x.note, total: x.want === "credit" ? value : 0, userId: who.id }).returning();
  await tx.insert(L).values(rows.map((r) => ({ returnId: ret.id, ...r })));
  await moveStock(tx, who, who.branchId, { kind: "gone", ref: code, refId: ret.id }, good.map((l) => ({ variantId: l.variantId, qty: -l.qty, reason: `${s.name}, ${l.reason || "not needed"}` })));
  if (broken.length) await tx.update(D).set({ status: x.want === "credit" ? "settled" : "sent", supplierId: s.id }).where(inArray(D.id, broken.map((d) => d.id)));
  if (x.want === "credit") await credit(tx, s.id, value);
  await log(tx, who, "Sent goods back to a supplier", `${code}, ${s.name}`, `${many(total(rows.map((r) => r.qty)), "piece")}, ${rs(value)}`);
  return { ...ret, supplier: s.name, pieces: total(rows.map((r) => r.qty)), value };
}
async function openLine(tx: Tx, who: Who, id: number) {
  const [x] = await tx.select({ l: L, r: R }).from(L).innerJoin(R, eq(R.id, L.returnId)).where(and(eq(L.id, id), eq(R.branchId, who.branchId))).for("update");
  if (!x || x.r.status === "done") throw new Stop("This return is finished already.");
  return x;
}
const finish = async (tx: Tx, returnId: number) => {
  const all = await tx.select().from(L).where(eq(L.returnId, returnId)), done = all.every((l) => l.replaced >= l.qty);
  await tx.update(R).set({ status: done ? "done" : all.some((l) => l.replaced > 0) ? "part" : "open" }).where(eq(R.id, returnId));
  return done;
};
/** New pieces came instead of the old ones. A supplier may also send more than was claimed. */
export async function gotReplacement(tx: Tx, who: Who, x: { lineId: number; qty: number }) {
  const { l, r } = await openLine(tx, who, x.lineId);
  if (x.qty < 1) throw new Stop("Write how many pieces have come.", { field: "qty" });
  await moveStock(tx, who, who.branchId, { kind: "replaced", ref: r.code, refId: r.id }, [{ variantId: l.variantId, qty: x.qty, reason: "New pieces from the supplier", cost: l.cost }]);
  await tx.update(L).set({ replaced: sql`${L.replaced} + ${x.qty}` }).where(eq(L.id, l.id));
  if (l.damageId && l.replaced + x.qty >= l.qty) await tx.update(D).set({ status: "settled" }).where(eq(D.id, l.damageId));
  await finish(tx, r.id);
  return { ...r, more: Math.max(0, l.replaced + x.qty - l.qty) };
}
/** The supplier sends no new pieces for the rest: it comes off the bill, or it is lost */
export async function closeReturn(tx: Tx, who: Who, x: { id: number; how: "credit" | "lost" }) {
  const [r] = await tx.select().from(R).where(and(eq(R.id, x.id), eq(R.branchId, who.branchId))).for("update");
  if (!r || r.status === "done") throw new Stop("This return is finished already.");
  const rest = (await tx.select().from(L).where(eq(L.returnId, r.id))).filter((l) => l.replaced < l.qty), value = total(rest.map((l) => (l.qty - l.replaced) * l.cost));
  await tx.update(R).set({ status: "done", total: x.how === "credit" ? sql`${R.total} + ${value}` : R.total }).where(eq(R.id, r.id));
  const ids = rest.map((l) => l.damageId).filter((n) => n !== null);
  if (ids.length) await tx.update(D).set({ status: x.how === "credit" ? "settled" : "written" }).where(inArray(D.id, ids));
  if (x.how === "credit") await credit(tx, r.supplierId, value);
  await log(tx, who, "Closed a return to a supplier", r.code, x.how === "credit" ? `${rs(value)} comes off the bill` : `${rs(value)} is lost`);
  return { ...r, value };
}

/* ---------- Reading ---------- */
const piece = { variantId: t.variants.id, name: t.products.name, code: t.products.code, size: t.variants.size, colour: t.variants.colour, art: t.products.art, photoId: t.products.photoId };
export async function damageList(db: DB, branchId: number, x: { only?: string; from?: string; limit?: number } = {}) {
  const rows = await db.select({ d: D, item: piece, supplier: t.suppliers.name, who: t.users.name }).from(D).innerJoin(t.variants, eq(t.variants.id, D.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).leftJoin(t.suppliers, eq(t.suppliers.id, D.supplierId)).leftJoin(t.users, eq(t.users.id, D.userId))
    .where(and(eq(D.branchId, branchId), x.only === "kept" ? eq(D.status, "kept") : undefined)).orderBy(desc(D.id)).limit(x.limit ?? 60);
  return rows.map(({ d, item, ...r }) => ({ ...item, article: item.code, photo: item.photoId, ...d, ...r }));
}
export async function supplierReturnList(db: DB, branchId: number, limit = 60) {
  const rows = await db.select({ l: L, r: R, item: piece, supplier: t.suppliers.name }).from(L).innerJoin(R, eq(R.id, L.returnId)).innerJoin(t.variants, eq(t.variants.id, L.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).innerJoin(t.suppliers, eq(t.suppliers.id, R.supplierId)).where(eq(R.branchId, branchId)).orderBy(desc(R.id), asc(L.id)).limit(limit);
  return rows.map(({ l, r, item, supplier }) => ({ ...item, article: item.code, ...l, ret: r, supplier }));
}
