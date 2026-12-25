"use client";

import { useState, type ReactNode } from "react";
import { many, money, num } from "@/lib/format";
import type { Item } from "@/server/items";
import { ItemFinder, titleOf } from "@/ui/finder";
import { Field, Fields, Radios, useAct, useKeys } from "@/ui/form";
import { Icon, Named, Note } from "@/ui/parts";
import { sendGoods } from "./actions";

export type Kept = { id: number; code: string; name: string; colour: string; size: string; article: string; photoId: number | null; art: string; qty: number; reason: string; cost: number; supplierId: number | null; supplier: string | null };
/** Damaged pieces that wait in the shop, and good ones that nobody wants, go back to one supplier */
export function SendBack({ kept, suppliers, start, value, children }: { kept: Kept[]; suppliers: { id: number; name: string; due: number }[]; start: number; value: boolean; children: ReactNode }) {
  const { busy, run } = useAct();
  const [supplierId, setSupplier] = useState(start || kept.find((k) => k.supplierId)?.supplierId || 0);
  const [off, setOff] = useState<number[]>([]);
  const [good, setGood] = useState<{ item: Item; qty: string; reason: string }[]>([]);
  const [want, setWant] = useState("replace");
  const [note, setNote] = useState("");
  const [bad, setBad] = useState("");
  const mine = kept.filter((k) => k.supplierId === supplierId || !k.supplierId), on = mine.filter((k) => !off.includes(k.id)), s = suppliers.find((x) => x.id === supplierId);
  const n = (v: string) => Number(v) || 0, pieces = on.reduce((a, k) => a + k.qty, 0) + good.reduce((a, g) => a + n(g.qty), 0), sum = on.reduce((a, k) => a + k.qty * k.cost, 0) + good.reduce((a, g) => a + n(g.qty) * g.item.cost, 0);
  const add = (item: Item) => setGood((o) => (o.some((g) => g.item.id === item.id) ? o.map((g) => (g.item.id === item.id ? { ...g, qty: String(n(g.qty) + 1) } : g)) : [...o, { item, qty: "1", reason: "Not needed" }]));
  const store = () => {
    setBad(!s ? "Choose the supplier." : !pieces ? "Choose what goes back." : "");
    if (s && pieces && !busy) run((once) => sendGoods({ once, supplierId, want, note, damageIds: on.map((k) => k.id), lines: good.filter((g) => n(g.qty) > 0).map((g) => ({ variantId: g.item.id, qty: n(g.qty), reason: g.reason })) }), (r) => { if (!r.ok) setBad(r.error); });
  };
  useKeys("F9", store);
  return (
    <div className="desk">
      <div className="fields gap">
        <ItemFinder hint="Scan or type good pieces that also go back|Good pieces that also go back" onPick={add} showCost />
        <h3 className="title">What goes back{s ? ` to ${s.name}` : ""}</h3>
        {mine.length || good.length ? <div className="sheet"><table>
          <thead><tr><th>Product</th><th>Reason</th><th className="num">Pieces</th>{value ? <th className="num">Value</th> : null}<th>Goes back</th></tr></thead>
          <tbody>
            {mine.map((k) => <tr key={k.id} aria-selected={!off.includes(k.id) || undefined}><td data-name="Product" data-title=""><Named name={titleOf(k)} small={[k.size ? `Size ${k.size}` : "", k.code].filter(Boolean).join(", ")} photo={k.photoId} art={k.art} /></td><td data-name="Reason">{k.reason}</td><td className="num" data-name="Pieces">{num(k.qty)}</td>{value ? <td className="num" data-name="Value">{money(k.qty * k.cost)}</td> : null}<td data-name="Goes back"><input type="checkbox" className="tick" aria-label={`${k.code} goes back`} checked={!off.includes(k.id)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== k.id) : [...o, k.id]))} /></td></tr>)}
            {good.map((g) => <tr key={`g${g.item.id}`} aria-selected><td data-name="Product" data-title=""><Named name={titleOf(g.item)} small={[g.item.size ? `Size ${g.item.size}` : "", `${g.item.stock} in stock`].filter(Boolean).join(", ")} photo={g.item.photoId} art={g.item.art} /></td><td data-name="Reason"><input className="cell" aria-label="Reason" value={g.reason} onChange={(e) => setGood((o) => o.map((x) => (x === g ? { ...x, reason: e.target.value } : x)))} /></td><td className="num" data-name="Pieces"><input className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label="Pieces" value={g.qty} onFocus={(e) => e.target.select()} onChange={(e) => setGood((o) => o.map((x) => (x === g ? { ...x, qty: e.target.value.replace(/[^\d]/g, "") } : x)))} /></td>{value ? <td className="num" data-name="Value">{money(n(g.qty) * g.item.cost)}</td> : null}<td data-name="Goes back"><button type="button" className="tool" aria-label="Take it out" onClick={() => setGood((o) => o.filter((x) => x !== g))}><Icon name="close" /></button></td></tr>)}
          </tbody>
        </table></div> : <p className="soft">{s ? `No damaged pieces of ${s.name} are in the shop. Scan what goes back.` : "Choose the supplier first, or scan what goes back."}</p>}
        {children}
      </div>
      <aside className="dark panel" aria-label="Send back">
        <h2 className="title">Send back to supplier</h2>
        <Fields n={1}><Field label="Supplier*" name="supplierId" value={supplierId} onChange={(e) => setSupplier(Number(e.target.value))} options={[{ value: 0, name: "Choose" }, ...suppliers.map((x) => ({ value: x.id, name: x.name }))]} /></Fields>
        <Radios name="want" label="What you want for it" value={want} onPick={setWant} items={[{ value: "replace", name: "New pieces" }, { value: "credit", name: "Off the bill" }]} />
        <Fields n={1}><Field label="Note" name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sent with the parcel service" /></Fields>
        <dl className="sums"><div><dt>Pieces</dt><dd>{num(pieces)}</dd></div>{want === "credit" && s ? <div><dt>You owe them</dt><dd>{money(s.due)}</dd></div> : null}{value ? <div className="grand"><dt>Value</dt><dd>{money(sum)}</dd></div> : null}</dl>
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" data-busy={busy || undefined} onClick={store}>{busy ? <span className="gear" /> : null}Send {many(pieces, "piece")} back<span className="key">F9</span></button>
        </div>
        <Note icon={want === "credit" ? "wallet" : "clock"}>{want === "credit" ? "The value comes off the oldest open bill. What is left is used for the next purchase." : "They stay in the list below until the new pieces are here."}</Note>
      </aside>
    </div>
  );
}
