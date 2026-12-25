import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { isDay, money, num, showDay, weekday, when } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { closingOf } from "@/server/closing";
import { need } from "@/server/core";
import { paperFor } from "@/server/print";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";
import { SlipPaper } from "@/ui/slip";

export const metadata: Metadata = { title: "Day closing" };
export default async function PrintDay({ params, searchParams }: { params: Promise<{ day: string }>; searchParams: Query }) {
  const { me, set, db } = await need("cash", "dayclose");
  const q = await searchParams, { day } = await params;
  if (!isDay(day)) notFound();
  const [d, [branch], size] = await Promise.all([closingOf(db, me.branchId, day), db.select().from(t.branches).where(eq(t.branches.id, me.branchId)), paperFor(db, me, set, one(q.size))]);
  const { sums: s, cash: c, closed } = d, diff = c.counted === null ? null : c.counted - c.expected, profit = me.role !== "cashier" || set.rules.cashierProfit, seen = closed?.detail ?? {};
  const off = (n: number) => (n ? `${n < 0 ? "Missing" : "Too much"}` : "The cash matches");
  return (
    <main className="on-screen">
      <style>{size === "80" || size === "58" ? "@page{margin:0}" : `@page{size:${size};margin:${size === "A5" ? 9 : 12}mm}`}</style>
      <SlipPaper set={set} branch={branch} size={size} slip={{
        title: closed ? "Day closing" : "Day, not closed yet", code: showDay(day), small: weekday(day),
        parts: [
          { name: "Sales", rows: [["Bills", num(s.bills)], ["Pieces", num(s.pieces)], ["Gross sales", money(s.gross)], ...(s.returns ? [["Came back", money(-s.returns)] as [string, string]] : []), ["Net sales", money(s.net), "big"], ...(s.off ? [["Discount given", money(s.off)] as [string, string]] : []), ...(profit ? [["Gross profit", money(s.profit)] as [string, string]] : [])] },
          { name: "How they paid", rows: d.modes.map((m) => [`${modeName(m.mode)}, ${m.n}`, money(m.amount)]) },
          { name: "Cash", rows: [["Opening cash", money(c.opening)], ["Cash sales", money(c.sales)], ["Dues in cash", money(c.dues)], ["Cash in", money(c.cashIn)], ["Cash out", money(-c.cashOut)], ["Paid from the drawer", money(-c.paidOut)], ["Cash paid back", money(-c.refunds)], ["Should be there", money(c.expected), "strong"], ...(c.counted === null ? [] : [["Counted", money(c.counted), "strong"], [off(diff!), money(Math.abs(diff!)), "big"]] as [string, string, "strong" | "big"][])] },
          { name: "Shifts", rows: d.shifts.map((x) => [`${x.no}, ${x.who}, ${x.counter}`, x.status === "open" ? "Open" : money(x.counted ?? 0)]) },
          { name: "Looked at", rows: [...("upiSeen" in seen ? [["UPI in the app", money(seen.upiSeen)] as [string, string]] : []), ...("cardSeen" in seen ? [["Card machine", money(seen.cardSeen)] as [string, string]] : [])] },
        ],
        end: [...(closed ? [`Closed by ${closed.by}, ${when(closed.at)}`] : []), ...(closed?.boss && closed.boss !== closed.by ? [`Approved by ${closed.boss}`] : []), ...(closed?.note ? [closed.note] : [])], sign: ["Cashier", "Manager"],
      }} />
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
