import { need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { one, vars, type Query } from "@/ui/parts";
import { PrintNow } from "@/ui/print";
import { onSheet, TagPaper, tagSizes, type TagLook } from "@/ui/tag";

export default async function PrintTags({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("products", "tags");
  const q = await searchParams;
  let look: TagLook;
  try { look = JSON.parse(one(q.look)); } catch { look = { size: "50x75", shop: false, code: true, mrp: true, price: true, big: true, month: false, sheet: true }; }
  const want = one(q.list).split(",").map((x) => x.split("x").map(Number)).filter(([id, n]) => id > 0 && n > 0);
  const items = await itemsOf(db, me.branchId, { ids: want.map(([id]) => id) });
  const s = tagSizes[look.size] ?? tagSizes["50x75"];
  const all = want.flatMap(([id, n]) => { const x = items.find((i) => i.id === id); return x ? Array.from({ length: Math.min(n, 2000) }, () => x) : []; });
  const tag = (x: (typeof all)[number], i: number) => <TagPaper key={i} x={x} look={look} shop={set.shop.name} />, page = onSheet(look.size);
  return (
    <main className={look.sheet ? undefined : "tag-roll"}>
      <style>{look.sheet ? "@page{size:A4;margin:0}" : `@page{size:${s.w}mm ${s.h}mm;margin:0}`}</style>
      {look.sheet ? Array.from({ length: Math.ceil(all.length / page.all) }, (_, i) => <section key={i} className="tag-page" style={vars({ "--n": page.across })}>{all.slice(i * page.all, (i + 1) * page.all).map(tag)}</section>) : all.map(tag)}
      <PrintNow />
    </main>
  );
}
