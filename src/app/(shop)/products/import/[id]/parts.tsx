"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { many, num } from "@/lib/format";
import { targets, targetName } from "@/lib/importing";
import { ways, wayWords, type Way } from "@/lib/prices";
import { Field, Radios, Switch, toast, useAct } from "@/ui/form";
import { Icon, type IconName } from "@/ui/parts";
import { doImport, putCell, putMap, putOption, toCheck } from "../actions";

const icons: Record<string, IconName> = { price: "rupee", cost: "rupee", barcode: "barcode", size: "ruler", qty: "box", name: "hanger" };
type Props = {
  id: number; name: string; rows: number; known: boolean; heads: string[]; map: string[]; tries: string[]; options: Record<string, string>; ready: number; all: number; pieces: number; articles: number;
  kinds: { word: string; n: number; rows: number[]; field: string }[]; cats: string[] | null;
  /** null: the shop works without suppliers. nobody: rows of the file that name none. */
  suppliers: { id: number; name: string }[] | null; nobody: number;
};
export function Matcher(p: Props) {
  const { busy, run } = useAct();
  const go = useAct();
  const [bad, setBad] = useState("");
  const was = p.options.supplier ?? "", isNew = was.startsWith("new:");
  const [from, setFrom] = useState(isNew || (!was && !p.suppliers?.length) ? "new" : was);
  const [fresh, setFresh] = useState(isNew ? was.slice(4) : "");
  // Sizes that stand side by side become one line, as people see them
  const wide = p.map.map((m, i) => [m, i] as const).filter(([m]) => m.startsWith("size:"));
  const show = p.heads.map((h, i) => ({ h, i, m: p.map[i] })).filter((x) => !x.m.startsWith("size:") || x.i === wide[0]?.[1]);
  const change = (i: number, v: string) => {
    const map = [...p.map];
    // A meaning can stand for one column only: the old one is let go
    if (v !== "skip" && !v.startsWith("size:")) map.forEach((m, k) => { if (m === v) map[k] = "skip"; });
    map[i] = v;
    setBad("");
    run(() => putMap(p.id, map), (r) => { if (!r.ok) toast(r.error); });
  };
  const option = (o: Record<string, string>) => run(() => putOption(p.id, o), (r) => { if (!r.ok) toast(r.error); });
  const done = p.all ? (p.ready / p.all) * 100 : 0;
  return (
    <div className="desk">
      <div className="fields gap">
        <div className="card file-card">
          <span className="face"><Icon name="sheet" /></span>
          <div><strong>{p.name}</strong><small className="soft">{many(p.rows, "row")}, {many(p.heads.length, "column")}.{wide.length ? " The sizes stand beside each other, and that is fine." : ""}{p.known ? " Matched as last time." : ""}</small></div>
          <Link className="btn btn-line btn-small" href="/products/import">Another file</Link>
        </div>
        <div className="sheet" id="match" data-busy={busy || undefined}>
          <div className="match"><span>In your file</span><span /><span>In the software</span><span /></div>
          {show.map(({ h, i, m }) => {
            const side = m.startsWith("size:") && wide.length > 1;
            return (
              <div key={i} className="match">
                <div><strong>{side ? wide.map(([, k]) => p.heads[k]).join(", ") : h || `Column ${i + 1}`}</strong><small>{side ? wide.map(([, k]) => p.tries[k].split(", ")[0] || "0").join(", ") : p.tries[i] || "empty"}</small></div>
                <Icon name="right" />
                {side ? <span className="cell">Pieces of each size</span> : (
                  <select className="cell" aria-label={`What is ${h}?`} value={m} onChange={(e) => change(i, e.target.value)}>
                    {m.startsWith("size:") ? <option value={m}>{targetName(m)}</option> : null}
                    {Object.entries(targets).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                )}
                {m === "skip" ? <span /> : <span className="state"><Icon name="check" w={3.2} />Matched</span>}
              </div>
            );
          })}
        </div>
        <p className="soft">Remembered for the next file with the same columns.</p>
      </div>
      <aside className="dark panel" aria-label="Result">
        <h2 className="title">{num(p.ready)} of {num(p.all)} {p.all === 1 ? "is" : "are"} ready</h2>
        <div className="tape" role="progressbar" aria-valuenow={p.ready} aria-valuemax={p.all} aria-label="Rows ready"><i style={{ "--done": done } as React.CSSProperties} /></div>
        {p.kinds.length ? (
          <ul className="todo">{p.kinds.map((k, i) => (
            <li key={k.word}><span className={`dot ${i ? "" : "hot-dot"}`}><Icon name={icons[k.field] ?? "warn"} /></span><div className="named"><span><strong>{k.word}, {k.n === 1 ? "once" : `${num(k.n)} times`}</strong><small>{k.rows.length === 1 ? "Row" : "Rows"} {k.rows.join(", ")}{k.n > k.rows.length ? " and more" : ""}</small></span></div></li>
          ))}</ul>
        ) : null}
        {p.cats ? <label className="label"><span>Category for all of them</span><input className="input" list="cats" defaultValue={p.options.category} placeholder="Shirts" onBlur={(e) => { if (e.target.value !== (p.options.category ?? "")) option({ category: e.target.value }); }} /><datalist id="cats">{p.cats.map((c) => <option key={c} value={c} />)}</datalist></label> : null}
        {p.suppliers && p.nobody ? <>
          <Field label={p.nobody < p.all ? `Supplier for the ${many(p.nobody, "row")} without one*` : "Which supplier are they from?*"} value={from} options={[{ value: "", name: "Choose the supplier" }, ...p.suppliers.map((s) => ({ value: String(s.id), name: s.name })), { value: "new", name: "A new supplier" }]}
            onChange={(e) => { const v = e.target.value; setFrom(v); setBad(""); if (v !== "new") option({ supplier: v }); }} />
          {from === "new" ? <Field label="Name of the new supplier*" maxLength={80} value={fresh} onChange={(e) => { setFresh(e.target.value); setBad(""); }} /> : null}
        </> : null}
        <Switch checked={p.options.stock !== "no"} onChange={(e) => option({ stock: e.target.checked ? "add" : "no" })}>If an article is already here, add to its stock</Switch>
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" data-busy={go.busy || undefined} disabled={busy} onClick={() => go.run(() => toCheck(p.id, p.suppliers && p.nobody ? (from === "new" ? `new:${fresh.trim()}` : from) : undefined), (r) => { if (!r.ok) setBad(r.error); })}>{go.busy ? <span className="gear" /> : null}Go on and look at the rows<Icon name="right" /></button>
        </div>
        <p className="soft mid">{many(p.articles, "article")}, {many(p.pieces, "piece")}</p>
      </aside>
    </div>
  );
}

/** Asked when articles that are here come in at another price. stays = the file brings prices only, and no pieces. */
export function PriceWay({ id, way, n, like, stays }: { id: number; way: Way; n: number; like: string; stays: boolean }) {
  const { busy, run } = useAct();
  const [now, setNow] = useState(way);
  const words = !stays ? wayWords[now] : now === "own" ? "The prices in the shop stay as they are." : now === "all" ? "The pieces in the shop have the new price from now on." : wayWords.ask;
  return (
    <section className="card" data-busy={busy || undefined}>
      <header><h2 className="title">{many(n, "row")} {n === 1 ? "has" : "have"} a new price</h2>
        <Radios name="prices" label="What happens with the new price" value={now} items={stays ? [{ value: "own", name: "Keep the old price" }, { value: "all", name: "Take the new price" }] : ways}
          onPick={(v) => { setNow(v as Way); run(() => putOption(id, { prices: v }), (r) => { if (!r.ok) { setNow(way); toast(r.error); } }); }} /></header>
      <p className="soft">{like ? `${like}. ` : ""}<strong>{words}</strong></p>
    </section>
  );
}

/** One cell that is saved when it is left */
export function Cell({ id, at, field, value, bad, width, label }: { id: number; at: string; field: string; value: string; bad: boolean; width: number; label: string }) {
  const { busy, run } = useAct();
  const box = useRef<HTMLInputElement>(null);
  const store = () => { const v = box.current!.value.trim(); if (v !== value) run(() => putCell(id, at, field, v), (r) => { if (!r.ok) toast(r.error); }); };
  return <input ref={box} key={value} className="cell" style={{ minWidth: 0, width: `${width}rem`, height: "2.375rem" }} aria-label={label} aria-invalid={bad || undefined} data-busy={busy || undefined} defaultValue={value} inputMode={["price", "cost", "qty"].includes(field) ? "decimal" : undefined} onBlur={store} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const all = [...document.querySelectorAll<HTMLInputElement>("input.cell[aria-invalid]")]; const next = all[all.indexOf(e.currentTarget) + 1]; if (next) next.focus(); else e.currentTarget.blur(); } }} />;
}

