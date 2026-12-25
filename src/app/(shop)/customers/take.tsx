"use client";

import { useState } from "react";
import { oldestFirst } from "@/lib/bill";
import { money, plain, rs, showDay, toPaise } from "@/lib/format";
import { payModes, modeName } from "@/lib/rules";
import { fill, waLink } from "@/lib/wa";
import { Field, Fields, Form, Hidden, Submit } from "@/ui/form";
import { icons } from "@/ui/icons";
import { PrintIt } from "@/ui/print";
import { takeMoney, type Taken } from "./actions";

type OpenBill = { id: number; code: string; day: string; due: number };
/** Money from a customer. It goes to the chosen bill or the oldest one first, and what is too much is kept as advance. */
export function TakeMoney({ id, name, phone, due, bills: open, first, focus = true, today, shop, whats }: { id: number; name: string; phone: string; due: number; bills: OpenBill[]; first?: number; focus?: boolean; today: string; shop: string; whats: boolean }) {
  const chosen = open.find((b) => b.id === first), bills = chosen ? [chosen, ...open.filter((b) => b !== chosen)] : open;
  const [amount, setAmount] = useState(due ? plain(chosen?.due ?? due) : ""), [done, setDone] = useState<Taken | null>(null);
  if (done) {
    const text = fill("Hello {name}, we have received {amount} at {shop}. Receipt {code}.{rest} Thank you.", { name, amount: rs(done.amount), shop, code: done.code, rest: done.still ? ` Still open: ${rs(done.still)}.` : done.left ? ` ${rs(done.left)} is kept for you.` : "" });
    return (
      <div className="stack">
        <div className="done-line"><span className="dot"><Glyph name="check" /></span><div><strong>{rs(done.amount)} taken</strong><small>{done.code}, {modeName(done.mode)}. {done.still ? `${rs(done.still)} is still open.` : done.left ? `${rs(done.left)} is kept as advance.` : "Everything is paid."}</small></div></div>
        <div className="tools"><PrintIt url={`/print/receipt/${done.id}`}>Print the receipt</PrintIt>{whats ? <a className="btn btn-small btn-line" href={waLink(phone, text)} target="_blank" rel="noreferrer">Send it<Glyph name="chat" /></a> : null}</div>
        <button type="button" className="pick" onClick={() => { setDone(null); setAmount(done.still ? plain(done.still) : ""); }}>Take one more</button>
      </div>
    );
  }
  const n = toPaise(amount) ?? 0, { parts, left } = oldestFirst(bills, n), still = due - (n - left);
  return (
    <Form action={takeMoney as never} onDone={(d) => setDone(d as Taken)}>
      <Hidden name="customerId" value={id} /><Hidden name="billId" value={chosen?.id ?? ""} />
      <Fields>
        <Field label="Amount received ₹*" name="amount" inputMode="decimal" wide value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={focus} />
        <Field label="Paid by*" name="mode" defaultValue="cash" options={payModes.map((m) => ({ value: m, name: modeName(m) }))} />
        <Field label="Date*" name="day" type="date" defaultValue={today} max={today} />
        <Field label="Reference or UTR" name="ref" wide />
      </Fields>
      {parts.length ? (
        <div>
          <p className="soft share-head">{chosen ? (parts.length > 1 ? "This invoice first, then the oldest" : "For this invoice") : "The oldest bill first"}</p>
          <dl className="sums">{parts.map((p) => { const b = bills.find((x) => x.id === p.id)!; return <div key={p.id}><dt>{b.code}, {showDay(b.day)}, {rs(b.due)} open</dt><dd>{money(p.amount)}</dd></div>; })}</dl>
        </div>
      ) : null}
      {n > 0 && (left || due) ? <dl className="sums"><div className="grand"><dt>{left ? "Kept as advance" : "Still to pay"}</dt><dd>{rs(left || still)}</dd></div></dl> : null}
      <Submit foot icon="check" keys="F9">{n > 0 ? `Take ${rs(n)}` : "Take the payment"}</Submit>
    </Form>
  );
}
const Glyph = ({ name }: { name: "check" | "chat" }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
