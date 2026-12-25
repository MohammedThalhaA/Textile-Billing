import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { addDays, dayOf, daysBetween, many, rs, shortDay, showDay, today } from "@/lib/format";
import { type Settings } from "@/lib/rules";
import type { IconName } from "@/ui/icons";
import { closedDays, openDays } from "./closing";
import { customerList } from "./customers";
import { orderCount } from "./moving";

export type Group = "cash" | "stock" | "changes" | "money";
export type News = { key: string; group: Group; icon: IconName; name: string; small: string; at: Date; href?: string; act?: string; /** Who has done it. Nobody needs a notice about own work. */ by?: number | null };
type Me = { id: number; role: string; branchId: number };
type Tell = keyof Settings["tell"];
const morning = (day: string) => new Date(`${day}T09:00:00+05:30`);
const list = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(", ");

/** Things from the log that the owner wants to hear about */
const watched: Record<string, { tell: Tell; group: Group; icon: IconName; name: (about: string) => string; href?: (about: string) => string; act?: string }> = {
  "Changed a price": { tell: "price", group: "changes", icon: "edit", name: (a) => `Other price for ${a}`, href: (a) => `/products?q=${encodeURIComponent(a.split(", ").pop()!)}`, act: "See" },
  "Changed many prices": { tell: "price", group: "changes", icon: "edit", name: (a) => `Other prices for ${a}`, href: () => "/products", act: "See" },
  "Added a late bill": { tell: "late", group: "changes", icon: "clock", name: (a) => `Bill ${a} was added late`, href: (a) => `/bills?q=${a}`, act: "See" },
  "Agreed at the counter": { tell: "late", group: "changes", icon: "lock", name: (a) => `Agreed at the counter, ${a}`, href: (a) => (a.includes("-R-") ? "/returns" : `/bills?q=${a}`), act: "See" },
  "Cancelled a payment": { tell: "undone", group: "changes", icon: "close", name: (a) => `Payment ${a} was cancelled`, href: () => "/payments", act: "See" },
  "Cancelled a purchase": { tell: "undone", group: "changes", icon: "close", name: (a) => `Purchase ${a} was cancelled`, href: () => "/purchases", act: "See" },
  "Cancelled an expense": { tell: "undone", group: "changes", icon: "close", name: (a) => `Expense ${a} was cancelled`, href: () => "/expenses", act: "See" },
  "Changed an expense": { tell: "undone", group: "changes", icon: "edit", name: (a) => `Expense ${a} was changed`, href: () => "/expenses", act: "See" },
  "Deleted a product": { tell: "undone", group: "changes", icon: "trash", name: (a) => `${a} was deleted` },
  "Changed a credit limit": { tell: "staff", group: "money", icon: "rupee", name: (a) => `Other credit limit for ${a}`, href: (a) => `/customers?q=${encodeURIComponent(a)}`, act: "See" },
  "Added a person": { tell: "staff", group: "changes", icon: "user", name: (a) => `${a} can sign in now`, href: () => "/users", act: "See" },
  "Changed a person": { tell: "staff", group: "changes", icon: "user", name: (a) => `${a} was changed`, href: () => "/users", act: "See" },
  "Changed what people may do": { tell: "staff", group: "changes", icon: "lock", name: () => "Other rights for the staff", href: () => "/users/rights", act: "See" },
  "Changed payments and WhatsApp": { tell: "staff", group: "changes", icon: "set", name: () => "Payments and WhatsApp were changed", href: () => "/settings/connect", act: "See" },
  "Changed the shop settings": { tell: "staff", group: "changes", icon: "set", name: () => "The shop settings were changed", href: () => "/settings", act: "See" },
  "Adjusted stock": { tell: "undone", group: "stock", icon: "sheet", name: (a) => `Stock was adjusted, ${a}`, href: () => "/stock/ledger?kind=adjust", act: "See" },
  "Finished a count": { tell: "undone", group: "stock", icon: "scan", name: (a) => `Count ${a} is finished`, href: () => "/stock/counts", act: "See" },
  "Received stock from a branch": { tell: "undone", group: "stock", icon: "truck", name: (a) => `Transfer ${a} has arrived`, href: (a) => `/stock/transfers?tab=done&q=${a}`, act: "See" },
  "Closed the day": { tell: "cash", group: "cash", icon: "lock", name: (a) => `${a} was closed`, href: () => "/day-closing?tab=days", act: "See" },
  "Opened a closed day again": { tell: "cash", group: "cash", icon: "lock", name: (a) => `${a} was opened again`, href: () => "/day-closing?tab=days", act: "See" },
};

