"use client";

import { useRef, useState } from "react";
import { rs, toPaise } from "@/lib/format";
import { sizeSets, units } from "@/lib/rules";
import { guessArt } from "@/ui/art";
import { Field, Fields, Form, Hidden, Submit, Switch, toast, Wrong } from "@/ui/form";
import { Icon } from "@/ui/parts";
import { PhotoField } from "@/ui/photo";
import { putProduct } from "./actions";
import type { EditorData } from "./data";

type Line = { id: number | null; size: string; colour: string; sku: string; barcode: string; cost: string; price: string; mrp: string; wholesale: string; reorder: string; opening: string; stock: number; /** What is left of a former price */ old?: boolean };
const tints: Record<string, string> = { white: "#fff", black: "#22242b", sky: "#b7d0ee", navy: "#27345a", blue: "#2f5fa8", grey: "#8d929e", olive: "#69724e", green: "#3f7a4f", maroon: "#7a1f35", red: "#c0322f", brown: "#7c4b2c", beige: "#cfb991", cream: "#efe3c8", mustard: "#e0a62b", yellow: "#f0c33c", pink: "#e9a3b4", orange: "#ec7a35", purple: "#6b4a8c" };
const tint = (c: string) => tints[Object.keys(tints).find((k) => c.toLowerCase().includes(k)) ?? ""] ?? "#d9dce6";
const empty = { cost: "", price: "", mrp: "", wholesale: "", reorder: "2", opening: "" };

