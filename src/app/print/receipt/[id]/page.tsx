import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { inWords, money, showDay, showTime, dayOf } from "@/lib/format";
import { modeName, papers, type Paper } from "@/lib/rules";
import { need } from "@/server/core";
import { paymentOf } from "@/server/money";
import { PaperHead } from "@/ui/paper";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "Receipt" };
/** The paper for money that came in from a customer, or went out to a supplier, for an expense or back to a customer */
export default async function PrintReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need(["cash", "buy", "reports"]);
  const q = await searchParams, p = await paymentOf(db, me.branchId, Number((await params).id) || 0);
  if (!p) notFound();
  const [[branch], [counter]] = await Promise.all([db.select().from(t.branches).where(eq(t.branches.id, me.branchId)), me.counterId ? db.select({ paper: t.counters.paper }).from(t.counters).where(and(eq(t.counters.id, me.counterId), eq(t.counters.branchId, me.branchId))) : []]);
  const out = p.dir === "out", asked = one(q.size) as Paper, size: Paper = asked in papers ? asked : out ? "A5" : ((counter?.paper as Paper) || set.bill.paper);
  const roll = size === "80" || size === "58", title = out ? "Payment voucher" : "Receipt", who = p.name;
  const how: [string, string] = [out ? "Paid by" : "How", [modeName(p.mode), p.kind === "expense" ? "" : p.ref].filter(Boolean).join(", ")];
  const facts = [[out ? "Paid to" : "Received from", who], how].filter(([, x]) => x);
  const left = p.amount - p.to.reduce((a, x) => a + x.amount, 0);
  return (
    <main className="on-screen">
      <style>{roll ? "@page{margin:0}" : `@page{size:${size};margin:${size === "A5" ? 9 : 12}mm}`}</style>
      {roll ? (
        <section className={`pp-roll pp-${size}`}>
          {set.shop.logoId ? <img className="pp-logo" src={`/file/${set.shop.logoId}`} alt="" /> : null}
          <h2>{set.shop.name}</h2>
          <p>{branch.address || set.shop.address}{branch.phone || set.shop.phone ? <><br />Phone {branch.phone || set.shop.phone}</> : null}</p>
          <p className="pp-copy">{title}{p.void ? ", CANCELLED" : ""}</p>
          <div className="pp-row pp-top"><span>{p.code}</span><span>{showDay(p.day)}{dayOf(p.at) === p.day ? `, ${showTime(p.at)}` : ""}</span></div>
          <div className="pp-lines">
            {facts.map(([a, b]) => <div key={a} className="pp-row"><span>{a}</span><span>{b}</span></div>)}
            {p.to.map((x) => <div key={x.id} className="pp-row"><span>For {x.code}</span><span>{money(x.amount)}</span></div>)}
            {p.note ? <div className="pp-row"><span>{p.note}</span></div> : null}
            {left > 0 && !out ? <div className="pp-row"><span>Kept as advance</span><span>{money(left)}</span></div> : null}
          </div>
          <div className="pp-row pp-total"><span>{out ? "Paid" : "Received"}</span><span>{money(p.amount)}</span></div>
          <p className="pp-small">{inWords(p.amount)}</p>
          {p.open != null && !out ? <div className="pp-row pp-strong"><span>Open now</span><span>{money(p.open)}</span></div> : null}
          <p className="pp-small">{out ? "Written" : "Taken"} by {p.who}</p>
          {out ? <p className="pp-got">Received by</p> : null}
        </section>
      ) : (
        <section className={`pp-sheet pp-${size}`}>
          <PaperHead set={set} branch={branch} title={p.void ? `${title}, cancelled` : title}>{p.code}<br />{showDay(p.day)}</PaperHead>
          <div className="pp-to">{who ? <><span>{facts[0][0]}</span><strong>{who}</strong></> : null}<p>{[`${how[0]}${out ? "" : ":"} ${how[1]}`, p.note].filter(Boolean).join(". ")}</p></div>
          <table>
            <thead><tr><th>For</th><th>Date</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {p.to.map((x) => <tr key={x.id}><td>{x.code}</td><td>{showDay(x.day)}</td><td className="num">{money(x.amount)}</td></tr>)}
              {left > 0 ? <tr><td>Advance</td><td /><td className="num">{money(left)}</td></tr> : null}
            </tbody>
          </table>
          <div className="pp-foot"><div className="pp-pay"><p><b>{inWords(p.amount)}</b></p></div><dl><div className="pp-total"><dt>{out ? "Paid" : "Received"}</dt><dd>{money(p.amount)}</dd></div>{p.open != null ? <div><dt>Open now</dt><dd>{money(p.open)}</dd></div> : null}</dl></div>
          <footer><p>Written by {p.who}</p>{out ? <p className="pp-sign">Received by</p> : null}<p className="pp-sign">For {set.shop.name}</p></footer>
        </section>
      )}
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