/** The last 14 days of a branch, the newest first */
export async function news(db: DB, branchId: number, set: Settings): Promise<News[]> {
  const now = today(), first = addDays(now, -14), from = morning(first), tell = set.tell, on = set.modules, s = t.shifts, v = t.variants, b = t.bills, r = t.returns;
  const actions = Object.keys(watched).filter((a) => tell[watched[a].tell]);
  const person = { who: t.users.name };
  const [notes, shifts, forgotten, days, outs, backs, bills, late, coming] = await Promise.all([
    actions.length ? db.select({ id: t.audit.id, action: t.audit.action, about: t.audit.about, detail: t.audit.detail, at: t.audit.at, by: t.audit.userId, ...person }).from(t.audit).leftJoin(t.users, eq(t.users.id, t.audit.userId)).where(and(eq(t.audit.branchId, branchId), gte(t.audit.at, from), inArray(t.audit.action, actions))).orderBy(desc(t.audit.id)).limit(80) : [],
    tell.cash ? db.select({ id: s.id, no: s.no, status: s.status, day: s.day, expected: s.expected, counted: s.counted, reason: s.reason, openedAt: s.openedAt, closedAt: s.closedAt, counter: t.counters.name, ...person }).from(s).innerJoin(t.users, eq(t.users.id, s.userId)).innerJoin(t.counters, eq(t.counters.id, s.counterId))
      .where(and(eq(s.branchId, branchId), sql`((${s.status} = 'closed' and ${s.expected} <> ${s.counted} and ${s.closedAt} >= ${from.toISOString()}::timestamptz) or (${s.status} = 'open' and ${s.day} < ${now}))`)).orderBy(desc(s.id)).limit(40) : [],
    tell.cash && on.dayclose ? openDays(db, branchId) : [],
    tell.cash && on.dayclose ? closedDays(db, branchId, { from: first, size: 20 }).then((d) => d.rows.filter((x) => x.status === "sent")) : [],
    tell.out ? db.select({ id: v.id, colour: v.colour, size: v.size, name: t.products.name, supplier: t.suppliers.name, sold: sql<number>`(select coalesce(sum(l.qty - l.returned), 0) from bill_lines l join bills x on x.id = l.bill_id where l.variant_id = variants.id and x.kind <> 'opening' and x.day >= ${addDays(now, -29)})::int`, at: sql<string | null>`(select max(m.at) from moves m where m.variant_id = variants.id)` }).from(v).innerJoin(t.products, eq(t.products.id, v.productId)).leftJoin(t.suppliers, eq(t.suppliers.id, t.products.supplierId))
      .where(and(eq(v.branchId, branchId), eq(v.active, true), eq(t.products.active, true), sql`${v.stock} <= 0`, sql`exists (select 1 from moves m where m.variant_id = variants.id and m.at >= ${from.toISOString()}::timestamptz)`)).limit(60) : [],
    tell.returns ? db.select({ id: r.id, code: r.code, total: r.total, at: r.at, by: r.userId, bill: b.code, ...person }).from(r).innerJoin(b, eq(b.id, r.billId)).innerJoin(t.users, eq(t.users.id, r.userId)).where(and(eq(r.branchId, branchId), gte(r.at, from), gte(r.total, set.rules.maxReturn))).orderBy(desc(r.id)).limit(30) : [],
    tell.bills ? db.select({ id: b.id, code: b.code, total: b.total, at: b.at, by: b.userId, customer: b.customerName, ...person }).from(b).innerJoin(t.users, eq(t.users.id, b.userId)).where(and(eq(b.branchId, branchId), gte(b.at, from), ne(b.kind, "opening"))).orderBy(desc(b.id)).limit(40) : [],
    tell.dues && on.customers ? customerList(db, branchId, { only: "due", size: 100 }).then((c) => c.rows.filter((x) => x.payBy && x.payBy < now && x.payBy >= first)) : [],
    on.transfer ? db.select({ id: t.transfers.id, code: t.transfers.code, at: sql<string>`coalesce(${t.transfers.sentAt}, ${t.transfers.at})`, from: sql<string>`(select x.name from branches x where x.id = transfers.from_id)`, pieces: sql<number>`(select coalesce(sum(l.qty), 0) from transfer_lines l where l.transfer_id = transfers.id)::int` }).from(t.transfers).where(and(eq(t.transfers.toId, branchId), eq(t.transfers.status, "transit"))).limit(20) : [],
  ]);
  const all: News[] = [
    ...notes.map((n) => { const w = watched[n.action]; return { key: `a${n.id}`, group: w.group, icon: w.icon, name: w.name(n.about), small: [n.who, n.detail].filter(Boolean).join(": "), at: n.at, href: w.href?.(n.about), act: w.act, by: n.by }; }),
    ...shifts.map((x): News => {
      if (x.status === "open") return { key: `open${x.id}`, group: "cash", icon: "clock", name: `Shift ${x.no} is still open`, small: list(x.who, x.counter, `since ${shortDay(x.day)}`), at: morning(addDays(x.day, 1)), href: `/cashier?all=1&id=${x.id}`, act: "Close" };
      const d = (x.counted ?? 0) - (x.expected ?? 0);
      return { key: `shift${x.id}`, group: "cash", icon: "wallet", name: `Shift ${x.no} is ${rs(Math.abs(d))} ${d < 0 ? "short" : "over"}`, small: `${x.who}, ${x.counter}${x.reason ? `. Reason: ${x.reason}` : ""}`, at: x.closedAt!, href: `/cashier?all=1&id=${x.id}`, act: "Check" };
    }),
    ...forgotten.map((d): News => ({ key: `day${d}`, group: "cash", icon: "lock", name: `${showDay(d)} is not closed yet`, small: "Close it, so that the numbers of the day stand", at: morning(addDays(d, 1)), href: `/day-closing?day=${d}`, act: "Close" })),
    ...days.map((d): News => ({ key: `sent${d.id}`, group: "cash", icon: "lock", name: `${showDay(d.day)} waits for you`, small: `Closed by ${d.by}, net sales ${rs(d.net)}`, at: morning(addDays(d.day, 1)), href: `/day-closing?day=${d.day}`, act: "Approve" })),
    ...outs.filter((o) => o.sold > 0 && o.at).map((o): News => ({ key: `out${o.id}-${dayOf(new Date(o.at!))}`, group: "stock", icon: "ruler", name: `${list(o.name, o.colour, o.size)} is out`, small: list(`${o.sold} sold in 30 days`, o.supplier && `supplier ${o.supplier}`), at: new Date(o.at!), href: "/stock/reorder", act: "Order" })),
    ...backs.map((x): News => ({ key: `back${x.id}`, group: "changes", icon: "swap", name: `A return of ${rs(x.total)}`, small: list(x.code, `bill ${x.bill}`, x.who), at: x.at, href: "/returns", act: "See", by: x.by })),
    ...bills.map((x): News => ({ key: `bill${x.id}`, group: "money", icon: "rupee", name: `Bill ${x.code}, ${rs(x.total)}`, small: list(x.customer, `by ${x.who}`), at: x.at, href: `/bills?id=${x.id}`, act: "See", by: x.by })),
    ...late.map((c): News => ({ key: `due${c.id}-${c.payBy}`, group: "money", icon: "rupee", name: `${c.name} is late`, small: `${rs(c.due)} since ${showDay(c.since)}`, at: morning(addDays(c.payBy!, 1)), href: c.kind === "wholesale" ? `/wholesale?tab=buyers&only=due&id=${c.id}` : `/customers?only=due&id=${c.id}`, act: "Remind" })),
    ...coming.map((x): News => ({ key: `tr${x.id}`, group: "stock", icon: "truck", name: `${x.code} is on the way to you`, small: `${many(x.pieces, "piece")} from ${x.from}`, at: new Date(x.at), href: `/stock/transfers?id=${x.id}`, act: "Receive" })),
  ];
  return all.filter((x) => x.at <= new Date()).sort((x, y) => y.at.getTime() - x.at.getTime()).slice(0, 120);
}

