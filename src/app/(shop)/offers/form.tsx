"use client";

import { useState } from "react";
import { toPaise } from "@/lib/format";
import { kindList, offerKinds, offerSays, type OfferKind } from "@/lib/offers";
import type { Item } from "@/server/items";
import { askItems } from "@/ui/finder";
import { Field, Fields, Form, Hidden, Radios, Submit, Switch } from "@/ui/form";
import { Icon, Named } from "@/ui/parts";
import { useFound } from "@/ui/scanner";
import { putOffer } from "./actions";

type Pick = { id: number; name: string };
type Scope = { by: "all" | "categories" | "products"; categories: Pick[]; products: Pick[] };
export type OfferStart = {
  id: number | null; draft: boolean; name: string; description: string; type: OfferKind; value: string; how: "percent" | "rupees"; buy: string; get: string; min: string; max: string; slabHow: "price" | "percent"; slabs: { qty: string; value: string }[];
  on: Scope; gift: Scope; from: string; to: string; perBill: string; combine: boolean; counters: number[];
};

export function OfferForm({ start, cats, counters, branches, today }: { start: OfferStart; cats: Pick[]; counters: Pick[]; branches: Pick[]; today: string }) {
  const [x, setX] = useState(start);
  const put = (n: Partial<OfferStart>) => setX((o) => ({ ...o, ...n }));
  const type = (e: { target: { value: string; name: string } }) => put({ [e.target.name]: e.target.value } as Partial<OfferStart>);
  const k = x.type, percent = k === "percent" || k === "category" || k === "product" || k === "cheaper", both = k === "min" || k === "bill", pair = k === "free" || k === "cheaper";
  const by = k === "category" ? "categories" : k === "product" ? "products" : k === "percent" || k === "bill" ? "all" : x.on.by, on: Scope = { ...x.on, by };
  const hundredths = (v: string) => Math.round((Number(v.replace("%", "")) || 0) * 100), inPercent = percent || (both && x.how === "percent");
  const words = (s: Scope) => (s.by === "all" ? "" : s[s.by].map((p) => p.name).join(" or "));
  const says = offerSays(k, {
    value: inPercent ? hundredths(x.value) : (toPaise(x.value) ?? 0), how: k === "slabs" ? x.slabHow : x.how, buy: Number(x.buy) || 0, get: Number(x.get) || 0, min: toPaise(x.min) ?? 0, max: toPaise(x.max) ?? 0,
    slabs: x.slabs.map((s) => ({ qty: Number(s.qty) || 0, value: x.slabHow === "price" ? (toPaise(s.value) ?? 0) : hundredths(s.value) })).filter((s) => s.qty && s.value),
  }, words(on), x.gift.by === "all" ? "" : words(x.gift), Number(x.perBill) || 0);
  const most = pair ? "Most times per bill" : k === "slabs" && x.slabHow === "price" ? "Most times per bill" : "Most pieces per bill";
  const send = (s: Scope) => JSON.stringify({ by: s.by, categories: s.categories.map((c) => c.id), products: s.products.map((p) => p.id) });

  return (
    <Form action={putOffer}>
      <Hidden name="id" value={x.id ?? ""} /><Hidden name="on" value={send(on)} /><Hidden name="gift" value={send(x.gift)} /><Hidden name="slabs" value={JSON.stringify(x.slabs)} />
      <Fields>
        <Field label="Name*" name="name" wide value={x.name} onChange={type} placeholder="Two shirts, one free belt" maxLength={60} note="The customer reads it on the bill" />
        <Field label="Kind*" name="type" wide value={k} onChange={type} options={kindList.map((v) => ({ value: v, name: offerKinds[v] }))} />
        {pair ? <><Field label="Buy*" name="buy" inputMode="numeric" value={x.buy} onChange={type} note="Pieces" /><Field label={k === "free" ? "Get free*" : "Get cheaper*"} name="get" inputMode="numeric" value={x.get} onChange={type} note="Pieces" /></> : null}
        {k === "min" ? <Field label="Bill from ₹*" name="min" inputMode="decimal" value={x.min} onChange={type} placeholder="3999" /> : null}
        {percent ? <Field label="Percent off*" name="value" inputMode="decimal" value={x.value} onChange={type} placeholder="10" /> : both || k === "amount" ? <Field label={k === "amount" ? "Rupees off each piece*" : x.how === "percent" ? "Percent off*" : "Rupees off*"} name="value" inputMode="decimal" value={x.value} onChange={type} placeholder={x.how === "percent" && both ? "10" : "300"} /> : null}
      </Fields>
      {both ? <Radios name="how" label="Counted in" value={x.how} onPick={(v) => put({ how: v as "percent" })} items={[{ value: "rupees", name: "Rupees" }, { value: "percent", name: "Percent" }]} /> : null}
      {k === "slabs" ? (
        <>
          <Radios name="slabHow" label="What they get" value={x.slabHow} onPick={(v) => put({ slabHow: v as "price" })} items={[{ value: "price", name: "One price together" }, { value: "percent", name: "Percent off" }]} />
          <div className="slab-rows">
            {x.slabs.map((s, i) => (
              <div key={i}>
                <input className="input" inputMode="numeric" aria-label="Pieces" placeholder="3" value={s.qty} onChange={(e) => put({ slabs: x.slabs.map((o, j) => (j === i ? { ...o, qty: e.target.value } : o)) })} /><span>{x.slabHow === "price" ? "pieces for ₹" : "pieces or more, %"}</span>
                <input className="input" inputMode="decimal" aria-label={x.slabHow === "price" ? "Price together" : "Percent off"} placeholder={x.slabHow === "price" ? "1199" : "10"} value={s.value} onChange={(e) => put({ slabs: x.slabs.map((o, j) => (j === i ? { ...o, value: e.target.value } : o)) })} />
                {x.slabs.length > 1 ? <button type="button" className="tool" aria-label="Take this row out" onClick={() => put({ slabs: x.slabs.filter((_, j) => j !== i) })}><Icon name="close" /></button> : null}
              </div>
            ))}
            {x.slabs.length < 8 ? <button type="button" className="pick" onClick={() => put({ slabs: [...x.slabs, { qty: "", value: "" }] })}>One more row</button> : null}
          </div>
        </>
      ) : null}
      {k !== "percent" && k !== "bill" ? <ScopePick label={pair ? "What the customer buys*" : "Good for*"} fixed={k === "category" || k === "product"} value={on} put={(v) => put({ on: v })} cats={cats} all="Everything" /> : null}
      {pair ? <ScopePick label={k === "free" ? "What is free*" : "What is cheaper*"} value={x.gift} put={(gift) => put({ gift })} cats={cats} all="The same" /> : null}
      <Fields>
        <Field label="From*" name="from" type="date" value={x.from} onChange={type} />
        <Field label="To*" name="to" type="date" min={x.from || today} value={x.to} onChange={type} />
        {k === "min" || k === "bill" || (k === "slabs" && x.slabHow === "percent") ? null : <Field label={most} name="perBill" inputMode="numeric" value={x.perBill} onChange={type} placeholder="No limit" />}
        {k === "amount" || k === "free" || (k === "slabs" && x.slabHow === "price") || (both && x.how === "rupees") ? null : <Field label="Never more than ₹" name="max" inputMode="decimal" value={x.max} onChange={type} placeholder="No limit" />}
        <Field label="Description" name="description" wide value={x.description} onChange={type} placeholder="For the staff" />
      </Fields>
      {counters.length > 1 ? <Checks name="counters[]" label="Only at these counters" list={counters} on={x.counters} note="None chosen: at every counter" /> : null}
      {!x.id && branches.length ? <Checks name="branches[]" label="Start it in these branches too" list={branches} on={[]} /> : null}
      <Switch name="combine" checked={x.combine} onChange={(e) => put({ combine: e.target.checked })}>Works with other offers</Switch>
      {says ? <p className="note"><Icon name="gift" /><span>{says}</span></p> : null}
      <div className="panel-end">
        <Submit icon="check">{x.id && !x.draft ? "Save the changes" : "Save the offer"}</Submit>
        {!x.id || x.draft ? <Submit line name="draft" value="1">Keep it as a draft</Submit> : null}
      </div>
    </Form>
  );
}

