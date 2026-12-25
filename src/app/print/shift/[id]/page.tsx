import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { money, num, rs, showDay, showTime, when } from "@/lib/format";
import { shiftList } from "@/server/cash";
import { need } from "@/server/core";
import { paperFor } from "@/server/print";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";
import { SlipPaper } from "@/ui/slip";

export const metadata: Metadata = { title: "Shift" };
export default async function PrintShift({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need("cash");
  const q = await searchParams, id = Number((await params).id) || 0;
  const [[x], [branch], size] = await Promise.all([shiftList(db, me.branchId, { id, userId: me.role === "cashier" ? me.id : undefined, limit: 1 }), db.select().from(t.branches).where(eq(t.branches.id, me.branchId)), paperFor(db, me, set, one(q.size))]);
  if (!x) notFound();
  const s = x.sums, open = x.status === "open", expected = open ? s.expected : (x.expected ?? 0), diff = (x.counted ?? 0) - expected;
  const notes = Object.entries(x.notes ?? {}).map(([k, n]) => [Number(k), Number(n)] as const).filter(([, n]) => n).sort((a, b) => b[0] - a[0]);
  return (
    <main className="on-screen">
      <style>{size === "80" || size === "58" ? "@page{margin:0}" : `@page{size:${size};margin:${size === "A5" ? 9 : 12}mm}`}</style>
      <SlipPaper set={set} branch={branch} size={size} slip={{
        title: open ? "Shift, still open" : "Shift closing", code: `Shift ${x.no}, ${x.counter}`, small: showDay(x.day),
        parts: [
          { rows: [["Cashier", x.who], ["Opened", showTime(x.openedAt)], ["Closed", x.closedAt ? when(x.closedAt).replace(/^Today, /, "") : ""]] },
          { name: "Sales", rows: [["Bills", num(s.bills)], ["Billed", money(s.total), "strong"], ["UPI", money(s.upi)], ["Card", money(s.card)], ["Bank", money(s.bank)], ["On credit", money(s.credit)]] },
          { name: "Cash", rows: [["Opening cash", money(s.opening)], ["Cash sales", money(s.sales)], ["Dues in cash", money(s.dues)], ["Cash in", money(s.cashIn)], ["Cash out", money(-s.cashOut)], ["Paid from the drawer", money(-s.paidOut)], ["Cash paid back", money(-s.refunds)], ["Should be there", money(expected), "strong"], ...(open ? [] : [["Counted", money(x.counted ?? 0), "strong"], [diff ? (diff < 0 ? "Missing" : "Too much") : "The cash matches", money(Math.abs(diff)), "big"]] as [string, string, "strong" | "big"][])] },
          { name: "Counted", rows: notes.map(([k, n]) => (k === 1 ? ["Coins", rs(n * 100)] : [`${rs(k * 100)} \u00d7 ${n}`, rs(k * n * 100)])) },
        ],
        end: [...(x.reason ? [`Reason: ${x.reason}`] : []), ...(x.boss ? [`Approved by ${x.boss}`] : [])], sign: ["Cashier", "Manager"],
      }} />
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
