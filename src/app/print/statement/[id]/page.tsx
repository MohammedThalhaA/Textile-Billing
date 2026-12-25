import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { addDays, money, showDay, today } from "@/lib/format";
import { need } from "@/server/core";
import { buyerOf, customerLedger } from "@/server/customers";
import { PaperHead } from "@/ui/paper";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "Statement" };
/** Everything between the shop and one customer on A4. ?time=all shows more than the last 12 months. */
export default async function PrintStatement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need(["people", "cash"], "customers");
  const q = await searchParams, c = await buyerOf(db, me.branchId, Number((await params).id) || 0);
  if (!c) notFound();
  const from = one(q.time) === "all" ? "" : addDays(today(), -365);
  const [all, [branch]] = await Promise.all([customerLedger(db, me.branchId, c.id), db.select().from(t.branches).where(eq(t.branches.id, me.branchId))]);
  const rows = all.filter((e) => e.day >= from), before = all.filter((e) => e.day < from).at(-1)?.after ?? 0, end = c.due - c.advance;
  return (
    <main className="on-screen">
      <style>{"@page{size:A4;margin:12mm}"}</style>
      <section className="pp-sheet">
        <PaperHead set={set} branch={branch} title="Statement">{from ? `${showDay(rows[0]?.day ?? from)} to ` : "Up to "}{showDay(today())}</PaperHead>
        <div className="pp-to"><span>For</span><strong>{c.name}</strong><p>{[c.phone, c.address].filter(Boolean).join(", ")}</p></div>
        <table>
          <thead><tr><th>Date</th><th>What</th><th>Details</th><th className="num">Bills</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
          <tbody>
            {before ? <tr><td /><td>From before</td><td /><td /><td /><td className="num">{money(before)}</td></tr> : null}
            {rows.map((e) => <tr key={e.key}><td>{showDay(e.day)}</td><td>{e.what}<small>{e.code}</small></td><td>{e.small}</td><td className="num">{e.plus ? money(e.plus) : ""}</td><td className="num">{e.minus ? money(e.minus) : ""}</td><td className="num">{money(e.after)}</td></tr>)}
          </tbody>
        </table>
        <div className="pp-foot">
          <div className="pp-pay"><p>{set.pay.upi ? <>Pay by UPI: {set.pay.upi}<br /></> : null}{set.pay.account ? <>Bank: {set.pay.bank}, {set.pay.accountName}, account {set.pay.account}, IFSC {set.pay.ifsc}</> : null}</p></div>
          <dl>
            <div><dt>Bills</dt><dd>{money(rows.reduce((a, e) => a + e.plus, 0))}</dd></div>
            <div><dt>Paid and came back</dt><dd>{money(rows.reduce((a, e) => a + e.minus, 0))}</dd></div>
            <div className="pp-total"><dt>{end < 0 ? "Held for you" : "To pay"}</dt><dd>{money(Math.abs(end))}</dd></div>
          </dl>
        </div>
        <footer><p>Please tell us within 7 days if something is not right.</p><p className="pp-sign">For {set.shop.name}</p></footer>
      </section>
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