const Checks = ({ name, label, list, on, note }: { name: string; label: string; list: Pick[]; on: number[]; note?: string }) => (
  <fieldset className="checks"><legend>{label}</legend><div className="picks">{list.map((c) => <label key={c.id} className="pick"><input type="checkbox" name={name} value={c.id} defaultChecked={on.includes(c.id)} />{c.name}</label>)}</div>{note ? <small className="soft">{note}</small> : null}</fieldset>
);

/** Everything, some categories, or some products */
function ScopePick({ label, value: s, put, cats, all, fixed }: { label: string; value: Scope; put: (s: Scope) => void; cats: Pick[]; all: string; fixed?: boolean }) {
  const chosen = s.by === "all" ? [] : s[s.by];
  const add = (p: Pick) => { if (s.by !== "all" && !chosen.some((c) => c.id === p.id)) put({ ...s, [s.by]: [...chosen, p] }); };
  return (
    <fieldset className="checks">
      <legend>{label.replace("*", "")}<em> *</em></legend>
      {fixed ? null : <div className="picks">{([["all", all], ["categories", "Categories"], ["products", "Products"]] as const).map(([by, name]) => <button key={by} type="button" className="pick" aria-pressed={s.by === by} onClick={() => put({ ...s, by })}>{name}</button>)}</div>}
      {s.by === "categories" ? (
        <select className="input" aria-label={label} value="" onChange={(e) => { const c = cats.find((c) => c.id === Number(e.target.value)); if (c) add(c); }}>
          <option value="">Choose a category</option>{cats.filter((c) => !chosen.some((x) => x.id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      ) : s.by === "products" ? <ProductPick add={add} /> : null}
      {chosen.length ? <div className="chips">{chosen.map((c) => <span key={c.id} className="chip">{c.name}<button type="button" aria-label={`Take out ${c.name}`} onClick={() => put({ ...s, [s.by]: chosen.filter((x) => x.id !== c.id) })}><Icon name="close" /></button></span>)}</div> : null}
    </fieldset>
  );
}
function ProductPick({ add }: { add: (p: Pick) => void }) {
  const [text, setText] = useState("");
  const take = (x: Item) => { add({ id: x.productId, name: x.name }); setText(""); };
  // Every size is a piece of its own there, here one line for each product is enough
  const { list, at, keys } = useFound<Item>(text, async (q, signal) => { const { items } = await askItems(q, signal); return items.filter((x, i) => items.findIndex((y) => y.productId === x.productId) === i).slice(0, 7); }, take);
  return (
    <div className="combo buyer-find">
      <input className="input" role="combobox" aria-expanded={list.length > 0} aria-label="Find a product" autoComplete="off" placeholder="Name or article" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { keys(e); if (e.key === "Escape") setText(""); }} />
      {list.length ? <div className="options" role="listbox">{list.map((x, i) => <div key={x.productId} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); take(x); }}><Named name={x.name} small={x.code} photo={x.photoId} art={x.art} /></div>)}</div> : null}
    </div>
  );
}
