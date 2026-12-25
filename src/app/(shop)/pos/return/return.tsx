"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { backValue, type LiveOffer } from "@/lib/bill";
import { many, money, rs, showDay } from "@/lib/format";
import { modeName, returnReasons } from "@/lib/rules";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";
import { askProduct, ItemFinder, titleOf } from "@/ui/finder";
import { toast, useAct, useKeys, Window } from "@/ui/form";
import { Btn, Icon, Named, Note, PanelHead, Pic, Roll, State } from "@/ui/parts";
import { printFrame } from "@/ui/print";
import { useScanFirst } from "@/ui/scanner";
import { saveBill, saveReturn } from "../actions";
import { backToCounter, dueOf, newCart, newLine, toSale, type Cart, type CartBack, type PosSet } from "../cart";
import { DoneBox, type JustSold } from "../done";
import { PinForm } from "../windows";

type Line = { id: number; barcode: string; name: string; code: string; size: string; colour: string; qty: number; returned: number; total: number; share: number; rate: number; art: string | null; photoId: number | null; productId: number | null; variantId: number | null };
type Old = { id: number; /** A wholesale invoice: nothing goes out instead here */ trade: boolean; code: string; day: string; age: number; who: string; name: string; customer: boolean; total: number; due: number; modes: string; most: number; lines: Line[] };
type Now = Record<number, { qty: number; good: boolean; reason: string }>;

