import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { t } from "@/db";
import { qrImage } from "@/lib/qr";
import { papers, type Paper } from "@/lib/rules";
import { need } from "@/server/core";
import { billOf, paperOf, returnPaper } from "@/server/selling";
import { asInvoice, BillPaper, invoicePage } from "@/ui/paper";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "Bill" };
/** The length of a roll is measured right before printing */
const page: Record<Paper, string> = { "80": "@page{margin:0}", "58": "@page{margin:0}", A4: "@page{size:A4;margin:12mm}", A5: "@page{size:A5;margin:9mm}" };
/** The paper of a bill. ?return=5 prints the credit note number 5 instead. */
export default async function PrintBill({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need();
  const q = await searchParams, id = Number((await params).id);
  const back = Number(one(q.return)) || 0;
  const bill = back ? null : await billOf(db, { id, branchId: me.branchId });
  const paper = back ? await returnPaper(db, me.branchId, back) : bill ? paperOf(bill) : null;
  if (!paper) notFound();
  const [counter] = me.counterId ? await db.select({ paper: t.counters.paper }).from(t.counters).where(and(eq(t.counters.id, me.counterId), eq(t.counters.branchId, me.branchId))) : [];
  const asked = one(q.size) as Paper;
  const size: Paper = asked in papers ? asked : paper.kind === "wholesale" ? "A4" : ((counter?.paper as Paper) || set.bill.paper);
  const h = await headers(), host = h.get("x-forwarded-host") ?? h.get("host"), proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0];
  return (
    <main className="on-screen">
      <style>{asInvoice(paper, size) ? invoicePage : page[size]}</style>
      <BillPaper bill={paper} set={set} size={size} qr={bill ? qrImage(`${proto}://${host}/b/${bill.token}`) : undefined} copy={one(q.copy) || undefined} />
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