/** The keys of these that the person has looked at already */
export async function seenOf(db: DB, userId: number, keys: string[]) {
  if (!keys.length) return new Set<string>();
  return new Set((await db.select({ key: t.seen.key }).from(t.seen).where(and(eq(t.seen.userId, userId), inArray(t.seen.key, keys)))).map((x) => x.key));
}
/** Keys are only good within one branch, because the same day can be open in two of them */
export const seenKey = (branchId: number, key: string) => `${branchId}:${key}`;
export async function markSeen(tx: Tx, who: Me, keys: string[]) {
  if (keys.length) await tx.insert(t.seen).values(keys.slice(0, 200).map((key) => ({ userId: who.id, key: seenKey(who.branchId, key.slice(0, 80)) }))).onConflictDoNothing();
  await tx.delete(t.seen).where(and(eq(t.seen.userId, who.id), lt(t.seen.at, new Date(Date.now() - 90 * 864e5))));
}

/* ---------- The numbers beside the words in the side dashboard ---------- */
type Kept = { at: number; keys: [key: string, by: number | null][] };
const kept = ((globalThis as { __news?: Map<string, Kept> }).__news ??= new Map<string, Kept>());
const keep = (branchId: number, list: News[]) => { const keys = list.map((x): Kept["keys"][number] => [seenKey(branchId, x.key), x.by ?? null]); kept.set(`${branchId}`, { at: Date.now(), keys }); return keys; };
/** The page of the notifications has just looked, so the menu uses that */
export const newsNow = (branchId: number, list: News[]) => void keep(branchId, list);
/** The menu stands on every page, so its numbers are looked up at most every 20 seconds */
export async function waiting(db: DB, who: Me, set: Settings, may: { news: boolean }) {
  const name = `${who.branchId}`;
  const [keys] = await Promise.all([
    may.news ? (async () => {
      const old = kept.get(name);
      if (old && Date.now() - old.at < 20_000) return old.keys;
      return keep(who.branchId, await news(db, who.branchId, set));
    })() : [],
  ]);
  const mine = keys.filter(([, by]) => by !== who.id).map(([k]) => k), seen = await seenOf(db, who.id, mine);
  return { news: mine.filter((k) => !seen.has(k)).length };
}

