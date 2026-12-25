"use client";

import Link from "next/link";
import { useState } from "react";
import { many, num, rs, shortDay } from "@/lib/format";
import { waLink } from "@/lib/wa";
import type { ToOrder } from "@/server/moving";
import { Radios, toast, useAct, Window } from "@/ui/form";
import { Icon, Named } from "@/ui/parts";
import { forgetIt, noteOrder } from "./actions";

const n = (v: string | undefined, start: number) => (v === undefined ? start : Number(v) || 0);
export function OrderList({ rows, shop, day, chat, value, buy, adjust }: { rows: ToOrder[]; shop: string; day: string; chat: boolean; value: boolean; buy: boolean; adjust: boolean }) {
  const { busy, run } = useAct();
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [who, setWho] = useState("all");
  const [open, setOpen] = useState(false);
  const qty = (r: ToOrder) => n(typed[r.id], r.order);
  const groups = new Map<number, { id: number; name: string; phone: string; rows: ToOrder[] }>();
  for (const r of rows) { const id = r.supplierId ?? 0; if (!groups.has(id)) groups.set(id, { id, name: r.supplier || "No supplier yet", phone: r.phone, rows: [] }); groups.get(id)!.rows.push(r); }
  const list = [...groups.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || b.rows.length - a.rows.length), seen = who === "all" ? rows : (groups.get(Number(who))?.rows ?? []);
  const orders = list.map((g) => ({ ...g, rows: g.rows.filter((r) => qty(r) > 0) })).filter((g) => g.rows.length);
  /** One line for each article with all its sizes, as a shop writes it */
  const words = (g: (typeof orders)[number]) => {
    const by = new Map<string, string[]>();
    for (const r of g.rows) { const k = `${[r.name, r.colour].filter(Boolean).join(", ")} (${r.code})`; by.set(k, [...(by.get(k) ?? []), r.size ? `${r.size} × ${qty(r)}` : `${qty(r)}`]); }
    return `Order from ${shop}, ${day}\n\n${[...by].map(([k, l]) => `${k}: ${l.join(", ")}`).join("\n")}\n\nIn all ${many(g.rows.reduce((a, r) => a + qty(r), 0), "piece")}. Please tell us when it comes.`;
  };
  const note = (g: (typeof orders)[number]) => run(() => noteOrder(g.rows.map((r) => ({ id: r.id, qty: qty(r) })), g.id ? g.name : ""), (r) => { if (r.ok) setTyped((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !g.rows.some((x) => x.id === Number(k))))); else toast(r.error); });
  return (
    <>
      <div className="part-head">
        <Radios name="who" label="Supplier" value={who} onPick={setWho} items={[{ value: "all", name: `All ${rows.length}` }, ...list.map((g) => ({ value: String(g.id), name: `${g.name} ${g.rows.length}` }))]} />
        <button type="button" className="btn btn-small" disabled={!orders.length} onClick={() => setOpen(true)}>{orders.length > 1 ? `Order from ${orders.length} suppliers` : "Order it"}<Icon name="truck" /></button>
      </div>
      <div className="sheet"><table>
        <thead><tr><th>Product</th><th>Category</th><th className="num">Stock</th><th className="num">Order below</th><th className="num">Missing</th><th className="num">Order</th><th>Supplier</th><th>Why</th></tr></thead>
        <tbody>{seen.map((r) => (
          <tr key={r.id}>
            <td data-name="Product" data-title=""><Named name={[r.name, r.colour, r.size].filter(Boolean).join(", ")} small={r.code} photo={r.photoId} art={r.art} href={adjust ? `/stock/ledger?product=${r.productId}&size=${r.id}` : undefined} /></td>
            <td data-name="Category">{r.category}</td><td className="num" data-name="Stock"><strong className={r.stock <= 0 ? "minus" : ""}>{num(r.stock)}</strong></td><td className="num" data-name="Order below">{r.reorder || ""}</td><td className="num" data-name="Missing">{num(Math.max(0, r.reorder - r.stock))}</td>
            <td className="num" data-name="Order"><input className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label={`Order ${r.name} ${r.colour} ${r.size}`} value={typed[r.id] ?? String(r.order)} onFocus={(e) => e.target.select()} onChange={(e) => setTyped((o) => ({ ...o, [r.id]: e.target.value.replace(/[^\d]/g, "") }))} /></td>
            <td data-name="Supplier">{r.supplier || <span className="soft">Not known</span>}</td>
            <td data-name="Why">{r.ordered ? <span className="ordered"><Icon name="truck" />{num(r.ordered)} ordered{r.orderedOn ? ` on ${shortDay(r.orderedOn)}` : ""}<button type="button" className="tool" aria-label="Forget this order" title="Forget this order" onClick={() => run(() => forgetIt(r.id))}><Icon name="close" /></button></span> : r.sold && r.stock > 0 ? (r.days ? `Out in ${many(r.days, "day")}` : "Out today") : r.sold ? `${num(r.sold)} sold in 30 days` : r.stock > 0 ? "Below the lowest stock" : "Sold out"}</td>
          </tr>))}</tbody>
      </table></div>
      <Window open={open} close={() => setOpen(false)} title="Order" small="WhatsApp opens with the list ready, you press Send. What is ordered is remembered until it comes." wide>
        <ul className="order-to">{orders.map((g) => { const text = words(g), all = g.rows.reduce((a, r) => a + qty(r), 0); return (
          <li key={g.id}>
            <div className="part-head"><Named name={g.name} small={[many(all, "piece"), value ? `about ${rs(g.rows.reduce((a, r) => a + qty(r) * r.cost, 0))}` : "", g.phone].filter(Boolean).join(", ")} face={g.name} />
              <span className="tools">{chat ? <a className="btn btn-small" href={waLink(g.phone, text)} target="_blank" rel="noreferrer" onClick={() => note(g)}>WhatsApp<Icon name="chat" /></a> : null}
                <button type="button" className="btn btn-line btn-small" data-busy={busy || undefined} onClick={async () => { try { await navigator.clipboard.writeText(text); toast("The list is copied."); note(g); } catch { toast("The browser did not allow copying."); } }}>Copy</button>
                {buy && g.id ? <Link className="btn btn-line btn-small" href={`/purchases/new?supplier=${g.id}&order=${g.rows.map((r) => `${r.id}x${qty(r)}`).join(",")}`}>It is here, write the purchase</Link> : null}</span></div>
            <pre>{text}</pre>
          </li>); })}</ul>
        {orders.some((g) => !g.id) ? <p className="soft">For products without a supplier, choose the contact in WhatsApp. The supplier can be set at the product.</p> : null}
      </Window>
    </>
  );
}
