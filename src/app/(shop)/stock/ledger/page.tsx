import type { Metadata } from "next";
import Link from "next/link";
import { dayOf, num, showDay, showTime } from "@/lib/format";
import { moveGroups, moveNames } from "@/lib/rules";
import { need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { ledger } from "@/server/moving";
import { Btn, Empty, Foot, Icon, link, Named, one, Page, Pager, Picks, Table, type IconName, type Query } from "@/ui/parts";
import { Find } from "@/ui/form";
import { StockTabs } from "../tabs";

export const metadata: Metadata = { title: "Stock ledger" };
const icons: Record<string, IconName> = { sale: "barcode", late: "barcode", return: "swap", purchase: "truck", cancel: "truck", import: "sheet", opening: "box", adjust: "edit", count: "check", damage: "warn", replaced: "box", sent: "home", came: "home", back: "home", undo: "sheet", fixed: "check", gone: "truck" };
const paper = (kind: string, id: number | null, bill: number | null) => (bill ? `/bills?id=${bill}` : !id ? null : kind === "sale" || kind === "late" ? `/bills?id=${id}` : kind === "import" || kind === "undo" ? `/products/import/${id}` : kind === "purchase" || kind === "cancel" ? `/purchases/${id}` : kind === "sent" || kind === "came" || kind === "back" ? `/stock/transfers/${id}` : kind === "count" ? `/stock/counts/${id}` : kind === "damage" || kind === "fixed" ? `/stock/damage?id=${id}` : kind === "gone" || kind === "replaced" ? `/stock/damage?back=${id}` : null);

export default async function Ledger({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("products", "stock");
  const q = await searchParams;
  const productId = Number(one(q.product)) || 0, variantId = Number(one(q.size)) || 0, days = one(q.days) || "30";
  const page = Math.max(1, Number(one(q.page)) || 1), size = 50;
  const sizes = productId ? await itemsOf(db, me.branchId, { productId }) : [];
  const now = sizes.find((s) => s.id === variantId) ?? (sizes.length === 1 ? sizes[0] : undefined);
  const group = one(q.kind) in moveGroups ? one(q.kind) : "", x = { product: productId || null, size: variantId || null, kind: group || null, days: days === "30" ? null : days, q: one(q.q) || null };
  const rows = await ledger(db, me.branchId, { productId, variantId, group, days: days === "all" ? null : Number(days) || 30, q: one(q.q), page, size });
  const head = sizes[0];
  return (
    <Page title="Stock" top={<StockTabs db={db} me={me} set={set} at="ledger" />} tools={<Btn href={link("/export/ledger", {}, x)} icon="sheet" line>Excel</Btn>}>
      <div className="fields gap">
        {head ? (
          <div className="card flat-card">
            <Named name={now ? `${head.name}, ${[now.colour, now.size].filter(Boolean).join(", ")}` : head.name} small={now ? `${now.sku}, ${now.barcode}` : head.code} photo={head.photoId} art={head.art} />
            <span>In stock now <strong className="big-no">{num(now ? now.stock : sizes.reduce((a, s) => a + s.stock, 0))}</strong></span>
            <Btn href="/stock/ledger" line>All products</Btn>
          </div>
        ) : <Find hint="Name, article number or barcode|Name, article or barcode" />}
        {sizes.length > 1 ? <Picks label="Size" items={[{ name: "All sizes", href: link("/stock/ledger", q, { size: null, page: null }), on: !variantId }, ...sizes.map((s) => ({ name: [s.colour, s.size, s.old ? "old price" : ""].filter(Boolean).join(" "), n: s.stock, href: link("/stock/ledger", q, { size: s.id, page: null }), on: s.id === variantId }))]} /> : null}
        <div className="line-row">
          <Picks label="What" items={[["", "Everything"], ...Object.entries(moveGroups).map(([k, g]) => [k, g.name])].map(([k, name]) => ({ name, href: link("/stock/ledger", q, { kind: k || null, page: null }), on: group === k }))} />
          <Picks label="Time" items={[["30", "30 days"], ["90", "3 months"], ["all", "All"]].map(([k, name]) => ({ name, href: link("/stock/ledger", q, { days: k, page: null }), on: days === k }))} />
        </div>
        <Table cols={["Date and time", "Product", "What", "Paper", ">In", ">Out", ">Before", ">After", "Who", "Reason"]} main={1} empty={<Empty icon="book" title="Nothing has moved">Each piece that comes or goes leaves one row here.</Empty>} rows={rows.map(({ m, ...p }) => {
          const to = paper(m.kind, m.refId, p.bill);
          return {
            key: m.id,
            cells: [<Named key="d" name={showDay(dayOf(m.at))} small={showTime(m.at)} />, <Named key="n" name={p.name} small={[p.colour, p.size, p.code].filter(Boolean).join(", ")} photo={p.photo} art={p.art} href={link("/stock/ledger", {}, { product: p.pid, size: m.variantId, days: "all" })} />,
              <span key="w" className="what"><Icon name={icons[m.kind] ?? "box"} />{moveNames[m.kind] ?? m.kind}</span>, to ? <Link key="p" href={to} className="paper-link">{m.ref}</Link> : m.ref, m.qty > 0 ? <strong key="i">+{num(m.qty)}</strong> : "", m.qty < 0 ? <strong key="o" className="minus">{num(m.qty)}</strong> : "", num(m.before), <strong key="a">{num(m.after)}</strong>, p.who, <span key="r" className="soft">{m.reason}</span>],
          };
        })} />
        <Pager path="/stock/ledger" query={q} page={page} size={size} all={rows[0]?.all ?? 0} />
        <Foot>Nobody can change a row here. It is the proof of why the number changed.</Foot>
      </div>
    </Page>
  );
}
