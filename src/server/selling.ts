import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import type { Role } from "@/db/schema";
import { backValue, countBill, pointsFor } from "@/lib/bill";
import { day, phone, someDay, text, z } from "@/lib/fields";
import { daysBetween, many, money, rs, showDay, today, properName } from "@/lib/format";
import { modeName, type Settings } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import type { PaperBill } from "@/ui/paper";
import { addPayment, dayOpen, openShift } from "./money";
import { offersNow } from "./offers";
import { token } from "./secret";
import { log, moveStock, nextCode, total, variantsOf } from "./shared";

export type Seller = { id: number; branchId: number; name: string; role: Role; bigDiscount: boolean; counterId: number | null; boss?: { id: number; name: string } };
/** Does it alone, or has a manager beside */
const trusted = (w: Seller) => w.role === "owner" || w.role === "manager" || !!w.boss;

/* ---------- What the counter sends ---------- */
const amount = z.number().int().min(0).max(1e11);
const id = z.number().int().positive();
const off = z.object({ kind: z.enum(["percent", "rupees"]), value: amount });
const rest = z.object({ how: z.enum(["refund", "advance"]), mode: z.enum(["cash", "upi", "card", "bank"]).default("cash"), ref: text("Reference", { max: 60 }) });
const backShape = z.object({ billId: id, lines: z.array(z.object({ lineId: id, qty: z.number().int().min(1).max(100000), good: z.boolean(), reason: text("Reason", { need: true, max: 120 }) })).min(1, "Choose what came back.").max(500) });
export const saleShape = z.object({
  key: z.string().min(8).max(60), kind: z.enum(["retail", "wholesale"]).default("retail"),
  customerId: id.nullable().default(null), name: text("Name", { max: 80 }), phone: phone("The mobile number"),
  lines: z.array(z.object({
    variantId: id.nullable(), qty: z.number().int().min(1, "Write at least 1 piece.").max(100000, "This is too much for one line."), price: amount.nullable().default(null), off: off.nullable().default(null), note: text("Note", { max: 160 }),
    temp: z.object({ name: text("Product name", { need: true, max: 120 }), size: text("Size", { max: 20 }), supplier: text("Supplier", { need: true, max: 80 }), invoice: text("Their bill number", { need: true, max: 40 }), cost: amount, price: amount }).nullable().default(null),
  })).max(500, "A bill can have 500 lines."),
  billOff: z.object({ kind: z.enum(["percent", "rupees", "final"]), value: amount }).nullable().default(null),
  points: z.number().int().min(0).default(0), charges: amount.default(0),
  pays: z.array(z.object({ mode: z.enum(["cash", "upi", "card", "bank", "advance", "credit"]), amount, ref: text("Reference", { max: 60 }) })).max(8),
  /** The total on the screen. When a price has changed meanwhile, the cashier looks once more. */
  total: amount,
  note: text("Note", { max: 300 }), dueDay: someDay("Pay before"), transport: text("Transport", { max: 80 }), lr: text("LR number", { max: 60 }),
  late: z.object({ day: day("Day"), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Write the time."), reason: text("Reason", { need: true, max: 200 }) }).nullable().default(null),
  back: backShape.nullable().default(null), rest: rest.nullable().default(null),
  heldId: id.nullable().default(null),
  /** The quotation that has become this invoice */
  quoteId: id.nullable().default(null),
  /** Who has helped the customer */
  seller: z.string().trim().max(40).default(""),
});
export type SaleIn = z.output<typeof saleShape>;
export type SaleSent = z.input<typeof saleShape>;
export const returnShape = backShape.extend({ rest, once: z.string().max(60).optional() });
export type ReturnIn = z.output<typeof returnShape>;
export type Sold = { id: number; code: string; token: string; total: number; toPay: number; due: number; name: string; phone: string; points: number | null; giveBack: number; returnCode: string };

/** Saves a bill: stock, money, points and what is still open, all together or nothing */
export async function sell(tx: Tx, who: Seller, set: Settings, x: SaleIn): Promise<Sold> {
  const [twice] = await tx.select().from(t.bills).where(eq(t.bills.key, x.key));
  if (twice && twice.total !== x.total) throw new Stop(`This bill was saved already as ${twice.code} with ${rs(twice.total)}, only the answer got lost on the way. Press "Empty the bill" and write what is new on the next one.`);
  if (twice) return { id: twice.id, code: twice.code, token: twice.token, total: twice.total, toPay: twice.total, due: twice.due, name: twice.customerName, phone: twice.customerPhone, points: null, giveBack: 0, returnCode: "" };
  if (!x.lines.length) throw new Stop("Add an item first.");
  const retail = x.kind === "retail", shift = await openShift(tx, who.id, who.branchId);
  let on = today(), at = new Date();
  if (x.late) {
    if (who.role !== "owner" && who.role !== "manager") throw new Stop("Only a manager or the owner can add a late bill.");
    at = new Date(`${x.late.day}T${x.late.time}:00+05:30`);
    if (at > new Date()) throw new Stop("The day and time of a late bill cannot be in the future.", { field: "day" });
    on = x.late.day;
  } else {
    await dayOpen(tx, who.branchId);
    if (retail && set.rules.needShift && !shift) throw new Stop("Open your shift first. Then the bill can be saved.", { ask: "shift" });
  }
  const counterId = shift?.counterId ?? who.counterId;
  if (counterId) {
    const [c] = await tx.select().from(t.counters).where(eq(t.counters.id, counterId));
    if (!c || c.branchId !== who.branchId || !c.active) throw new Stop("This counter is switched off, or belongs to another branch.");
  }

  /* The items */
  const rows = await variantsOf(tx, who.branchId, x.lines.flatMap((l) => (l.variantId ? [l.variantId] : [])));
  const lines = x.lines.map((l) => {
    const v = l.variantId ? rows.get(l.variantId)! : null;
    if (!v && !l.temp) throw new Stop("One line has no item.");
    if (v && !v.active) throw new Stop(`${v.name} is switched off.`);
    const list = v ? (retail ? v.price : v.wholesale || v.price) : l.temp!.price;
    const rate = l.price ?? list;
    if (!rate && l.price === null) throw new Stop(`${v?.name ?? l.temp!.name} has no price yet.`);
    return { ...l, v, list, rate, name: v?.name ?? l.temp!.name, productId: v?.productId ?? null, categoryId: v?.categoryId ?? null, subcategoryId: v?.subcategoryId ?? null, offer: retail ? (v?.offer ?? 0) : 0, cost: v?.cost ?? l.temp!.cost };
  });
  const customer = await customerFor(tx, who, set, x);
  const offers = retail && set.modules.offers ? await offersNow(tx, who.branchId, on, counterId) : [];
  if (x.points && (!set.points.on || !customer || customer.points < x.points)) throw new Stop(customer ? `${customer.name} has ${customer.points} points.` : "Choose the customer to use points.");
  const charges = x.charges;
  const c = countBill(lines, { offers, billOff: x.billOff, points: x.points, worth: set.points.worth, charges, round: set.rules.round });
  if (c.total !== x.total) throw new Stop(`The total is ${money(c.total)} now, because a price or an offer has changed. Please look at it once more.`, { ask: "fresh" });

  /* What a cashier may not do alone */
  const credit = total(x.pays.filter((p) => p.mode === "credit").map((p) => p.amount));
  const why: string[] = [], max = set.rules.maxDiscount;
  const byHand = lines.map((l, i) => Math.max(0, l.list - l.rate) * l.qty + (l.off ? Math.max(0, c.lines[i].off - Math.round((c.lines[i].gross * l.offer) / 10000)) : 0));
  const list = lines.map((l) => Math.max(l.list, l.rate) * l.qty);
  if (!who.bigDiscount && (byHand.some((h, i) => h * 10000 > max * list[i]) || (total(byHand) + c.billOff) * 10000 > max * total(list))) why.push(`A discount above ${max / 100}%`);
  if (retail && set.rules.priceChange && lines.some((l) => l.rate !== l.list)) why.push("A changed price");
  if (set.rules.belowCost && lines.some((l, i) => l.cost && (byHand[i] || c.billOff) && c.lines[i].total - c.lines[i].share < l.cost * l.qty)) why.push("Selling below cost");
  if (credit && set.rules.creditPin) why.push("Credit");
  if (why.length && !trusted(who)) throw new Stop(`${why.join(" and ")} needs the PIN of a manager.`, { ask: "pin" });

  /* What came back, and what is to pay now */
  const back = x.back ? await takeBack(tx, who, set, x.back) : null;
  const fromBack = Math.min(back?.left ?? 0, c.total), toPay = c.total - fromBack;
  const pays = x.pays.filter((p) => p.amount > 0), entered = total(pays.map((p) => p.amount));
  if (entered !== toPay) throw new Stop(`${money(toPay)} is to pay, but ${money(entered)} is entered.`);
  if (credit) {
    if (!customer) throw new Stop("Credit needs a customer with a mobile number.", { ask: "customer" });
    const [o] = await tx.select({ due: sql<number>`coalesce(sum(${t.bills.due}), 0)::float8`.mapWith(Number) }).from(t.bills).where(eq(t.bills.customerId, customer.id));
    if (o.due + credit > customer.limit) throw new Stop(customer.limit ? `${customer.name} may owe ${rs(customer.limit)}. ${rs(o.due)} is open already.` : `${customer.name} has no credit limit yet. A manager can set one.`, { ask: "customer" });
  }
  const advance = total(pays.filter((p) => p.mode === "advance").map((p) => p.amount));
  if (advance && (!customer || customer.advance < advance)) throw new Stop(customer ? `The advance of ${customer.name} is ${rs(customer.advance)}.` : "An advance needs the customer.");

  /* Now it is written down */
  const { no, code } = await nextCode(tx, who.branchId, retail ? "bill" : "wholesale");
  const earned = customer && retail && set.points.on ? pointsFor(c.total, set.points.per100) : 0;
  const [bill] = await tx.insert(t.bills).values({
    branchId: who.branchId, kind: x.kind, no, code, day: on, at, late: !!x.late, customerId: customer?.id, customerName: customer?.name ?? properName(x.name), customerPhone: customer?.phone ?? x.phone, counterId, shiftId: x.late ? null : shift?.id, userId: who.id,
    gross: c.gross, lineOff: c.lineOff, offerOff: c.offerOff, billOff: c.billOff, pointsOff: c.pointsOff, points: earned, pointsUsed: c.pointsOff ? x.points : 0, round: c.round, charges, total: c.total, paid: c.total - credit, due: credit,
    cost: total(lines.map((l) => l.cost * l.qty)), dueDay: x.dueDay, transport: x.transport, lr: x.lr, note: [x.late?.reason, x.note].filter(Boolean).join(". "), seller: x.seller, offers: c.offers, token: token(12), key: x.key, bossId: why.length ? (who.boss?.id ?? null) : null,
  }).returning();
  if (lines.length) await tx.insert(t.billLines).values(lines.map((l, i) => ({
    billId: bill.id, variantId: l.variantId, name: l.name, code: l.v?.code ?? "", size: l.v?.size ?? l.temp!.size, colour: l.v?.colour ?? "", qty: l.qty, rate: l.rate, mrp: l.v?.mrp ?? 0, off: c.lines[i].off, share: c.lines[i].share, total: c.lines[i].total,
    cost: l.cost, supplierBill: l.temp ? `${l.temp.supplier}, ${l.temp.invoice}` : "", note: l.note,
  })));
  // The same piece can stand in two lines, with two prices
  const out = new Map<number, number>();
  for (const l of lines) if (l.variantId) out.set(l.variantId, (out.get(l.variantId) ?? 0) + l.qty);
  await moveStock(tx, who, who.branchId, { kind: x.late ? "late" : "sale", ref: code, refId: bill.id, allowBelow: set.rules.sellZero }, [...out].map(([variantId, qty]) => ({ variantId, qty: -qty })));
  if (c.offers.length) await tx.insert(t.offerUses).values(c.offers.map((o) => ({ offerId: o.id, billId: bill.id, amount: o.amount })));
  const pay = (mode: string, amount: number, ref: string, returnId?: number) => addPayment(tx, who, { dir: "in", kind: "sale", mode, amount, ref, day: on, customerId: customer?.id, billId: bill.id, returnId, shiftId: x.late ? null : shift?.id, own: { no, code }, to: [{ billId: bill.id, amount }] });
  for (const p of pays) if (p.mode !== "credit") await pay(p.mode, p.amount, p.ref);
  if (back && fromBack) await pay("return", fromBack, back.code, back.id);
  if (customer && (earned || c.pointsOff || advance)) await tx.update(t.customers).set({ points: sql`greatest(0, ${t.customers.points} + ${earned} - ${c.pointsOff ? x.points : 0})`, advance: sql`${t.customers.advance} - ${advance}` }).where(eq(t.customers.id, customer.id));
  let giveBack = 0;
  if (back) {
    giveBack = back.left - fromBack;
    await tx.update(t.returns).set({ newBillId: bill.id, toBill: fromBack }).where(eq(t.returns.id, back.id));
    if (giveBack) await payBack(tx, who, set, back, giveBack, x.rest ?? { how: "refund", mode: "cash", ref: "" });
  }
  if (x.quoteId) await tx.update(t.quotes).set({ billId: bill.id }).where(and(eq(t.quotes.id, x.quoteId), eq(t.quotes.branchId, who.branchId), isNull(t.quotes.billId)));
  if (x.heldId) await tx.delete(t.held).where(and(eq(t.held.id, x.heldId), eq(t.held.branchId, who.branchId)));
  if (why.length) await log(tx, who, "Agreed at the counter", code, `${why.join(", ")}${who.boss ? `, by ${who.boss.name}` : ""}`);
  if (x.late) await log(tx, who, "Added a late bill", code, `${showDay(on)}, ${rs(c.total)}: ${x.late.reason}`);
  const [now] = customer ? await tx.select({ points: t.customers.points }).from(t.customers).where(eq(t.customers.id, customer.id)) : [];
  return { id: bill.id, code, token: bill.token, total: c.total, toPay, due: credit, name: bill.customerName, phone: bill.customerPhone, points: retail && set.points.on && now ? now.points : null, giveBack, returnCode: back?.code ?? "" };
}

/** The chosen customer, or the one with this phone number. A new number makes a new customer. */
async function customerFor(tx: Tx, who: Seller, set: Settings, x: SaleIn) {
  if (!set.modules.customers && x.kind === "retail") return null;
  const c = t.customers;
  if (x.customerId) {
    const [row] = await tx.select().from(c).where(and(eq(c.id, x.customerId), eq(c.branchId, who.branchId), eq(c.kind, x.kind))).for("update");
    if (!row) throw new Stop("Choose the customer again.");
    return row;
  }
  if (x.kind === "wholesale") throw new Stop("Choose the buyer.", { ask: "customer" });
  if (!x.phone) return null;
  const [row] = await tx.select().from(c).where(and(eq(c.phone, x.phone), eq(c.branchId, who.branchId), eq(c.kind, x.kind))).for("update");
  if (row) return row;
  if (!x.name) throw new Stop("Write the name for this new mobile number.", { ask: "customer" });
  const [made] = await tx.insert(c).values({ branchId: who.branchId, kind: x.kind, name: properName(x.name), phone: x.phone }).returning();
  return made;
}

/* ---------- Things that come back ---------- */
type Back = z.output<typeof backShape>;
type Taken = { id: number; code: string; billId: number; customerId: number | null; total: number; left: number };
/** Writes down what came back. The old bill stays as it is. left = what the customer has to get, after an open amount on that bill was reduced. */
export async function takeBack(tx: Tx, who: Seller, set: Settings, x: Back): Promise<Taken> {
  if (!set.modules.returns) throw new Stop("Returns are switched off in the settings.");
  await dayOpen(tx, who.branchId);
  const [bill] = await tx.select().from(t.bills).where(and(eq(t.bills.id, x.billId), eq(t.bills.branchId, who.branchId), ne(t.bills.kind, "opening"))).for("update");
  if (!bill) throw new Stop("This bill is not from this branch.");
  const old = await tx.select().from(t.billLines).where(eq(t.billLines.billId, bill.id));
  const shift = await openShift(tx, who.id, who.branchId);
  const lines = x.lines.map((b) => {
    const l = old.find((o) => o.id === b.lineId);
    if (!l) throw new Stop("One of the pieces is not on this bill.");
    const n = l.qty - l.returned;
    if (b.qty > n) throw new Stop(n ? `Only ${n} of ${l.name} ${n === 1 ? "is" : "are"} left on this bill.` : `${l.name} came back already.`);
    return { ...b, l, value: backValue(l, b.qty) };
  });
  if (new Set(x.lines.map((l) => l.lineId)).size !== x.lines.length) throw new Stop("The same line is there twice.");
  const [before] = await tx.select({ sum: sql<number>`coalesce(sum(${t.returns.total}), 0)::float8`.mapWith(Number) }).from(t.returns).where(eq(t.returns.billId, bill.id));
  const exact = total(lines.map((l) => l.value));
  const sum = Math.max(0, Math.min(set.rules.round ? Math.round(exact / 100) * 100 : exact, bill.total - bill.charges - before.sum));

  const why: string[] = [], age = daysBetween(bill.day, today());
  if (set.shop.exchangeDays && age > set.shop.exchangeDays) why.push(`This bill is ${many(age, "day")} old, and goods come back within ${many(set.shop.exchangeDays, "day")}. It`);
  if (sum > set.rules.maxReturn) why.push(`A return above ${rs(set.rules.maxReturn)}`);
  if (why.length && !trusted(who)) throw new Stop(`${why[0]} needs the PIN of a manager.`, { ask: "pin" });

  const toDue = Math.min(sum, bill.due), left = sum - toDue;
  const { no, code } = await nextCode(tx, who.branchId, "return");
  const [ret] = await tx.insert(t.returns).values({ branchId: who.branchId, no, code, billId: bill.id, day: today(), userId: who.id, shiftId: shift?.id, customerId: bill.customerId, total: sum, cost: total(lines.map((l) => l.l.cost * l.qty)), toDue, bossId: why.length ? (who.boss?.id ?? null) : null }).returning();
  await tx.insert(t.returnLines).values(lines.map(({ l, ...b }) => ({ returnId: ret.id, billLineId: l.id, variantId: l.variantId, name: l.name, size: l.size, colour: l.colour, qty: b.qty, total: b.value, cost: l.cost, condition: b.good ? ("good" as const) : ("damaged" as const), reason: b.reason })));
  for (const { l, qty } of lines) await tx.update(t.billLines).set({ returned: sql`${t.billLines.returned} + ${qty}` }).where(eq(t.billLines.id, l.id));
  const mine = lines.filter((l) => l.l.variantId);
  await moveStock(tx, who, who.branchId, { kind: "return", ref: code, refId: ret.id }, mine.map((l) => ({ variantId: l.l.variantId!, qty: l.qty, reason: l.reason, cost: l.l.cost })));
  // Damaged pieces go straight out of the shelf again, into the list of damaged goods
  for (const l of mine.filter((l) => !l.good)) {
    const d = await nextCode(tx, who.branchId, "damage");
    const [p] = await tx.select({ supplierId: t.products.supplierId }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.variants.id, l.l.variantId!));
    const [row] = await tx.insert(t.damages).values({ branchId: who.branchId, ...d, day: today(), variantId: l.l.variantId!, qty: l.qty, kind: "damaged", reason: l.reason, supplierId: p?.supplierId, note: `Came back with ${code}`, cost: l.l.cost, userId: who.id }).returning();
    await moveStock(tx, who, who.branchId, { kind: "damage", ref: d.code, refId: row.id, allowBelow: true }, [{ variantId: l.l.variantId!, qty: -l.qty, reason: l.reason, cost: l.l.cost }]);
  }
  if (toDue) await tx.update(t.bills).set({ credited: sql`${t.bills.credited} + ${toDue}`, due: sql`${t.bills.due} - ${toDue}` }).where(eq(t.bills.id, bill.id));
  if (bill.customerId && bill.total && (bill.points || bill.pointsUsed)) {
    const p = (n: number) => Math.round((n * sum) / bill.total);
    await tx.update(t.customers).set({ points: sql`greatest(0, ${t.customers.points} - ${p(bill.points)} + ${p(bill.pointsUsed)})` }).where(eq(t.customers.id, bill.customerId));
  }
  if (why.length) await log(tx, who, "Agreed at the counter", code, `Return of ${rs(sum)} for ${bill.code}, ${many(age, "day")} old${who.boss ? `, by ${who.boss.name}` : ""}`);
  return { id: ret.id, code, billId: bill.id, customerId: bill.customerId, total: sum, left };
}
/** The money for what came back: paid out, or kept for the customer */
async function payBack(tx: Tx, who: Seller, set: Settings, r: Taken, sum: number, x: z.output<typeof rest>) {
  if (x.how === "advance") {
    if (!r.customerId) throw new Stop("Without a customer on the old bill the money can only be paid back.");
    await tx.update(t.customers).set({ advance: sql`${t.customers.advance} + ${sum}` }).where(eq(t.customers.id, r.customerId));
    await tx.update(t.returns).set({ toAdvance: sum }).where(eq(t.returns.id, r.id));
    return;
  }
  const shift = await openShift(tx, who.id, who.branchId);
  if (x.mode === "cash" && set.rules.needShift && !shift) throw new Stop("Open your shift first. The cash comes out of its drawer.", { ask: "shift" });
  await addPayment(tx, who, { dir: "out", kind: "refund", mode: x.mode, amount: sum, ref: x.ref, customerId: r.customerId, billId: r.billId, returnId: r.id, shiftId: shift?.id });
  await tx.update(t.returns).set({ refund: sum, mode: x.mode, ref: x.ref }).where(eq(t.returns.id, r.id));
}
/** A return without anything new */
export async function returnOnly(tx: Tx, who: Seller, set: Settings, x: ReturnIn) {
  const r = await takeBack(tx, who, set, x);
  if (r.left) await payBack(tx, who, set, r, r.left, x.rest);
  return { ...r, how: x.rest.how, mode: x.rest.mode };
}

/* ---------- Reading ---------- */
export type BillRow = typeof t.bills.$inferSelect;
export async function billList(db: DB, branchId: number, x: { q?: string; kind?: "retail" | "wholesale"; from?: string; to?: string; userId?: number; customerId?: number; only?: string; page?: number; size?: number }) {
  const b = t.bills, q = x.q?.trim() ?? "", size = x.size ?? 25, page = Math.max(1, x.page ?? 1);
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`, no = /^\d{1,9}$/.test(q) ? Number(q) : 0;
  // A scanned bill gives the address of its link
  const link = /\/b\/([\w-]{10,})/.exec(q)?.[1];
  // The code of a piece finds the bills it was sold with, when the customer has lost the paper
  const [piece] = q.length > 3 && !/[\s/]/.test(q) ? await db.select({ id: t.variants.id, name: t.products.name, colour: t.variants.colour, size: t.variants.size }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, branchId), eq(t.variants.barcode, q))).limit(1) : [];
  const on = and(eq(b.branchId, branchId), x.kind ? eq(b.kind, x.kind) : ne(b.kind, "opening"), x.from ? gte(b.day, x.from) : undefined, x.to ? lte(b.day, x.to) : undefined, x.userId ? eq(b.userId, x.userId) : undefined, x.customerId ? eq(b.customerId, x.customerId) : undefined,
    x.only === "due" ? sql`${b.due} > 0` : x.only === "late" ? eq(b.late, true) : x.only === "over" ? sql`${b.due} > 0 and coalesce(${b.dueDay}, ${b.day} + 30) < ${today()}` : undefined,
    link ? eq(b.token, link) : q ? or(piece ? sql`bills.id in (select l.bill_id from bill_lines l where l.variant_id = ${piece.id})` : undefined, sql`${b.code} ilike ${like}`, no ? eq(b.no, no) : undefined, sql`${b.customerName} ilike ${like}`, !/[a-z]/i.test(q) && q.replace(/\D/g, "").length > 3 ? sql`${b.customerPhone} like ${`%${q.replace(/\D/g, "")}%`}` : undefined) : undefined);
  const [rows, [n]] = await Promise.all([
    db.select({ bill: b, who: t.users.name, modes: sql<string | null>`(select string_agg(distinct p.mode, ',') from payments p where p.bill_id = bills.id and p.dir = 'in' and p.kind = 'sale')`, back: sql<number>`coalesce((select sum(r.total) from returns r where r.bill_id = bills.id), 0)::float8`.mapWith(Number) })
      .from(b).innerJoin(t.users, eq(t.users.id, b.userId)).where(on).orderBy(desc(b.at), desc(b.id)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(${b.total}), 0)::float8`.mapWith(Number), due: sql<number>`coalesce(sum(${b.due}), 0)::float8`.mapWith(Number), paid: sql<number>`coalesce(sum(${b.paid}), 0)::float8`.mapWith(Number) }).from(b).where(on),
  ]);
  return { rows: rows.map(({ bill, modes, ...r }) => ({ ...bill, ...r, modes: (modes ?? "").split(",").filter(Boolean) })), all: n.n, total: n.total, due: n.due, paid: n.paid, page, size, piece: piece ? [piece.name, piece.colour, piece.size].filter(Boolean).join(", ") : "" };
}

