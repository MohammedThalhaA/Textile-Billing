import type { Metadata } from "next";
import { addDays, many, showDay, today } from "@/lib/format";
import { may, need } from "@/server/core";
import { countsOf } from "@/server/counts";
import { stockReport, toOrder } from "@/server/moving";
import { Btn, Card, Empty, Foot, Lanes, Page } from "@/ui/parts";
import { StockTabs } from "../tabs";
import { OrderList } from "./list";

export const metadata: Metadata = { title: "What to order" };
export default async function Reorder() {
  const { me, set, db } = await need(["stock", "buy"]);
  const [all, report, counts] = await Promise.all([toOrder(db, me.branchId), stockReport(db, me.branchId, addDays(today(), -29)), set.modules.counts ? countsOf(db, me.branchId, 12) : []]);
  const rows = all.filter((r) => r.low).sort((a, b) => Number(!!a.ordered) - Number(!!b.ordered) || b.sold - a.sold || a.stock - b.stock), name = (r: { name: string; colour: string; size: string }) => [r.name, r.colour, r.size].filter(Boolean).join(", ");
  const soon = all.filter((r) => r.days !== null && r.stock > 0 && r.days <= 45).sort((a, b) => a.days! - b.days!).slice(0, 5), still = report.filter((r) => r.pace === "none" && r.stock > 0).sort((a, b) => b.days - a.days).slice(0, 5), right = counts.filter((c) => c.status === "done" && c.counted).slice(0, 5);
  return (
    <Page title="Stock" top={<StockTabs db={db} me={me} set={set} at="order" />} tools={may(me, "reports", set) ? <Btn href="/export/order" icon="sheet" line>Excel</Btn> : null}>
      <div className="fields gap">
        {rows.length ? <><OrderList rows={rows} shop={set.shop.name} day={showDay(today())} chat={set.modules.whatsapp} value={me.role !== "cashier" || set.rules.cashierProfit} buy={may(me, "buy", set) && set.modules.buying} adjust={set.modules.stock} />
          <Foot end="The number to order: sales of the last 30 days and the lowest stock, less what is there">{many(rows.length, "size")}</Foot></> : <Empty icon="check" title="Nothing has to be ordered">A size comes into this list when it is below its lowest number, or when it will be sold out within a week.</Empty>}
        <div className="cols three">
          <Card title="Will be out soon">{soon.length ? <Lanes rows={soon.map((r) => ({ key: r.id, name: name(r), value: r.days ? many(r.days, "day") : "today", size: r.days ?? 0 }))} /> : <p className="soft">At the speed of the last 30 days, nothing runs out in the next weeks.</p>}</Card>
          <Card title="Standing still">{still.length ? <Lanes rows={still.map((r) => ({ key: r.id, name: r.name, value: many(r.days, "day"), size: r.days }))} /> : <p className="soft">Nothing is lying here for more than 90 days without a sale.</p>}</Card>
          {set.modules.counts ? <Card title="How right the counts were">{right.length ? <Lanes rows={right.map((c) => { const p = Math.floor(((c.counted - c.wrong) / c.counted) * 100); return { key: c.id, name: c.name, value: `${p}%`, size: p }; })} /> : <p className="soft">After the first stock count you see here how right the stock is.</p>}</Card> : null}
        </div>
      </div>
    </Page>
  );
}
