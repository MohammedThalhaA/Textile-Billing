import type { Metadata } from "next";
import { need } from "@/server/core";
import { one, Page, type Query } from "@/ui/parts";
import { Editor } from "../editor";
import { editorData } from "../data";

export const metadata: Metadata = { title: "Add product" };
export default async function NewProduct({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("products.edit");
  const data = await editorData(db, me.branchId, Number(one((await searchParams).copy)) || 0);
  return <Page title="Add product" back="/products"><Editor {...data} product={data.product ? { ...data.product, id: 0, code: "", name: `${data.product.name} copy`, rows: data.product.rows.map((r) => ({ ...r, id: null, sku: "", barcode: "", stock: 0 })) } : null} /></Page>;
}
