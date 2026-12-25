import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { rs, showDay } from "@/lib/format";
import { Qr, upiLink } from "@/lib/qr";
import { db, settings } from "@/server/core";
import { billOf, paperOf } from "@/server/selling";
import { asInvoice, BillPaper, invoicePage } from "@/ui/paper";
import { PrintButton } from "@/ui/print";

export const metadata: Metadata = { title: "Your bill", robots: { index: false, follow: false } };
/** What a customer sees who opens the link of a bill or scans its code. Nobody has to sign in, only the long address opens it. */
export default async function PublicBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const bill = /^[\w-]{12,}$/.test(token) ? await billOf(await db(), { token }) : null;
  if (!bill) notFound();
  const set = await settings();
  const pay = bill.due > 0 && set.pay.upi, paper = { ...paperOf(bill), customer: bill.customerName ? { name: bill.customerName } : undefined };
  return (
    <main className="on-screen their-bill ground">
      {asInvoice(paper, "A4") ? <style>{invoicePage}</style> : null}
      <header><h1>Thank you{bill.customerName ? `, ${bill.customerName.split(" ")[0]}` : ""}!</h1><p>{set.shop.name}, {showDay(bill.day)}</p></header>
      {pay ? <section className="card due-card"><Qr text={upiLink(set.pay, set.shop.name, bill.due, `Bill ${bill.code}`)} label="QR code for paying with UPI" /><div><strong>{rs(bill.due)} is still open</strong><p className="soft">Scan with any UPI app, or press the button on your phone.</p><a className="btn btn-small" href={upiLink(set.pay, set.shop.name, bill.due, `Bill ${bill.code}`)}>Pay now</a></div></section> : null}
      {bill.kind === "wholesale" ? <BillPaper bill={paper} set={set} size="A4" /> : <div className="slip"><i className="slot no-print" /><div className="clip"><BillPaper bill={paper} set={set} size="80" /></div></div>}
      <PrintButton />
    </main>
  );
}
