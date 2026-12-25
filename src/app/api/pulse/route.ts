import { db, may, me, settings } from "@/server/core";
import { pulse } from "@/server/reports";
/** Asked every few seconds by an open dashboard: has anything been sold, brought back or changed since? */
export async function GET() {
  const who = await me();
  if (!who || !may(who, "reports", await settings())) return Response.json({ error: "signed out" }, { status: 401 });
  return Response.json({ stamp: await pulse(await db(), who.branchId) }, { headers: { "cache-control": "no-store" } });
}
