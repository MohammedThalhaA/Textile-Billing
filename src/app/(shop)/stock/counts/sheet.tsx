"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { many, num, rs } from "@/lib/format";
import type { Counted, CountLine } from "@/server/counts";
import type { Item } from "@/server/items";
import { askItems, Camera, ItemFinder } from "@/ui/finder";
import { Act, Radios, toast, useAct, Window } from "@/ui/form";
import { Icon, Named, Note, Pic, State } from "@/ui/parts";
import { endCount, stopCount } from "./actions";

type Line = CountLine;
const title = (l: { name: string; colour: string; size: string }) => [l.name, l.colour, l.size].filter(Boolean).join(", ");
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export function CountSheet({ count, lines: first, started, children }: { count: { id: number; code: string; name: string }; lines: Line[]; started: string; children: ReactNode }) {
  const router = useRouter(), { busy, run } = useAct();
  const [lines, setLines] = useState(first);
  const [show, setShow] = useState<"all" | "todo" | "wrong" | "right">("all");
  const [most, setMost] = useState(80);
  const [now, setNow] = useState(0);
  const [cam, setCam] = useState(false);
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState("leave");
  const [left, setLeft] = useState(0);
  const [slow, setSlow] = useState(false);
  const box = useRef<HTMLDivElement>(null), queue = useRef(Promise.resolve()), pending = useRef(new Map<number, number>());
  useEffect(() => setLines(first), [first]);
  const put = useCallback((id: number, x: Partial<Line>) => setLines((o) => o.map((l) => (l.variantId === id ? { ...l, ...x } : l))), []);
  /** One after the other, and again when the line was bad: no beep gets lost */
  const send = (id: number, body: { add?: number; set?: number | null; note?: string }) => {
    const key = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    pending.current.set(id, (pending.current.get(id) ?? 0) + 1);
    setLeft((n) => n + 1);
    queue.current = queue.current.then(async () => {
      for (let tries = 0; ; tries++) {
        try {
          const r = await fetch("/api/count", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, countId: count.id, variantId: id, ...body }) });
          if (r.status === 401) { location.href = "/login"; return; }
          const line = await r.json();
          const more = (pending.current.get(id) ?? 1) - 1;
          pending.current.set(id, more);
          if (!r.ok) { toast(line.error); router.refresh(); } else if (!more) { const { expected, counted, note } = line as Counted; put(id, { expected, counted, note }); }
          setSlow(false);
          break;
        } catch { setSlow(true); await wait(Math.min(8000, 1000 * 2 ** tries)); }
      }
      setLeft((n) => n - 1);
    });
  };
  // Somebody else may count with a second phone
  useEffect(() => {
    const look = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/count?id=${count.id}`);
        if (!r.ok) return;
        const rows = new Map(((await r.json()) as [number, number, number, string][]).map((x) => [x[0], x]));
        let fresh = false;
        setLines((o) => { const have = new Set(o.map((l) => l.variantId)); fresh = [...rows.keys()].some((k) => !have.has(k)); return o.map((l) => { const x = rows.get(l.variantId); return x && !pending.current.get(l.variantId) ? { ...l, expected: x[1], counted: x[2], note: x[3] } : l; }); });
        if (fresh) router.refresh();
      } catch {}
    };
    const every = setInterval(look, 20000);
    addEventListener("focus", look);
    return () => { clearInterval(every); removeEventListener("focus", look); };
  }, [count.id, router]);

  const beep = (x: Item) => {
    setNow(x.id);
    const l = lines.find((l) => l.variantId === x.id);
    // A piece of another category stands on this shelf: it joins the list
    if (!l) setLines((o) => (o.some((y) => y.variantId === x.id) ? o : [{ id: -x.id, variantId: x.id, expected: x.stock, counted: null, note: "", cost: x.cost, name: x.name, code: x.code, size: x.size, colour: x.colour, barcode: x.barcode, art: x.art, photoId: x.photoId, category: null }, ...o]));
    setLines((o) => o.map((y) => (y.variantId === x.id ? { ...y, counted: (y.counted ?? 0) + 1 } : y)));
    send(x.id, { add: 1 });
  };
  const pick = (x: Item, scanned: boolean) => {
    if (scanned) { beep(x); return; }
    if (!lines.some((l) => l.variantId === x.id)) { beep(x); return; }
    // Typed by hand: the number is written, not counted
    setNow(x.id); setShow("all");
    setTimeout(() => { const el = box.current?.querySelector<HTMLInputElement>(`[data-id="${x.id}"]`); el?.scrollIntoView({ block: "center" }); el?.focus(); el?.select(); }, 60);
  };
  const seen = async (code: string) => {
    const l = lines.find((x) => x.barcode === code);
    try { const r = l ? null : await askItems(code); const x = l ? { ...l, id: l.variantId } : r?.exact ? r.items[0] : null; if (x) beep(x as unknown as Item); else toast(`Nothing found for ${code}`); } catch { toast("No answer from the server."); }
  };
  const write = (l: Line, v: string) => { const n = v === "" ? null : Number(v); if (n === l.counted) return; put(l.variantId, { counted: n }); send(l.variantId, { set: n }); };

  const s = useMemo(() => {
    const done = lines.filter((l) => l.counted !== null), by = done.map((l) => ({ d: l.counted! - l.expected, l }));
    return { done: done.length, wrong: by.filter((x) => x.d).length, pieces: done.reduce((a, l) => a + l.counted!, 0), more: by.reduce((a, x) => a + Math.max(0, x.d), 0), less: by.reduce((a, x) => a + Math.min(0, x.d), 0), value: by.reduce((a, x) => a + x.d * x.l.cost, 0) };
  }, [lines]);
  const at = lines.find((l) => l.variantId === now), todo = lines.length - s.done;
  const list = lines.filter((l) => (show === "all" ? true : show === "todo" ? l.counted === null : l.counted !== null && (show === "wrong" ? l.counted !== l.expected : l.counted === l.expected)));
  // The piece in the hand stands at the top
  const rows = (at && list.includes(at) ? [at, ...list.filter((l) => l !== at)] : list).slice(0, most);
  return (
    <div className="desk">
      <div className="fields gap">
        <ItemFinder autoFocus icon="scan" showCost hint="Scan the pieces on the shelf one after the other|Scan the pieces one by one" onPick={pick} after={<button type="button" className="tool" aria-label="Count with the camera" title="Count with the camera" onClick={() => setCam(true)}><Icon name="camera" /></button>} />
        {cam ? <Camera onCode={seen} close={() => setCam(false)} /> : null}
        {at && at.counted !== null ? (
          <div className="counted-now" aria-live="polite"><Pic photo={at.photoId} art={at.art} /><span><strong>{title(at)}</strong><small>{at.code}, {num(at.expected)} in the system</small></span>
            <span className="tools"><button type="button" className="tool" aria-label="One less" onClick={() => { if (at.counted! > 0) { put(at.variantId, { counted: at.counted! - 1 }); send(at.variantId, { add: -1 }); } }}><Icon name="minus" /></button><b key={at.counted}>{num(at.counted)}</b><button type="button" className="tool" aria-label="One more" onClick={() => { put(at.variantId, { counted: at.counted! + 1 }); send(at.variantId, { add: 1 }); }}><Icon name="plus" /></button></span></div>
        ) : null}
        <Radios name="show" label="Show" value={show} onPick={(v) => { setShow(v as "all"); setMost(80); }} items={[{ value: "all", name: `All ${lines.length}` }, { value: "todo", name: `Not counted ${todo}` }, { value: "wrong", name: `Not right ${s.wrong}` }, { value: "right", name: `Right ${s.done - s.wrong}` }]} />
        <div className="sheet" ref={box}><table>
          <thead><tr><th>Product</th><th className="num">In the system</th><th className="num">Counted</th><th>Difference</th><th>Note</th></tr></thead>
          <tbody>{rows.map((l) => { const d = l.counted === null ? null : l.counted - l.expected; return (
            <tr key={l.variantId} aria-selected={l.variantId === now || undefined}>
              <td data-name="Product" data-title=""><Named name={[l.name, l.colour].filter(Boolean).join(", ")} small={[l.size ? `Size ${l.size}` : "", l.code].filter(Boolean).join(", ")} photo={l.photoId} art={l.art} /></td>
              <td className="num" data-name="In the system">{num(l.expected)}</td>
              <td className="num" data-name="Counted"><input key={l.counted ?? "none"} data-id={l.variantId} className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label={`Counted, ${title(l)}`} defaultValue={l.counted ?? ""} onFocus={(e) => e.target.select()} onChange={(e) => { e.target.value = e.target.value.replace(/[^\d]/g, ""); }} onBlur={(e) => write(l, e.target.value)}
                onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault(); const all = [...(box.current?.querySelectorAll<HTMLInputElement>("[data-id]") ?? [])], next = all[all.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)]; if (next) next.focus(); else e.currentTarget.blur(); }} /></td>
              <td data-name="Difference">{d === null ? <span className="soft">Not counted</span> : d ? <State is={d < 0 ? "late" : "due"}>{d > 0 ? "+" : "−"}{num(Math.abs(d))}</State> : <State>Right</State>}</td>
              <td data-name="Note">{d ? <input className="cell" style={{ width: "100%", minWidth: "10rem" }} aria-label={`Note, ${title(l)}`} placeholder="Why?" defaultValue={l.note} maxLength={200} onBlur={(e) => { if (e.target.value.trim() !== l.note) { put(l.variantId, { note: e.target.value.trim() }); send(l.variantId, { note: e.target.value.trim() }); } }} /> : null}</td>
            </tr>); })}</tbody>
        </table></div>
        {list.length > most ? <button type="button" className="btn btn-line btn-small more-rows" onClick={() => setMost((n) => n + 200)}>Show more, {num(list.length - most)} left</button> : null}
        {!rows.length ? <p className="soft">Nothing is in this list.</p> : null}
        {children}
      </div>
      <aside className="dark panel" aria-label={count.code}>
        <div><h2 className="title">{count.name}</h2><p className="soft">{count.code}, {started}</p></div>
        <div className="big-line"><strong>{num(s.done)}</strong> <span className="soft">of {many(lines.length, "size")} counted</span></div>
        <div className="tape"><i style={{ "--done": lines.length ? (s.done / lines.length) * 100 : 0 } as React.CSSProperties} /></div>
        <dl className="sums"><div><dt>Pieces counted</dt><dd>{num(s.pieces)}</dd></div><div><dt>More than expected</dt><dd>{s.more ? "+" : ""}{num(s.more)}</dd></div><div><dt>Less than expected</dt><dd>{num(s.less).replace("-", "−")}</dd></div><div className="grand"><dt>Value of the difference</dt><dd>{rs(s.value)}</dd></div></dl>
        {slow ? <Note icon="warn">No internet at the moment. {many(left, "piece")} will be saved as soon as it is back. Please keep this page open.</Note> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" disabled={!s.done || left > 0} onClick={() => setOpen(true)}>Finish the count<Icon name="check" /></button>
        </div>
        <Act action={stopCount.bind(null, count.id)} line wide ask="Everything that was counted here is given up. The stock stays as it is.">Give up this count</Act>
        <Note icon="clock">Bills can go on while you count. What is sold in between is taken into account. You can close this page and go on later.</Note>
      </aside>
      <Window open={open} close={() => setOpen(false)} title="Finish the count?" small={s.wrong ? `${many(s.wrong, "size")} will be corrected in the stock: ${num(s.more)} more, ${num(-s.less)} less.` : "Everything counted is right."}>
        {todo ? <><p>{many(todo, "size")} {todo === 1 ? "was" : "were"} not counted. What about {todo === 1 ? "it" : "them"}?</p><Radios name="missing" label="Not counted" value={missing} onPick={setMissing} items={[{ value: "leave", name: "Leave the stock as it is" }, { value: "zero", name: "Nothing is there, set to 0" }]} /></> : null}
        <div className="two-buttons"><button type="button" className="btn btn-line" onClick={() => setOpen(false)}>Go on counting</button><button type="button" className="btn" data-busy={busy || undefined} onClick={() => run(() => endCount({ id: count.id, missing: !!todo && missing === "zero" }), (r) => { if (r.ok) setOpen(false); else toast(r.error); })}>{busy ? <span className="gear" /> : null}Finish</button></div>
      </Window>
    </div>
  );
}
