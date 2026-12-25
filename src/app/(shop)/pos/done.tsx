"use client";

import { useEffect, useRef } from "react";
import { money, rs } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { fill, waLink } from "@/lib/wa";
import type { Sold } from "@/server/selling";
import { toast, useAct, wake } from "@/ui/form";
import { Icon } from "@/ui/parts";
import { printFrame } from "@/ui/print";
import { askPrinter } from "./actions";
import type { PosSet } from "./cart";

export type JustSold = Sold & { change: number; mode: string; lines: { name: string; total: number }[]; send: boolean; kept?: boolean; print?: string; title?: string; foot?: string };
/** After saving: the bill comes out of the printer, and the next customer can come */
export function DoneBox({ s, set, close, next: then = "Next bill" }: { s: JustSold; set: PosSet; close: () => void; next?: string }) {
  const box = useRef<HTMLDialogElement>(null), next = useRef<HTMLButtonElement>(null);
  const { busy, run } = useAct();
  const shut = () => { box.current?.close(); close(); wake(); };
  useEffect(() => { box.current?.showModal(); next.current?.focus({ preventScroll: true }); }, []);
  const text = fill(set.whatsapp.bill, { name: s.name || "", shop: set.shop, bill: s.code, amount: rs(s.total) }).replace("Hello ,", "Hello,") + (set.whatsapp.link ? `\n${typeof location === "undefined" ? "" : location.origin}/b/${s.token}` : "");
  const chat = set.modules.whatsapp && set.whatsapp.on && !!s.token, paper = s.print ?? `/print/bill/${s.id}`;
  return (
    <dialog ref={box} className="done-box" aria-label={`${s.title ?? "Bill"} ${s.code} is saved`} onClose={close} onKeyDown={(e) => {
      e.stopPropagation();
      // The next scan already belongs to the next bill
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") { shut(); toast(`${s.code} is saved.${s.change > 0 ? ` Give back ${rs(s.change)}.` : ""}`); }
    }}>
      <h2>{s.title ?? "Bill"} <span className="nowrap">{s.code}</span> is saved</h2>
      {s.change > 0 ? <p className="change">Give back <b>{rs(s.change)}</b></p> : s.giveBack ? <p className="change">{s.kept ? "Kept for the customer" : "Give back"} <b>{rs(s.giveBack)}</b></p> : null}
      <div className="slot" />
      <div className="clip">
        <div className="receipt cut-edge">
          <strong>{set.shop}</strong>
          {s.lines.slice(0, 6).map((l, i) => <div key={i}><span>{l.name}</span><span className="num">{money(l.total)}</span></div>)}
          {s.lines.length > 6 ? <div><span>and {s.lines.length - 6} more</span></div> : null}
          <div className="t"><span>{s.foot ?? (s.due ? "Total" : !s.toPay && s.giveBack ? "Nothing to pay" : `Paid, ${modeName(s.mode)}`)}</span><span>{money(s.toPay)}</span></div>
          {s.due ? <div><span>Still to pay</span><span className="num">{money(s.due)}</span></div> : null}
          {s.points !== null ? <div><span>Points now</span><span>{s.points}</span></div> : null}
        </div>
      </div>
      <div className="done-tools">
        {chat ? <a className={`btn btn-wide ${s.send ? "" : "btn-line"}`} href={waLink(s.phone, text)} target="_blank" rel="noreferrer">Send on WhatsApp<Icon name="chat" /></a> : null}
        <button type="button" className="btn btn-line btn-wide wide-only" onClick={() => { printFrame(`${paper}${paper.includes("?") ? "&" : "?"}auto=1`); toast("Printing"); }}>Print again<Icon name="print" /></button>
        {s.title ? null : <button type="button" className="btn btn-line btn-wide phone-only" data-busy={busy || undefined} onClick={() => run(() => askPrinter(s.id))}>Print at the counter<Icon name="print" /></button>}
        <button ref={next} type="button" className="btn btn-line btn-wide next" onClick={shut}>{then}<Icon name="right" /></button>
      </div>
    </dialog>
  );
}
