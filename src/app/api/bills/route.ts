import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { t } from "@/db";
import { db, may, me, settings } from "@/server/core";
import { billList } from "@/server/selling";
export type FoundBill = { id: number; code: string; day: string; name: string; phone: string; items: { variantId: number; item: string; art: string | null; photoId: number | null }[] };
/** The last bills that fit a number, a name or a phone, with what was bought */
export async function GET(req: Request) {
  const who = await me(), set = await settings();
  if (!who || !may(who, "bill", set)) return Response.json({ error: "signed out" }, { status: 401 });
  const q = new URL(req.url).searchParams, d = await db(), find = q.get("q")?.trim() ?? "", id = Number(q.get("id")) || 0;
  if (!id && find.length < 2) return Response.json([]);
  const rows = id ? await d.select().from(t.bills).where(and(eq(t.bills.id, id), eq(t.bills.branchId, who.branchId), eq(t.bills.kind, "retail"))) : (await billList(d, who.branchId, { q: find, kind: "retail", size: 7 })).rows;
  const l = t.billLines, lines = rows.length ? await d.select({ billId: l.billId, variantId: l.variantId, name: l.name, colour: l.colour, size: l.size, art: t.products.art, photoId: t.products.photoId }).from(l).leftJoin(t.variants, eq(t.variants.id, l.variantId)).leftJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(inArray(l.billId, rows.map((r) => r.id)), isNotNull(l.variantId))).orderBy(l.id) : [];
  const out: FoundBill[] = rows.map((b) => ({ id: b.id, code: b.code, day: b.day, name: b.customerName, phone: b.customerPhone, items: lines.filter((x) => x.billId === b.id).map((x) => ({ variantId: x.variantId!, item: [x.name, x.colour, x.size].filter(Boolean).join(", "), art: x.art, photoId: x.photoId })) }));
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}
