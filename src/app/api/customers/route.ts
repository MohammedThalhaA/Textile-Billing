import { db, may, me, settings } from "@/server/core";
import { buyerOf, findCustomers } from "@/server/customers";
export async function GET(req: Request) {
  const who = await me(), set = await settings();
  if (!who || !(may(who, "bill", set) || may(who, "wholesale", set) || may(who, "people", set))) return Response.json({ error: "signed out" }, { status: 401 });
  const q = new URL(req.url).searchParams, id = Number(q.get("id"));
  const list = id ? [await buyerOf(await db(), who.branchId, id)].filter(Boolean) : await findCustomers(await db(), who.branchId, (q.get("q") ?? "").slice(0, 80), q.get("kind") === "wholesale" ? "wholesale" : "retail");
  return Response.json(list, { headers: { "cache-control": "no-store" } });
}
