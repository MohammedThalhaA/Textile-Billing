"use client";

import { useState } from "react";
import type { BillOff, Off } from "@/lib/bill";
import { addDays, money, plain, rs, toPaise } from "@/lib/format";
import { sizeSets } from "@/lib/rules";
import type { Done } from "@/lib/stop";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";

import { Field, Fields, Form, Hidden, Radios, Submit } from "@/ui/form";
import { Named, Note, Pic, Sums } from "@/ui/parts";
import { openMyShift } from "../cashier/actions";
import { quickCustomer } from "./actions";
import { listPrice, nameOf, rateOf, sizeOf, type CartLine, type Temp } from "./cart";

/* The insides of the small windows at the counter */
const ok: Done<never> = { ok: true };
const no = (error: string, field?: string): Done<never> => ({ ok: false, error, field });
const get = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export function SizePick({ items, now, pick, any }: { items: Item[]; now?: number; pick: (x: Item) => void; any?: boolean }) {
  const colours = [...new Set(items.map((i) => i.colour))];
  const [colour, setColour] = useState(items.find((i) => i.id === now)?.colour ?? items.find((i) => i.stock > 0)?.colour ?? colours[0]);
  const list = items.filter((i) => i.colour === colour), x = list[0];
  if (!x) return null;
  return (
    <>
      <div className="named"><Pic photo={x.photoId} art={x.art} style={{ width: "5.5rem", height: "5.5rem", borderRadius: "1.5rem" }} /><span><strong>{x.name}</strong><small>{x.code}, {money(list.find((i) => i.id === now)?.price ?? x.price)}</small></span></div>
      {colours.length > 1 ? <div className="picks">{colours.map((c) => <button key={c} type="button" className="pick" aria-pressed={c === colour} onClick={() => setColour(c)}>{c || "No colour"}</button>)}</div> : null}
      <div className="picks sizes-big">{list.map((i, n) => <button key={i.id} type="button" className="pick" data-first={i.stock > 0 && !list.slice(0, n).some((b) => b.stock > 0) ? "" : undefined} aria-pressed={i.id === now} disabled={i.stock <= 0 && !any} onClick={() => pick(i)}><b>{i.size || "One size"}</b><small>{list.some((o) => o !== i && o.size === i.size) ? `${rs(i.price)}, ` : ""}{i.stock > 0 ? i.stock : "Out"}</small></button>)}</div>
    </>
  );
}

export function OffForm({ before, now, max, free, use }: { before: number; now: BillOff | null; max: number; free: boolean; use: (x: BillOff | null) => void }) {
  const [kind, setKind] = useState<BillOff["kind"]>(now?.kind ?? "percent");
  const [text, setText] = useState(now ? (now.kind === "percent" ? String(now.value / 100) : plain(now.value)) : "");
  const value = kind === "percent" ? Math.round((Number(text) || 0) * 100) : (toPaise(text) ?? 0);
  const off = !text ? 0 : kind === "percent" ? Math.round((before * value) / 10000) : kind === "rupees" ? value : Math.max(0, before - value);
  const part = before ? (off / before) * 100 : 0;
  return (
    <Form action={async () => {
      if (text && (kind === "percent" ? !(value >= 0 && value <= 10000) : toPaise(text) === null)) return no(kind === "percent" ? "Write a number up to 100." : "Write only the amount, for example 200.", "value");
      if (off > before) return no("This is more than the bill.", "value");
      if (kind === "final" && value > before) return no(`The bill is only ${money(before)}.`, "value");
      use(off ? { kind, value } : null);
      return ok;
    }}>
      <Radios name="how" label="Kind of discount" value={kind} onPick={(k) => setKind(k as BillOff["kind"])} items={[{ value: "percent", name: "Percent" }, { value: "rupees", name: "Rupees" }, { value: "final", name: "Final amount" }]} />
      <Fields n={1}><Field label={kind === "percent" ? "Discount in percent" : kind === "rupees" ? "Discount ₹" : "The customer pays ₹"} name="value" inputMode="decimal" data-first="" value={text} onChange={(e) => setText(e.target.value)} /></Fields>
      <Sums rows={[["Before", money(before)], ["Discount", `${money(off)}, ${Math.round(part * 10) / 10}%`]]} grand={["To pay", money(before - off)]} />
      {!free && part > max / 100 ? <Note icon="lock">Above {max / 100}% a manager has to enter the PIN.</Note> : null}
      <Submit>Use it</Submit>
      {now ? <button type="button" className="btn btn-line btn-wide" onClick={() => use(null)}>No discount</button> : null}
    </Form>
  );
}

