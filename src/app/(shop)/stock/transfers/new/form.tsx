"use client";

import { useRef, useState } from "react";
import { many, money, num } from "@/lib/format";
import type { Item } from "@/server/items";
import { askProduct, ItemFinder } from "@/ui/finder";
import { Field, Radios, toast, useAct, useKeys } from "@/ui/form";
import { useKept } from "@/ui/kept";
import { Icon, Note, Page, Pic } from "@/ui/parts";
import { putTransfer } from "../actions";
import { Way } from "../way";

type Row = { key: string; name: string; code: string; colour: string; art: string; photoId: number | null; sizes: { id: number; size: string; stock: number; cost: number; qty: string; old?: boolean }[] };
type Kept = { toId: number; note: string; rows: Row[] };
const n = (s: string) => Number(s) || 0;
const pieces = (r: Row) => r.sizes.reduce((a, s) => a + n(s.qty), 0), has = (r: Row) => r.sizes.reduce((a, s) => a + Math.max(0, s.stock), 0);
const rowsOf = (items: Item[], qty: Record<number, number> = {}): Row[] => {
  const out = new Map<string, Row>();
  for (const x of items) {
    const key = `${x.productId}|${x.colour}`;
    if (!out.has(key)) out.set(key, { key, name: x.name, code: x.code, colour: x.colour, art: x.art, photoId: x.photoId, sizes: [] });
    out.get(key)!.sizes.push({ id: x.id, size: x.size, stock: x.stock, cost: x.cost, qty: qty[x.id] ? String(qty[x.id]) : "", old: x.old });
  }
  return [...out.values()];
};
export function TransferForm({ from, others, value, draft }: { from: { id: number; name: string }; others: { id: number; name: string }[]; value: boolean; draft: { id: number; code: string; toId: number; note: string; items: Item[]; qty: Record<number, number> } | null }) {
  const [d, setD, empty] = useKept<Kept>(draft ? `transfer-draft-${draft.id}` : `transfer-${from.id}`, draft ? { toId: draft.toId, note: draft.note, rows: rowsOf(draft.items, draft.qty).filter((r) => pieces(r)) } : { toId: others.length === 1 ? others[0].id : 0, note: "", rows: [] });
  const { busy, run } = useAct();
  const [bad, setBad] = useState("");
  const table = useRef<HTMLDivElement>(null);
  const change = (key: string, x: (r: Row) => Row) => { setBad(""); setD((o) => ({ ...o, rows: o.rows.map((r) => (r.key === key ? x(r) : r)) })); };
  const add = async (x: Item, scanned: boolean) => {
    const key = `${x.productId}|${x.colour}`;
    const fresh = d.rows.some((r) => r.key === key) ? null : rowsOf(await askProduct(x.productId)).find((r) => r.key === key);
    if (scanned && x.stock <= 0) toast(`${x.name} ${x.size} is out of stock`);
    setD((o) => {
      const rows = o.rows.some((r) => r.key === key) || !fresh ? o.rows : [...o.rows, fresh];
      // A scanner counts pieces: each beep is one more
      return { ...o, rows: scanned ? rows.map((r) => (r.key === key ? { ...r, sizes: r.sizes.map((s) => (s.id === x.id ? { ...s, qty: String(Math.min(Math.max(0, s.stock), n(s.qty) + 1)) } : s)) } : r)) : rows };
    });
    if (!scanned) setTimeout(() => { const el = table.current?.querySelector<HTMLInputElement>(`[data-size="${x.id}"]`); el?.focus(); el?.select(); }, 60);
  };
  const all = d.rows.reduce((a, r) => a + pieces(r), 0), cost = d.rows.reduce((a, r) => a + r.sizes.reduce((b, s) => b + n(s.qty) * s.cost, 0), 0), to = others.find((b) => b.id === d.toId);
  const over = d.rows.flatMap((r) => r.sizes.map((s) => ({ r, s }))).find(({ s }) => n(s.qty) > Math.max(0, s.stock));
  const store = (send: boolean) => {
    if (busy) return;
    setBad(!to ? "Choose the branch that gets the pieces." : !all ? "Add at least one piece." : over && send ? `Only ${Math.max(0, over.s.stock)} left of ${[over.r.name, over.r.colour, over.s.size].filter(Boolean).join(", ")}.` : "");
    if (!to || !all || (over && send)) return;
    run((once) => putTransfer({ once, id: draft?.id ?? null, toId: d.toId, note: d.note, send, lines: d.rows.flatMap((r) => r.sizes.filter((s) => n(s.qty) > 0).map((s) => ({ variantId: s.id, qty: n(s.qty) }))) }), (r) => { if (r.ok) empty(); else setBad(r.error); });
  };
  useKeys("F9", () => store(true));
  return (
    <Page title={draft ? `Change ${draft.code}` : "New transfer"} tools={d.rows.length && !draft ? <button type="button" className="btn btn-line btn-small" onClick={() => { empty(); setBad(""); }}>Empty the form<Icon name="trash" /></button> : null}>
      <div className="desk">
        <div className="fields gap">
          <ItemFinder autoFocus hint="Scan or type what goes to the other branch|Scan or type an article" onPick={add} />
          {d.rows.length ? (
            <div className="sheet buying" ref={table}><table>
              <thead><tr><th>Item</th><th>Pieces of each size</th><th className="num">In stock</th><th className="num">Goes</th><th className="num">Stays</th><th /></tr></thead>
              <tbody>{d.rows.map((r) => (
                <tr key={r.key}>
                  <td data-name="Item" data-title=""><div className="named"><Pic photo={r.photoId} art={r.art} /><span><strong>{[r.name, r.colour].filter(Boolean).join(", ")}</strong><small>{r.code}</small></span></div></td>
                  <td data-name="Pieces of each size"><div className="set">{r.sizes.map((s) => <label key={s.id} data-off={s.stock <= 0 || undefined}><small>{s.size || "One"}{s.old ? " old" : ""}</small><input data-size={s.id} inputMode="numeric" aria-label={`${r.name} ${r.colour} ${s.size}, ${s.stock} in stock`} aria-invalid={n(s.qty) > Math.max(0, s.stock) || undefined} value={s.qty} placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ""); change(r.key, (o) => ({ ...o, sizes: o.sizes.map((z) => (z.id === s.id ? { ...z, qty: v } : z)) })); }} /><small>of {num(Math.max(0, s.stock))}</small></label>)}</div></td>
                  <td className="num" data-name="In stock">{num(has(r))}</td><td className="num" data-name="Goes"><strong>{num(pieces(r))}</strong></td><td className="num" data-name="Stays">{num(has(r) - pieces(r))}</td>
                  <td data-name=""><div className="tools"><button type="button" className="pick" onClick={() => change(r.key, (o) => ({ ...o, sizes: o.sizes.map((s) => ({ ...s, qty: s.stock > 0 ? String(s.stock) : "" })) }))}>All</button><button type="button" className="tool" aria-label={`Take out ${r.name} ${r.colour}`} onClick={() => setD((o) => ({ ...o, rows: o.rows.filter((x) => x.key !== r.key) }))}><Icon name="close" /></button></div></td>
                </tr>))}</tbody>
            </table></div>
          ) : <div className="empty"><span className="empty-mark"><Icon name="truck" /></span><h2 className="title">What goes to {to?.name ?? "the other branch"}?</h2><p>Scan each piece, or type the article and write the pieces of each size.</p></div>}
        </div>
        <aside className="dark panel" aria-label="Send">
          <Way at={1} />
          <div><p className="soft">From</p><h2 className="title">{from.name}</h2></div>
          {others.length === 1 ? <div><p className="soft">To</p><h2 className="title">{others[0].name}</h2></div> : others.length < 6 ? <div><p className="soft">To</p><Radios name="to" label="To" value={String(d.toId)} onPick={(v) => setD((o) => ({ ...o, toId: Number(v) }))} items={others.map((b) => ({ value: String(b.id), name: b.name }))} /></div> : <Field label="To*" name="toId" value={d.toId} onChange={(e) => setD((o) => ({ ...o, toId: Number(e.target.value) }))} options={[{ value: 0, name: "Choose" }, ...others.map((b) => ({ value: b.id, name: b.name }))]} />}
          <Field label="Note" name="note" value={d.note} onChange={(e) => setD((o) => ({ ...o, note: e.target.value }))} placeholder="In the blue bag, with Ravi" />
          <dl className="sums"><div><dt>Articles</dt><dd>{num(d.rows.filter((r) => pieces(r)).length)}</dd></div>{value ? <div><dt>Value at cost</dt><dd>{money(cost)}</dd></div> : null}<div className="grand"><dt>Pieces</dt><dd>{num(all)}</dd></div></dl>
          {bad ? <p className="bad" role="alert">{bad}</p> : null}
          <div className="panel-end">
            <button type="button" className="btn btn-wide" data-busy={busy || undefined} onClick={() => store(true)}>{busy ? <span className="gear" /> : null}Send {all ? many(all, "piece") : "it"}<span className="key">F9</span></button>
            <button type="button" className="btn btn-line btn-wide" disabled={busy} onClick={() => store(false)}>Keep as a draft</button>
          </div>
          <Note icon="box">The pieces leave the stock of {from.name} when you send them.</Note>
        </aside>
      </div>
    </Page>
  );
}