/** One bill with everything around it */
export async function billOf(db: DB, x: { id?: number; token?: string; branchId?: number }) {
  const [row] = await db.select({ bill: t.bills, who: t.users.name, counter: t.counters.name, branch: { name: t.branches.name, address: t.branches.address, phone: t.branches.phone }, pointsNow: t.customers.points, address: t.customers.address, shipping: t.customers.shipping, boss: sql<string | null>`(select u.name from users u where u.id = bills.boss_id)` })
    .from(t.bills).innerJoin(t.users, eq(t.users.id, t.bills.userId)).innerJoin(t.branches, eq(t.branches.id, t.bills.branchId)).leftJoin(t.counters, eq(t.counters.id, t.bills.counterId)).leftJoin(t.customers, eq(t.customers.id, t.bills.customerId))
    .where(and(ne(t.bills.kind, "opening"), x.token ? eq(t.bills.token, x.token) : eq(t.bills.id, x.id ?? 0), x.branchId ? eq(t.bills.branchId, x.branchId) : undefined));
  if (!row) return null;
  const [lines, pays, returns] = await Promise.all([
    db.select({ line: t.billLines, barcode: t.variants.barcode, photoId: t.products.photoId, art: t.products.art, productId: t.products.id }).from(t.billLines).leftJoin(t.variants, eq(t.variants.id, t.billLines.variantId)).leftJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.billLines.billId, row.bill.id)).orderBy(asc(t.billLines.id)),
    db.select().from(t.payments).where(and(eq(t.payments.billId, row.bill.id), eq(t.payments.dir, "in"), eq(t.payments.kind, "sale"), eq(t.payments.void, false))).orderBy(asc(t.payments.id)),
    db.select({ ret: t.returns, bill: t.bills.code }).from(t.returns).innerJoin(t.bills, eq(t.bills.id, t.returns.billId)).where(or(eq(t.returns.billId, row.bill.id), eq(t.returns.newBillId, row.bill.id))).orderBy(asc(t.returns.id)),
  ]);
  const inside = returns.length ? await db.select().from(t.returnLines).where(inArray(t.returnLines.returnId, returns.map((r) => r.ret.id))) : [];
  const { bill, ...more } = row;
  const back = returns.map(({ ret, bill }) => ({ ...ret, bill, lines: inside.filter((l) => l.returnId === ret.id) }));
  return { ...bill, ...more, lines: lines.map(({ line, ...l }) => ({ ...line, ...l })), pays, returns: back.filter((r) => r.billId === bill.id), against: back.find((r) => r.newBillId === bill.id) ?? null };
}
export type FullBill = NonNullable<Awaited<ReturnType<typeof billOf>>>;

