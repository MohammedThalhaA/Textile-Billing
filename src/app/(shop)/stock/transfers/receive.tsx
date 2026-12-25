"use client";

import { useRef, useState, type ReactNode } from "react";
import { many, num, plain, showTime } from "@/lib/format";
import { missingReasons } from "@/lib/rules";
import type { FullTransfer } from "@/server/transfers";
import { Field, Fields, toast, useAct, useKeys } from "@/ui/form";
import { Icon, Named, Note, State } from "@/ui/parts";
import { useScanner, write } from "@/ui/scanner";
import { receiveIt } from "./actions";
import { Way } from "./way";

type Line = FullTransfer["lines"][number];
const n = (s: string) => Number(s) || 0;
export function Receive({ tr, children }: { tr: FullTransfer; children: ReactNode }) {
  const { busy, run } = useAct();
  const [got, show] = useState<Record<number, string>>(() => Object.fromEntries(tr.lines.map((l) => [l.id, String(l.qty)])));
  // The next beep may come before the screen has shown the last one
  const live = useRef(got), setGot = (f: (o: typeof got) => typeof got) => show((live.current = f(live.current)));
  const [why, setWhy] = useState<Record<number, string>>({});
  const [prices, setPrices] = useState<Record<string, { cost: string; price: string; mrp: string }>>({});
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState("");
  const [bad, setBad] = useState("");
  const short = (l: Line) => Math.max(0, l.qty - n(got[l.id]));
  const sent = tr.lines.reduce((a, l) => a + l.qty, 0), came = tr.lines.reduce((a, l) => a + n(got[l.id]), 0);
  // New articles together with their sizes; other prices in another size stand on their own
  const keyOf = (l: Line) => [l.productId, l.colour, l.cost, l.price, l.mrp].join("|");
  const fresh = new Map<string, Line[]>();
  for (const l of tr.lines) if (l.place !== "here" && n(got[l.id]) > 0) fresh.set(keyOf(l), [...(fresh.get(keyOf(l)) ?? []), l]);
  const priceOf = (l: Line) => prices[keyOf(l)] ?? { cost: plain(l.cost), price: plain(l.price), mrp: plain(l.mrp) };
  const box = useRef<HTMLInputElement>(null), begun = useRef(false);
  const scan = (text = code) => {
    const c = text.trim().toLowerCase(), l = tr.lines.find((x) => x.barcode.toLowerCase() === c);
    setCode("");
    if (!c) return;
    if (!l) { toast(`${text} is not in this transfer`); return; }
    if (begun.current && n(live.current[l.id]) >= l.qty) { toast(`All ${l.qty} of ${[l.name, l.colour, l.size].filter(Boolean).join(", ")} are here already`); return; }
    // The first beep starts from nothing
    if (!begun.current) setGot(() => Object.fromEntries(tr.lines.map((x) => [x.id, "0"])));
    begun.current = true;
    setScanning(true);
    setGot((o) => ({ ...o, [l.id]: String(n(o[l.id]) + 1) }));
  };
  const store = () => {
    setBad("");
    if (busy) return;
    const none = tr.lines.find((l) => short(l) && !why[l.id]);
    if (none) { setBad(`${[none.name, none.colour, none.size].filter(Boolean).join(", ")}: ${many(short(none), "piece")} missing. Choose why.`); return; }
    run(() => receiveIt({ id: tr.id, lines: tr.lines.map((l) => ({ id: l.id, received: n(got[l.id]), reason: short(l) ? why[l.id] : "", ...(l.place === "here" ? {} : priceOf(l)) })) }), (r) => { if (!r.ok) setBad(r.error); });
  };
  useKeys("F9", store);
  // Also while the cursor stands in one of the numbers
  useScanner(box, (text, spot, before) => { if (spot) write(spot, before); box.current?.focus({ preventScroll: true }); scan(text); });
  return (
    <div className="desk">
      <div className="fields gap">
        {children}
        <div className="part-head"><h3 className="title">Receive {tr.code}</h3><span className="soft">Sent by {tr.shipper} from {tr.from}{tr.sentAt ? ` at ${showTime(tr.sentAt)}` : ""}</span></div>
        <div className="combo"><div className="field field-small"><i><Icon name="scan" /></i><input ref={box} data-scan aria-label="Scan the pieces" placeholder="To be sure, scan the pieces one after the other" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scan(); } }} /></div></div>
        <div className="sheet"><table>
          <thead><tr><th>Product</th><th>Size</th><th className="num">Sent</th><th className="num">Received</th><th>Missing, why?</th><th>Here already?</th></tr></thead>
          <tbody>{tr.lines.map((l) => (
            <tr key={l.id} data-on={scanning && n(got[l.id]) === l.qty ? "" : undefined}>
              <td data-name="Product" data-title=""><Named name={[l.name, l.colour].filter(Boolean).join(", ")} small={l.code} photo={l.photoId} art={l.art} /></td>
              <td data-name="Size">{l.size || "One size"}</td><td className="num" data-name="Sent">{num(l.qty)}</td>
              <td className="num" data-name="Received"><input className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label={`Received, ${l.name} ${l.colour} ${l.size}`} aria-invalid={short(l) || n(got[l.id]) > l.qty ? true : undefined} value={got[l.id]} onFocus={(e) => e.target.select()} onChange={(e) => setGot((o) => ({ ...o, [l.id]: e.target.value.replace(/[^\d]/g, "") }))} /></td>
              <td data-name="Missing, why?">{short(l) ? <select className="cell" style={{ width: "13rem" }} aria-label={`Why is ${l.name} ${l.size} missing`} value={why[l.id] ?? ""} onChange={(e) => setWhy((o) => ({ ...o, [l.id]: e.target.value }))}><option value="">{short(l)} missing, why?</option>{missingReasons.map((r) => <option key={r}>{r}</option>)}</select> : <span className="soft">All here</span>}</td>
              <td data-name="Here already?">{l.place === "here" ? <State>Yes, stock goes up</State> : <State is="due">{l.place === "size" ? "New size here" : "New here"}</State>}</td>
            </tr>))}</tbody>
        </table></div>
      </div>
      <aside className="dark panel" aria-label="Receive">
        <Way at={3} />
        {[...fresh].map(([key, list]) => { const l = list[0], x = priceOf(l), put = (k: "cost" | "price" | "mrp") => (e: { target: { value: string } }) => setPrices((o) => ({ ...o, [key]: { ...x, [k]: e.target.value } })); return (
          <div key={key} className="fields">
            <div><h2 className="title">New in this branch</h2><p className="soft">{[l.name, l.colour].filter(Boolean).join(", ")}{l.size ? `, ${list.map((s) => s.size).join(", ")}` : ""}. Please look at the prices before it is added.</p></div>
            <Fields n={3}><Field label="Cost" inputMode="decimal" value={x.cost} onChange={put("cost")} /><Field label="Selling*" inputMode="decimal" value={x.price} onChange={put("price")} /><Field label="MRP" inputMode="decimal" value={x.mrp} onChange={put("mrp")} /></Fields>
          </div>); })}
        <dl className="sums"><div><dt>Sent</dt><dd>{num(sent)}</dd></div><div><dt>Missing</dt><dd>{num(Math.max(0, sent - came))}</dd></div><div className="grand"><dt>Received</dt><dd>{num(came)}</dd></div></dl>
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        <div className="panel-end">
          <button type="button" className="btn btn-wide" data-busy={busy || undefined} onClick={store}>{busy ? <span className="gear" /> : null}Receive {many(came, "piece")}<span className="key">F9</span></button>
        </div>
        <Note icon="tag">Products that are here already keep their own prices. Only the stock goes up.</Note>
      </aside>
    </div>
  );
}
