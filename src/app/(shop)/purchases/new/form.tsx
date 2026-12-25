"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { many, money, plain, rs, toPaise } from "@/lib/format";
import { newest, samePrice, wayOf, ways, wayWords } from "@/lib/prices";
import { modeName, payModes } from "@/lib/rules";
import type { Item } from "@/server/items";
import { askProduct, ItemFinder } from "@/ui/finder";
import { Field, Fields, Form, Hidden, Opener, Radios, Submit, Switch, toast, WindowForm, Wrong } from "@/ui/form";
import { useKept } from "@/ui/kept";
import { Face, Icon, Named, Page, Pic, Roll } from "@/ui/parts";
import { PhotoField } from "@/ui/photo";
import { addSupplier } from "../../suppliers/actions";
import { putPurchase, readItems, type Lost, type Read } from "../actions";
import { carried, type Carried } from "../carry";
import { Missing, QuickProduct } from "../quick";

/** lots = what is in the shop of this size, at each of its prices */
type Size = { id: number; size: string; qty: string; lots?: { cost: number; rate: number; price: number; stock: number }[] };
type Row = { key: string; productId: number; name: string; code: string; colour: string; art: string; photoId: number | null; sizes: Size[]; cost: string; price: string; billed: string; off: string };
type Draft = { supplierId: number; invoice: string; invoiceDay: string; day: string; rows: Row[]; other: string; off: string; note: string; prices?: string };
const n = (s: string) => Number(s) || 0, p = (s: string) => toPaise(s) ?? 0;
const pieces = (r: Row) => r.sizes.reduce((a, s) => a + n(s.qty), 0);
const billed = (r: Row) => (r.billed === "" ? pieces(r) : n(r.billed));
/** "5%" or "200" */
const offOf = (r: Row) => { const all = billed(r) * p(r.cost), m = /^([\d.]+)\s*%$/.exec(r.off.trim()); return m ? Math.round((all * Number(m[1])) / 100) : p(r.off); };
const sumOf = (r: Row) => billed(r) * p(r.cost) - offOf(r);
/** Comes in at another price than the pieces that are in the shop */
const other = (r: Row, s: Size) => n(s.qty) > 0 && !!s.lots?.some((l) => l.stock > 0) && !s.lots.some((l) => samePrice(l, { rate: p(r.cost), price: p(r.price) || l.price }));
const sets = ["1-2-2-1", "1-1-1-1", "2-3-3-2"];