export function Editor({ cats, suppliers, brands, fabrics, product: p }: EditorData) {
  const [lines, setLines] = useState<Line[]>(() => p?.rows.map((r) => ({ ...r, opening: "" })) ?? []);
  const [sizes, setSizes] = useState<string[]>(() => [...new Set(p?.rows.map((r) => r.size).filter(Boolean) ?? [])]);
  const [colours, setColours] = useState<string[]>(() => [...new Set(p?.rows.map((r) => r.colour).filter(Boolean) ?? [])]);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [name, setName] = useState(p?.name ?? "");
  const [cat, setCat] = useState(String(p?.categoryId ?? ""));
  const [sub, setSub] = useState(String(p?.subcategoryId ?? ""));
  const [scan, setScan] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const key = (size: string, colour: string) => `${colour}|${size}`;

  // One row for each colour and size. What was typed stays when a size is added.
  const build = (s: string[], c: string[], off = gone) => {
    setLines((old) => {
      const model = old[0] ?? { ...empty };
      return (c.length ? c : [""]).flatMap((colour) => (s.length ? s : [""]).flatMap((size): Line[] => {
        const was = old.filter((l) => l.size === size && l.colour === colour);
        return was.length ? was : [{ id: null, size, colour, sku: "", barcode: "", stock: 0, cost: model.cost, price: model.price, mrp: model.mrp, wholesale: model.wholesale, reorder: model.reorder ?? "2", opening: "" }];
      })).filter((l) => l.id || !off.has(key(l.size, l.colour)));
    });
  };
  const rows = lines.length ? lines : [];
  if (!lines.length && !sizes.length && !colours.length) rows.push({ id: null, size: "", colour: "", sku: "", barcode: "", stock: 0, ...empty });
  const put = (i: number, x: Partial<Line>) => setLines(rows.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const sum = (f: (l: Line) => number) => rows.reduce((a, l) => a + f(l), 0);
  const cost = sum((l) => (Number(l.opening) || 0) * (toPaise(l.cost) ?? 0)), one = rows[0], sell = toPaise(one?.price ?? "") ?? 0, buy = toPaise(one?.cost ?? "") ?? 0;
  const mains = cats.filter((c) => !c.parentId), subs = cats.filter((c) => String(c.parentId) === cat);
  const down = () => { const f = rows[0]; setLines(rows.map((l) => (l.old ? l : { ...l, cost: f.cost, price: f.price, mrp: f.mrp, wholesale: f.wholesale, reorder: f.reorder }))); toast("The first row stands in all rows now."); };
  const cell = (i: number, k: "cost" | "wholesale" | "price" | "mrp" | "opening" | "reorder", label: string, w = 5) => (
    <input className="cell num" style={{ minWidth: 0, width: `${w}rem` }} inputMode="decimal" aria-label={`${label}, ${rows[i].colour} ${rows[i].size}`} value={rows[i][k]} onChange={(e) => put(i, { [k]: e.target.value })} onFocus={(e) => e.target.select()} />
  );
  return (
    <Form action={putProduct} own className="" onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <Hidden name="id" value={p?.id ?? ""} />
      <Hidden name="rows" value={JSON.stringify(rows.map(({ stock: _, old: __, ...r }) => r))} />
      <div className="desk">
        <div className="fields gap">
          <section className="card">
            <header><h2 className="title">What is it?</h2></header>
            <Fields n={3}>
              <Field label="Product name*" name="name" wide={2} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!p} placeholder="Oxford shirt" />
              <Field label="Article number" name="code" defaultValue={p?.code} placeholder="Automatic" />
              <Field label="Category*" name="categoryId" value={cat} onChange={(e) => { setCat(e.target.value); setSub(""); }} options={[{ value: "", name: "Choose" }, ...mains.map((c) => ({ value: c.id, name: c.name })), { value: "new", name: "New category …" }]} />
              {cat === "new" ? <Field label="Name of the category*" name="newCategory" /> : <Field label="Subcategory" name="subcategoryId" value={sub} onChange={(e) => setSub(e.target.value)} options={[{ value: "", name: "None" }, ...subs.map((c) => ({ value: c.id, name: c.name })), ...(cat ? [{ value: "new", name: "New subcategory …" }] : [])]} />}
              {sub === "new" ? <Field label="Name of the subcategory*" name="newSub" /> : null}
              <Field label="Brand" name="brand" defaultValue={p?.brand} suggest={brands} />
              <Field label="Fabric" name="fabric" defaultValue={p?.fabric} suggest={fabrics} />
              <Field label="Pattern" name="pattern" defaultValue={p?.pattern} suggest={["Plain", "Checks", "Stripes", "Printed", "Dots"]} />
              <Field label="Fit" name="fit" defaultValue={p?.fit} suggest={["Slim", "Regular", "Relaxed", "Skinny", "Straight"]} />
              <Field label="Unit*" name="unit" defaultValue={p?.unit ?? "pcs"} options={units.map((u) => ({ value: u, name: u === "pcs" ? "Pieces" : u[0].toUpperCase() + u.slice(1) }))} />
              <Field label="Description" name="description" defaultValue={p?.description} wide />
            </Fields>
          </section>
          <section className="card">
            <header><h2 className="title">Sizes and colours</h2><div className="tools">{Object.entries(sizeSets).map(([n, list]) => <button key={n} type="button" className="pick" onClick={() => { const s = [...new Set([...sizes, ...list])]; setSizes(s); build(s, colours); }}>{n}</button>)}</div></header>
            <div className="stack">
              <Fields>
                <Chips label="Sizes" hint="38" list={sizes} set={(s) => { setSizes(s); build(s, colours); }} locked={(s) => rows.some((l) => l.size === s && l.stock !== 0)} />
                <Chips label="Colours" hint="Sky" list={colours} dot={tint} set={(c) => { setColours(c); build(sizes, c); }} locked={(c) => rows.some((l) => l.colour === c && l.stock !== 0)} />
              </Fields>
              <div className="sheet" ref={sheet}>
                <table>
                  <thead><tr><th>Size</th><th>Barcode</th><th className="num">Cost</th><th className="num">Wholesale</th><th className="num">Selling</th><th className="num">MRP</th><th className="num">Tell below</th><th className="num">{p?.id ? "Stock" : "Opening stock"}</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {rows.map((l, i) => (
                      <tr key={`${key(l.size, l.colour)}|${l.old ? l.id : ""}`}>
                        <td data-name="Size" data-title=""><strong>{[l.colour, l.size].filter(Boolean).join(" ") || "One size"}</strong>{l.sku ? <small>{l.sku}{l.old ? ", old price" : ""}</small> : null}</td>
                        <td data-name="Barcode">{scan || l.barcode ? <input className="cell code-cell" aria-label={`Barcode, ${l.colour} ${l.size}`} data-scan value={l.barcode} placeholder="Scan it" onChange={(e) => put(i, { barcode: e.target.value.trim() })} onKeyDown={(e) => { if (e.key !== "Enter") return; e.preventDefault(); const all = [...(sheet.current?.querySelectorAll<HTMLInputElement>("[data-scan]") ?? [])]; all[all.indexOf(e.currentTarget) + 1]?.focus(); }} /> : <span className="soft">Made by itself</span>}</td>
                        <td className="num" data-name="Cost">{cell(i, "cost", "Cost")}</td>
                        <td className="num" data-name="Wholesale">{cell(i, "wholesale", "Wholesale")}</td>
                        <td className="num" data-name="Selling">{cell(i, "price", "Selling")}</td>
                        <td className="num" data-name="MRP">{cell(i, "mrp", "MRP")}</td>
                        <td className="num" data-name="Tell below">{cell(i, "reorder", "Tell below", 3.5)}</td>
                        <td className="num" data-name={p?.id ? "Stock" : "Opening stock"}>{l.id ? <strong>{l.stock}</strong> : cell(i, "opening", "Opening stock", 4)}</td>
                        <td data-name="">{rows.length > 1 && !l.stock ? <button type="button" className="tool" aria-label={`Take out ${l.colour} ${l.size}`} onClick={() => { setGone(new Set([...gone, key(l.size, l.colour)])); setLines(rows.filter((_, k) => k !== i)); }}><Icon name="close" /></button> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="line-row">
                <span className="soft">{rows.length} {rows.length === 1 ? "row" : "rows"}.{p?.id ? " Stock changes only through a purchase or an adjustment." : ""}</span>
                <div className="tools">
                  {rows.length > 1 ? <button type="button" className="btn btn-line btn-small" onClick={down}>Use the first row for all<Icon name="down" /></button> : null}
                  <button type="button" className="btn btn-line btn-small" onClick={() => { setScan(true); setTimeout(() => sheet.current?.querySelector<HTMLInputElement>("[data-scan]")?.focus(), 50); }}>Scan the maker&apos;s barcodes<Icon name="scan" /></button>
                </div>
              </div>
            </div>
          </section>
        </div>
        <aside className="dark panel">
          <PhotoField name="photo" tall now={p?.photoId ? `/file/${p.photoId}` : null} stand={`/art/${encodeURIComponent(guessArt(`${name} ${mains.find((c) => String(c.id) === cat)?.name ?? ""}`, colours[0]))}`}>{p?.photoId ? "Another photo" : "Add a photo"}</PhotoField>
          <Fields n={1}>
            <Field label="Supplier" name="supplierId" defaultValue={p?.supplierId ?? ""} options={[{ value: "", name: "Not chosen" }, ...suppliers.map((s) => ({ value: s.id, name: s.name }))]} />
            <Field label="Always reduced by %" name="offer" inputMode="decimal" defaultValue={p?.offer || ""} placeholder="0" />
          </Fields>
          <dl className="sums">
            {p?.id ? <div><dt>Pieces in stock</dt><dd>{sum((l) => l.stock)}</dd></div> : <><div><dt>Pieces to start with</dt><dd>{sum((l) => Number(l.opening) || 0)}</dd></div><div><dt>Value at cost</dt><dd>{rs(cost)}</dd></div></>}
            <div><dt>Margin</dt><dd>{sell && buy ? `${Math.round(((sell - buy) / sell) * 100)}%` : "—"}</dd></div>
          </dl>
          <Switch name="tags">Print the price tags after saving</Switch>
          <Wrong />
          <Submit foot keys="F9">Save product</Submit>
        </aside>
      </div>
    </Form>
  );
}

function Chips({ label, hint, list, set, dot, locked }: { label: string; hint: string; list: string[]; set: (l: string[]) => void; dot?: (c: string) => string; locked: (x: string) => boolean }) {
  const [text, setText] = useState("");
  // "38, 40, 42" and "S M L" both work
  const add = (raw: string) => {
    const more = raw.split(dot ? /[,;/]+/ : /[,;/\s]+/).map((s) => s.trim()).filter(Boolean).filter((s) => !list.some((l) => l.toLowerCase() === s.toLowerCase()));
    if (more.length) set([...list, ...new Set(more)]);
    setText("");
  };
  return (
    <div className="label">
      <span>{label}</span>
      <div className="chips">
        {list.map((s) => (
          <span key={s} className="chip">{dot ? <i style={{ "--c": dot(s) } as React.CSSProperties} /> : null}{s}{locked(s) ? null : <button type="button" aria-label={`Take out ${s}`} onClick={() => set(list.filter((x) => x !== s))}><Icon name="close" /></button>}</span>
        ))}
        <input className="chip chip-add" aria-label={`Add ${label.toLowerCase()}`} placeholder={list.length ? "Add +" : `Type ${hint} and Enter`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } if (e.key === "Backspace" && !text && list.length && !locked(list[list.length - 1])) set(list.slice(0, -1)); }} onBlur={() => add(text)} />
      </div>
    </div>
  );
}
