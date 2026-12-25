import { db, may, me, settings } from "@/server/core";
import { findItems, itemsOf } from "@/server/items";
/** Asked by the search fields while someone types or scans */
export async function GET(req: Request) {
  const who = await me();
  const set = await settings();
  if (!who || !may(who, "products", set)) return Response.json({ error: "signed out" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const productId = Number(q.get("product")) || 0, ids = (q.get("ids") ?? "").split(",").map(Number).filter(Boolean).slice(0, 500);
  const found = ids.length ? { exact: false, items: await itemsOf(await db(), who.branchId, { ids }) } : productId ? { exact: false, items: await itemsOf(await db(), who.branchId, { productId }) } : await findItems(await db(), who.branchId, (q.get("q") ?? "").slice(0, 100));
  // What a piece cost is not sent to people who may not see it
  const hide = who.role === "cashier" && !set.rules.cashierProfit;
  return Response.json({ ...found, items: hide ? found.items.map((x) => ({ ...x, cost: 0, rate: 0 })) : found.items }, { headers: { "cache-control": "no-store" } });
}