export function PurchaseForm({ suppliers: first, cats, today, start, order, canAdd, canPeople, drawer, tags, damage, photos, place }: { suppliers: { id: number; name: string; due: number; advance: number }[]; cats: string[]; today: string; start: number; order: { list: { item: Item; qty: number; cost: number; price: number }[]; all: Item[] } | null; canAdd: boolean; canPeople: boolean; drawer: boolean; tags: boolean; damage: boolean; photos: boolean; place: number }) {
  const [d, setD, empty, ready] = useKept<Draft>(`purchase-${place}`, { supplierId: start, invoice: "", invoiceDay: today, day: today, rows: [], other: "", off: "", note: "" });
  const [suppliers, setSuppliers] = useState(first);
  const [active, setActive] = useState("");
  const [pay, setPay] = useState("later");
  const [mode, setMode] = useState("upi");
  const [own, setOwn] = useState("");
  const [more, setMore] = useState(false);
  const [lost, setLost] = useState<Lost[]>([]);
  // The server has found a price that this screen did not know
  const [asked, setAsked] = useState(false);
  const [photo, setPhoto] = useState<File | null>(carried.photo);
  // Something was read from a photo while another purchase is still unfinished
  const [waits, setWaits] = useState<Carried | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const put = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x }));
  const change = (key: string, x: (r: Row) => Partial<Row>) => setD((o) => ({ ...o, rows: o.rows.map((r) => (r.key === key ? { ...r, ...x(r) } : r)) }));
  const keyOf = (x: Item) => `${x.productId}|${x.colour}`;
  const rowOf = (items: Item[], x: Item): Row => {
    const mine = items.filter((i) => i.colour === x.colour), list = newest(mine), top = list.find((i) => i.size === x.size) ?? x;
    return { key: keyOf(x), productId: x.productId, name: x.name, code: x.code, colour: x.colour, art: x.art, photoId: x.photoId, sizes: list.map((i) => ({ id: i.id, size: i.size, qty: "", lots: mine.filter((m) => m.size === i.size).map(({ cost, rate, price, stock }) => ({ cost, rate, price, stock })) })), cost: top.cost ? plain(top.cost) : "", price: top.price ? plain(top.price) : "", billed: "", off: "" };
  };
  const focus = (id: number) => setTimeout(() => { const el = table.current?.querySelector<HTMLInputElement>(`[data-size="${id}"]`); el?.focus(); el?.select(); }, 60);

  const add = async (x: Item, scanned: boolean) => {
    const key = keyOf(x), there = d.rows.find((r) => r.key === key);
    const fresh = there ? null : rowOf(await askProduct(x.productId), x);
    setActive(key);
    setD((o) => {
      const rows = o.rows.some((r) => r.key === key) || !fresh ? o.rows : [...o.rows, fresh];
      // A scanner counts pieces: each beep is one more
      return { ...o, rows: scanned ? rows.map((r) => (r.key === key ? { ...r, sizes: r.sizes.map((s) => (s.size === x.size ? { ...s, qty: String(n(s.qty) + 1) } : s)) } : r)) : rows };
    });
    if (!scanned) focus((there ?? fresh)!.sizes.find((s) => s.size === x.size)?.id ?? x.id);
  };
  const addMany = (list: { item: Item; qty: number; cost: number; price: number }[], all: Item[]) => setD((o) => {
    const rows = [...o.rows];
    for (const l of list) {
      const key = keyOf(l.item);
      let i = rows.findIndex((r) => r.key === key);
      if (i < 0) i = rows.push(rowOf(all.filter((a) => a.productId === l.item.productId), l.item)) - 1;
      rows[i] = { ...rows[i], ...(l.cost ? { cost: plain(l.cost) } : {}), ...(l.price ? { price: plain(l.price) } : {}), sizes: rows[i].sizes.map((s) => (s.size === l.item.size && l.qty ? { ...s, qty: String(n(s.qty) + l.qty) } : s)) };
    }
    return { ...o, rows };
  });
  // The order list sends its pieces along. An unfinished purchase is not touched.
  const took = useRef(false);
  useEffect(() => {
    if (!order || !ready || took.current) return;
    took.current = true;
    if (d.rows.length) { toast("There is an unfinished purchase. Save or empty it first."); return; }
    put({ supplierId: start });
    addMany(order.list, order.all);
  });
  const takeBill = (b: Carried) => {
    const rows: Row[] = [];
    for (const l of b.lines) {
      const items = b.all.filter((i) => i.productId === l.productId), x = items.find((i) => i.colour.toLowerCase() === l.colour.toLowerCase());
      if (!x) continue;
      const cost = l.cost ? plain(l.cost) : "", came = (size: string) => l.sizes.find((s) => s.size.toLowerCase() === size.toLowerCase())?.qty ?? 0;
      const was = rows.find((o) => o.productId === l.productId && o.colour === x.colour && (o.cost === cost || !cost) && !o.off && !l.off && !o.billed && l.sizes.reduce((a, s) => a + s.qty, 0) === l.qty);
      if (was) { was.sizes = was.sizes.map((s) => ({ ...s, qty: String(n(s.qty) + came(s.size) || "") })); continue; }
      const row = rowOf(items, x);
      Object.assign(row, { cost: cost || row.cost, off: l.off ? plain(l.off) : "", sizes: row.sizes.map((s) => ({ ...s, qty: String(came(s.size) || "") })) });
      if (l.qty && pieces(row) !== l.qty) row.billed = String(l.qty);
      // The same article at another price stands in a row of its own
      while (rows.some((o) => o.key === row.key)) row.key += "+";
      rows.push(row);
    }
    setD({ supplierId: b.supplierId, invoice: b.invoice, invoiceDay: b.day || today, day: today, rows, other: b.other ? plain(b.other) : "", off: b.off ? plain(b.off) : "", note: "" });
    setLost(b.lost);
    setPhoto((carried.photo = b.photo));
    setWaits(null);
  };
  useEffect(() => {
    const b = carried.bill;
    if (!ready || !b) return;
    carried.bill = null;
    if (d.rows.length || d.invoice) setWaits(b);
    else takeBill(b);
  });
  /** What was missing is in the shop now, so its pieces go into the purchase */
  const found = (x: Lost, items: Item[]) => {
    const same = (i: Item) => !x.colour || i.colour.toLowerCase() === x.colour.toLowerCase(), pool = newest(items.some(same) ? items.filter(same) : items);
    const list = x.sizes.flatMap((s) => { const item = pool.find((i) => i.size.toLowerCase() === s.size.toLowerCase()) ?? (pool.length === 1 ? pool[0] : undefined); return item ? [{ item, qty: s.qty, cost: x.cost, price: x.price }] : []; });
    addMany(list.length ? list : [{ item: pool[0], qty: 0, cost: x.cost, price: x.price }], items);
    setLost((l) => l.filter((o) => o !== x));
  };
  const fill = (set: string) => {
    const by = set.split(/[^\d]+/).filter(Boolean).map(Number), row = d.rows.find((r) => r.key === active) ?? d.rows[d.rows.length - 1];
    if (!row || !by.length) { toast("Add an item first."); return; }
    setActive(row.key);
    change(row.key, (r) => ({ sizes: r.sizes.map((s, i) => ({ ...s, qty: String(n(s.qty) + (by[i] ?? 0) || "") })) }));
  };

  // Most bills have neither, so these two columns stay away until they are needed
  const wide = more || d.rows.some((r) => r.billed || r.off);
  const who = suppliers.find((s) => s.id === d.supplierId);
  const goods = d.rows.reduce((a, r) => a + sumOf(r), 0), total = goods - p(d.off) + p(d.other), all = d.rows.reduce((a, r) => a + pieces(r), 0);
  // What the supplier holds for the shop is used by itself
  const credit = Math.max(0, Math.min(who?.advance ?? 0, total));
  // What was billed but did not come stands at the size with the most pieces
  const lines = d.rows.flatMap((r) => {
    const list = r.sizes.filter((s) => n(s.qty) > 0).map((s) => ({ variantId: s.id, received: n(s.qty), billed: n(s.qty) }));
    let more = billed(r) - pieces(r);
    if (more > 0 && !list.length && r.sizes.length) list.push({ variantId: r.sizes[0].id, received: 0, billed: 0 });
    for (const l of [...list].sort((a, b) => b.billed - a.billed)) { const step = Math.max(-l.billed, more); l.billed += step; more -= step; if (more >= 0 && step >= 0) break; }
    const sum = billed(r) * p(r.cost);
    let left = offOf(r);
    return list.map((l, i) => { const off = i === list.length - 1 ? left : sum ? Math.round((offOf(r) * l.billed * p(r.cost)) / sum) : 0; left -= off; return { ...l, rate: r.cost, off: plain(off), price: r.price }; });
  });
  const apart = d.rows.flatMap((r) => r.sizes.filter((s) => other(r, s))).length, way = wayOf(d.prices);
  const cell = (r: Row, k: "cost" | "price" | "off" | "billed", label: string, w: number, hint = "") => <input className="cell num" style={{ minWidth: 0, width: `${w}rem` }} inputMode={k === "off" ? "text" : "decimal"} aria-label={`${label}, ${r.name} ${r.colour}`} value={r[k]} placeholder={hint} onFocus={(e) => { setActive(r.key); e.target.select(); }} onChange={(e) => change(r.key, () => ({ [k]: e.target.value }))} />;

  return (
    <Page title="New purchase" tools={<>
      {d.rows.length || d.invoice ? <button type="button" className="btn btn-line btn-small" onClick={() => { empty(); setLost([]); setPhoto((carried.photo = null)); }}>Empty the form<Icon name="trash" /></button> : null}
      {photos ? <Link href="/purchases/photo" className="btn btn-line btn-small">Read a bill photo<Icon name="camera" /></Link> : null}
      <Opener button="Items from Excel" icon="sheet" line title="Items from Excel" small="The list of the supplier with Article or Barcode, Size, Pieces and Cost. The articles have to be in the shop already.">
        <WindowForm action={readItems} onDone={async (r) => {
          const x = r as Read;
          const full = (await Promise.all([...new Set(x.lines.map((l) => l.item.productId))].map(askProduct))).flat();
          addMany(x.lines, full); setLost(x.lost);
          toast(x.lines.length ? `${many(x.lines.reduce((a, l) => a + l.qty, 0), "piece")} are taken over.` : "None of these articles is in the shop.");
        }}><Field label="File*" name="file" type="file" accept=".xlsx,.csv,.txt" /><Submit>Take the items over</Submit></WindowForm>
      </Opener>
      {damage ? <Link href="/stock/damage?tab=send" className="btn btn-line btn-small">Return to supplier<Icon name="swap" /></Link> : null}</>}>
      <Form action={async (f) => { const r = await putPurchase(f); if (r.ok) { empty(); carried.photo = null; } else if (r.ask === "prices") setAsked(true); return r; }} own className="" onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
        <Hidden name="lines" value={JSON.stringify(lines)} />
        <Hidden name="prices" value={d.prices ?? ""} />
        <div className="desk">
          <div className="fields gap">
            {waits ? (
              <div className="note"><Icon name="camera" /><span>Another purchase is not finished yet. The bill from the photo can take its place.<span className="tools"><button type="button" className="btn btn-small" onClick={() => takeBill(waits)}>Take the photo</button><button type="button" className="btn btn-small btn-line" onClick={() => setWaits(null)}>Keep the other one</button></span></span></div>
            ) : null}
            <div className="purchase-head">
              <Field label="Supplier*" name="supplierId" value={d.supplierId} onChange={(e) => put({ supplierId: Number(e.target.value) })} options={[{ value: 0, name: "Choose" }, ...suppliers.map((s) => ({ value: s.id, name: s.name }))]} />
              <Field label="Their bill number*" name="invoice" value={d.invoice} onChange={(e) => put({ invoice: e.target.value })} />
              <Field label="Bill date*" name="invoiceDay" type="date" max={today} value={d.invoiceDay} onChange={(e) => put({ invoiceDay: e.target.value })} />
              <Field label="Came in on*" name="day" type="date" min={d.invoiceDay} max={today} value={d.day} onChange={(e) => put({ day: e.target.value })} />
            </div>
            <ItemFinder hint="Scan or type an article" showCost onPick={add} />
            {d.rows.length ? (
              <div className="sheet buying" ref={table}>
                <table>
                  <thead><tr><th>Item</th><th>Pieces of each size</th><th className="num">Pieces</th>{wide ? <th className="num">Billed</th> : null}<th className="num">Buying price</th>{wide ? <th className="num">Discount</th> : null}<th className="num">Selling price</th><th className="num">Margin</th><th className="num">Amount</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {d.rows.map((r) => {
                      const sell = p(r.price), buy = p(r.cost), was = r.sizes.find((s) => other(r, s))?.lots?.find((l) => l.stock > 0);
                      return (
                        <tr key={r.key} aria-selected={r.key === active || undefined}>
                          <td data-name="Item" data-title=""><div className="named"><Pic photo={r.photoId} art={r.art} /><span><strong>{[r.name, r.colour].filter(Boolean).join(", ")}</strong><small>{[r.code, was ? `in the shop ${was.cost ? `bought at ${rs(was.cost)}, ` : ""}sold at ${rs(was.price)}` : ""].filter(Boolean).join(", ")}</small></span></div></td>
                          <td data-name="Pieces of each size"><div className="set">{r.sizes.map((s) => <label key={s.id}><small>{s.size || "One"}</small><input data-size={s.id} inputMode="numeric" aria-label={`${r.name} ${r.colour} ${s.size}`} value={s.qty} placeholder="0" onFocus={(e) => { setActive(r.key); e.target.select(); }} onChange={(e) => change(r.key, (o) => ({ sizes: o.sizes.map((x) => (x.id === s.id ? { ...x, qty: e.target.value.replace(/\D/g, "").slice(0, 5) } : x)) }))} /></label>)}</div></td>
                          <td className="num" data-name="Pieces"><strong>{pieces(r)}</strong></td>
                          {wide ? <td className="num" data-name="Billed">{cell(r, "billed", "Billed pieces", 3.75, String(pieces(r)))}</td> : null}
                          <td className="num" data-name="Buying price">{cell(r, "cost", "Buying price", 5)}</td>
                          {wide ? <td className="num" data-name="Discount">{cell(r, "off", "Discount", 4.25, "5%")}</td> : null}
                          <td className="num" data-name="Selling price">{cell(r, "price", "Selling price", 5)}</td>
                          <td className="num" data-name="Margin">{sell && buy ? `${Math.round(((sell - buy) / sell) * 100)}%` : ""}</td>
                          <td className="num" data-name="Amount"><strong>{money(sumOf(r))}</strong></td>
                          <td data-name=""><button type="button" className="tool" aria-label={`Take out ${r.name} ${r.colour}`} onClick={() => put({ rows: d.rows.filter((x) => x.key !== r.key) })}><Icon name="close" /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty"><span className="empty-mark"><Icon name="truck" /></span><h2 className="title">What came in?</h2><p>Scan each piece, or type the article and write the pieces of each size.</p></div>}
            <div className="line-row">
              <div className="fixes"><span className="soft">Add a set of sizes:</span>{sets.map((s) => <button key={s} type="button" className="pick" onClick={() => fill(s)}>{s}</button>)}<input className="pick own-set" aria-label="Own set" placeholder="Own set" value={own} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fill(own); } }} />{wide ? null : <button type="button" className="pick" onClick={() => setMore(true)}>Billed and discount +</button>}</div>
              {canAdd ? <Opener button="New article" icon="plus" line title="New article" small="It gets its number and barcodes by itself."><QuickProduct cats={cats} done={(items) => { for (const c of [...new Set(items.map((i) => i.colour))]) { const x = items.find((i) => i.colour === c)!; addMany([{ item: x, qty: 0, cost: 0, price: 0 }], items); setActive(keyOf(x)); } focus(items[0].id); }} /></Opener> : null}
            </div>
            {lost.length ? <Missing list={lost} cats={cats} canAdd={canAdd} done={found} /> : null}
          </div>
          <aside className="dark panel" aria-label="Total">
            {who ? <div className="buyer"><Face name={who.name} /><Named name={who.name} small={who.due ? `You owe them ${rs(who.due)} from before` : "Nothing is open"} /></div> : <h2 className="title">Total</h2>}
            {canPeople ? <Opener button={who ? "Another new supplier" : "New supplier"} icon="plus" line title="New supplier"><WindowForm action={addSupplier} onDone={(r) => { const s = r as { id: number; name: string }; setSuppliers((l) => [...l, { ...s, due: 0, advance: 0 }]); put({ supplierId: s.id }); }}><Hidden name="active" value="on" /><Fields><Field label="Name*" name="name" /><Field label="Phone" name="phone" inputMode="tel" /><Field label="Address" name="address" wide /></Fields><Submit>Save</Submit></WindowForm></Opener> : null}
            <dl className="sums">
              <div><dt>{many(all, "piece")}</dt><dd>{money(goods)}</dd></div>
              <div><dt>Discount</dt><dd><input className="cell num" name="off" aria-label="Discount on the whole bill" inputMode="decimal" placeholder="0" value={d.off} onChange={(e) => put({ off: e.target.value })} /></dd></div>
              <div><dt>Transport</dt><dd><input className="cell num" name="other" aria-label="Transport and other" inputMode="decimal" placeholder="0" value={d.other} onChange={(e) => put({ other: e.target.value })} /></dd></div>
              {credit ? <><div><dt>Total</dt><dd>{money(total)}</dd></div><div><dt>Your credit there</dt><dd>−{money(credit)}</dd></div></> : null}
              <div className="grand"><dt>{credit ? "To pay" : "Total"}</dt><dd><Roll>{money(total - credit)}</Roll></dd></div>
            </dl>
            {apart || asked ? <div className="label"><span>{apart ? `${many(apart, "size")} at a new price` : "Pieces at a new price"}<em>*</em></span><Radios name="way" label="What happens with the new price" value={way} onPick={(v) => put({ prices: v })} items={ways} /><small>{wayWords[way]}</small></div> : null}
            <Radios name="when" label="How it is paid" value={pay} onPick={setPay} items={[{ value: "now", name: "Paid now" }, { value: "later", name: "Pay later" }]} />
            {pay === "now" ? <Fields><Field key={total - credit} label="Paid ₹" name="paid" inputMode="decimal" defaultValue={plain(Math.max(0, total - credit))} /><Field label="Paid by" name="mode" value={mode} onChange={(e) => setMode(e.target.value)} options={payModes.map((m) => ({ value: m, name: modeName(m) }))} /><Field label="Reference or UTR" name="ref" wide /></Fields> : <Hidden name="mode" value="upi" />}
            {pay === "now" && mode === "cash" && drawer ? <Switch name="drawer">Cash comes from my drawer</Switch> : null}
            <Fields n={1}><Field label="Note" name="note" value={d.note} onChange={(e) => put({ note: e.target.value })} /></Fields>
            <PhotoField key={photo?.name ?? ""} name="file" pdf most={1800} start={photo}>Add a photo of their bill</PhotoField>
            {tags ? <Switch name="tags" defaultChecked>Print price tags for {all === 1 ? "this piece" : `all${all ? ` ${all}` : ""} pieces`}</Switch> : null}
            <Wrong />
            <Submit foot keys="F9">Save and add to stock</Submit>
          </aside>
        </div>
      </Form>
    </Page>
  );
}