export function TempForm({ suppliers, name, add }: { suppliers: string[]; name?: string; add: (t: Temp, qty: number) => void }) {
  return (
    <Form action={async (f) => {
      const cost = toPaise(get(f, "cost")), price = toPaise(get(f, "price")), qty = Number(get(f, "qty"));
      if (!get(f, "name")) return no("Write what it is.", "name");
      if (!get(f, "supplier")) return no("From which supplier is it?", "supplier");
      if (!get(f, "invoice")) return no("Write the number of their bill. So it can be found later.", "invoice");
      if (!(qty >= 1) || !Number.isInteger(qty)) return no("Write how many pieces.", "qty");
      if (!cost) return no("Write what one piece costs.", "cost");
      if (!price) return no("Write the selling price.", "price");
      add({ name: get(f, "name"), size: get(f, "size"), supplier: get(f, "supplier"), invoice: get(f, "invoice"), cost, price }, qty);
      return ok;
    }}>
      <Fields>
        <Field label="Product name*" name="name" wide defaultValue={name} placeholder="Printed shirt" />
        <Field label="Supplier*" name="supplier" suggest={suppliers} />
        <Field label="Their bill number*" name="invoice" />
        <Field label="Size" name="size" suggest={[...new Set(Object.values(sizeSets).flat())]} />
        <Field label="Pieces*" name="qty" inputMode="numeric" defaultValue="1" />
        <Field label="Cost*" name="cost" inputMode="decimal" />
        <Field label="Selling price*" name="price" inputMode="decimal" />
      </Fields>
      <Submit>Add to the bill</Submit>
    </Form>
  );
}

/** Everything about one line: price, discount and note */
export function LineForm({ line, put, size }: { line: CartLine; put: (x: Partial<CartLine>) => void; size?: () => void }) {
  const [how, setHow] = useState<Off["kind"]>(line.off?.kind ?? "percent");
  const own = line.item?.offer ?? 0;
  const text = line.off ? (line.off.kind === "percent" ? String(line.off.value / 100) : plain(line.off.value)) : own ? String(own / 100) : "";
  return (
    <Form action={async (f) => {
      const price = toPaise(get(f, "price")), qty = Number(get(f, "qty")), t = get(f, "off"), v = how === "percent" ? Math.round(Number(t || 0) * 100) : toPaise(t);
      if (price === null || price < 0) return no("Write only the price, for example 1499.", "price");
      if (!(qty >= 1) || !Number.isInteger(qty)) return no("Write at least 1 piece.", "qty");
      if (v === null || !(v >= 0) || (how === "percent" && v > 10000)) return no("This discount does not work.", "off");
      if (how === "rupees" && v > price * qty) return no("The discount is more than the price.", "off");
      const same = how === "percent" ? v === own : !v && !own;
      put({ qty, price: price === listPrice(line) ? null : price, off: same ? null : { kind: how, value: v }, note: get(f, "note") });
      return ok;
    }}>
      <div className="line-row"><Named name={nameOf(line)} small={[line.item?.code ?? "Not in the list", sizeOf(line) && `size ${sizeOf(line)}`, line.item && `${line.item.stock} in stock`].filter(Boolean).join(", ")} photo={line.item?.photoId} art={line.item?.art ?? "shirt:sky"} />{size ? <button type="button" className="pick" onClick={size}>Other size</button> : null}</div>
      <Fields>
        <Field label="Price ₹" name="price" inputMode="decimal" defaultValue={plain(rateOf(line))} note={line.price !== null ? `In the list ${rs(listPrice(line))}` : line.item?.mrp ? `MRP ${rs(line.item.mrp)}` : undefined} />
        <Field label="Pieces" name="qty" inputMode="numeric" defaultValue={line.qty} />
        <Field label={how === "percent" ? "Discount %" : "Discount ₹, for all pieces"} name="off" inputMode="decimal" defaultValue={text} key={how} />
        <div className="under"><Radios name="how" label="Discount in" value={how} onPick={(k) => setHow(k as Off["kind"])} items={[{ value: "percent", name: "%" }, { value: "rupees", name: "₹" }]} /></div>
        <Field label="Note on the bill" name="note" defaultValue={line.note} wide />
      </Fields>
      <Submit icon="check">Use it</Submit>
    </Form>
  );
}

