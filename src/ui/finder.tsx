"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { rs } from "@/lib/format";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";
import { toast, useHint, useKeys } from "./form";
import { Icon, Pic, type IconName } from "./parts";
import { forWords, useScanner, write, type Box } from "./scanner";

export const titleOf = (x: { name: string; colour?: string }) => [x.name, x.colour].filter(Boolean).join(", ");
export async function askItems(q: string, signal: AbortSignal | undefined = AbortSignal.timeout?.(12000)): Promise<{ exact: boolean; items: Item[] }> {
  const r = await fetch(`/api/items?q=${encodeURIComponent(q)}`, { signal });
  if (r.status === 401) { location.href = "/login"; throw new Error("signed out"); }
  return r.json();
}
export const askProduct = async (id: number): Promise<Item[]> => (await (await fetch(`/api/items?product=${id}`)).json()).items;

export const askBuyers = (kind: "retail" | "wholesale") => async (q: string, signal: AbortSignal): Promise<Buyer[]> => {
  const r = await fetch(`/api/customers?kind=${kind}&q=${encodeURIComponent(q)}`, { signal });
  if (!r.ok) throw new Error("no answer");
  return r.json();
};

/** One field for everything: a scanner types the code and presses Enter, people type words. onPick gets the piece. */
export function ItemFinder({ onPick, hint = "Scan the tag, or type: oxford sky 40|Scan, or type: oxford 40", showCost, box, after, icon = "barcode", autoFocus, onEmptyKey, none, asked }: { onPick: (x: Item, scanned: boolean) => void; hint?: string; showCost?: boolean; box?: Ref<HTMLInputElement>; after?: ReactNode; icon?: IconName; autoFocus?: boolean; /** Keys while nothing is typed */ onEmptyKey?: (key: string) => boolean; /** Shown when nothing fits */ none?: ReactNode; /** A scan is asked for at the server, and what came of it */ asked?: (step: "start" | "found" | "none") => void }) {
  const [text, setText] = useState("");
  const [list, setList] = useState<Item[]>([]);
  const [at, setAt] = useState(0);
  const [state, setState] = useState<"idle" | "busy" | "none">("idle");
  const own = useRef<HTMLInputElement>(null);
  const ask = useRef<AbortController>(null);
  const last = useRef("");
  useKeys("F2", () => { own.current?.focus(); own.current?.select(); });
  useEffect(() => {
    if (!text.trim()) { setList([]); setState("idle"); return; }
    const wait = setTimeout(async () => {
      ask.current?.abort();
      const c = (ask.current = new AbortController());
      setState("busy");
      try {
        const r = await askItems(text, c.signal);
        if (c.signal.aborted) return;
        last.current = text;
        setList(r.items);
        // For selling, the first size that is there; for buying, simply the first
        setAt(showCost ? 0 : Math.max(0, r.items.findIndex((i) => i.stock > 0)));
        setState(r.items.length ? "idle" : "none");
      } catch { if (!c.signal.aborted) setState("none"); }
    }, 110);
    return () => clearTimeout(wait);
  }, [text]);
  const take = (x: Item, scanned = false) => {
    onPick(x, scanned);
    setText(""); setList([]);
    own.current?.focus();
  };
  const enter = async () => {
    const q = text.trim();
    if (!q) return;
    if (last.current === text && list[at]) return take(list[at], list.length === 1 && list[0].barcode === q);
    // A scanner is faster than the search: ask at once. The next code may be on its way into the field already, so the field is left alone.
    ask.current?.abort();
    setText("");
    asked?.("start");
    let found = false;
    try {
      const r = await askItems(q);
      if (r.exact || r.items.length === 1) { found = true; onPick(r.items[0], r.exact); }
      else if (r.items.length) { setText((now) => now || q); setList(r.items); } else toast(`Nothing found for ${q}`);
    } catch { toast(`No answer from the server for ${q}.`); setText((now) => now || q); }
    asked?.(found ? "found" : "none");
  };
  /** From the scanner, wherever the cursor stood. The next code may follow at once, so the field for scanning is ready again before the answer is here. */
  const scan = async (code: string, spot: Box | null, before: string) => {
    const words = !!spot && forWords(spot);
    ask.current?.abort();
    setText(""); setList([]); setState("idle");
    if (spot && !words) write(spot, before);
    own.current?.focus({ preventScroll: true });
    asked?.("start");
    let found = false;
    try {
      const r = await askItems(code);
      if (r.exact) { found = true; if (spot && words) write(spot, before); onPick(r.items[0], true); }
      // Not a piece of this shop: in a field for words the code was meant for the field
      else if (spot && words) { spot.focus(); spot.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); }
      else if (r.items.length) { setText((now) => now || code); setList(r.items); } else toast(`Nothing found for ${code}`);
    } catch { toast(`No answer from the server for ${code}.`); setText((now) => now || code); }
    asked?.(found ? "found" : "none");
  };
  useScanner(own, scan);
  return (
    <div className="combo">
      <div className="field field-small">
        <i>{state === "busy" ? <span className="gear" /> : <Icon name={icon} />}</i>
        <input ref={(el) => { own.current = el; if (typeof box === "function") box(el); else if (box) box.current = el; }} data-items data-scan role="combobox" aria-expanded={list.length > 0} aria-label="Find an item" placeholder={useHint(hint)} autoComplete="off" spellCheck={false} autoFocus={autoFocus} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (!text && onEmptyKey?.(e.key)) { e.preventDefault(); return; }
            if (e.key === "Enter") { e.preventDefault(); enter(); }
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(list.length - 1, a + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
            if (e.key === "Escape") { setText(""); setList([]); }
          }} />
        {after}
        <span className="key" style={{ marginRight: "1rem" }}>F2</span>
      </div>
      {list.length || state === "none" ? (
        <div className="options" role="listbox">
          {state === "none" ? <p className="soft" style={{ padding: "0.75rem 1rem" }}>Nothing fits. Try fewer letters.{none ? <> {none}</> : null}</p> : null}
          {list.map((x, i) => (
            <div key={x.id} role="option" aria-selected={i === at} ref={i === at ? (el) => { el?.scrollIntoView({ block: "nearest" }); } : undefined} onMouseDown={(e) => { e.preventDefault(); take(x); }}>
              <span className="named"><Pic photo={x.photoId} art={x.art} /><span><strong>{titleOf(x)}{x.size ? `, ${x.size}` : ""}</strong><small>{[x.code, x.stock > 0 ? `${x.stock} left` : "out of stock", ...(x.old ? ["old price"] : [])].join(", ")}</small></span></span>
              <span className="num">{rs(showCost ? x.cost : x.price)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Looks through the camera of a phone for the barcode on a tag */
export function Camera({ onCode, close }: { onCode: (code: string) => void; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [why, setWhy] = useState("");
  const tell = useRef(onCode);
  useEffect(() => { tell.current = onCode; });
  useEffect(() => {
    let off = false, stop = () => {};
    let last = "", when = 0;
    const found = (code: string) => {
      if (code === last && Date.now() - when < 1800) return;
      last = code; when = Date.now();
      navigator.vibrate?.(60);
      tell.current(code);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setWhy("The camera opens only on a safe address (https). In the cloud it works at once."); return; }
      try {
        const { BrowserMultiFormatOneDReader } = await import("@zxing/browser");
        if (off) return;
        const c = await new BrowserMultiFormatOneDReader().decodeFromConstraints({ video: { facingMode: "environment" } }, video.current!, (r) => { if (r) found(r.getText()); });
        stop = () => c.stop();
        if (off) stop();
      } catch (e) {
        setWhy((e as Error).name === "NotAllowedError" ? "Please allow the camera in the browser, then try again." : "No camera was found on this device.");
      }
    })();
    return () => { off = true; stop(); };
  }, []);
  return (
    <div className="cam">
      <video ref={video} muted playsInline />
      {why ? <p className="cam-why">{why}</p> : <><div className="frame"><div className="laser" /></div><p className="hint">Hold the price tag in the frame</p></>}
      <button type="button" className="tool cam-close" aria-label="Close the camera" onClick={close}><Icon name="close" /></button>
    </div>
  );
}
