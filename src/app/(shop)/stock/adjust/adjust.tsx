"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { money, num } from "@/lib/format";
import { adjustReasons } from "@/lib/rules";
import type { Item } from "@/server/items";
import { ItemFinder } from "@/ui/finder";
import { Field, Radios, toast, useAct, useKeys } from "@/ui/form";
import { Icon, Named, Note } from "@/ui/parts";
import { adjustStock } from "../actions";

export function Adjust({ items, children }: { items: Item[]; children: ReactNode }) {
  const router = useRouter();
  const { busy, run } = useAct();
  const [way, setWay] = useState<"set" | "add" | "take">("set");
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("Correction");
  const [note, setNote] = useState("");
  const [bad, setBad] = useState("");
  const to = (x: Item) => { const s = typed[x.id]; if (s === undefined || s === "") return x.stock; const n = Number(s); return way === "set" ? n : x.stock + (way === "add" ? n : -n); };
  const change = items.map((x) => ({ x, by: to(x) - x.stock }));
  const more = change.reduce((a, c) => a + Math.max(0, c.by), 0), less = change.reduce((a, c) => a + Math.min(0, c.by), 0);
  const store = () => { setBad(""); if (!busy) run((once) => adjustStock({ once, reason, note, lines: change.filter((c) => c.by).map((c) => ({ id: c.x.id, was: c.x.stock, to: to(c.x) })) }), (r) => { if (r.ok) { setTyped({}); setNote(""); } else setBad(r.error); }); };
  useKeys("F9", store);
  return (
    <div className="desk">
      <div className="fields gap">
        <ItemFinder autoFocus={!items.length} hint="Scan or type a product" onPick={(x) => { if (!items.some((i) => i.id === x.id)) router.push(`/stock/adjust?product=${x.productId}`); else toast(`${x.size || x.name} is in the list below`); }} />
        {items.length ? (
          <div className="card">
            <div className="part-head"><Named name={items[0].name} small={items[0].code} photo={items[0].photoId} art={items[0].art} />
              <Radios name="way" label="How" value={way} onPick={(v) => { setWay(v as "set"); setTyped({}); }} items={[{ value: "set", name: "Set the right number" }, { value: "add", name: "Add" }, { value: "take", name: "Take away" }]} /></div>
            <div className="sheet"><table>
              <thead><tr><th>Size</th><th>Barcode</th><th className="num">In the system</th><th className="num">{way === "set" ? "Right number" : way === "add" ? "Add" : "Take away"}</th><th className="num">Change</th></tr></thead>
              <tbody>{change.map(({ x, by }) => (
                <tr key={x.id}><td data-name="Size" data-title=""><strong>{[x.colour, x.size].filter(Boolean).join(" ") || "One size"}</strong>{x.old ? <small> old price</small> : null}</td><td data-name="Barcode">{x.barcode}</td><td className="num" data-name="In the system">{num(x.stock)}</td>
                  <td className="num" data-name="Now"><input className="cell num" style={{ minWidth: 0, width: "5rem" }} inputMode="numeric" aria-label={`${x.colour} ${x.size}`} value={typed[x.id] ?? ""} placeholder={way === "set" ? String(x.stock) : "0"} onFocus={(e) => e.target.select()} onChange={(e) => setTyped({ ...typed, [x.id]: e.target.value.replace(/\D/g, "") })} /></td>
                  <td className="num" data-name="Change"><strong className={by < 0 ? "minus" : ""}>{by > 0 ? "+" : ""}{num(by)}</strong></td></tr>))}</tbody>
            </table></div>
          </div>
        ) : null}
        {children}
      </div>
      <aside className="dark panel">
        <h2 className="title">Why?</h2>
        <Radios name="reason" label="Reason" value={reason} onPick={setReason} items={adjustReasons.map((r) => ({ value: r, name: r }))} />
        <Field label="Note" name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Looked for it twice" />
        <dl className="sums"><div><dt>Pieces more</dt><dd>+{num(more)}</dd></div><div><dt>Pieces less</dt><dd>{num(less)}</dd></div><div><dt>Value of the change</dt><dd>{money(change.reduce((a, c) => a + c.by * c.x.cost, 0))}</dd></div></dl>
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" disabled={!more && !less} data-busy={busy || undefined} onClick={store}>{busy ? <span className="gear" /> : null}Save the adjustment<span className="key">F9</span></button>
        </div>
        <Note icon="lock">Goes into the ledger with your name and the time.</Note>
      </aside>
      <span hidden><Icon name="check" /></span>
    </div>
  );
}
