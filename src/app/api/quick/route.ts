import { db, may, me, settings } from "@/server/core";
import { quickProducts } from "@/server/quick";
export async function GET(req: Request) {
  const who = await me();
  if (!who || !may(who, "bill", await settings())) return Response.json({ error: "signed out" }, { status: 401 });
  return Response.json(await quickProducts(await db(), who.branchId, Number(new URL(req.url).searchParams.get("category")) || 0), { headers: { "cache-control": "no-store" } });
}
