import { headers } from "next/headers";
import type { Metadata } from "next";
import { many, num, rs, showDay, dayOf, when } from "@/lib/format";
import { Qr } from "@/lib/qr";
import { need } from "@/server/core";
import { countLinesOf, countsOf } from "@/server/counts";
import { categoryList } from "@/server/products";
import { Field, Fields, Opener, Submit, WindowForm } from "@/ui/form";
import { Desk, Empty, Named, one, Page, Panel, PanelHead, State, Sums, Table, Tools, ToolLink, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { StockTabs } from "../tabs";
import { newCount } from "./actions";
import { CountSheet } from "./sheet";

export const metadata: Metadata = { title: "Stock count" };
export default async function Counts({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("stock", "counts");
  const q = await searchParams, [list, cats, h] = await Promise.all([countsOf(db, me.branchId), categoryList(db, me.branchId), headers()]);
  // The count that is going on is opened by itself
  const asked = one(q.id), now = list.find((c) => c.id === Number(asked)) ?? (asked ? undefined : list.find((c) => c.status === "open"));
  const lines = now ? await countLinesOf(db, now.id) : [];
  const site = `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${h.get("x-forwarded-host") ?? h.get("host")}`, value = me.role !== "cashier" || set.rules.cashierProfit;
  const right = (c: { counted: number; wrong: number }) => (c.counted ? `${Math.floor(((c.counted - c.wrong) / c.counted) * 100)}%` : "");
  const start = (
    <Opener button="New count" icon="plus" title="New count" small="Count the whole shop, or one category each day.">
      <WindowForm action={newCount}><Fields n={1}><Field label="What" name="categoryId" options={[{ value: "", name: "The whole shop" }, ...cats.filter((c) => c.active).map((c) => ({ value: c.id, name: c.parentId ? `${cats.find((p) => p.id === c.parentId)?.name}, ${c.name}` : c.name }))]} /><Field label="Name" name="name" placeholder="Before Pongal" /></Fields><Submit>Start</Submit></WindowForm>
    </Opener>
  );
  const earlier = list.filter((c) => c.id !== now?.id || c.status !== "open");
  const table = earlier.length ? (
    <>
      {now?.status === "open" ? <h3 className="title">Other counts</h3> : null}
      <Table cols={["Count", "What", "Made by", ">Sizes", ">Not right", ">Right", ...(value ? [">Value"] : []), "Status", "!Actions"]} rows={earlier.map((c) => ({
        key: c.id, on: c.id === now?.id,
        cells: [<Named key="n" name={c.code} small={showDay(dayOf(c.at))} href={`/stock/counts?id=${c.id}`} />, c.name, c.who, num(c.counted), num(c.wrong), c.status === "done" ? right(c) : "", ...(value ? [c.status === "done" ? rs(c.value) : ""] : []),
          c.status === "open" ? <State is="due">Counting</State> : c.status === "done" ? <State>Done</State> : <State is="off">Given up</State>, <Tools key="a"><ToolLink href={`/stock/counts?id=${c.id}`} icon="eye" label={`Open ${c.code}`} /><PrintIt url={`/print/goods/count/${c.id}`} tool={`Print ${c.code}`} /></Tools>],
      }))} />
    </>
  ) : null;
  return (
    <Page title="Stock" top={<StockTabs db={db} me={me} set={set} at="counts" />} tools={<>
      {now?.status === "open" ? <span className="only-wide"><PrintIt url={`/print/goods/count/${now.id}`}>Sheet to count by hand</PrintIt>
        <Opener button="Count with the phone" icon="phone" line title="Count with the phone" small="Scan this with the camera of the phone and sign in there. Two people can count at the same time.">
          <div className="phone-code"><Qr text={`${site}/stock/counts?id=${now.id}`} label="Address of this count" /></div>{/localhost|127\.0\.0\.1/.test(site) ? <p className="soft">The phone needs an address it can reach. On this computer alone it opens only here.</p> : null}
        </Opener></span> : null}{start}</>}>
      {now?.status === "open" ? <CountSheet key={now.id} count={{ id: now.id, code: now.code, name: now.name }} lines={lines} started={`started ${when(now.at)} by ${now.who}`}>{table}</CountSheet>
        : now ? <Desk panel={<Panel label={now.code}><PanelHead title={now.name} small={`${now.code}, ${now.who}`} face={now.name} /><Sums rows={[["Counted", many(now.counted, "size")], ["Pieces", num(now.pieces)], ["More than expected", now.more ? `+${num(now.more)}` : "0"], ["Less than expected", num(now.less)], ["Right", right(now)], ...(now.doneAt ? [["Finished", when(now.doneAt)] as [string, string]] : [])]} grand={value ? ["Value of the difference", rs(now.value)] : undefined} /></Panel>}>
          {table}
          <div className="part-head"><h3 className="title">{now.wrong ? "What was not right" : "Everything was right"}</h3><span className="soft">{now.code}, {now.name}</span></div>
          {now.wrong ? <Table cols={["Product", ">In the system", ">Counted", "Difference", "Note"]} rows={lines.filter((l) => l.counted !== null && l.counted !== l.expected).map((l) => { const d = l.counted! - l.expected; return { key: l.id, cells: [<Named key="n" name={[l.name, l.colour].filter(Boolean).join(", ")} small={[l.size ? `Size ${l.size}` : "", l.code].filter(Boolean).join(", ")} photo={l.photoId} art={l.art} />, num(l.expected), num(l.counted!), <State key="d" is={d < 0 ? "late" : "due"}>{d > 0 ? "+" : "−"}{num(Math.abs(d))}</State>, l.note] }; })} /> : null}
        </Desk>
        : <div className="fields gap">{table ?? <Empty icon="scan" title="No count yet" tools={start}>Count the shelf with a scanner or a phone. The software shows at once what is missing, and corrects the stock in the end.</Empty>}</div>}
    </Page>
  );
}
