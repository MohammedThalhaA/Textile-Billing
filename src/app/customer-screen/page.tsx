import type { Metadata } from "next";
import { need } from "@/server/core";
import { Second } from "./second";
export const metadata: Metadata = { title: "Screen for the customer" };
export default async function CustomerScreen() {
  const { set } = await need("bill", "screen");
  return <Second shop={set.shop.name} logo={set.shop.logoId} />;
}
