import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { t } from "@/db";
import { db, me } from "@/server/core";
export type HeldRow = { id: number; label: string; pieces: number; total: number; phone: boolean; at: string; who: string };
/** Asked every few seconds by an open counter: bills on hold, and bills of phones that wait for the printer */
export async function GET(req: Request) {
  const who = await me();
  if (!who) return Response.json({ error: "signed out" }, { status: 401 });
  const q = new URL(req.url).searchParams, d = await db();
  const kind = q.get("kind") === "wholesale" ? ("wholesale" as const) : ("retail" as const);
  const held = await d.select({ id: t.held.id, label: t.held.label, pieces: t.held.pieces, total: t.held.total, phone: t.held.phone, at: t.held.at, who: t.users.name }).from(t.held).innerJoin(t.users, eq(t.users.id, t.held.userId)).where(and(eq(t.held.branchId, who.branchId), eq(t.held.kind, kind))).orderBy(asc(t.held.id)).limit(30);
  let prints: number[] = [];
  if (q.get("printer")) {
    // Old ones are dropped, nobody waits for them any more
    await d.delete(t.prints).where(lt(t.prints.at, new Date(Date.now() - 36e5)));
    const list = await d.select({ id: t.prints.id }).from(t.prints).where(eq(t.prints.branchId, who.branchId)).limit(5);
    if (list.length) prints = (await d.delete(t.prints).where(inArray(t.prints.id, list.map((p) => p.id))).returning({ billId: t.prints.billId })).map((p) => p.billId);
  }
  return Response.json({ held, prints }, { headers: { "cache-control": "no-store" } });
}
