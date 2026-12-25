import type { Metadata } from "next";
import { need } from "@/server/core";
import { one, type Query } from "@/ui/parts";
import { CustomerBook } from "./book";

export const metadata: Metadata = { title: "Customers" };
export default async function Customers({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need(["people", "cash"], "customers");
  const q = await searchParams;
  return <CustomerBook kind="retail" path="/customers" title={one(q.only) === "due" ? "Customers who have to pay" : "Customers"} q={q} me={me} set={set} db={db} />;
}