export function paperOf(b: FullBill): PaperBill {
  const a = b.against;
  return {
    kind: b.kind === "wholesale" ? "wholesale" : "retail", code: b.code, at: b.at, day: b.day, late: b.late, maker: b.who, seller: b.seller || undefined, counter: b.counter ?? undefined, branch: b.branch,
    customer: b.customerName ? { name: b.customerName, phone: b.customerPhone, address: b.address ?? undefined, shipping: b.kind === "wholesale" ? (b.shipping ?? undefined) : undefined } : undefined,
    lines: b.lines.map(({ name, code, size, colour, qty, rate, off, total, note }) => ({ name, code, size, colour, qty, rate, off, total, note })),
    back: a ? { code: a.code, bill: a.bill, total: a.total - a.toDue, refund: a.refund, mode: a.mode, advance: a.toAdvance, lines: a.lines.map(({ name, size, qty, total }) => ({ name, size, qty, total })) } : undefined,
    gross: b.gross, taken: [...b.offers.map((o) => ({ name: o.name, amount: o.amount })), ...(b.billOff ? [{ name: "Discount", amount: b.billOff }] : []), ...(b.pointsOff ? [{ name: `${b.pointsUsed} points used`, amount: b.pointsOff }] : [])],
    round: b.round, charges: b.charges, total: b.total, pays: b.pays.filter((p) => p.mode !== "return").map(({ mode, amount }) => ({ mode, amount })), later: Math.max(0, b.paid - b.pays.reduce((n, p) => n + p.amount, 0)), credited: b.credited, due: b.due, dueDay: b.dueDay, transport: b.transport, lr: b.lr, points: b.kind === "wholesale" ? undefined : (b.pointsNow ?? undefined), note: b.note,
  };
}
/** The paper for goods that came back */
export async function returnPaper(db: DB, branchId: number, id: number): Promise<PaperBill | null> {
  const [row] = await db.select({ ret: t.returns, bill: t.bills, who: t.users.name, branch: { name: t.branches.name, address: t.branches.address, phone: t.branches.phone } }).from(t.returns).innerJoin(t.bills, eq(t.bills.id, t.returns.billId)).innerJoin(t.users, eq(t.users.id, t.returns.userId)).innerJoin(t.branches, eq(t.branches.id, t.returns.branchId)).where(and(eq(t.returns.id, id), eq(t.returns.branchId, branchId)));
  if (!row) return null;
  const { ret: r, bill: b } = row;
  const lines = await db.select().from(t.returnLines).where(eq(t.returnLines.returnId, r.id));
  const exact = total(lines.map((l) => l.total));
  return {
    kind: b.kind === "wholesale" ? "wholesale" : "retail", note: "", of: b.code, code: r.code, at: r.at, day: r.day, maker: row.who, branch: row.branch, customer: b.customerName ? { name: b.customerName, phone: b.customerPhone } : undefined,
    lines: lines.map((l) => ({ name: l.name, size: l.size, colour: l.colour, qty: l.qty, rate: Math.round(l.total / l.qty), off: 0, total: l.total, note: l.reason })), gross: exact, taken: [], round: r.total - exact, total: r.total, due: 0,
    pays: [...(r.refund ? [{ mode: `Paid back, ${modeName(r.mode)}`, amount: r.refund }] : []), ...(r.toDue ? [{ mode: `Taken off ${b.code}`, amount: r.toDue }] : []), ...(r.toAdvance ? [{ mode: "Kept as advance", amount: r.toAdvance }] : []), ...(r.toBill ? [{ mode: "Used for the new bill", amount: r.toBill }] : [])],
  };
}
