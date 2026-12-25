"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { many, money, plain, toPaise } from "@/lib/format";
import { newest } from "@/lib/prices";
import { billSum, sizeFor, type Box, type Match, type ReadLine } from "@/lib/reading";
import type { Item } from "@/server/items";
import { askProduct, ItemFinder, titleOf } from "@/ui/finder";
import { Field, Fields, Hidden, Opener, Submit, toast, useAct, Window, WindowForm } from "@/ui/form";
import { Icon, Page, Pic } from "@/ui/parts";
import { addSupplier } from "../../suppliers/actions";
import { readPhoto, type Found, type Lost } from "../actions";
import { carried } from "../carry";
import { AddLost } from "../quick";

type Shot = { file: File; url: string; pdf: boolean; w: number; h: number };
type Row = Omit<ReadLine, "cost" | "qty" | "sizes"> & { key: string; shot: number; match: Match | null; sizes: { size: string; qty: string }[]; qty: string; cost: string };
type Head = { supplierId: number; supplier: string; phone: string; invoice: string; day: string; off: number; other: number; total: number };
const blank: Head = { supplierId: 0, supplier: "", phone: "", invoice: "", day: "", off: 0, other: 0, total: 0 };
const n = (s: string) => Number(s) || 0, low = (s: string) => s.toLowerCase();
const came = (r: Row) => r.sizes.reduce((a, s) => a + n(s.qty), 0);

/** The picture turned the right way up, in the largest size that is looked at. So the places that come back fit it exactly. */
async function ready(file: File): Promise<Shot> {
  if (file.type === "application/pdf") return { file, url: URL.createObjectURL(file), pdf: true, w: 0, h: 0 };
  const bmp = await createImageBitmap(file), [w, h] = sizeFor(bmp.width, bmp.height), c = Object.assign(document.createElement("canvas"), { width: w, height: h }), pen = c.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, w, h);
  pen.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.88));
  if (!blob) throw new Error("no picture");
  const small = new File([blob], `${file.name.replace(/\.\w+$/, "") || "bill"}.jpg`, { type: "image/jpeg" });
  return { file: small, url: URL.createObjectURL(small), pdf: false, w, h };
}
/** One file for the purchase. Several pages stand below each other. */
async function together(shots: Shot[]): Promise<File | null> {
  const pics = shots.filter((s) => !s.pdf);
  if (shots.length === 1 || pics.length < 2) return shots[0]?.file ?? null;
  const wide = 1300, highs = pics.map((s) => Math.round((s.h * wide) / s.w)), c = Object.assign(document.createElement("canvas"), { width: wide, height: Math.min(16000, highs.reduce((a, b) => a + b, 0)) }), pen = c.getContext("2d")!;
  let y = 0;
  for (const [i, s] of pics.entries()) { pen.drawImage(await createImageBitmap(s.file), 0, y, wide, highs[i]); y += highs[i]; }
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  return blob ? new File([blob], "bill.jpg", { type: "image/jpeg" }) : shots[0].file;
}

