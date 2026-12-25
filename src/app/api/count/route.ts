import { and, eq, isNotNull } from "drizzle-orm";
import { t } from "@/db";
import { idOf, read, someId, text, whole, z } from "@/lib/fields";
import { db, may, me, problem, settings } from "@/server/core";
import { countPiece, type Counted } from "@/server/counts";

const ask = async () => {
  const who = await me(), set = await settings();
  if (!who) return { stop: Response.json({ error: "You were signed out. Please sign in again." }, { status: 401 }) };
  if (!may(who, "stock", set) || !set.modules.counts) return { stop: Response.json({ error: "You are not allowed to do this. Please ask the manager." }, { status: 403 }) };
  return { who };
};
/** An answer that got lost on a bad line is given once more, and the piece is not counted twice */
const given = new Map<string, Counted & { fresh: boolean }>();
export async function POST(req: Request) {
  const { who, stop } = await ask();
  if (!who) return stop;
  try {
    const x = read(z.object({ key: text("Key", { max: 60 }), countId: idOf("the count"), variantId: someId, code: text("Code", { max: 80 }), add: whole("Pieces", { min: -1e5, max: 1e5 }).optional(), set: z.preprocess((v) => (v === "" ? null : v), z.number().int().min(0).max(1e6).nullable()).optional(), note: text("Note").optional() }), await req.json());
    const key = `${who.id}|${x.key}`, old = x.key ? given.get(key) : undefined;
    if (old) return Response.json(old);
    const line = await (await db()).transaction((tx) => countPiece(tx, who, { ...x, variantId: x.variantId ?? undefined }));
    if (x.key) { given.set(key, line); if (given.size > 500) given.delete(given.keys().next().value!); }
    return Response.json(line);
  } catch (e) {
    return Response.json(problem(e), { status: 400 });
  }
}
/** What everybody has counted so far, so that two people can count at the same time */
export async function GET(req: Request) {
  const { who, stop } = await ask();
  if (!who) return stop;
  const id = Number(new URL(req.url).searchParams.get("id")) || 0, L = t.countLines;
  const rows = await (await db()).select({ v: L.variantId, e: L.expected, c: L.counted, n: L.note }).from(L).innerJoin(t.counts, eq(t.counts.id, L.countId)).where(and(eq(L.countId, id), eq(t.counts.branchId, who.branchId), isNotNull(L.counted)));
  return Response.json(rows.map((r) => [r.v, r.e, r.c, r.n]), { headers: { "cache-control": "no-store" } });
}
