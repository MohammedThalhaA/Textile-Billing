import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { showTime, today } from "@/lib/format";
import { may, need } from "@/server/core";
import { openShift } from "@/server/money";
import { offersNow } from "@/server/offers";
import { quickProducts } from "@/server/quick";
import { Counter } from "./counter";

export const metadata: Metadata = { title: "POS Counter" };
export default async function Pos() {
  const { me, set, db } = await need("bill");
  const shift = await openShift(db, me.id, me.branchId);
  const counterId = shift?.counterId ?? me.counterId;
  const [offers, quick, cats, suppliers, counters, open] = await Promise.all([
    set.modules.offers ? offersNow(db, me.branchId, today(), counterId) : [], quickProducts(db, me.branchId), db.select({ id: t.categories.id, name: t.categories.name }).from(t.categories).where(and(eq(t.categories.branchId, me.branchId), isNull(t.categories.parentId), eq(t.categories.active, true), sql`exists (select 1 from products where products.category_id = categories.id and products.active)`)).orderBy(asc(t.categories.id)).limit(8),
    db.select({ name: t.suppliers.name }).from(t.suppliers).where(and(eq(t.suppliers.branchId, me.branchId), eq(t.suppliers.active, true))).orderBy(asc(t.suppliers.name)).limit(300),
    db.select({ id: t.counters.id, name: t.counters.name }).from(t.counters).where(and(eq(t.counters.branchId, me.branchId), eq(t.counters.active, true))).orderBy(asc(t.counters.id)),
    db.select({ counterId: t.shifts.counterId, name: t.users.name }).from(t.shifts).innerJoin(t.users, eq(t.users.id, t.shifts.userId)).where(and(eq(t.shifts.branchId, me.branchId), eq(t.shifts.status, "open"))),
  ]);
  const boss = me.role === "owner" || me.role === "manager";
  return (
    <Counter place={`${me.branchId}-${me.id}`} boss={boss} free={boss || me.bigDiscount} offers={offers} quick={quick} cats={cats}
      set={{ shop: set.shop.name, points: set.points, pay: set.pay, whatsapp: set.whatsapp, modules: set.modules, rules: set.rules, sellers: set.sellers }} suppliers={suppliers.map((s) => s.name)} counterId={counterId} counter={counters.find((c) => c.id === counterId)?.name ?? ""}
      counters={counters.map((c) => ({ ...c, busy: open.find((o) => o.counterId === c.id)?.name ?? "" }))} shift={shift ? { no: shift.no, since: showTime(shift.openedAt) } : null}
      can={{ people: may(me, "people", set), back: set.modules.returns && may(me, "return", set), screen: set.modules.screen, leave: me.role !== "cashier" && may(me, "reports", set) }} today={today()} />
  );
}
