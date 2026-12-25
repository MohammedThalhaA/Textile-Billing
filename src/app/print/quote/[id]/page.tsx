import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { need } from "@/server/core";
import { quotePaper } from "@/server/wholesale";
import { BillPaper } from "@/ui/paper";
import { one, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "Quotation" };
export default async function PrintQuote({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need("wholesale", "wholesale");
  const paper = await quotePaper(db, me.branchId, Number((await params).id) || 0);
  if (!paper) notFound();
  return (
    <main className="on-screen">
      <style>{"@page{size:A4;margin:12mm}"}</style>
      <BillPaper bill={paper} set={set} size="A4" />
      {one((await searchParams).auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
