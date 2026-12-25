import { and, asc, eq, ne } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { t } from "@/db";
import { need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { transferOf } from "@/server/transfers";
import { one, type Query } from "@/ui/parts";
import { TransferForm } from "./form";

export const metadata: Metadata = { title: "New transfer" };
export default async function NewTransfer({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("stock", "transfer");
  const id = Number(one((await searchParams).id)) || 0;
  const [others, tr] = await Promise.all([db.select({ id: t.branches.id, name: t.branches.name }).from(t.branches).where(and(eq(t.branches.active, true), ne(t.branches.id, me.branchId))).orderBy(asc(t.branches.id)), id ? transferOf(db, me.branchId, id) : null]);
  if (!others.length || (id && (!tr || tr.status !== "draft" || tr.fromId !== me.branchId))) redirect(`/stock/transfers${tr ? `?id=${tr.id}` : ""}`);
  const items = tr ? (await Promise.all([...new Set(tr.lines.map((l) => l.productId))].map((productId) => itemsOf(db, me.branchId, { productId })))).flat() : [];
  return <TransferForm key={id} from={me.branch} others={others} value={me.role !== "cashier" || set.rules.cashierProfit} draft={tr ? { id: tr.id, code: tr.code, toId: tr.toId, note: tr.note, items, qty: Object.fromEntries(tr.lines.map((l) => [l.variantId, l.qty])) } : null} />;
}