/* ---------- What waits for somebody, on the dashboard ---------- */
export type Job = { icon: IconName; name: string; small: string; href: string; act: string; hot?: boolean };
export async function jobs(db: DB, who: Me, set: Settings, may: (right: "stock" | "buy" | "bill" | "people" | "cash") => boolean): Promise<Job[]> {
  const now = today(), on = set.modules, s = t.shifts;
  const [held, forgotten, sent, odd, coming, order, late, wishes, back, count] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int`, phone: sql<number>`(count(*) filter (where ${t.held.phone}))::int`, who: sql<string | null>`string_agg(distinct ${t.users.name}, ' and ')` }).from(t.held).innerJoin(t.users, eq(t.users.id, t.held.userId)).where(eq(t.held.branchId, who.branchId)),
    on.dayclose ? openDays(db, who.branchId) : [],
    on.dayclose ? db.select({ id: t.dayCloses.id, day: t.dayCloses.day, by: t.users.name }).from(t.dayCloses).innerJoin(t.users, eq(t.users.id, t.dayCloses.userId)).where(and(eq(t.dayCloses.branchId, who.branchId), eq(t.dayCloses.status, "sent"))).orderBy(asc(t.dayCloses.day)).limit(3) : [],
    db.select({ id: s.id, no: s.no, diff: sql<number>`(${s.counted} - ${s.expected})::float8`.mapWith(Number), who: t.users.name, counter: t.counters.name }).from(s).innerJoin(t.users, eq(t.users.id, s.userId)).innerJoin(t.counters, eq(t.counters.id, s.counterId)).where(and(eq(s.branchId, who.branchId), eq(s.status, "closed"), isNull(s.reviewedAt), sql`${s.counted} <> ${s.expected}`)).orderBy(desc(s.id)).limit(3),
    on.transfer ? db.select({ id: t.transfers.id, code: t.transfers.code, from: sql<string>`(select x.name from branches x where x.id = transfers.from_id)`, pieces: sql<number>`(select coalesce(sum(l.qty), 0) from transfer_lines l where l.transfer_id = transfers.id)::int` }).from(t.transfers).where(and(eq(t.transfers.toId, who.branchId), eq(t.transfers.status, "transit"))).limit(3) : [],
    may("stock") || may("buy") ? orderCount(db, who.branchId) : 0,
    on.customers ? customerList(db, who.branchId, { only: "due", size: 200 }).then((c) => c.rows.filter((x) => x.payBy && x.payBy < now)) : [],
    on.customers && on.whatsapp && set.whatsapp.birthday ? db.select({ name: t.customers.name }).from(t.customers).where(and(eq(t.customers.branchId, who.branchId), eq(t.customers.active, true), sql`to_char(${t.customers.birthday}, 'MM-DD') = ${now.slice(5)}`)).limit(50) : [],
    on.damage ? db.select({ n: sql<number>`coalesce(sum(l.qty - l.replaced), 0)::int`, supplier: sql<string | null>`string_agg(distinct x.name, ', ')`, since: sql<string | null>`min(r.day)::text` }).from(sql`supplier_returns r join supplier_return_lines l on l.return_id = r.id join suppliers x on x.id = r.supplier_id`).where(sql`r.branch_id = ${who.branchId} and r.want = 'replace' and r.status <> 'done' and l.qty > l.replaced`) : [],
    on.counts ? db.select({ id: t.counts.id, code: t.counts.code, name: t.counts.name }).from(t.counts).where(and(eq(t.counts.branchId, who.branchId), eq(t.counts.status, "open"))).limit(2) : [],
  ]);
  const out: (Job | false | undefined)[] = [
    held[0].phone > 0 && { icon: "phone", name: `${many(held[0].phone, "bill")} started on a phone`, small: `By ${held[0].who}`, href: "/pos", act: "Open", hot: true },
    ...sent.map((d): Job => ({ icon: "lock", name: `${showDay(d.day)} waits for you`, small: `Closed by ${d.by}`, href: `/day-closing?day=${d.day}`, act: "Approve", hot: true })),
    forgotten.length > 0 && { icon: "lock", name: forgotten.length === 1 ? `${showDay(forgotten[0])} is not closed` : `${forgotten.length} days are not closed`, small: "The numbers of the day are still open", href: `/day-closing?day=${forgotten[0]}`, act: "Close" },
    ...odd.map((x): Job => ({ icon: "wallet", name: `Shift ${x.no} is ${rs(Math.abs(x.diff))} ${x.diff < 0 ? "short" : "over"}`, small: `${x.who}, ${x.counter}`, href: `/cashier?all=1&id=${x.id}`, act: "Check" })),
    ...coming.map((x): Job => ({ icon: "truck", name: `${many(x.pieces, "piece")} on the way to you`, small: `${x.code}, from ${x.from}`, href: `/stock/transfers?id=${x.id}`, act: "Receive" })),
    order > 0 && { icon: "ruler", name: `${many(order, "size")} to order`, small: "Out, or nearly out", href: "/stock/reorder", act: "Order" },
    late.length > 0 && { icon: "rupee", name: `${many(late.length, "customer")} ${late.length === 1 ? "pays" : "pay"} late`, small: `${rs(late.reduce((x, c) => x + c.due, 0))} is open`, href: "/customers?only=due", act: "Remind" },
    wishes.length > 0 && { icon: "gift", name: wishes.length === 1 ? `${wishes[0].name} has a birthday` : `${wishes.length} birthdays today`, small: "Send a wish on WhatsApp", href: "/customers?only=birthday", act: "Wish" },
    !!back[0]?.n && { icon: "box", name: `${many(back[0].n, "new piece")} should come`, small: `From ${back[0].supplier}, sent back ${daysBetween(back[0].since!, now) ? `since ${shortDay(back[0].since)}` : "today"}`, href: "/stock/damage", act: "Look" },
    ...count.map((x): Job => ({ icon: "scan", name: "A count is not finished", small: list(x.code, x.name), href: `/stock/counts?id=${x.id}`, act: "Count on" })),
    held[0].n - held[0].phone > 0 && { icon: "pause", name: `${many(held[0].n - held[0].phone, "bill")} on hold`, small: `By ${held[0].who}`, href: "/pos", act: "Open" },
  ];
  return out.filter((x) => !!x);
}
