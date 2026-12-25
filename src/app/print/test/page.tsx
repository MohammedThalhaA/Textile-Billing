import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { today } from "@/lib/format";
import { qrImage } from "@/lib/qr";
import { papers, type Paper } from "@/lib/rules";
import { need } from "@/server/core";
import { paperFor } from "@/server/print";
import { BillPaper, sampleBill } from "@/ui/paper";
import { one, Picks, type Query } from "@/ui/parts";
import { PrintButton, PrintNow } from "@/ui/print";

export const metadata: Metadata = { title: "Test bill" };
/** Shows whether the printer, the size of the paper and the scanner fit together */
export default async function PrintTest({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("settings"), q = await searchParams, size = await paperFor(db, me, set, one(q.size));
  const [branch] = await db.select().from(t.branches).where(eq(t.branches.id, me.branchId));
  const bill = { ...sampleBill(set), day: today(), at: new Date().toISOString(), branch: { name: branch.name, address: branch.address || set.shop.address, phone: branch.phone || set.shop.phone } };
  return (
    <main className="on-screen">
      <style>{size === "80" || size === "58" ? "@page{margin:0}" : `@page{size:${size};margin:${size === "A5" ? 9 : 12}mm}`}</style>
      <div className="no-print"><Picks label="Paper" items={(Object.entries(papers) as [Paper, string][]).map(([k, name]) => ({ name, on: k === size, href: `/print/test?size=${k}` }))} /></div>
      <BillPaper bill={bill} set={set} size={size} qr={qrImage(set.shop.name)} copy="Test, not a bill" />
      {one(q.auto) ? <PrintNow /> : <PrintButton />}
    </main>
  );
}
