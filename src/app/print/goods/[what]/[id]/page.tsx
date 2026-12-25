import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { money, num, showDay, today } from "@/lib/format";
import { need } from "@/server/core";
import { countLinesOf } from "@/server/counts";
import { transferOf } from "@/server/transfers";
import { PaperHead } from "@/ui/paper";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "List" };
type Sheet = { title: string; day: string; to?: { word: string; name: string; more: string }; heads: string[]; nums: number[]; rows: (string | number)[][]; sums: [string, string][]; sign: string[] };
/** A list that goes with goods, on A4: a transfer, a return to a supplier, or a sheet to count by hand */
export default async function PrintGoods({ params, searchParams }: { params: Promise<{ what: string; id: string }>; searchParams: Query }) {
  const { what, id } = await params, q = await searchParams, no = Number(id) || 0;
  const { me, set, db } = await need("stock");
  const [branch] = await db.select().from(t.branches).where(eq(t.branches.id, me.branchId));
  let x: Sheet | null = null;
  if (what === "transfer") {
    const tr = await transferOf(db, me.branchId, no);
    if (tr) {
      const [to] = await db.select().from(t.branches).where(eq(t.branches.id, tr.toId)), done = tr.status === "done";
      x = { title: `Transfer ${tr.code}`, day: showDay(tr.day), to: { word: "To", name: tr.to, more: [to.address, to.phone].filter(Boolean).join(", ") || `From ${tr.from}` }, heads: ["Product", "Article", "Colour", "Size", "Sent", "Received"], nums: [4, 5], rows: tr.lines.map((l) => [l.name, l.code, l.colour, l.size, l.qty, done ? (l.received ?? 0) : ""]), sums: [["Pieces", num(tr.pieces)], ...(done ? [["Received", num(tr.got ?? 0)] as [string, string]] : [])], sign: [`Sent, ${tr.from}`, `Received, ${tr.to}`] };
    }
  }
  if (what === "back") {
    const [r] = await db.select({ r: t.supplierReturns, s: t.suppliers }).from(t.supplierReturns).innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierReturns.supplierId)).where(and(eq(t.supplierReturns.id, no), eq(t.supplierReturns.branchId, me.branchId)));
    if (r) {
      const lines = await db.select({ l: t.supplierReturnLines, name: t.products.name, code: t.products.code, size: t.variants.size, colour: t.variants.colour }).from(t.supplierReturnLines).innerJoin(t.variants, eq(t.variants.id, t.supplierReturnLines.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.supplierReturnLines.returnId, no)).orderBy(asc(t.supplierReturnLines.id));
      x = { title: `Goods returned ${r.r.code}`, day: showDay(r.r.day), to: { word: "To", name: r.s.name, more: [r.s.phone, r.s.address].filter(Boolean).join(", ") }, heads: ["Product", "Article", "Colour", "Size", "Reason", "Pieces", "Rate", "Amount"], nums: [5, 6, 7], rows: lines.map(({ l, ...p }) => [p.name, p.code, p.colour, p.size, l.reason, l.qty, money(l.cost), money(l.cost * l.qty)]), sums: [["Pieces", num(lines.reduce((a, { l }) => a + l.qty, 0))], ["Value", money(lines.reduce((a, { l }) => a + l.qty * l.cost, 0))], ["Please send", r.r.want === "credit" ? "Credit" : "New pieces"]], sign: [`For ${set.shop.name}`, "Received"] };
    }
  }
  if (what === "count") {
    const [c] = await db.select().from(t.counts).where(and(eq(t.counts.id, no), eq(t.counts.branchId, me.branchId)));
    if (c) {
      const lines = await countLinesOf(db, c.id), done = c.status === "done";
      // The number of the system is not printed while counting, so that nobody simply copies it
      x = { title: `Stock count ${c.code}`, day: showDay(today()), to: { word: "What", name: c.name, more: "" }, heads: ["Product", "Article", "Colour", "Size", ...(done ? ["In the system"] : []), "Counted", "Note"], nums: done ? [4, 5] : [4], rows: lines.map((l) => [l.name, l.code, l.colour, l.size, ...(done ? [l.expected] : []), l.counted ?? "", l.note]), sums: [["Sizes", num(lines.length)]], sign: ["Counted by", "Checked by"] };
    }
  }
  if (!x) notFound();
  return (
    <main className="on-screen">
      <style>{"@page{size:A4;margin:12mm}"}</style>
      <section className="pp-sheet">
        <PaperHead set={set} branch={branch} title={x.title}>{x.day}</PaperHead>
        {x.to ? <div className="pp-to"><span>{x.to.word}</span><strong>{x.to.name}</strong><p>{x.to.more}</p></div> : null}
        <table>
          <thead><tr>{x.heads.map((h, i) => <th key={h} className={x.nums.includes(i) ? "num" : undefined}>{h}</th>)}</tr></thead>
          <tbody>{x.rows.map((r, n) => <tr key={n}>{r.map((v, i) => <td key={i} className={x.nums.includes(i) ? "num" : undefined}>{v}</td>)}</tr>)}</tbody>
        </table>
        <div className="pp-foot"><div className="pp-pay" /><dl>{x.sums.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></div>
        <footer>{x.sign.map((s) => <p key={s} className="pp-sign">{s}</p>)}</footer>
      </section>
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
