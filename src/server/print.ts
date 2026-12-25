import { and, eq } from "drizzle-orm";
import { t, type DB } from "@/db";
import { papers, type Paper, type Settings } from "@/lib/rules";

/** The paper that is in the printer of this counter, or the one of the shop. ?size= is for looking at another one. */
export async function paperFor(db: DB, who: { counterId: number | null; branchId: number }, set: Settings, asked = ""): Promise<Paper> {
  if (asked in papers) return asked as Paper;
  const [c] = who.counterId ? await db.select({ paper: t.counters.paper }).from(t.counters).where(and(eq(t.counters.id, who.counterId), eq(t.counters.branchId, who.branchId))) : [];
  return (c?.paper as Paper) || set.bill.paper;
}
