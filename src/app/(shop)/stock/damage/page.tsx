import type { Metadata } from "next";
import { many, num, rs, shortDay, showDay, today } from "@/lib/format";
import { supplierList } from "@/server/buying";
import { may, need } from "@/server/core";
import { damageList, supplierReturnList } from "@/server/damage";
import { Act, Field, Hidden, Opener, Radios, Submit, WindowForm } from "@/ui/form";
import { Btn, Empty, Named, one, Page, State, Table, ToolLink, Tools, type Query } from "@/ui/parts";
import { icons } from "@/ui/icons";
import { PrintIt } from "@/ui/print";
import { StockTabs } from "../tabs";
import { closeIt, gotIt, settleIt } from "./actions";
import { NoteDamage } from "./note";
import { SendBack } from "./send";

export const metadata: Metadata = { title: "Damaged and returns" };
export default async function Damage({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("stock", "damage");
  const q = await searchParams, sending = one(q.tab) === "send", value = me.role !== "cashier" || set.rules.cashierProfit;
  const [list, backs, suppliers] = await Promise.all([damageList(db, me.branchId), supplierReturnList(db, me.branchId), supplierList(db, me.branchId)]);
  const small = (x: { size: string; article: string }) => [x.size ? `Size ${x.size}` : "", x.article].filter(Boolean).join(", "), name = (x: { name: string; colour: string }) => [x.name, x.colour].filter(Boolean).join(", ");
  const waiting = backs.filter((b) => b.ret.status !== "done" && b.replaced < b.qty);
  const tables = (
    <>
      {sending ? null : <>
        <h3 className="title">Damaged pieces</h3>
        <Table cols={["Number", "Product", ">Pieces", "Reason", "Supplier", "Status", "!Actions"]} empty={<Empty icon="needle" title="Nothing is damaged">Stains, holes, broken zips: note them here, so that the stock is right and the supplier can replace them.</Empty>} rows={list.map((d) => ({
          key: d.id, on: d.id === Number(one(q.id)),
          cells: [<Named key="n" name={d.code} small={shortDay(d.day)} />, <Named key="p" name={name(d)} small={small(d)} photo={d.photo} art={d.art} />, num(d.qty), <span key="r">{d.reason}{d.kind === "defective" ? <small className="soft"> (defective)</small> : null}</span>, d.supplier ?? "",
            d.status === "kept" ? <State is="due">In the shop</State> : d.status === "written" ? <State is="off">Written off</State> : <State>{d.status === "sent" ? "Sent back" : d.status === "fixed" ? "Repaired" : "Settled"}</State>,
            <Tools key="a">{d.fileId ? <a className="tool" href={`/file/${d.fileId}`} target="_blank" rel="noreferrer" aria-label={`Photo of ${d.code}`} title="Photo"><Eye /></a> : null}{d.status === "kept" ? <><ToolLink href={`/stock/damage?tab=send${d.supplierId ? `&supplier=${d.supplierId}` : ""}`} icon="truck" label={`Send ${d.code} back`} /><Act action={settleIt.bind(null, d.id, "fixed")} tool={`${d.code} is repaired`} icon="needle" ask={`${many(d.qty, "piece")} of ${name(d)} can be sold again, and go back into the stock.`} /><Act action={settleIt.bind(null, d.id, "written")} tool={`Write ${d.code} off`} icon="trash" ask={`${many(d.qty, "piece")} of ${name(d)} cannot be used any more. ${value ? `${rs(d.qty * d.cost)} is lost.` : ""}`} /></> : null}</Tools>],
        }))} />
      </>}
      {backs.length ? <>
        <h3 className="title">Sent back{waiting.length ? ", waiting for new pieces" : ""}</h3>
        <Table cols={["Return", "Product", "Reason", ">Sent", ">Came", ">Waiting", "!Actions"]} rows={backs.map((b) => {
          const left = b.ret.status === "done" ? 0 : Math.max(0, b.qty - b.replaced), first = backs.find((x) => x.returnId === b.returnId)?.id === b.id, last = left > 0 && waiting.find((x) => x.returnId === b.returnId)?.id === b.id;
          return {
            key: b.id, on: b.returnId === Number(one(q.back)),
            cells: [<Named key="n" name={b.ret.code} small={`${showDay(b.ret.day)}, ${b.supplier}`} />, <Named key="p" name={name(b)} small={small(b)} photo={b.photoId} art={b.art} />, b.reason, num(b.qty), num(b.replaced), left ? <strong key="w" className="minus">{num(left)}</strong> : b.ret.want === "credit" || (b.ret.total && b.replaced < b.qty) ? <State key="w">Off the bill</State> : b.replaced < b.qty ? <State key="w" is="off">Closed</State> : <State key="w">Done</State>,
              <Tools key="a">{left ? <Opener button="Receive" line icon="check" title="New pieces are here" small={`${b.ret.code}, ${name(b)}${b.size ? `, ${b.size}` : ""}. ${left} waiting.`}><WindowForm action={gotIt}><Hidden name="lineId" value={b.id} /><Field label="Pieces that came*" name="qty" inputMode="numeric" defaultValue={left} note="Also more than were sent back, if the supplier sent more." /><Submit>Add to the stock</Submit></WindowForm></Opener> : null}
                {last ? <Opener tool={`Close ${b.ret.code}`} icon="close" title="No new pieces will come" small={`Close ${b.ret.code}, what is still waiting is settled in another way.`}><WindowForm action={closeIt}><Hidden name="id" value={b.returnId} /><Radios name="how" label="How" value="credit" items={[{ value: "credit", name: "It comes off our bill" }, { value: "lost", name: "It is lost" }]} /><Submit>Close the return</Submit></WindowForm></Opener> : null}
                {first ? <PrintIt url={`/print/goods/back/${b.returnId}`} tool={`Print ${b.ret.code}`} /> : null}</Tools>],
          };
        })} />
      </> : null}
    </>
  );
  return (
    <Page title="Stock" top={<StockTabs db={db} me={me} set={set} at="damage" />} tools={<>{may(me, "reports", set) ? <Btn href="/export/damage" icon="sheet" line>Excel</Btn> : null}{sending ? <Btn href="/stock/damage" icon="plus">Note damage</Btn> : <Btn href="/stock/damage?tab=send" icon="truck">Send back to supplier</Btn>}</>}>
      {sending ? <SendBack key={one(q.supplier)} kept={list.filter((d) => d.status === "kept").map((d) => ({ id: d.id, code: d.code, name: d.name, colour: d.colour, size: d.size, article: d.article, photoId: d.photo, art: d.art, qty: d.qty, reason: d.reason, cost: d.cost, supplierId: d.supplierId, supplier: d.supplier }))} suppliers={suppliers.map(({ id, name, due }) => ({ id, name, due }))} start={Number(one(q.supplier)) || 0} value={value}>{tables}</SendBack>
        : <NoteDamage suppliers={suppliers.map(({ id, name }) => ({ id, name }))} today={today()} focus={!one(q.id) && !one(q.back)}>{tables}</NoteDamage>}
    </Page>
  );
}
const Eye = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons.eye} /></svg>;
