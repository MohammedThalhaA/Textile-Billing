import { sql } from "drizzle-orm";
import type { DB } from "@/db";
import { addDays, today } from "@/lib/format";

export type Quick = { id: number; name: string; price: number; photoId: number | null; art: string };
/** For the quick buttons at the counter: what sells most today, then this month, then what is new */
export async function quickProducts(db: DB, branchId: number, categoryId = 0, limit = 16): Promise<Quick[]> {
  const day = today();
  const r = await db.execute(sql`
    with sold as (
      select v.product_id as id, sum(l.qty) filter (where b.day = ${day}) as today, sum(l.qty) as month
      from bills b join bill_lines l on l.bill_id = b.id join variants v on v.id = l.variant_id
      where b.branch_id = ${branchId} and b.day >= ${addDays(day, -30)} and b.kind = 'retail' group by v.product_id
    )
    select p.id, p.name, p.photo_id as "photoId", p.art, min(v.price)::float8 as price
    from products p join variants v on v.product_id = p.id and v.active left join sold s on s.id = p.id
    where p.branch_id = ${branchId} and p.active ${categoryId ? sql`and (p.category_id = ${categoryId} or p.subcategory_id = ${categoryId})` : sql``}
    group by p.id, s.today, s.month having sum(v.stock) > 0
    order by coalesce(s.today, 0) desc, coalesce(s.month, 0) desc, p.id desc limit ${limit}`);
  const rows = (Array.isArray(r) ? r : (r as unknown as { rows: unknown[] }).rows) as Quick[];
  return rows.map((x) => ({ ...x, price: Number(x.price) }));
}
