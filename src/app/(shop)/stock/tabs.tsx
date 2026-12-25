import type { DB } from "@/db";
import { may, type Me } from "@/server/core";
import { orderCount } from "@/server/moving";
import type { Settings } from "@/lib/rules";
import { Tabs } from "@/ui/parts";

export async function StockTabs({ db, me, set, at }: { db: DB; me: Me; set: Settings; at: string }) {
  const low = await orderCount(db, me.branchId);
  const list = [
    { name: "Stock", key: "stock", href: "/stock", ok: true }, { name: "Ledger", key: "ledger", href: "/stock/ledger", ok: set.modules.stock }, { name: "Counts", key: "counts", href: "/stock/counts", ok: set.modules.counts && may(me, "stock", set) },
    { name: "What to order", key: "order", href: "/stock/reorder", ok: may(me, "stock", set) || may(me, "buy", set), n: low }, { name: "Damaged and returns", key: "damage", href: "/stock/damage", ok: set.modules.damage && may(me, "stock", set) },
  ];
  return <Tabs items={list.filter((x) => x.ok).map((x) => ({ name: x.name, href: x.href, on: x.key === at, n: x.n }))} />;
}
