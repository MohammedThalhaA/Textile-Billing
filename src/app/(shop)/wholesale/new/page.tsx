import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { t } from "@/db";
import { addDays, today } from "@/lib/format";
import { may, need } from "@/server/core";
import { buyerOf } from "@/server/customers";
import { startAgain, startQuote, type Start } from "@/server/wholesale";
import { one, type Query } from "@/ui/parts";
import { WholesaleForm } from "./form";

export const metadata: Metadata = { title: "Wholesale billing" };
export default async function NewInvoice({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("wholesale", "wholesale"), q = await searchParams;
  const quote = Number(one(q.quote)) || 0, again = Number(one(q.again)) || 0, buyerId = Number(one(q.buyer)) || 0;
  const start: Start | null = quote ? await startQuote(db, me.branchId, quote) : again ? await startAgain(db, me.branchId, again) : null;
  const buyer = !start && buyerId ? await buyerOf(db, me.branchId, buyerId) : null;
  const h = t.held, held = await db.select({ id: h.id, label: h.label, pieces: h.pieces, total: h.total, at: h.at, who: t.users.name }).from(h).innerJoin(t.users, eq(t.users.id, h.userId)).where(and(eq(h.branchId, me.branchId), eq(h.kind, "wholesale"))).orderBy(asc(h.id));
  const day = today();
  return <WholesaleForm place={`${me.branchId}-${me.id}`} start={start ?? (buyer ? { from: "", buyer, lines: [], items: [], quoteId: null, note: "", charges: 0 } : null)} held={held} today={day} month={addDays(day, 30)} fortnight={addDays(day, 14)} boss={me.role !== "cashier"} people={may(me, "people", set)}
    set={{ points: set.points, pay: set.pay, whatsapp: set.whatsapp, modules: set.modules, rules: set.rules, sellers: set.sellers, shop: set.shop.wholesaleName || set.shop.name }} />;
}
