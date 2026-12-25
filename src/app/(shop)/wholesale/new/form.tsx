"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { countBill, spread, type BillOff, type Off } from "@/lib/bill";
import { many, money, newKey, plain, rs, showDay, showTime, toPaise } from "@/lib/format";
import { modeName, payModes } from "@/lib/rules";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";
import type { Past, Start } from "@/server/wholesale";
import { askBuyers, askProduct, ItemFinder, titleOf } from "@/ui/finder";
import { Field, Fields, Form, Hidden, Submit, Switch, toast, useAct, useKeys, Window } from "@/ui/form";
import { useKept } from "@/ui/kept";
import { Face, Icon, Named, Page, Pic, Roll, vars } from "@/ui/parts";
import { printFrame } from "@/ui/print";
import { useFound } from "@/ui/scanner";
import { holdBill, quickCustomer, saveBill, takeHeld } from "../../pos/actions";
import type { PosSet } from "../../pos/cart";
import { DoneBox, type JustSold } from "../../pos/done";
import { HoldForm, PinForm } from "../../pos/windows";
import { putQuote } from "../actions";

type Size = { id: number; size: string; qty: string; price: number; stock: number; min: number; /** What is left of a former price */ old?: boolean };
type Row = { key: string; productId: number; name: string; code: string; colour: string; art: string; photoId: number | null; sizes: Size[]; price: string; off: string };
type Draft = { key: string; buyer: Buyer | null; rows: Row[]; transport: string; lr: string; due: string; charges: string; off: string; note: string; paid: string; mode: string; ref: string; advance: boolean; quoteId: number | null; seller?: string };
type Held = { id: number; label: string; pieces: number; total: number; at: Date; who: string };
type Props = { place: string; start: Start | null; held: Held[]; today: string; month: string; fortnight: string; boss: boolean; people: boolean; set: PosSet };

const n = (s: string) => Number(s) || 0, p = (s: string) => toPaise(s) ?? 0;
const pieces = (r: Row) => r.sizes.reduce((a, s) => a + n(s.qty), 0);
/** The price of a size: what was typed for the row, else its own wholesale price */
const rate = (r: Row, s: Size) => (r.price.trim() ? p(r.price) : s.price);
const gross = (r: Row) => r.sizes.reduce((a, s) => a + n(s.qty) * rate(r, s), 0);
/** "5%" or "200" */
const offIn = (text: string): Off | null => { const m = /^([\d.]+)\s*%$/.exec(text.trim()); return m ? { kind: "percent", value: Math.min(10000, Math.round(Number(m[1]) * 100)) } : p(text) ? { kind: "rupees", value: p(text) } : null; };
const sets = ["1-2-2-1", "1-1-1-1", "2-3-3-2"];
const sizeOf = (i: Item, qty = 0): Size => ({ id: i.id, size: i.size, qty: qty ? String(qty) : "", price: i.wholesale || i.price, stock: i.stock, min: i.wholesaleMin, old: i.old });
const keyOf = (i: Item) => `${i.productId}|${i.colour}`;
const rowOf = (items: Item[], x: Item): Row => ({ key: keyOf(x), productId: x.productId, name: x.name, code: x.code, colour: x.colour, art: x.art, photoId: x.photoId, sizes: items.filter((i) => keyOf(i) === keyOf(x)).map((i) => sizeOf(i)), price: "", off: "" });
const own = (r: Row) => { const l = [...new Set(r.sizes.map((s) => s.price))].sort((a, b) => a - b); return l.length > 1 ? `${plain(l[0])} to ${plain(l[l.length - 1])}` : plain(l[0] ?? 0); };
/** One line of the bill for each size */
const linesOf = (rows: Row[]) => rows.flatMap((r) => {
  const list = r.sizes.filter((s) => n(s.qty) > 0), off = offIn(r.off), shares = off?.kind === "rupees" ? spread(Math.min(off.value, gross(r)), list.map((s) => n(s.qty) * rate(r, s))) : [];
  return list.map((s, i) => ({ variantId: s.id, qty: n(s.qty), rate: rate(r, s), price: r.price.trim() ? p(r.price) : null, off: off?.kind === "rupees" ? { kind: "rupees" as const, value: shares[i] } : off, productId: r.productId, categoryId: null, subcategoryId: null, offer: 0 }));
});

