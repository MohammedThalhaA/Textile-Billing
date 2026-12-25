"use client";

import { useEffect, useState } from "react";
import { many } from "@/lib/format";
import type { Item } from "@/server/items";
import { ItemFinder, titleOf } from "@/ui/finder";
import { Field, Fields, Switch, useKeys } from "@/ui/form";
import { Empty, Icon, Pic } from "@/ui/parts";
import { onSheet, TagPaper, tagSizes, type TagLook } from "@/ui/tag";

type Line = { item: Item; n: number };
export function Tags({ start, shop, look: std }: { start: Line[]; shop: string; look: { size: string } }) {
  const [lines, setLines] = useState<Line[]>(start);
  const [look, setLook] = useState<TagLook>({ size: std.size, shop: false, code: true, mrp: true, price: true, big: true, month: false, sheet: true });
  // "tags" is from the time when the roll was chosen beforehand, which costs a whole page for each tag on a normal printer
  useEffect(() => { try { const now = localStorage.getItem("tag-look"), s = now ?? localStorage.getItem("tags"); if (s) setLook((l) => ({ ...l, ...JSON.parse(s), ...(now ? {} : { sheet: true }) })); } catch {} }, []);
  const put = (x: Partial<TagLook>) => { const n = { ...look, ...x }; setLook(n); try { localStorage.setItem("tag-look", JSON.stringify(n)); } catch {} };
  const n = lines.reduce((a, l) => a + l.n, 0), fit = onSheet(look.size).all;
  const print = (list: Line[]) => {
    if (!list.length) return;
    const frame = document.createElement("iframe");
    frame.className = "print-frame";
    frame.src = `/print/tags?look=${encodeURIComponent(JSON.stringify(look))}&list=${list.filter((l) => l.n > 0).map((l) => `${l.item.id}x${l.n}`).join(",")}`;
    document.querySelector(".print-frame")?.remove();
    document.body.append(frame);
  };
  useKeys("F9", () => print(lines));
  const box = (k: keyof TagLook, word: string) => <Switch checked={!!look[k]} onChange={(e) => put({ [k]: e.target.checked })}>{word}</Switch>;
  const show = lines.filter((l) => l.n > 0).slice(0, 6);
  return (
    <div className="desk">
      <div className="fields gap">
        <ItemFinder autoFocus={!start.length} hint="Scan or type an article to add its tags|Scan or type an article" onPick={(x) => setLines((l) => (l.some((y) => y.item.id === x.id) ? l.map((y) => (y.item.id === x.id ? { ...y, n: y.n + 1 } : y)) : [...l, { item: x, n: 1 }]))} />
        {lines.length ? (
          <div className="sheet">
            <table>
              <thead><tr><th>Product</th><th>Size</th><th>Barcode</th><th className="num">In stock</th><th className="num">Tags</th><th aria-label="Remove" /></tr></thead>
              <tbody>{lines.map((l, i) => (
                <tr key={l.item.id}>
                  <td data-name="Product" data-title=""><div className="named"><Pic photo={l.item.photoId} art={l.item.art} /><span><strong>{titleOf(l.item)}</strong><small>{l.item.code}</small></span></div></td>
                  <td data-name="Size">{l.item.size}</td><td data-name="Barcode">{l.item.barcode}</td><td className="num" data-name="In stock">{l.item.stock}</td>
                  <td className="num" data-name="Tags"><input className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label="Tags" value={l.n} onFocus={(e) => e.target.select()} onChange={(e) => setLines(lines.map((y, k) => (k === i ? { ...y, n: Math.min(2000, Number(e.target.value.replace(/\D/g, "")) || 0) } : y)))} /></td>
                  <td data-name=""><button type="button" className="tool" aria-label="Remove" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon name="close" /></button></td>
                </tr>))}</tbody>
            </table>
          </div>
        ) : <Empty icon="tag" title="No tags chosen">Scan or type an article above. After a purchase, all its tags come here by themselves.</Empty>}
        {show.length ? <div className="tag-show"><div className="part-head"><h2 className="title">So they will look</h2><span className="soft">{many(n, "tag")}</span></div><div>{show.map((l) => <TagPaper key={l.item.id} x={l.item} look={look} shop={shop} />)}</div></div> : null}
      </div>
      <aside className="dark panel">
        <h2 className="title">Tag</h2>
        <Fields n={1}><Field label="Size of the tag" value={look.size} onChange={(e) => put({ size: e.target.value })} options={Object.entries(tagSizes).map(([value, s]) => ({ value, name: s.name }))} /></Fields>
        <div className="gapped">{box("shop", "Shop name")}{box("code", "Article number and fit")}{box("mrp", "MRP")}{box("price", "My price")}{box("big", "Size in large letters")}{box("month", "Month and year of purchase")}</div>
        <fieldset className="picks" aria-label="Paper"><label className="pick"><input type="radio" name="paper" checked={look.sheet} onChange={() => put({ sheet: true })} />A4 paper</label><label className="pick"><input type="radio" name="paper" checked={!look.sheet} onChange={() => put({ sheet: false })} />Sticker roll</label></fieldset>
        <p className="soft">{look.sheet ? `${fit} tags fit on one A4 page${n ? `, so this takes ${many(Math.ceil(n / fit), "page")}` : ""}. Use plain paper or a full sticker sheet, and cut along the lines.` : "Only for a sticker printer with a roll. On a normal printer every tag takes a whole page."}</p>
        <div className="panel-end">
          <button type="button" className="btn btn-wide" disabled={!n} onClick={() => print(lines)}>{n ? `Print ${many(n, "tag")}` : "Print tags"}<Icon name="print" /><span className="key">F9</span></button>
          {look.sheet ? null : <button type="button" className="btn btn-line btn-wide" disabled={!n} onClick={() => print([{ ...lines.find((l) => l.n > 0)!, n: 1 }])}>Print one to try</button>}
        </div>
      </aside>
    </div>
  );
}
