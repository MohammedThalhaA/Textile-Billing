import { and, asc, desc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { rs, showDay, today } from "@/lib/format";
import type { Way } from "@/lib/prices";
import { Stop } from "@/lib/stop";
import { addPayment, dayOpen, drawerOf } from "./money";
import { lotFor, stepBack } from "./products";
import { log, moveStock, nextCode, total, variantsOf } from "./shared";

type Who = { id: number; branchId: number };
export type SupplierIn = { id: number | null; name: string; phone: string; email: string; address: string; limit: number; note: string; active: boolean; opening?: number };

export async function saveSupplier(tx: Tx, who: Who, { id, opening = 0, ...x }: SupplierIn) {
  if (id) {
    const [s] = await tx.update(t.suppliers).set(x).where(and(eq(t.suppliers.id, id), eq(t.suppliers.branchId, who.branchId))).returning();
    if (!s) throw new Stop("This supplier is not there any more.");
    await log(tx, who, "Changed a supplier", s.name);
    return s;
  }
  const [s] = await tx.insert(t.suppliers).values({ ...x, branchId: who.branchId }).returning();
  if (opening > 0) {
    const { no, code } = await nextCode(tx, who.branchId, "opening");
    await tx.insert(t.purchases).values({ branchId: who.branchId, no, code, supplierId: s.id, invoice: "From before", invoiceDay: today(), day: today(), opening: true, goods: opening, total: opening, due: opening, userId: who.id });
  }
  await log(tx, who, "Added a supplier", s.name);
  return s;
}

// Names of tables are written out inside a question in a question: otherwise "id" would mean the inner table
export const owed = sql<number>`coalesce((select sum(p.due) from purchases p where p.supplier_id = suppliers.id and not p.cancelled), 0)::float8`.mapWith(Number);
export const supplierList = (db: DB, branchId: number, q = "", all = false) =>
  db.select({ id: t.suppliers.id, name: t.suppliers.name, phone: t.suppliers.phone, email: t.suppliers.email, address: t.suppliers.address, limit: t.suppliers.limit, note: t.suppliers.note, active: t.suppliers.active, advance: t.suppliers.advance, due: owed }).from(t.suppliers)
    .where(and(eq(t.suppliers.branchId, branchId), all ? undefined : eq(t.suppliers.active, true), q ? or(ilike(t.suppliers.name, `%${q}%`), ilike(t.suppliers.phone, `%${q}%`)) : undefined)).orderBy(asc(t.suppliers.name));

export type Entry = { key: string; day: string; at: Date; what: string; small: string; href?: string; state?: "ok" | "due" | "late" | "off"; word?: string; plus: number; minus: number; after: number };
/** Everything between the shop and one supplier, oldest first, with what is open after each step */
export async function supplierLedger(db: DB, supplierId: number): Promise<Entry[]> {
  const [bought, paid, back] = await Promise.all([
    db.select().from(t.purchases).where(eq(t.purchases.supplierId, supplierId)),
    db.select().from(t.payments).where(and(eq(t.payments.supplierId, supplierId), eq(t.payments.kind, "supplier"), eq(t.payments.void, false))),
    db.select().from(t.supplierReturns).where(and(eq(t.supplierReturns.supplierId, supplierId), gt(t.supplierReturns.total, 0))),
  ]);
  const list: Omit<Entry, "after">[] = [
    ...bought.map((p) => ({ key: `b${p.id}`, day: p.day, at: p.at, what: p.opening ? "Open from before" : `Purchase ${p.code}`, small: p.opening ? "" : `Their bill ${p.invoice}`, href: p.opening ? undefined : `/purchases?id=${p.id}`, state: (p.cancelled ? "off" : p.due ? "due" : "ok") as Entry["state"], word: p.cancelled ? "Cancelled" : !p.due ? "Paid" : p.paid ? "Part paid" : "To pay", plus: p.cancelled ? 0 : p.total, minus: 0 })),
    ...paid.map((p) => ({ key: `p${p.id}`, day: p.day, at: p.at, what: `Payment ${p.code}`, small: [p.mode === "upi" ? "UPI" : p.mode[0].toUpperCase() + p.mode.slice(1), p.ref].filter(Boolean).join(", "), plus: 0, minus: p.amount })),
    ...back.map((r) => ({ key: `r${r.id}`, day: r.day, at: r.at, what: `Went back ${r.code}`, small: r.note, plus: 0, minus: r.total })),
  ];
  list.sort((a, b) => a.day.localeCompare(b.day) || a.at.getTime() - b.at.getTime());
  let after = 0;
  return list.map((e) => ({ ...e, after: (after += e.plus - e.minus) }));
}

/** Everybody the shop still has to pay, the oldest bill first */
export async function supplierDues(db: DB, branchId: number) {
  const p = t.purchases, due = sql<number>`sum(${p.due})::float8`.mapWith(Number), oldest = sql<string>`min(${p.invoiceDay})::text`;
  return db.select({ id: t.suppliers.id, name: t.suppliers.name, phone: t.suppliers.phone, papers: sql<number>`count(*)::int`, oldest, due }).from(p).innerJoin(t.suppliers, eq(t.suppliers.id, p.supplierId)).where(and(eq(p.branchId, branchId), eq(p.cancelled, false), sql`${p.due} > 0`)).groupBy(t.suppliers.id).orderBy(oldest);
}

/** Money that suppliers hold for the shop: advances, and goods that went back after they were paid */
export const supplierCredit = async (db: DB, branchId: number) => (await db.select({ sum: sql<number>`coalesce(sum(${t.suppliers.advance}), 0)::float8`.mapWith(Number) }).from(t.suppliers).where(eq(t.suppliers.branchId, branchId)))[0].sum;

/* ---------- Purchases ---------- */
export type PurchaseLineIn = { variantId: number; billed: number; received: number; rate: number; off: number; price: number };
export type PurchaseIn = { supplierId: number; invoice: string; invoiceDay: string; day: string; lines: PurchaseLineIn[]; off: number; other: number; note: string; fileId?: number | null; paid: number; mode: string; ref: string; drawer: boolean; /** Pieces at another price than those in the shop */ prices?: Way };
export async function createPurchase(tx: Tx, who: Who, x: PurchaseIn) {
  const b = who.branchId;
  const [s] = await tx.select().from(t.suppliers).where(and(eq(t.suppliers.id, x.supplierId), eq(t.suppliers.branchId, b)));
  if (!s) throw new Stop("Choose the supplier.", { field: "supplierId" });
  if (!x.invoice) throw new Stop("The bill number of the supplier is missing.", { field: "invoice" });
  if (x.invoiceDay > today()) throw new Stop("The bill date of the supplier cannot be in the future.", { field: "invoiceDay" });
  if (x.day < x.invoiceDay) throw new Stop("The goods cannot come in before the bill was written.", { field: "day" });
  if (x.day > today()) throw new Stop("The purchase date cannot be in the future.", { field: "day" });
  const lines = x.lines.filter((l) => l.received > 0 || l.billed > 0);
  if (!lines.length) throw new Stop("Add at least one item with its pieces.");
  const [twice] = await tx.select({ code: t.purchases.code, day: t.purchases.day }).from(t.purchases).where(and(eq(t.purchases.supplierId, s.id), eq(t.purchases.cancelled, false), sql`lower(${t.purchases.invoice}) = ${x.invoice.toLowerCase()}`));
  if (twice) throw new Stop(`Bill ${x.invoice} of ${s.name} is in already: ${twice.code} of ${showDay(twice.day)}.`, { field: "invoice" });

  const v = await variantsOf(tx, b, lines.map((l) => l.variantId));
  const rows = lines.map((l) => {
    const i = v.get(l.variantId)!, what = [i.name, i.colour, i.size].filter(Boolean).join(", ");
    if (l.rate <= 0) throw new Stop(`${what}: the buying price is missing.`);
    if (l.off < 0 || l.off > l.billed * l.rate) throw new Stop(`${what}: the discount is more than the amount.`);
    return { variantId: l.variantId, productId: i.productId, name: i.name, size: i.size, colour: i.colour, billed: l.billed, received: l.received, rate: l.rate, off: l.off, total: l.billed * l.rate - l.off, price: l.price || i.price };
  });
  const goods = total(rows.map((r) => r.total));
  if (x.off > goods) throw new Stop("The discount is more than the goods.", { field: "off" });
  const sum = goods - x.off + x.other;
  if (x.paid > sum) throw new Stop(`Not more than the total of ${rs(sum)} can be paid.`, { field: "paid" });

  const { no, code } = await nextCode(tx, b, "purchase");
  const [p] = await tx.insert(t.purchases).values({ branchId: b, no, code, supplierId: s.id, invoice: x.invoice, invoiceDay: x.invoiceDay, day: x.day, goods, off: x.off, other: x.other, total: sum, due: sum, note: x.note, fileId: x.fileId, userId: who.id }).returning();
  const came = new Map<number, number>(), way = x.prices ?? "all";
  let fresh = 0;
  for (const r of rows) {
    // Billed, but nothing has come: the pieces in the shop keep their price
    if (!r.received && way !== "all") continue;
    // What a piece really cost, after every discount
    const cost = r.billed ? Math.round((r.total - (goods ? (x.off * r.total) / goods : 0)) / r.billed) : 0;
    const lot = await lotFor(tx, who, r.variantId, { rate: r.rate, cost, price: r.price }, came, way);
    if (lot.fresh) fresh++;
    r.variantId = lot.id;
    came.set(lot.id, (came.get(lot.id) ?? 0) + r.received);
  }
  await tx.insert(t.purchaseLines).values(rows.map(({ productId: _, ...r }) => ({ purchaseId: p.id, ...r })));
  await moveStock(tx, who, b, { kind: "purchase", ref: code, refId: p.id }, [...came].map(([variantId, qty]) => ({ variantId, qty, reason: `${s.name}, ${x.invoice}` })));
  // What was ordered has come, or a part of it
  for (const [variantId, qty] of came) await tx.update(t.variants).set({ ordered: sql`greatest(0, ${t.variants.ordered} - ${qty})` }).where(and(eq(t.variants.id, variantId), gt(t.variants.ordered, 0)));
  const products = [...new Set(rows.map((r) => r.productId))];
  await tx.update(t.products).set({ bought: x.day, supplierId: sql`coalesce(${t.products.supplierId}, ${s.id})`, active: true }).where(inArray(t.products.id, products));
  let due = sum;
  if (x.paid > 0) {
    await dayOpen(tx, b);
    await addPayment(tx, who, { dir: "out", kind: "supplier", mode: x.mode, amount: x.paid, ref: x.ref, supplierId: s.id, shiftId: await drawerOf(tx, who, x), to: [{ purchaseId: p.id, amount: x.paid }] });
    due -= x.paid;
  }
  // Credit from goods that went back is used first
  const credit = Math.min(s.advance, due);
  if (credit > 0) await tx.update(t.suppliers).set({ advance: sql`${t.suppliers.advance} - ${credit}` }).where(eq(t.suppliers.id, s.id));
  if (due !== sum || credit) await tx.update(t.purchases).set({ paid: x.paid, credited: credit, due: due - credit }).where(eq(t.purchases.id, p.id));
  await log(tx, who, "New purchase", code, `${s.name}, ${rs(sum)}`);
  return { ...p, paid: x.paid, credited: credit, due: due - credit, supplier: s.name, pieces: total(rows.map((r) => r.received)), fresh };
}

/** Why a purchase cannot be cancelled any more, or null when it can */
export async function whyNotCancel(tx: DB, p: { id: number; cancelled: boolean; opening: boolean; credited: number }): Promise<string | null> {
  if (p.cancelled) return "This purchase was cancelled.";
  const [pay] = await tx.select({ code: t.payments.code }).from(t.allocations).innerJoin(t.payments, eq(t.payments.id, t.allocations.paymentId)).where(and(eq(t.allocations.purchaseId, p.id), eq(t.payments.void, false))).limit(1);
  if (pay) return `This purchase cannot be cancelled now: payment ${pay.code} stands against it.`;
  if (p.opening) return null;
  // The pieces that were there before are sold first
  const [sold] = await tx.select({ name: t.products.name, size: t.variants.size }).from(t.moves).innerJoin(t.variants, eq(t.variants.id, t.moves.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId))
    .where(and(eq(t.moves.kind, "purchase"), eq(t.moves.refId, p.id), sql`(greatest(${t.moves.before}, 0) < (select coalesce(-sum(m.qty), 0) from moves m where m.variant_id = moves.variant_id and m.id > moves.id and m.qty < 0) or ${t.variants.stock} < ${t.moves.qty})`)).limit(1);
  if (sold) return `This purchase cannot be cancelled now: some pieces of ${sold.name}${sold.size ? `, ${sold.size}` : ""} are sold already.`;
  return null;
}
export async function cancelPurchase(tx: Tx, who: Who, id: number) {
  const [p] = await tx.select().from(t.purchases).where(and(eq(t.purchases.id, id), eq(t.purchases.branchId, who.branchId))).for("update");
  if (!p) throw new Stop("This purchase is not there any more.");
  const why = await whyNotCancel(tx, p);
  if (why) throw new Stop(why);
  const moved = await tx.select({ variantId: t.moves.variantId, qty: t.moves.qty }).from(t.moves).where(and(eq(t.moves.kind, "purchase"), eq(t.moves.refId, id)));
  await moveStock(tx, who, who.branchId, { kind: "cancel", ref: p.code, refId: id }, moved.map((m) => ({ variantId: m.variantId, qty: -m.qty })));
  await stepBack(tx, moved.map((m) => m.variantId));
  await tx.update(t.purchases).set({ cancelled: true, due: 0, credited: 0 }).where(eq(t.purchases.id, id));
  // The credit that was used for it can be used once more
  if (p.credited) await tx.update(t.suppliers).set({ advance: sql`${t.suppliers.advance} + ${p.credited}` }).where(eq(t.suppliers.id, p.supplierId));
  await log(tx, who, "Cancelled a purchase", p.code);
  return p;
}

export async function purchaseList(db: DB, branchId: number, x: { q?: string; supplierId?: number; only?: string; page?: number; size?: number }) {
  const size = x.size ?? 25, page = Math.max(1, x.page ?? 1), l = `%${(x.q ?? "").replace(/[%_\\]/g, "\\$&")}%`;
  const rows = await db.select({ p: t.purchases, supplier: t.suppliers.name, all: sql<number>`(count(*) over())::int` }).from(t.purchases).innerJoin(t.suppliers, eq(t.suppliers.id, t.purchases.supplierId))
    .where(and(eq(t.purchases.branchId, branchId), eq(t.purchases.opening, false), x.q ? or(ilike(t.purchases.code, l), ilike(t.purchases.invoice, l), ilike(t.suppliers.name, l)) : undefined, x.supplierId ? eq(t.purchases.supplierId, x.supplierId) : undefined, x.only === "open" ? gt(t.purchases.due, 0) : x.only === "cancelled" ? eq(t.purchases.cancelled, true) : undefined))
    .orderBy(desc(t.purchases.day), desc(t.purchases.id)).limit(size).offset((page - 1) * size);
  return { rows: rows.map((r) => ({ ...r.p, supplier: r.supplier })), all: rows[0]?.all ?? 0, page, size };
}
export async function purchaseOf(db: DB, branchId: number, id: number) {
  const [p] = await db.select({ p: t.purchases, supplier: t.suppliers.name, who: t.users.name }).from(t.purchases).innerJoin(t.suppliers, eq(t.suppliers.id, t.purchases.supplierId)).leftJoin(t.users, eq(t.users.id, t.purchases.userId)).where(and(eq(t.purchases.id, id), eq(t.purchases.branchId, branchId)));
  if (!p) return null;
  const [lines, pays] = await Promise.all([
    db.select({ l: t.purchaseLines, art: t.products.art, photoId: t.products.photoId, code: t.products.code }).from(t.purchaseLines).innerJoin(t.variants, eq(t.variants.id, t.purchaseLines.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.purchaseLines.purchaseId, id)).orderBy(asc(t.purchaseLines.id)),
    db.select({ day: t.payments.day, code: t.payments.code, mode: t.payments.mode, ref: t.payments.ref, amount: t.allocations.amount }).from(t.allocations).innerJoin(t.payments, eq(t.payments.id, t.allocations.paymentId)).where(and(eq(t.allocations.purchaseId, id), eq(t.payments.void, false))).orderBy(asc(t.payments.id)),
  ]);
  return { ...p.p, supplier: p.supplier, who: p.who, lines: lines.map((r) => ({ ...r.l, art: r.art, photoId: r.photoId, code: r.code })), pays, why: await whyNotCancel(db, p.p) };
}