export function Return({ bill, piece, buyer, finder, place, offers, set, days, most, trusted, shift, canBill }: { bill: Old; /** The code of the piece with which the bill was found */ piece: string; buyer: Buyer | null; finder: ReactNode; place: string; offers: LiveOffer[]; set: PosSet; days: number; most: number; trusted: boolean; shift: boolean; canBill: boolean }) {
  const router = useRouter();
  const left = (l: Line) => l.qty - l.returned;
  const byCode = (code: string, done: Now = {}) => bill.lines.find((l) => !!code && l.barcode.toLowerCase() === code.toLowerCase() && (done[l.id]?.qty ?? 0) < left(l));
  const only = byCode(piece) ?? (bill.lines.length === 1 && left(bill.lines[0]) === 1 ? bill.lines[0] : null);
  const [now, setNow] = useState<Now>(only ? { [only.id]: { qty: 1, good: true, reason: "" } } : {});
  const [cart, setCart] = useState<Cart>(() => newCart());
  const [sizes, setSizes] = useState<Item[]>([]);
  const [bad, setBad] = useState("");
  const [pin, setPin] = useState("");
  const [sold, setSold] = useState<JustSold | null>(null);
  const { busy, run } = useAct();

  const picked = bill.lines.filter((l) => (now[l.id]?.qty ?? 0) > 0);
  const back: CartBack | null = useMemo(() => {
    if (!picked.length) return null;
    const lines = picked.map((l) => ({ lineId: l.id, name: [l.name, l.colour].filter(Boolean).join(", "), size: l.size, art: l.art, photoId: l.photoId, ...now[l.id], value: backValue(l, now[l.id].qty) }));
    const exact = lines.reduce((a, l) => a + l.value, 0), sum = Math.max(0, Math.min(set.rules.round ? Math.round(exact / 100) * 100 : exact, bill.most));
    return { billId: bill.id, code: bill.code, canKeep: bill.customer, left: sum - Math.min(sum, bill.due), lines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, bill]);
  const exact = back?.lines.reduce((a, l) => a + l.value, 0) ?? 0;
  const value = Math.max(0, Math.min(set.rules.round ? Math.round(exact / 100) * 100 : exact, bill.most)), toDue = value - (back?.left ?? 0);
  const full: Cart = { ...cart, buyer, back }, due = dueOf(full, offers, set);
  const goes = cart.lines.length > 0;

  /* The other sizes of what came back, for a quick exchange */
  const first = picked[0]?.productId ?? 0;
  useEffect(() => { let on = true; if (first) askProduct(first).then((x) => on && setSizes(x)).catch(() => {}); else setSizes([]); return () => { on = false; }; }, [first]);
  const old = picked[0], near = sizes.filter((s) => s.colour === (old?.colour ?? ""));

  const put = (l: Line, x: Partial<Now[number]>) => { setBad(""); setNow((n) => ({ ...n, [l.id]: { ...{ qty: 1, good: true, reason: "" }, ...n[l.id], ...x } })); };
  const add = (x: Item) => { setBad(""); setCart((c) => { const same = c.lines.find((l) => l.item?.id === x.id); return { ...c, lines: same ? c.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)) : [...c.lines, newLine(x)] }; }); };
  /* A piece of this bill that is scanned comes back, everything else goes out instead */
  useScanFirst((code) => {
    const l = byCode(code, now);
    if (!l) return false;
    put(l, { qty: (now[l.id]?.qty ?? 0) + 1 });
    toast(`Comes back: ${[l.name, l.colour, l.size].filter(Boolean).join(", ")}`);
    return true;
  });
  const change = (key: string, qty: number) => setCart((c) => ({ ...c, lines: qty > 0 ? c.lines.map((l) => (l.key === key ? { ...l, qty } : l)) : c.lines.filter((l) => l.key !== key) }));

  const ready = () => {
    if (!back) { setBad("Choose which piece came back: write how many in the column Now."); return false; }
    const open = picked.find((l) => !now[l.id].reason);
    if (open) { setBad(`Choose why ${open.name} came back.`); document.querySelector<HTMLSelectElement>(`[data-why="${open.id}"]`)?.focus(); return false; }
    return true;
  };
  const go = (code?: string) => {
    if (busy || !ready() || !back) return;
    const lines = [...cart.lines.map((l, i) => ({ name: titleOf(l.item!), total: due.lines[i].total })), ...back.lines.map((l) => ({ name: `${l.name}, came back`, total: goes ? -l.value : l.value }))];
    const failed = (r: { error: string; ask?: string }) => { if (r.ask === "pin") setPin(r.error); else setBad(r.error); };
    if (goes) run(() => saveBill(toSale(full, due), code), (r) => {
      if (!r.ok) return failed(r);
      const d = r.data!;
      printFrame(`/print/bill/${d.id}?auto=1`);
      setSold({ ...d, change: 0, mode: cart.mode, lines, send: false, kept: cart.rest === "advance", print: `/print/bill/${d.id}` });
    });
    else run((once) => saveReturn({ once, billId: back.billId, lines: back.lines.map(({ lineId, qty, good, reason }) => ({ lineId, qty, good, reason })), rest: cart.rest === "advance" ? { how: "advance", mode: "cash", ref: "" } : { how: "refund", mode: cart.rest, ref: "" } }, code), (r) => {
      if (!r.ok) return failed(r);
      const d = r.data!;
      printFrame(`/print/bill/0?return=${d.id}&auto=1`);
      setSold({ id: d.id, code: d.code, token: "", total: d.total, toPay: d.total, due: 0, name: bill.name, phone: "", points: null, giveBack: d.left, returnCode: d.code, change: 0, mode: d.mode, lines, send: false, kept: d.how === "advance", print: `/print/bill/0?return=${d.id}`, title: "Return", foot: !d.left ? `Taken off ${bill.code}` : d.how === "advance" ? "Kept for the customer" : `Paid back, ${modeName(d.mode)}` });
    });
  };
  useKeys("F9", () => go());

  const late = days > 0 && bill.age > days, much = value > most;
  return (
    <div className="desk">
      <div className="fields gap">
        {finder}
        <div className="card old-bill">
          <Named name={`${bill.trade ? "Invoice" : "Bill"} ${bill.code}${bill.name ? `, ${bill.name}` : ""}`} small={`${showDay(bill.day)}, made by ${bill.who}`} />
          <span>Total <strong>{money(bill.total)}</strong></span>
          <State is={bill.due ? "due" : "ok"}>{bill.due ? `${rs(bill.due)} is still open` : `Paid by ${bill.modes || "advance"}`}</State>
          <span className={late ? "minus strong" : "soft"}>{!bill.age ? "Bought today" : days ? `Day ${bill.age} of ${days}` : `${many(bill.age, "day")} ago`}</span>
        </div>
        <div className="sheet">
          <table>
            <thead><tr><th>Item</th><th>Size</th><th className="num">Billed</th><th className="num">Came back before</th><th className="num">Now</th><th>Sell again?</th><th>Reason</th></tr></thead>
            <tbody>
              {bill.lines.map((l) => {
                const n = now[l.id], on = (n?.qty ?? 0) > 0;
                return (
                  <tr key={l.id} aria-selected={on || undefined}>
                    <td data-name="Item" data-title=""><div className="named"><Pic photo={l.photoId} art={l.art} /><span><strong>{[l.name, l.colour].filter(Boolean).join(", ")}</strong><small>{[l.code, rs(l.rate)].filter(Boolean).join(", ")}</small></span></div></td>
                    <td data-name="Size">{l.size}</td><td className="num" data-name="Billed">{l.qty}</td><td className="num" data-name="Came back before">{l.returned}</td>
                    <td className="num" data-name="Now">{left(l) ? <span className="step inline"><button type="button" className="tool" aria-label={`One less of ${l.name}`} disabled={!on} onClick={() => put(l, { qty: Math.max(0, (n?.qty ?? 0) - 1) })}><Icon name="minus" /></button><input inputMode="numeric" aria-label={`Pieces of ${l.name} ${l.size} that came back`} value={n?.qty ?? 0} onFocus={(e) => e.target.select()} onChange={(e) => put(l, { qty: Math.min(left(l), Number(e.target.value.replace(/\D/g, "")) || 0) })} /><button type="button" className="tool" aria-label={`One more of ${l.name}`} disabled={(n?.qty ?? 0) >= left(l)} onClick={() => put(l, { qty: (n?.qty ?? 0) + 1 })}><Icon name="plus" /></button></span> : <span className="soft">All back</span>}</td>
                    <td data-name="Sell again?" data-none={on ? undefined : ""}>{on ? <fieldset className="picks" aria-label="Can it be sold again?">{[true, false].map((y) => <label key={String(y)} className="pick"><input type="radio" name={`good-${l.id}`} checked={n.good === y} onChange={() => put(l, { good: y })} />{y ? "Yes" : "No"}</label>)}</fieldset> : null}</td>
                    <td data-name="Reason" data-none={on ? undefined : ""}>{on ? <select className="cell why" data-why={l.id} aria-label="Reason" value={n.reason} onChange={(e) => put(l, { reason: e.target.value })}><option value="">Choose</option>{returnReasons.map((r) => <option key={r}>{r}</option>)}</select> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {picked.some((l) => !now[l.id].good) ? <p className="soft">Pieces that cannot be sold again do not go back to the shelf. They stand in the list of damaged goods.</p> : null}
        {canBill && picked.length ? (
          <div className="fields">
            <div className="part-head"><h3 className="title">Goes out instead</h3>{near.length > 1 ? <div className="sizes">{near.map((s) => <button key={s.id} type="button" className="size" aria-label={`Size ${s.size}`} title={`${s.stock} left`} disabled={s.stock <= 0 && !set.rules.sellZero} aria-pressed={cart.lines.some((l) => l.item?.id === s.id)} onClick={() => add(s)}>{s.size}{near.some((o) => o !== s && o.size === s.size) ? ` ${rs(s.price)}` : ""}</button>)}</div> : null}</div>
            <ItemFinder onPick={add} hint="Scan the new piece, or type its name|Scan or type the new piece" />
            {goes ? (
              <div className="sheet">
                <table>
                  <thead><tr><th>Item</th><th>Size</th><th className="num">Pieces</th><th className="num">Price</th><th className="num">Amount</th><th aria-label="Remove" /></tr></thead>
                  <tbody>{cart.lines.map((l, i) => (
                    <tr key={l.key}>
                      <td data-name="Item" data-title=""><div className="named"><Pic photo={l.item!.photoId} art={l.item!.art} /><span><strong>{[l.item!.name, l.item!.colour].filter(Boolean).join(", ")}</strong><small>{l.item!.code}, {l.item!.stock} left</small></span></div></td>
                      <td data-name="Size">{l.item!.size}</td>
                      <td className="num" data-name="Pieces"><span className="step inline"><button type="button" className="tool" aria-label="One less" onClick={() => change(l.key, l.qty - 1)}><Icon name="minus" /></button><b>{l.qty}</b><button type="button" className="tool" aria-label="One more" onClick={() => change(l.key, l.qty + 1)}><Icon name="plus" /></button></span></td>
                      <td className="num" data-name="Price">{money(l.item!.price)}</td><td className="num" data-name="Amount"><strong>{money(due.lines[i].total)}</strong></td>
                      <td data-name=""><button type="button" className="tool" aria-label="Remove" onClick={() => change(l.key, 0)}><Icon name="close" /></button></td>
                    </tr>))}</tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <aside className="dark panel" aria-label="What is to pay">
        <PanelHead title={bill.name || "Walk-in"} small={buyer ? [buyer.measures.Shirt && `Shirt ${buyer.measures.Shirt}`, buyer.measures.Waist && `waist ${buyer.measures.Waist}`, buyer.phone].filter(Boolean).join(", ") : "No customer on the bill"} face={bill.name || "Walk in"} />
        <dl className="sums">
          {goes ? <div><dt>New items</dt><dd>{money(due.gross)}</dd></div> : null}
          {goes && due.total !== due.gross ? <div><dt>Discount and round-off</dt><dd>{money(due.total - due.gross)}</dd></div> : null}
          <div><dt>Came back</dt><dd>{money(goes ? -value : value)}</dd></div>
          {toDue ? <div><dt>Taken off {bill.code}, which is open</dt><dd>{money(goes ? toDue : -toDue)}</dd></div> : null}
          <div className="grand"><dt>{due.giveBack ? "Give back" : "To pay"}</dt><dd><Roll>{money(due.giveBack || due.toPay)}</Roll></dd></div>
        </dl>
        {due.toPay ? <fieldset className="picks pay-modes" aria-label="Paid by">{(["cash", "upi", "card"] as const).map((m) => <label key={m} className="pick"><input type="radio" checked={cart.mode === m} onChange={() => setCart({ ...cart, mode: m })} />{modeName(m)}</label>)}</fieldset> : null}
        {due.giveBack ? <fieldset className="picks pay-modes" aria-label="How the rest goes back">{([["cash", "Cash"], ["upi", "UPI"], ["advance", "Advance"]] as const).filter(([k]) => k !== "advance" || bill.customer).map(([k, name]) => <label key={k} className="pick"><input type="radio" checked={cart.rest === k} onChange={() => setCart({ ...cart, rest: k })} />{name}</label>)}</fieldset> : null}
        {!shift ? <Note icon="lock">Your shift is not open. Open it at the counter first.</Note> : (late || much) && !trusted ? <Note icon="lock">{late ? `After ${days} days` : `Above ${rs(most)}`} a manager has to enter the PIN.</Note> : <Note icon="file">The old bill stays as it is. A credit note is made and linked to it.</Note>}
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" data-busy={busy || undefined} onClick={() => go()}>{busy ? <span className="gear" /> : null}Save and print<Icon name="print" /><span className="key">F9</span></button>
          {canBill && back && !goes ? <button type="button" className="btn btn-line btn-wide" onClick={() => { if (!ready()) return; backToCounter(place, back, buyer); toast("It stands in the bill at the counter now."); router.push("/pos"); }}>Go on at the counter<Icon name="swap" /></button> : null}
          {bill.lines.every((l) => !left(l)) ? <Btn href="/pos/return" line wide>Another bill</Btn> : null}
        </div>
      </aside>
      <Window open={!!pin} close={() => setPin("")} title="A manager has to agree"><PinForm text={pin} go={(p) => { setPin(""); go(p); }} /></Window>
      {sold ? <DoneBox s={sold} set={set} close={() => { setSold(null); router.push(bill.trade ? "/wholesale?tab=back" : "/pos/return"); }} next={bill.trade ? "All credit notes" : "Another return"} /> : null}
    </div>
  );
}