export function Reader({ suppliers: first, cats, today, canAdd, canPeople }: { suppliers: { id: number; name: string }[]; cats: string[]; today: string; canAdd: boolean; canPeople: boolean }) {
  const router = useRouter(), { busy, run } = useAct();
  const [suppliers, setSuppliers] = useState(first);
  const [shots, setShots] = useState<Shot[]>([]), [rows, setRows] = useState<Row[]>([]), [head, setHead] = useState<Head>(blank), [items, setItems] = useState<Item[]>([]);
  const [bad, setBad] = useState(""), [hot, setHot] = useState(""), [over, setOver] = useState(false), [choose, setChoose] = useState("");
  // The article was chosen, but the bill has a colour that it does not have yet
  const [hue, setHue] = useState<Item | null>(null);
  const count = useRef(0), panel = useRef<HTMLElement>(null);
  const change = (key: string, x: Partial<Row>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...x } : r)));
  const know = (list: Item[]) => setItems((o) => [...o.filter((i) => !list.some((x) => x.productId === i.productId)), ...list]);

  const take = async (file: File | undefined, more: boolean) => {
    if (!file || busy) return;
    let shot: Shot;
    try { shot = await ready(file); } catch { toast("This file is not a photo or a PDF."); return; }
    if (shot.file.size > 8e6) { toast("This file is larger than 8 MB."); return; }
    const before = more ? shots : [];
    if (!more) { for (const s of shots) URL.revokeObjectURL(s.url); setRows([]); setHead(blank); }
    setBad("");
    setShots([...before, shot]);
    read(shot, before.length);
  };
  const read = (shot: Shot, at: number) => {
    setBad("");
    const form = new FormData();
    form.set("file", shot.file);
    run(() => readPhoto(form), (r) => {
      if (!r.ok) { setBad(r.error); return; }
      const x = r.data as Found;
      know(x.items);
      setRows((l) => [...l.filter((o) => o.shot !== at), ...x.lines.map((o) => ({ ...o, key: String(++count.current), shot: at, cost: o.cost ? plain(o.cost) : "", qty: String(o.qty || ""), sizes: o.sizes.map((s) => ({ size: s.size, qty: String(s.qty || "") })) }))]);
      // The last page of a long bill has the sums, the first one the head
      setHead((o) => ({ supplierId: o.supplierId || x.supplierId, supplier: o.supplier || x.supplier, phone: o.phone || x.phone, invoice: o.invoice || x.invoice, day: o.day || x.day, off: x.off || o.off, other: x.other || o.other, total: x.total || o.total }));
    });
  };
  // A picture from WhatsApp on the computer: copy it there, paste it here
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])][0]; if (f && /^image\/|pdf$/.test(f.type)) { e.preventDefault(); take(f, false); } };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  });

  /** The sizes of the shop's article that the bill has and the shop does not */
  const lacks = (r: Row): Lost | null => {
    const base = { hue: false, name: r.name, colour: r.colour, cost: toPaise(r.cost) ?? 0, price: 0 }, sizes = r.sizes.map((s) => ({ size: s.size, qty: n(s.qty) }));
    if (!r.match) return { productId: null, ...base, sizes };
    const have = newest(items.filter((i) => i.productId === r.match!.productId && low(i.colour) === low(r.match!.colour)));
    if (r.sizes.length === 1 && !r.sizes[0].size && have.length === 1) return null;
    const fresh = sizes.filter((s) => s.qty && !have.some((i) => low(i.size) === low(s.size)));
    return fresh.length ? { productId: r.match.productId, ...base, hue: !have.length, colour: r.match.colour, sizes: fresh } : null;
  };
  const sums = rows.map((r) => ({ qty: n(r.qty) || came(r), cost: toPaise(r.cost) ?? 0, off: r.off })), sum = billSum({ lines: sums, off: head.off, other: head.other });
  const all = rows.reduce((a, r) => a + came(r), 0), equal = !head.total || Math.abs(sum - head.total) < 200, open = rows.filter((r) => lacks(r)).length;
  const go = async () => {
    const lines: NonNullable<typeof carried.bill>["lines"] = [], lost: Lost[] = [];
    for (const r of rows) {
      const miss = lacks(r);
      if (miss) lost.push(miss);
      if (!r.match) continue;
      const have = newest(items.filter((i) => i.productId === r.match!.productId && low(i.colour) === low(r.match!.colour)));
      const sizes = r.sizes.map((s) => ({ size: r.sizes.length === 1 && !s.size && have.length === 1 ? have[0].size : s.size, qty: n(s.qty) })).filter((s) => !miss?.sizes.some((m) => m.size === s.size));
      if (have.length && sizes.some((s) => s.qty)) lines.push({ ...r.match, sizes, qty: miss ? sizes.reduce((a, s) => a + s.qty, 0) : n(r.qty), cost: toPaise(r.cost) ?? 0, off: miss ? 0 : r.off });
    }
    carried.bill = { supplierId: head.supplierId, invoice: head.invoice, day: head.day, off: head.off, other: head.other, photo: await together(shots), lines, all: items, lost };
    router.push("/purchases/new");
  };
  const asked = rows.find((r) => r.key === choose);
  const settle = (match: Match | null) => { change(choose, { match }); setChoose(""); setHue(null); };
  const show = (key: string) => { setHot(key); panel.current?.querySelector(`[data-mark="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  const pick = (more: boolean, words: ReactNode, icon: "camera" | "plus", look = "btn-line btn-small") => (
    <label className={`btn ${look} pick-file`}>{words}<Icon name={icon} /><input type="file" accept="image/*,application/pdf" aria-label={typeof words === "string" ? words : "A photo of the bill"} disabled={busy} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; take(f, more); }} /></label>
  );

  return (
    <Page title="Read a bill photo" tools={shots.length ? <>{rows.length ? pick(true, "One more page", "plus") : null}{pick(false, "Another photo", "camera")}</> : null}>
      <div className="desk reading" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take([...e.dataTransfer.files][0], false); }}>
        <aside className="dark panel" aria-label="The bill" ref={panel} data-over={over || undefined}>
          {shots.length ? (
            <>
              {shots.map((s, i) => (
                <figure key={s.url} className="bill-shot" data-busy={(busy && i === shots.length - 1) || undefined}>
                  {s.pdf ? <iframe src={s.url} title={`Page ${i + 1} of the bill`} /> : <img src={s.url} width={s.w} height={s.h} alt={`Page ${i + 1} of the bill`} />}
                  {s.pdf ? null : rows.filter((r) => r.shot === i && r.box).map((r) => <button key={r.key} type="button" data-mark={r.key} className="read-mark" data-hot={hot === r.key || undefined} style={place(r.box!, s)} aria-label={`Show ${r.name} in the list`} onClick={() => { setHot(r.key); document.querySelector(`[data-row="${r.key}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }} />)}
                </figure>
              ))}
              <p className="soft">{busy ? "Reading, this can take a minute" : rows.some((r) => r.box) ? "Marked in orange: what was read" : "Please compare it with the list"}</p>
            </>
          ) : (
            <label className="photo-drop">
              <span className="empty-mark"><Icon name="camera" /></span>
              <strong>Take or choose a photo</strong>
              <small>A PDF works too. On the computer, drop the file here or paste a picture with Ctrl V.</small>
              <span className="btn">Photo of the bill<Icon name="camera" /></span>
              <input type="file" accept="image/*,application/pdf" aria-label="Photo of the bill" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; take(f, false); }} />
            </label>
          )}
        </aside>
        {rows.length ? (
          <div className="fields gap">
            <Fields n={3}>
              <Field label="Supplier*" name="supplierId" value={head.supplierId} onChange={(e) => setHead((o) => ({ ...o, supplierId: Number(e.target.value) }))} options={[{ value: 0, name: "Choose" }, ...suppliers.map((s) => ({ value: s.id, name: s.name }))]} note={!head.supplierId && head.supplier ? `The bill says ${head.supplier}` : undefined} />
              <Field label="Their bill number*" name="invoice" value={head.invoice} onChange={(e) => setHead((o) => ({ ...o, invoice: e.target.value }))} />
              <Field label="Bill date*" name="day" type="date" max={today} value={head.day} onChange={(e) => setHead((o) => ({ ...o, day: e.target.value }))} />
            </Fields>
            {!head.supplierId && head.supplier && canPeople ? <div><Opener button="Add this supplier" icon="plus" line title="New supplier"><WindowForm action={addSupplier} onDone={(r) => { const s = r as { id: number; name: string }; setSuppliers((l) => [...l, s]); setHead((o) => ({ ...o, supplierId: s.id })); }}><Hidden name="active" value="on" /><Fields><Field label="Name*" name="name" defaultValue={head.supplier} /><Field label="Phone" name="phone" inputMode="tel" defaultValue={head.phone} /><Field label="Address" name="address" wide rows={2} /></Fields><Submit>Add it</Submit></WindowForm></Opener></div> : null}
            <div className="sheet read-list">
              <table>
                <thead><tr><th>#</th><th>Product name</th><th>Pieces of each size</th><th className="num">Cost</th><th className="num">Pieces</th><th className="num">Amount</th><th>Match</th><th aria-label="Take out" /></tr></thead>
                <tbody>
                  {rows.map((r, i) => {
                    const miss = lacks(r), it = r.match ? items.find((x) => x.productId === r.match!.productId && low(x.colour) === low(r.match!.colour)) ?? items.find((x) => x.productId === r.match!.productId) : undefined, differs = n(r.qty) !== came(r);
                    return (
                      <tr key={r.key} data-row={r.key} aria-selected={hot === r.key || undefined} onFocus={() => show(r.key)} onMouseEnter={() => setHot(r.key)}>
                        <td data-name="#">{i + 1}</td>
                        <td data-name="Product name" data-title=""><span className="named"><span><strong>{r.name}</strong><small>{[r.code, r.colour].filter(Boolean).join(", ")}</small></span></span></td>
                        <td data-name="Pieces of each size">
                          <div className="set">{r.sizes.map((s, k) => <label key={k}><small>{s.size || "All"}</small><input inputMode="numeric" aria-label={`${r.name} ${s.size}`} value={s.qty} placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => change(r.key, { counted: true, sizes: r.sizes.map((o, j) => (j === k ? { ...o, qty: e.target.value.replace(/\D/g, "") } : o)) })} /></label>)}</div>
                          {!r.counted ? <small className="hint">The bill only says {r.qty}. Please count the sizes.</small> : null}
                        </td>
                        <td className="num" data-name="Cost"><input className="cell num" inputMode="decimal" aria-label={`Cost of ${r.name}`} value={r.cost} aria-invalid={!toPaise(r.cost) || undefined} onChange={(e) => change(r.key, { cost: e.target.value })} /></td>
                        <td className="num" data-name="Pieces"><input className="cell num" inputMode="numeric" aria-label={`Pieces of ${r.name} on the bill`} value={r.qty} aria-invalid={differs || undefined} onChange={(e) => change(r.key, { qty: e.target.value.replace(/\D/g, "") })} />{differs ? <small className="hint">{came(r)} in the sizes</small> : null}</td>
                        <td className="num" data-name="Amount"><strong>{money(sums[i].qty * sums[i].cost - r.off)}</strong>{r.off ? <small className="hint">{money(r.off)} off</small> : null}</td>
                        <td data-name="Match">
                          <div className="match-cell">
                            {it ? <span className="named"><Pic photo={it.photoId} art={it.art} /><span><strong>{it.code}</strong><small>{titleOf({ ...it, colour: r.match!.colour })}</small></span></span> : <span className="state is-due"><Icon name="clock" />New product</span>}
                            {miss && canAdd ? <AddLost x={miss} cats={cats} done={(list) => { know(list); if (!r.match) change(r.key, { match: { productId: list[0].productId, colour: (list.find((x) => low(x.colour) === low(r.colour)) ?? list[0]).colour } }); }} /> : null}
                          </div>
                        </td>
                        <td data-name=""><span className="tools"><button type="button" className="tool" aria-label={`Choose another article for ${r.name}`} title="Choose the article" onClick={() => setChoose(r.key)}><Icon name="search" /></button><button type="button" className="tool" aria-label={`Take out ${r.name}`} title="Take it out" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}><Icon name="close" /></button></span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {bad ? <Bad text={bad} again={() => read(shots[shots.length - 1], shots.length - 1)} busy={busy} /> : null}
            <dl className="sums read-sums">
              {head.off ? <div><dt>Discount on the bill</dt><dd>−{money(head.off)}</dd></div> : null}
              {head.other ? <div><dt>Tax, transport and other</dt><dd>{money(head.other)}</dd></div> : null}
            </dl>
            <p className="note"><Icon name="eye" /><span>Please compare with the paper. Nothing is saved before you save the purchase.{open ? ` ${many(open, "line")} ${open === 1 ? "has" : "have"} something new for the shop. Add it here, or later in the purchase.` : ""}</span></p>
            <div className="foot-line"><span className={equal ? "" : "is-off"}>{many(all, "piece")}, {money(sum)}. {!head.total ? "No total was found on the paper." : equal ? "Same as on the paper." : `The paper says ${money(head.total)}.`}</span><button type="button" className="btn btn-small" data-busy={busy || undefined} onClick={go}>Take it into a purchase<Icon name="right" /></button></div>
          </div>
        ) : busy ? (
          <div className="card reading-now" role="status"><span className="gear" /><h2 className="title">Reading the bill</h2><p className="soft">Names, sizes, pieces and prices. A long bill can take a minute.</p><div className="lines" aria-hidden="true">{[88, 64, 76, 52].map((w) => <i key={w} style={{ width: `${w}%` }} />)}</div></div>
        ) : bad ? <Bad text={bad} again={() => read(shots[shots.length - 1], shots.length - 1)} busy={busy} /> : (
          <div className="fields gap">
            <section className="card">
              <header><h2 className="title">The purchase writes itself</h2></header>
              <ul className="todo">
                {([["camera", "Lay the bill flat and take it from straight above", "In good light, so that every line can be read"], ["eye", "Compare what was read with the paper", "Names, sizes, pieces and prices stand in a list beside the photo"], ["hanger", "Add what is new for the shop", "One button for each article, its number and barcodes come by themselves"], ["truck", "Take it into a purchase", "The photo is kept with it"]] as const).map(([icon, name, small]) => <li key={name}><span className="dot"><Icon name={icon} /></span><span className="named"><span><strong>{name}</strong><small>{small}</small></span></span></li>)}
              </ul>
            </section>
            <p className="note"><Icon name="cloud" /><span>The photo is sent to Claude, the AI of Anthropic, which reads it. Nothing is saved before you save the purchase.</span></p>
          </div>
        )}
      </div>
      <Window open={!!choose} close={() => { setChoose(""); setHue(null); }} title={hue ? "Is it a new colour?" : "Which article is it?"} small={asked ? [asked.name, asked.colour].filter(Boolean).join(", ") : undefined}>
        {hue && asked ? (
          <div className="tools">
            <button type="button" className="btn btn-wide" data-first onClick={() => settle({ productId: hue.productId, colour: asked.colour })}>Yes, {asked.colour} is new</button>
            <button type="button" className="btn btn-line btn-wide" onClick={() => settle({ productId: hue.productId, colour: hue.colour })}>No, it is {hue.colour || "the one without a colour"}</button>
          </div>
        ) : (
          <>
            <ItemFinder hint="Name or article number" showCost onPick={async (x) => {
              const list = await askProduct(x.productId);
              know(list);
              if (asked?.colour && low(asked.colour) !== low(x.colour) && !list.some((i) => low(i.colour) === low(asked.colour))) setHue(x);
              else settle({ productId: x.productId, colour: x.colour });
            }} />
            {asked?.match ? <button type="button" className="btn btn-line btn-wide" onClick={() => settle(null)}>None of them, it is a new product</button> : null}
          </>
        )}
      </Window>
    </Page>
  );
}
const place = (b: Box, s: Shot) => { const k = (v: number, all: number) => Math.min(100, Math.max(0, (v / all) * 100)), left = k(b.left, s.w), top = k(b.top, s.h); return { left: `${left}%`, top: `${top}%`, width: `${k(b.right, s.w) - left}%`, height: `${k(b.bottom, s.h) - top}%` }; };
const Bad = ({ text, again, busy }: { text: string; again: () => void; busy: boolean }) => <div className="note" role="alert"><Icon name="warn" /><span>{text}<span className="tools"><button type="button" className="btn btn-small" data-busy={busy || undefined} onClick={again}>Try again</button></span></span></div>;