export function WholesaleForm({ place, start, held, today, month, fortnight, boss, people, set }: Props) {
  const router = useRouter();
  const blank = (): Draft => ({ key: newKey(), buyer: null, rows: [], transport: "", lr: "", due: month, charges: "", off: "", note: "", paid: "", mode: "upi", ref: "", advance: false, quoteId: null });
  const [d, setD, , ready] = useKept<Draft>(`wholesale-${place}`, useMemo(blank, []));
  const [active, setActive] = useState(""), [ownSet, setOwnSet] = useState(""), [bad, setBad] = useState(""), [past, setPast] = useState<Past | null>(null);
  const [win, setWin] = useState<null | "buyer" | "hold" | "quote" | { pin: string }>(null), [sold, setSold] = useState<JustSold | null>(null);
  const { busy, run } = useAct();
  const table = useRef<HTMLDivElement>(null), finder = useRef<HTMLInputElement>(null), person = useRef<HTMLInputElement>(null);
  // An invoice that was begun with a way to pay that is not offered any more
  const mode = payModes.find((m) => m === d.mode) ?? "upi";
  const put = (x: Partial<Draft>) => { setBad(""); setD((o) => ({ ...o, ...x })); };
  const change = (key: string, x: (r: Row) => Partial<Row>) => { setBad(""); setD((o) => ({ ...o, rows: o.rows.map((r) => (r.key === key ? { ...r, ...x(r) } : r)) })); };
  const shut = () => setWin(null);

  /* ---------- Items ---------- */
  const add = async (x: Item, scanned: boolean) => {
    if (busy) { toast("One moment: the invoice is being saved. Scan this piece again."); return; }
    const key = keyOf(x), fresh = d.rows.some((r) => r.key === key) ? null : rowOf(await askProduct(x.productId), x);
    setActive(key); setBad("");
    setD((o) => {
      const rows = o.rows.some((r) => r.key === key) || !fresh ? o.rows : [...o.rows, fresh];
      // A scanner counts pieces: each beep is one more
      return { ...o, rows: scanned ? rows.map((r) => (r.key === key ? { ...r, sizes: r.sizes.map((s) => (s.id === x.id ? { ...s, qty: String(n(s.qty) + 1) } : s)) } : r)) : rows };
    });
    if (!scanned) setTimeout(() => { const el = table.current?.querySelector<HTMLInputElement>(`[data-size="${x.id}"]`); el?.focus(); el?.select(); }, 60);
  };
  const fill = (text: string) => {
    const by = text.split(/[^\d]+/).filter(Boolean).map(Number), row = d.rows.find((r) => r.key === active) ?? d.rows[d.rows.length - 1];
    if (!row || !by.length) { toast("Add an item first."); return; }
    setActive(row.key);
    let i = 0;
    change(row.key, (r) => { i = 0; return { sizes: r.sizes.map((s) => (s.old ? s : { ...s, qty: String(n(s.qty) + (by[i++] ?? 0) || "") })) }; });
  };
  /** Stock and prices as they are now, for a form that was left open */
  const fresh = async (rows: Row[]) => {
    const all = (await Promise.all([...new Set(rows.map((r) => r.productId))].map(askProduct))).flat();
    setD((o) => ({ ...o, rows: o.rows.flatMap((r) => { const mine = all.filter((i) => keyOf(i) === r.key); return mine.length ? [{ ...r, sizes: mine.map((i) => sizeOf(i, n(r.sizes.find((s) => s.id === i.id)?.qty ?? ""))) }] : []; }) }));
  };
  const took = useRef(""), asked = start ? `${start.from}/${start.quoteId}/${start.buyer?.id}` : "none";
  useEffect(() => {
    if (!ready || took.current === asked) return;
    took.current = asked;
    if (!start) { if (d.rows.length) fresh(d.rows).catch(() => {}); return; }
    if (d.rows.length) { toast("There is an unfinished invoice. Save, hold or empty it first."); return; }
    const rows: Row[] = [];
    for (const l of start.lines) {
      const i = start.items.find((x) => x.id === l.variantId)!, row = rows.find((r) => r.key === keyOf(i)) ?? rows[rows.push(rowOf(start.items, i)) - 1], size = row.sizes.find((s) => s.id === i.id)!;
      size.qty = String(n(size.qty) + l.qty);
      if (l.price !== null && l.price !== size.price) row.price = plain(l.price);
      if (l.off) row.off = plain(p(row.off) + l.off);
    }
    put({ ...blank(), buyer: start.buyer, rows, quoteId: start.quoteId, note: start.note, charges: start.charges ? plain(start.charges) : "" });
    if (start.from) toast(start.quoteId ? `Filled from the quotation ${start.from}.` : `The same goods as in ${start.from}, at the prices of today.`);
    router.replace("/wholesale/new", { scroll: false });
  });

  /* ---------- The buyer ---------- */
  const b = d.buyer, buyerId = b?.id ?? 0;
  useEffect(() => {
    setPast(null);
    if (!buyerId) return;
    const c = new AbortController();
    // What is open may have changed since the form was left
    Promise.all([fetch(`/api/buyer?id=${buyerId}`, { signal: c.signal }), fetch(`/api/customers?id=${buyerId}`, { signal: c.signal })]).then(async ([a, x]) => { if (a.ok) setPast(await a.json()); if (x.ok) { const [now] = (await x.json()) as Buyer[]; if (now) setD((o) => (o.buyer?.id === now.id ? { ...o, buyer: now } : o)); } }).catch(() => {});
    return () => c.abort();
  }, [buyerId, setD]);

  /* ---------- Money ---------- */
  const lines = useMemo(() => linesOf(d.rows), [d.rows]);
  const billOff = offIn(d.off) as BillOff | null, charges = p(d.charges);
  const c = useMemo(() => countBill(lines, { billOff, charges, round: set.rules.round }), [lines, d.off, d.charges, set.rules.round]);
  const advance = d.advance && b ? Math.min(b.advance, c.total) : 0, paid = p(d.paid), open = c.total - advance - paid;
  const owes = (b?.due ?? 0) + Math.max(0, open), used = b?.limit ? Math.min(100, Math.round((owes / b.limit) * 100)) : 0, over = !!b && open > 0 && owes > b.limit;

  const check = () => {
    if (!b) { setBad("Choose the buyer first."); person.current?.focus(); return false; }
    if (!lines.length) { setBad(d.rows.length ? "Write the pieces of each size." : "Add an item first."); finder.current?.focus(); return false; }
    return true;
  };
  const go = (pin?: string) => {
    if (busy || !check() || !b) return;
    if (open < 0) { setBad(`Only ${rs(c.total - advance)} is to pay.`); return; }
    if (open > 0 && d.due < today) { setBad("The day to pay is over already."); return; }
    const pays = [...(paid ? [{ mode, amount: paid, ref: mode === "cash" ? "" : d.ref }] : []), ...(advance ? [{ mode: "advance" as const, amount: advance, ref: "" }] : []), ...(open > 0 ? [{ mode: "credit" as const, amount: open, ref: "" }] : [])];
    run(() => saveBill({ key: d.key, kind: "wholesale", customerId: b.id, name: "", phone: "", lines: lines.map(({ variantId, qty, price, off }) => ({ variantId, qty, price, off, note: "" })), billOff, charges, pays, total: c.total, note: d.note, dueDay: open > 0 ? d.due : "", transport: d.transport, lr: d.lr, quoteId: d.quoteId, seller: d.seller ?? "" }, pin), (r) => {
      if (!r.ok) {
        if (r.ask === "pin") { setWin({ pin: r.error }); return; }
        if (r.ask === "fresh") fresh(d.rows).catch(() => {});
        if (r.ask === "customer" && boss && people) setWin("buyer");
        setBad(r.error);
        return;
      }
      printFrame(`/print/bill/${r.data!.id}?auto=1`);
      setSold({ ...r.data!, change: 0, mode, lines: d.rows.filter((x) => pieces(x)).map((x) => ({ name: `${titleOf(x)}, ${pieces(x)}`, total: gross(x) - (offIn(x.off)?.kind === "percent" ? Math.round((gross(x) * offIn(x.off)!.value) / 10000) : (offIn(x.off)?.value ?? 0)) })), send: false, title: "Invoice" });
      setD(blank());
    });
  };
  const quote = (until: string) => run(() => putQuote({ id: d.quoteId, customerId: b!.id, until, note: d.note, charges, billOff: billOff as Off | null, lines: lines.map(({ variantId, qty, price, off }) => ({ variantId, qty, price, off })) }), (r) => {
    if (!r.ok) { setBad(r.error); return; }
    printFrame(`/print/quote/${r.data!.id}?auto=1`); toast(`Quotation ${r.data!.code} is saved and printing.`);
    setD(blank());
  });
  const hold = (label: string) => run(() => holdBill({ kind: "wholesale", label: label || b?.name || "", cart: { ...d }, pieces: c.pieces, total: c.total }), (r) => { if (!r.ok) { setBad(r.error); return; } setD(blank()); });
  const take = (id: number) => {
    if (d.rows.length) { toast("Save, hold or empty this invoice first."); return; }
    run(() => takeHeld(id), (r) => { if (!r.ok) { toast(r.error); return; } const x = { ...blank(), ...(r.data as Draft) }; setD(x); fresh(x.rows).catch(() => {}); });
  };
  useKeys("F9", () => go());
  useKeys("F8", () => (d.rows.length ? setWin("hold") : toast("Add an item first.")));
  useKeys("F3", () => person.current?.focus());

  const cell = (r: Row, k: "price" | "off", label: string, w: number, hint: string) => <input className="cell num" style={{ minWidth: 0, width: `${w}rem` }} inputMode={k === "off" ? "text" : "decimal"} aria-label={`${label}, ${titleOf(r)}`} value={r[k]} placeholder={hint} onFocus={(e) => { setActive(r.key); e.target.select(); }} onChange={(e) => change(r.key, () => ({ [k]: e.target.value }))} />;
  return (
    <Page title="Wholesale billing" tools={<>
      {d.rows.length || d.buyer ? <button type="button" className="btn btn-line btn-small" onClick={() => { setD(blank()); setBad(""); }}>Empty the form<Icon name="trash" /></button> : null}
      <button type="button" className="btn btn-line btn-small" onClick={() => check() && setWin("quote")}>Quotation<Icon name="file" /></button>
      <button type="button" className="btn btn-line btn-small" onClick={() => (d.rows.length ? setWin("hold") : toast("Add an item first."))}>Hold <span className="key">F8</span></button></>}>
      <div className="desk">
        <div className="fields gap">
          {held.length ? <div className="tools" aria-label="On hold">{held.map((h) => <button key={h.id} type="button" className="bill-tab" title={`${h.who}, ${showTime(h.at)}, ${rs(h.total)}`} onClick={() => take(h.id)}><Icon name="hanger" w={2.2} />{h.label} <small>{many(h.pieces, "piece")}</small></button>)}</div> : null}
          <ItemFinder box={finder} hint="Scan or type an article" onPick={add} autoFocus />
          {d.rows.length ? (
            <div className="sheet buying" ref={table}>
              <table>
                <thead><tr><th>Item</th><th>Pieces of each size</th><th className="num">Quantity</th><th className="num">Wholesale</th><th className="num">Discount</th><th className="num">Amount</th><th aria-label="Remove" /></tr></thead>
                <tbody>
                  {d.rows.map((r) => {
                    const all = pieces(r), short = set.rules.sellZero ? undefined : r.sizes.find((s) => n(s.qty) > s.stock), min = Math.max(0, ...r.sizes.map((s) => s.min)), old = past?.prices[r.productId], now = r.price.trim() ? p(r.price) : (r.sizes[0]?.price ?? 0), few = all > 0 && all < min;
                    const off = offIn(r.off), sum = gross(r) - (off?.kind === "percent" ? r.sizes.reduce((a, s) => a + Math.round((n(s.qty) * rate(r, s) * off.value) / 10000), 0) : Math.min(gross(r), off?.value ?? 0));
                    return (
                      <tr key={r.key} aria-selected={r.key === active || undefined}>
                        <td data-name="Item" data-title=""><div className="named"><Pic photo={r.photoId} art={r.art} /><span><strong>{titleOf(r)}</strong><small className={short || few ? "minus" : undefined}>{short ? `${short.stock > 0 ? `Only ${short.stock}` : "None"} left${short.size ? ` in ${short.size}${short.old ? " at the old price" : ""}` : ""}` : few ? `Wholesale from ${min} pieces` : r.code}</small></span></div></td>
                        <td data-name="Pieces of each size"><div className="set with-stock">{r.sizes.map((s) => <label key={s.id} data-short={(!set.rules.sellZero && n(s.qty) > s.stock) || undefined}><small>{s.size || "One"}{s.old ? " old" : ""}</small><input data-size={s.id} inputMode="numeric" aria-label={`${titleOf(r)} ${s.size}`} value={s.qty} placeholder="0" onFocus={(e) => { setActive(r.key); e.target.select(); }} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 5); change(r.key, (o) => ({ sizes: o.sizes.map((x) => (x.id === s.id ? { ...x, qty: v } : x)) })); }} /><i title="In stock">{s.stock}</i></label>)}</div></td>
                        <td className="num" data-name="Quantity"><strong>{all}</strong></td>
                        <td className="num" data-name="Wholesale">{cell(r, "price", "Wholesale price", own(r).length > 7 ? 8.5 : 5.25, own(r))}{old && old.rate !== now ? <button type="button" className="link old-price" title={`${showDay(old.day)}. Click to use it.`} onClick={() => change(r.key, () => ({ price: plain(old.rate) }))}>last {rs(old.rate)}</button> : null}</td>
                        <td className="num" data-name="Discount">{cell(r, "off", "Discount", 4.5, "5%")}</td>
                        <td className="num" data-name="Amount"><strong>{money(sum)}</strong></td>
                        <td data-name=""><button type="button" className="tool" aria-label={`Take out ${titleOf(r)}`} onClick={() => put({ rows: d.rows.filter((x) => x.key !== r.key) })}><Icon name="close" /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="empty"><span className="empty-mark"><Icon name="box" /></span><h2 className="title">What does the buyer take?</h2><p>Scan the pieces, or type the article and write how many of each size.</p>{b && past?.last ? <button type="button" className="btn btn-small" onClick={() => router.push(`/wholesale/new?again=${past.last!.id}`)}>The same as last time, {past.last.code}<Icon name="right" /></button> : null}</div>}
          {d.rows.length ? <div className="fixes"><span className="soft">Add a set of sizes:</span>{sets.map((s) => <button key={s} type="button" className="pick" onClick={() => fill(s)}>{s}</button>)}<input className="pick own-set" aria-label="Own set" placeholder="Own set" value={ownSet} onChange={(e) => setOwnSet(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fill(ownSet); } }} /></div> : null}
          <Fields n={4}>
            <Field label="Transport" name="transport" value={d.transport} onChange={(e) => put({ transport: e.target.value })} maxLength={80} />
            <Field label="LR number" name="lr" value={d.lr} onChange={(e) => put({ lr: e.target.value })} maxLength={60} />
            <Field label="Pay before" name="due" type="date" min={today} value={d.due} onChange={(e) => put({ due: e.target.value })} />
            {set.sellers.names.length ? <Field label="Sold by" name="seller" value={d.seller ?? ""} onChange={(e) => put({ seller: e.target.value })} options={[{ value: "", name: "Nobody" }, ...set.sellers.names.map((n) => ({ value: n, name: n }))]} /> : null}
            <Field label="Note on the invoice" name="note" value={d.note} onChange={(e) => put({ note: e.target.value })} maxLength={300} />
          </Fields>
        </div>
        <aside className="dark panel" aria-label="Total">
          {b ? (
            <div className="buyer"><Face name={b.name} /><Named name={b.name} small={[b.contact, b.phone].filter(Boolean).join(", ")} />
              {people ? <button type="button" className="tool" aria-label="Change this buyer" onClick={() => setWin("buyer")}><Icon name="edit" /></button> : null}
              <button type="button" className="tool" aria-label="Another buyer" onClick={() => put({ buyer: null, advance: false })}><Icon name="close" /></button></div>
          ) : <BuyerFind box={person} pick={(buyer) => put({ buyer })} fresh={people ? () => setWin("buyer") : undefined} />}
          <dl className="sums">
            <div><dt>Goods, {many(c.pieces, "piece")}</dt><dd>{money(c.gross - c.lineOff)}</dd></div>
            <div><dt>Discount</dt><dd><input className="cell num" aria-label="Discount on the invoice" placeholder="5%" value={d.off} onChange={(e) => put({ off: e.target.value })} /></dd></div>
            <div><dt>Transport charge</dt><dd><input className="cell num" aria-label="Transport charge" inputMode="decimal" placeholder="0" value={d.charges} onChange={(e) => put({ charges: e.target.value })} /></dd></div>
            {c.round ? <div><dt>Round-off</dt><dd>{money(c.round)}</dd></div> : null}
            <div className="grand"><dt>Total</dt><dd><Roll>{money(c.total)}</Roll></dd></div>
          </dl>
          {b && b.advance > 0 ? <Switch checked={d.advance} onChange={(e) => put({ advance: e.target.checked })}>Use the advance of {rs(b.advance)}</Switch> : null}
          <Fields>
            <Field label="Paid now ₹" name="paid" inputMode="decimal" placeholder="0" value={d.paid} onChange={(e) => put({ paid: e.target.value })} />
            <Field label="Paid by" name="mode" value={mode} onChange={(e) => put({ mode: e.target.value })} options={payModes.map((m) => ({ value: m, name: modeName(m) }))} />
            {paid && mode !== "cash" ? <Field label="Reference or UTR" name="ref" wide value={d.ref} onChange={(e) => put({ ref: e.target.value })} /> : null}
          </Fields>
          {c.total && paid !== c.total - advance ? <button type="button" className="pick fit" onClick={() => put({ paid: plain(c.total - advance) })}>All {rs(c.total - advance)} is paid</button> : null}
          <dl className="sums">
            <div><dt>Still to pay on this invoice</dt><dd>{money(Math.max(0, open))}</dd></div>
            {b?.due ? <div><dt>From older invoices</dt><dd>{money(b.due)}</dd></div> : null}
            {b ? <div><dt>Credit limit</dt><dd>{b.limit ? money(b.limit) : "None"}</dd></div> : null}
          </dl>
          {b?.limit ? <div className="tape credit" role="img" aria-label={`${used} percent of the credit limit is used`} title={`${used}% of the credit limit is used`} data-over={over || undefined}><i style={vars({ "--done": used })} /></div> : null}
          {over ? <p className="note"><Icon name="warn" /><span>{b.limit ? `This goes ${rs(owes - b.limit)} above the credit limit.` : `${b.name} has no credit limit yet.`} {boss && people ? <button type="button" className="link" onClick={() => setWin("buyer")}>Change the limit</button> : null}</span></p> : null}
          <div className="panel-end">
            {bad ? <p className="bad" role="alert">{bad}</p> : null}
            <button type="button" className="btn btn-wide" data-busy={busy || undefined} onClick={() => go()}>{busy ? <span className="gear" /> : null}Save, print on A4<Icon name="print" /><span className="key">F9</span></button>
          </div>
        </aside>
      </div>
      <Window open={win === "buyer"} close={shut} title={b ? "Change the buyer" : "New buyer"} small="A shop that buys many pieces.">
        <Form action={quickCustomer} onDone={(x) => { put({ buyer: x as Buyer }); shut(); }}>
          <Hidden name="id" value={b?.id ?? ""} /><Hidden name="kind" value="wholesale" />
          <Fields>
            <Field label="Shop or company*" name="name" wide defaultValue={b?.name} autoFocus />
            <Field label="Contact person" name="contact" defaultValue={b?.contact} />
            <Field label="Mobile number*" name="phone" inputMode="tel" defaultValue={b?.phone} />
            <Field label="Address" name="address" wide rows={2} defaultValue={b?.address} />
            {boss ? <Field label="Credit limit ₹" name="limit" inputMode="decimal" defaultValue={b?.limit ? plain(b.limit) : ""} note="Empty: everything is paid at once" wide /> : null}
          </Fields>
          <Submit icon="check">Save and use</Submit>
        </Form>
      </Window>
      <Window open={win === "hold"} close={shut} title="Hold this invoice" small="Everybody who makes wholesale invoices in this branch can go on with it."><HoldForm label={b?.name ?? ""} go={(l) => { shut(); hold(l); }} /></Window>
      <Window open={win === "quote"} close={shut} title="Quotation" small="It is printed on A4 and kept. Nothing leaves the stock.">
        <Form action={async (f) => { shut(); quote(String(f.get("until") ?? "")); return { ok: true as const }; }}>
          <Fields n={1}><Field label="The prices are good until*" name="until" type="date" min={today} defaultValue={fortnight} /></Fields>
          <Submit icon="print">Save and print</Submit>
        </Form>
      </Window>
      <Window open={!!win && typeof win === "object"} close={shut} title="A manager has to agree">{win && typeof win === "object" ? <PinForm text={win.pin} go={(pin) => { shut(); go(pin); }} /> : null}</Window>
      {sold ? <DoneBox key={sold.id} s={sold} set={set} next="Next invoice" close={() => { setSold(null); setTimeout(() => finder.current?.focus({ preventScroll: true }), 0); }} /> : null}
    </Page>
  );
}

/** Some letters of the shop, of the person, or digits of the phone */
function BuyerFind({ box, pick, fresh }: { box: React.Ref<HTMLInputElement>; pick: (b: Buyer) => void; fresh?: () => void }) {
  const [text, setText] = useState(""), { list, at, none, keys } = useFound<Buyer>(text, askBuyers("wholesale"), pick);
  return (
    <div className="buyer-find">
      <div className="combo">
        <input ref={box} className="input" role="combobox" aria-expanded={list.length > 0} aria-label="Buyer" autoComplete="off" placeholder="Buyer: shop, name or mobile (F3)" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { keys(e); if (e.key === "Escape") setText(""); }} />
        {list.length ? <div className="options" role="listbox">{list.map((x, i) => <div key={x.id} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); pick(x); }}><Named name={x.name} small={[x.contact, x.phone, x.due ? `${rs(x.due)} open` : ""].filter(Boolean).join(", ")} face={x.name} /></div>)}</div> : null}
      </div>
      {fresh ? <button type="button" className="pick" onClick={fresh}>{none ? "Nobody found. Add a new buyer" : "New buyer"}</button> : null}
    </div>
  );
}
