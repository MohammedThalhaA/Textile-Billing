import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { t, type DB, type Tx } from "@/db";
import { many, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { addSize, ensureCategory, lotFor, saveProduct } from "./products";
import { log, moveStock, nextCode, total, variantsOf } from "./shared";

/* Stock that goes from one branch to another: made, sent, received. Each branch has its own products,
   so on arrival every piece finds its own article there, or becomes a new one after somebody has looked at the price. */
type Who = { id: number; branchId: number; name?: string };
const T = t.transfers, L = t.transferLines;
export type TransferIn = { id?: number | null; toId: number; note: string; lines: { variantId: number; qty: number }[]; send: boolean };
export async function saveTransfer(tx: Tx, who: Who, x: TransferIn) {
  const [to] = await tx.select().from(t.branches).where(and(eq(t.branches.id, x.toId), eq(t.branches.active, true)));
  if (!to || to.id === who.branchId) throw new Stop("Choose the other branch.", { field: "toId" });
  const lines = x.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new Stop("Add at least one piece.");
  if (new Set(lines.map((l) => l.variantId)).size !== lines.length) throw new Stop("The same size is there twice.");
  const v = await variantsOf(tx, who.branchId, lines.map((l) => l.variantId));
  let row;
  if (x.id) {
    const [old] = await tx.select().from(T).where(and(eq(T.id, x.id), eq(T.fromId, who.branchId))).for("update");
    if (!old || old.status !== "draft") throw new Stop("This transfer was sent already.");
    [row] = await tx.update(T).set({ toId: to.id, note: x.note }).where(eq(T.id, old.id)).returning();
    await tx.delete(L).where(eq(L.transferId, old.id));
  } else [row] = await tx.insert(T).values({ ...(await nextCode(tx, who.branchId, "transfer")), fromId: who.branchId, toId: to.id, day: today(), note: x.note, userId: who.id }).returning();
  await tx.insert(L).values(lines.map((l) => ({ transferId: row.id, variantId: l.variantId, qty: l.qty, cost: v.get(l.variantId)!.cost })));
  if (x.send) await sendTransfer(tx, who, row.id);
  return { ...row, to: to.name, pieces: total(lines.map((l) => l.qty)) };
}
async function lock(tx: Tx, id: number) {
  const [row] = await tx.select().from(T).where(eq(T.id, id)).for("update");
  if (!row) throw new Stop("This transfer is not there any more.");
  return row;
}
export async function sendTransfer(tx: Tx, who: Who, id: number) {
  const row = await lock(tx, id);
  if (row.fromId !== who.branchId) throw new Stop("Only the branch that sends it can do this.");
  if (row.status !== "draft") throw new Stop("This transfer was sent already.");
  const lines = await tx.select().from(L).where(eq(L.transferId, id)), [to] = await tx.select({ name: t.branches.name }).from(t.branches).where(eq(t.branches.id, row.toId));
  await moveStock(tx, who, row.fromId, { kind: "sent", ref: row.code, refId: id }, lines.map((l) => ({ variantId: l.variantId, qty: -l.qty, reason: `To ${to.name}`, cost: l.cost })));
  await tx.update(T).set({ status: "transit", sentAt: new Date(), sentBy: who.id }).where(eq(T.id, id));
  await log(tx, who, "Sent stock to a branch", row.code, `${many(total(lines.map((l) => l.qty)), "piece")} to ${to.name}`);
  return { ...row, to: to.name };
}
export async function cancelTransfer(tx: Tx, who: Who, id: number) {
  const row = await lock(tx, id);
  if (row.fromId !== who.branchId) throw new Stop("Only the branch that sends it can cancel it.");
  if (row.status === "done") throw new Stop("It was received already. Send the pieces back with a new transfer.");
  if (row.status === "cancelled") throw new Stop("This transfer is cancelled already.");
  if (row.status === "transit") {
    const lines = await tx.select().from(L).where(eq(L.transferId, id));
    await moveStock(tx, who, row.fromId, { kind: "back", ref: row.code, refId: id }, lines.map((l) => ({ variantId: l.variantId, qty: l.qty, reason: "Transfer cancelled", cost: l.cost })));
  }
  await tx.update(T).set({ status: "cancelled", doneAt: new Date(), doneBy: who.id }).where(eq(T.id, id));
  await log(tx, who, "Cancelled a transfer", row.code);
  return row;
}

const lineCols = { id: L.id, variantId: L.variantId, qty: L.qty, received: L.received, reason: L.reason, cost: L.cost, toVariantId: L.toVariantId, productId: t.products.id, name: t.products.name, code: t.products.code, size: t.variants.size, colour: t.variants.colour, barcode: t.variants.barcode, stock: t.variants.stock, price: t.variants.price, mrp: t.variants.mrp, wholesale: t.variants.wholesale, reorder: t.variants.reorder, art: t.products.art, photoId: t.products.photoId, unit: t.products.unit };
const linesOf = (db: DB, id: number) => db.select(lineCols).from(L).innerJoin(t.variants, eq(t.variants.id, L.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(L.transferId, id)).orderBy(asc(t.products.name), asc(t.products.id), asc(t.variants.sort), asc(t.variants.old), asc(t.variants.id));
export type Place = { place: "here" | "size" | "new"; toProductId: number | null; toVariantId: number | null; there: string };
/** Which article of the other branch a piece is: the one it became the last time, else the same article number and name */
export async function placesOf(db: DB, toId: number, lines: { variantId: number; productId: number; name: string; code: string; size: string; colour: string }[]): Promise<Map<number, Place>> {
  const out = new Map<number, Place>(), ids = [...new Set(lines.map((l) => l.productId))];
  if (!ids.length) return out;
  const a = alias(t.variants, "a"), b = alias(t.variants, "b");
  const [there, before] = await Promise.all([
    db.select({ id: t.products.id, code: t.products.code, name: t.products.name }).from(t.products).where(and(eq(t.products.branchId, toId), inArray(sql`lower(${t.products.code})`, [...new Set(lines.map((l) => l.code.toLowerCase()))]))),
    db.select({ ap: a.productId, ab: a.branchId, bp: b.productId, bb: b.branchId }).from(L).innerJoin(a, eq(a.id, L.variantId)).innerJoin(b, eq(b.id, L.toVariantId)).where(or(and(inArray(a.productId, ids), eq(b.branchId, toId)), and(inArray(b.productId, ids), eq(a.branchId, toId)))).orderBy(asc(L.id)),
  ]);
  const twin = new Map<number, number>();
  for (const l of lines) {
    const same = there.find((p) => p.code.toLowerCase() === l.code.toLowerCase() && p.name.trim().toLowerCase() === l.name.trim().toLowerCase());
    if (same) twin.set(l.productId, same.id);
  }
  for (const x of before) { if (ids.includes(x.ap) && x.bb === toId) twin.set(x.ap, x.bp); else if (ids.includes(x.bp) && x.ab === toId) twin.set(x.bp, x.ap); }
  const sizes = twin.size ? await db.select({ id: t.variants.id, productId: t.variants.productId, size: t.variants.size, colour: t.variants.colour, name: t.products.name }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(inArray(t.variants.productId, [...twin.values()])).orderBy(asc(t.variants.old), desc(t.variants.active), asc(t.variants.id)) : [];
  const eqText = (m: string, n: string) => m.trim().toLowerCase() === n.trim().toLowerCase();
  for (const l of lines) {
    const p = twin.get(l.productId) ?? null, all = sizes.filter((s) => s.productId === p), v = all.find((s) => eqText(s.size, l.size) && eqText(s.colour, l.colour));
    out.set(l.variantId, { place: v ? "here" : p && all.length ? "size" : "new", toProductId: all.length ? p : null, toVariantId: v?.id ?? null, there: all[0]?.name ?? "" });
  }
  return out;
}

export type ReceiveIn = { id: number; lines: { id: number; received: number; reason: string; cost?: number; price?: number; mrp?: number }[] };
export async function receiveTransfer(tx: Tx, who: Who, x: ReceiveIn) {
  const row = await lock(tx, x.id);
  if (row.toId !== who.branchId) throw new Stop("Only the branch that gets it can receive it.");
  if (row.status !== "transit") throw new Stop(row.status === "done" ? "This transfer is in the stock already." : row.status === "draft" ? "This transfer was not sent yet." : "This transfer was cancelled.");
  const lines = await linesOf(tx, row.id), places = await placesOf(tx, row.toId, lines), given = new Map(x.lines.map((l) => [l.id, l]));
  const what = (l: (typeof lines)[number]) => [l.name, l.colour, l.size].filter(Boolean).join(", ");
  const came = lines.map((l) => {
    const g = given.get(l.id);
    if (!g) throw new Stop(`Write how many pieces of ${what(l)} have come.`);
    if (g.received < 0 || g.received > l.qty) throw new Stop(`${what(l)}: only ${many(l.qty, "piece")} ${l.qty === 1 ? "was" : "were"} sent.`);
    if (g.received < l.qty && !g.reason) throw new Stop(`${what(l)}: ${many(l.qty - g.received, "piece")} missing. Choose why.`);
    return { l, g, at: places.get(l.variantId)! };
  });
  // New articles and sizes first, one article with all its sizes at once
  const target = new Map<number, number>(), coming = new Map<number, number>();
  type Came = (typeof came)[number];
  // The same size at two prices: the second one gets a barcode of its own here as well
  const sizeKey = (c: Came) => `${c.l.productId}|${c.l.colour}|${c.l.size}`.toLowerCase(), first = new Map<string, number>();
  const reached = (c: Came, id: number) => { target.set(c.l.variantId, id); if (!first.has(sizeKey(c))) first.set(sizeKey(c), id); coming.set(id, (coming.get(id) ?? 0) + c.g.received); };
  const beside = async (c: Came) => { const cost = c.g.cost ?? c.l.cost; reached(c, (await lotFor(tx, who, first.get(sizeKey(c))!, { rate: cost, cost, price: c.g.price!, mrp: c.g.mrp, wholesale: c.l.wholesale }, coming, "own")).id); };
  for (const c of came) if (c.at.toVariantId) target.set(c.l.variantId, c.at.toVariantId);
  const fresh = came.filter((c) => c.g.received > 0 && c.at.place !== "here");
  for (const c of fresh) if (!c.g.price || c.g.price <= 0) throw new Stop(`${what(c.l)} is new here. Write its selling price.`);
  for (const productId of [...new Set(fresh.filter((c) => c.at.place === "new").map((c) => c.l.productId))]) {
    const all = fresh.filter((c) => c.l.productId === productId), mine = all.filter((c, i) => all.findIndex((o) => sizeKey(o) === sizeKey(c)) === i);
    const [p] = await tx.select().from(t.products).where(eq(t.products.id, productId)), cats = await tx.select().from(t.categories).where(inArray(t.categories.id, [p.categoryId ?? 0, p.subcategoryId ?? 0]));
    const main = cats.find((c) => c.id === p.categoryId), sub = cats.find((c) => c.id === p.subcategoryId), categoryId = await ensureCategory(tx, row.toId, main?.name ?? "Other");
    const [taken] = await tx.select({ id: t.products.id }).from(t.products).where(and(eq(t.products.branchId, row.toId), sql`lower(${t.products.code}) = ${p.code.toLowerCase()}`));
    const made = await saveProduct(tx, who, {
      name: p.name, code: taken ? "" : p.code, categoryId, subcategoryId: sub ? await ensureCategory(tx, row.toId, sub.name, categoryId) : null, brand: p.brand, fabric: p.fabric, pattern: p.pattern, fit: p.fit, unit: p.unit, description: p.description, offer: 0, supplierId: null, photoId: p.photoId ?? undefined,
      variants: mine.map((c) => ({ size: c.l.size, colour: c.l.colour, sku: "", barcode: "", cost: c.g.cost ?? c.l.cost, price: c.g.price!, mrp: c.g.mrp || c.g.price!, wholesale: c.l.wholesale, reorder: c.l.reorder, opening: 0 })),
    } as Parameters<typeof saveProduct>[2]);
    const sizes = await tx.select({ id: t.variants.id, size: t.variants.size, colour: t.variants.colour }).from(t.variants).where(eq(t.variants.productId, made.id));
    for (const c of mine) reached(c, sizes.find((s) => s.size === c.l.size && s.colour === c.l.colour)!.id);
    for (const c of all) if (!mine.includes(c)) await beside(c);
  }
  for (const c of fresh.filter((c) => c.at.place === "size")) if (first.has(sizeKey(c))) await beside(c); else reached(c, (await addSize(tx, who, c.at.toProductId!, { size: c.l.size, colour: c.l.colour, cost: c.g.cost ?? c.l.cost, price: c.g.price!, mrp: c.g.mrp || c.g.price!, wholesale: c.l.wholesale, reorder: c.l.reorder })).id);
  const [from] = await tx.select({ name: t.branches.name }).from(t.branches).where(eq(t.branches.id, row.fromId));
  const on = [...new Set([...target.values()])];
  if (on.length) { await tx.update(t.variants).set({ active: true }).where(inArray(t.variants.id, on)); await tx.update(t.products).set({ active: true }).where(inArray(t.products.id, tx.select({ id: t.variants.productId }).from(t.variants).where(inArray(t.variants.id, on)))); }
  await moveStock(tx, who, row.toId, { kind: "came", ref: row.code, refId: row.id }, came.filter((c) => c.g.received > 0).map((c) => ({ variantId: target.get(c.l.variantId)!, qty: c.g.received, reason: `From ${from.name}`, cost: c.g.cost ?? c.l.cost })));
  // What never left the other shop goes back into its stock
  const stayed = came.filter((c) => c.g.received < c.l.qty && c.g.reason === "Stayed in the other branch");
  await moveStock(tx, who, row.fromId, { kind: "back", ref: row.code, refId: row.id }, stayed.map((c) => ({ variantId: c.l.variantId, qty: c.l.qty - c.g.received, reason: "Was not sent", cost: c.l.cost })));
  for (const c of came) await tx.update(L).set({ received: c.g.received, reason: c.g.received < c.l.qty ? c.g.reason : "", toVariantId: target.get(c.l.variantId) ?? null }).where(eq(L.id, c.l.id));
  await tx.update(T).set({ status: "done", doneAt: new Date(), doneBy: who.id }).where(eq(T.id, row.id));
  const got = total(came.map((c) => c.g.received)), short = total(came.map((c) => c.l.qty)) - got;
  await log(tx, who, "Received stock from a branch", row.code, `${many(got, "piece")} from ${from.name}${short ? `, ${short} missing` : ""}`);
  return { ...row, got, short, from: from.name };
}

/* ---------- Reading ---------- */
const A = alias(t.branches, "sender"), B = alias(t.branches, "getter"), U = alias(t.users, "maker"), S = alias(t.users, "shipper"), D = alias(t.users, "taker");
const pieces = sql<number>`coalesce((select sum(l.qty) from transfer_lines l where l.transfer_id = transfers.id), 0)::int`, got = sql<number | null>`(select sum(l.received) from transfer_lines l where l.transfer_id = transfers.id)::int`;
const cols = { tr: T, from: A.name, to: B.name, maker: U.name, shipper: S.name, taker: D.name, pieces, got };
const base = (db: DB) => db.select(cols).from(T).innerJoin(A, eq(A.id, T.fromId)).innerJoin(B, eq(B.id, T.toId)).innerJoin(U, eq(U.id, T.userId)).leftJoin(S, eq(S.id, T.sentBy)).leftJoin(D, eq(D.id, T.doneBy));
export async function transferList(db: DB, branchId: number, x: { tab?: string; page?: number; size?: number } = {}) {
  // A draft is seen only by those who make it
  const mine = or(eq(T.fromId, branchId), and(eq(T.toId, branchId), sql`${T.status} <> 'draft'`)), size = x.size ?? 25, page = Math.max(1, x.page ?? 1);
  const tab = x.tab === "in" ? and(eq(T.toId, branchId), eq(T.status, "transit")) : x.tab === "out" ? and(eq(T.fromId, branchId), eq(T.status, "transit")) : x.tab === "draft" ? eq(T.status, "draft") : x.tab === "done" ? eq(T.status, "done") : x.tab === "off" ? eq(T.status, "cancelled") : undefined;
  const [rows, [n], [c]] = await Promise.all([
    base(db).where(and(mine, tab)).orderBy(desc(T.at), desc(T.id)).limit(size).offset((page - 1) * size), db.select({ n: sql<number>`count(*)::int` }).from(T).where(and(mine, tab)),
    db.select({ in: sql<number>`(count(*) filter (where ${T.toId} = ${branchId} and ${T.status} = 'transit'))::int`, out: sql<number>`(count(*) filter (where ${T.fromId} = ${branchId} and ${T.status} = 'transit'))::int`, draft: sql<number>`(count(*) filter (where ${T.fromId} = ${branchId} and ${T.status} = 'draft'))::int` }).from(T).where(mine),
  ]);
  return { rows: rows.map(({ tr, ...r }) => ({ ...tr, ...r })), all: n.n, counts: c, page, size };
}
export async function transferOf(db: DB, branchId: number, id: number) {
  const [row] = await base(db).where(and(eq(T.id, id), or(eq(T.fromId, branchId), eq(T.toId, branchId))));
  if (!row) return null;
  const lines = await linesOf(db, id), places = row.tr.status === "transit" ? await placesOf(db, row.tr.toId, lines) : null;
  const { tr, ...r } = row;
  return { ...tr, ...r, lines: lines.map((l) => ({ ...l, ...(places?.get(l.variantId) ?? { place: "here" as const, toProductId: null, there: "" }) })) };
}
export type FullTransfer = NonNullable<Awaited<ReturnType<typeof transferOf>>>;