export function BuyerForm({ buyer, name, phone, done }: { buyer: Buyer | null; name: string; phone: string; done: (b: Buyer) => void }) {
  return (
    <Form action={quickCustomer} onDone={(b) => done(b as Buyer)}>
      <Hidden name="id" value={buyer?.id ?? ""} />
      <Fields>
        <Field label="Mobile number*" name="phone" inputMode="tel" defaultValue={buyer?.phone ?? phone} />
        <Field label="Name*" name="name" defaultValue={buyer?.name ?? name} />
        <Field label="Shirt size" name="shirt" defaultValue={buyer?.measures.Shirt} suggest={["38", "40", "42", "44", "M", "L", "XL"]} />
        <Field label="Waist" name="waist" defaultValue={buyer?.measures.Waist} suggest={sizeSets["Waist 28 to 38"]} />
        <Field label="Birthday" name="birthday" type="date" defaultValue={buyer?.birthday ?? ""} />
      </Fields>
      <Submit icon="check">Save and use</Submit>
    </Form>
  );
}

export function ShiftForm({ counters, counterId, done }: { counters: { id: number; name: string; busy: string }[]; counterId: number | null; done?: () => void }) {
  const free = counters.filter((c) => !c.busy);
  return (
    <Form action={openMyShift} onDone={done}>
      <Fields>
        <Field label="Opening cash ₹*" name="opening" inputMode="decimal" placeholder="1000" note="What lies in the drawer now" />
        <Field label="Counter*" name="counterId" defaultValue={free.find((c) => c.id === counterId)?.id ?? free[0]?.id} options={counters.map((c) => ({ value: c.id, name: c.busy ? `${c.name}, ${c.busy} is there` : c.name }))} />
        <Field label="Note" name="note" wide />
      </Fields>
      <Submit>Open the shift</Submit>
    </Form>
  );
}

export function LateForm({ now, today, use }: { now: { day: string; time: string; reason: string } | null; today: string; use: (x: { day: string; time: string; reason: string } | null) => void }) {
  return (
    <Form action={async (f) => {
      if (!get(f, "day")) return no("Choose the day.", "day");
      if (!get(f, "time")) return no("Write about what time it was.", "time");
      if (!get(f, "reason")) return no("Write why the bill comes late.", "reason");
      use({ day: get(f, "day"), time: get(f, "time"), reason: get(f, "reason") });
      return ok;
    }}>
      <Fields>
        <Field label="Day*" name="day" type="date" max={today} defaultValue={now?.day ?? addDays(today, -1)} />
        <Field label="Time*" name="time" type="time" defaultValue={now?.time ?? "20:00"} />
        <Field label="Reason*" name="reason" wide defaultValue={now?.reason} placeholder="Power cut at closing time" />
      </Fields>
      <Note icon="lock">Only a manager or the owner can add such a bill. It is marked as late, and its cash is not counted in the drawer of today.</Note>
      <Submit>Go on with the bill</Submit>
      {now ? <button type="button" className="btn btn-line btn-wide" onClick={() => use(null)}>Make it a bill of today</button> : null}
    </Form>
  );
}

export function PinForm({ text, go }: { text: string; go: (pin: string) => void }) {
  return (
    <Form clear action={async (f) => { const pin = get(f, "pin"); if (!/^\d{4,6}$/.test(pin)) return no("The PIN has 4 to 6 numbers.", "pin"); go(pin); return ok; }}>
      <Note icon="lock">{text}</Note>
      <Fields n={1}><Field label="PIN of a manager" name="pin" type="password" inputMode="numeric" autoComplete="off" className="pin-field" maxLength={6} /></Fields>
      <Submit icon="check">Agree</Submit>
    </Form>
  );
}
export function HoldForm({ label, go }: { label: string; go: (label: string) => void }) {
  return (
    <Form action={async (f) => { go(get(f, "label")); return ok; }}>
      <Fields n={1}><Field label="Whose bill is it?" name="label" defaultValue={label} placeholder="Vijay, trial room" maxLength={60} /></Fields>
      <Submit icon="pause">Put it on hold</Submit>
    </Form>
  );
}
