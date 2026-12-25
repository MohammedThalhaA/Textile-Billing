import { redirect } from "next/navigation";
import { may, need } from "@/server/core";
export default async function Home() {
  const { me, set } = await need();
  redirect(may(me, "reports", set) && me.role !== "cashier" ? "/dashboard" : "/pos");
}