export function CheckFoot({ id, ready, bad, noPrice, unclear, missing, hasCost, words }: { id: number; ready: number; bad: number; noPrice: boolean; unclear: boolean; missing: string; hasCost: boolean; words: string }) {
  const { busy, run } = useAct();
  const go = useAct();
  const option = (o: Record<string, string>) => run(() => putOption(id, o), (r) => { if (!r.ok) toast(r.error); });
  return (
    <div className="foot-line">
      <span className="fixes">
        {noPrice || missing ? <>Rows without a price: {(hasCost ? [["+60", "Cost + 60%"], ["+90", "Cost + 90%"], ["+100", "Cost + 100%"]] : []).concat([["mrp", "Same as MRP"]]).map(([v, n]) => <button key={v} type="button" className="pick" aria-pressed={missing === v} onClick={() => option({ missing: missing === v ? "" : v })}>{n}</button>)}</> : null}
        {unclear ? <button type="button" className="pick" onClick={() => option({ sizes: "ok" })}>The sizes are right</button> : null}
      </span>
      <span className="tools"><Link href={`/products/import/${id}`} className="btn btn-line btn-small">Back to the columns</Link>
        <button type="button" className="btn btn-small" disabled={!ready || busy} data-busy={go.busy || undefined} onClick={() => go.run(() => doImport(id), (r) => { if (!r.ok) toast(r.error); })}>{go.busy ? <span className="gear" /> : null}Import {words}{bad ? `, leave out ${bad}` : ""}<Icon name="check" /></button></span>
    </div>
  );
}
