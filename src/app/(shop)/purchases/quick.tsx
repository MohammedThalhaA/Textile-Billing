"use client";

import { useState } from "react";
import { many, plain } from "@/lib/format";
import { words } from "@/lib/reading";
import { sizeSets } from "@/lib/rules";
import type { Item } from "@/server/items";
import { Field, Fields, Opener, Submit, toast, useAct, WindowForm } from "@/ui/form";
import { Icon } from "@/ui/parts";
import { moreSizes, quickProduct, type Lost } from "./actions";

export type Start = { name: string; colours: string; sizes: string[]; cost: number };
export function QuickProduct({ cats, start, done }: { cats: string[]; start?: Start; done: (items: Item[]) => void }) {
  const [sizes, setSizes] = useState(start?.sizes.filter(Boolean).join(", ") ?? "");
  // "Kurta maroon" most likely belongs to the kurtas
  const cat = start && cats.find((c) => words(c).some((w) => words(start.name).includes(w)));
  return (
    <WindowForm action={quickProduct} onDone={(r) => done(r as Item[])}>
      <Fields>
        <Field label="Product name*" name="name" wide placeholder="Cotton kurta" defaultValue={start?.name} />
        <Field label="Category*" name="category" suggest={cats} defaultValue={cat} />
        <Field label="Brand" name="brand" />
        <Field label="Colours" name="colours" placeholder="Sky, White" defaultValue={start?.colours} />
        <Field label="Sizes" name="sizes" value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder="M, L, XL" />
      </Fields>
      <div className="tools">{Object.entries(sizeSets).map(([name, l]) => <button key={name} type="button" className="pick" onClick={() => setSizes(l.join(", "))}>{name}</button>)}</div>
      <Fields n={3}><Field label="Buying price*" name="cost" inputMode="decimal" defaultValue={start?.cost ? plain(start.cost) : ""} /><Field label="Selling price*" name="price" inputMode="decimal" data-first={start ? "" : undefined} /><Field label="MRP" name="mrp" inputMode="decimal" /></Fields>
      <Submit>Add it</Submit>
    </WindowForm>
  );
}

const sizeWords = (l: Lost) => l.sizes.map((s) => s.size).filter(Boolean).join(", ");
/** One button that brings a missing article, colour or size into the shop */
export function AddLost({ x, cats, done }: { x: Lost; cats: string[]; done: (items: Item[]) => void }) {
  const { busy, run } = useAct();
  if (!x.productId) return <Opener button="Add it" icon="plus" small="It gets its number and barcodes by itself. Only the selling price is missing." title="New article"><QuickProduct cats={cats} start={{ name: x.name, colours: x.colour, sizes: x.sizes.map((s) => s.size), cost: x.cost }} done={done} /></Opener>;
  return <button type="button" className="btn btn-small" data-busy={busy || undefined} onClick={() => run(() => moreSizes(x.productId!, x.colour, x.sizes.map((s) => s.size), x.cost), (r) => (r.ok ? done(r.data as Item[]) : toast(r.error)))}>{busy ? <span className="gear" /> : null}{x.hue ? `Add ${x.colour}` : sizeWords(x) ? `Add ${sizeWords(x)}` : "Add it"}{busy ? null : <Icon name="plus" />}</button>;
}
/** Everything of a file or a bill that the shop does not have yet */
export function Missing({ list, cats, canAdd, done }: { list: Lost[]; cats: string[]; canAdd: boolean; done: (x: Lost, items: Item[]) => void }) {
  return (
    <section className="card">
      <header><h3 className="title">Not in the shop yet</h3></header>
      <ul className="todo">
        {list.slice(0, 40).map((x) => (
          <li key={`${x.productId}|${x.name}|${x.colour}`}>
            <span className="dot"><Icon name="hanger" /></span>
            <span className="named"><span><strong>{[x.name, x.colour].filter(Boolean).join(", ")}</strong><small>{x.hue ? "This colour is new: " : x.productId ? `Only ${x.sizes.length > 1 ? "these sizes are" : "this size is"} new: ` : ""}{x.sizes.map((s) => (s.size ? `${s.size} × ${s.qty}` : many(s.qty, "piece"))).join(", ")}</small></span></span>
            {canAdd ? <AddLost x={x} cats={cats} done={(items) => done(x, items)} /> : null}
          </li>
        ))}
      </ul>
      {list.length > 40 ? <p className="soft">And {list.length - 40} more. For so many the product import is quicker.</p> : null}
    </section>
  );
}
