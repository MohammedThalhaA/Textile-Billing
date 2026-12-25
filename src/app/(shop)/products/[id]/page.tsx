import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { need } from "@/server/core";
import { Btn, Page } from "@/ui/parts";
import { Editor } from "../editor";
import { editorData } from "../data";

export const metadata: Metadata = { title: "Change product" };
export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { me, db } = await need("products.edit");
  const data = await editorData(db, me.branchId, Number((await params).id) || -1);
  if (!data.product) notFound();
  return <Page title={data.product.name} tools={<Btn href={`/products/new?copy=${data.product.id}`} icon="file" line>Copy it</Btn>}><Editor {...data} key={data.product.id} /></Page>;
}
