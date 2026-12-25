import { db, may, me, settings } from "@/server/core";
import { buyerPast } from "@/server/wholesale";
/** What a wholesale buyer has bought before: the last invoice, and the last price of each article */
export async function GET(req: Request) {
  const who = await me(), set = await settings();
  if (!who || !may(who, "wholesale", set) || !set.modules.wholesale) return Response.json({ error: "signed out" }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id")) || 0;
  return Response.json(await buyerPast(await db(), who.branchId, id), { headers: { "cache-control": "no-store" } });
}
