"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HeldRow } from "@/app/api/held/route";
import { nearOffers, type LiveOffer, type Near } from "@/lib/bill";
import { many, money, plain, rs, showDay, showTime, toPaise } from "@/lib/format";
import { modeName, payModes } from "@/lib/rules";
import { Qr, upiLink } from "@/lib/qr";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";
import type { Quick } from "@/server/quick";
import type { Done } from "@/lib/stop";
import { askBuyers, askItems, askProduct, Camera, ItemFinder } from "@/ui/finder";
import { Switch, toast, useAct, useKeys, Window } from "@/ui/form";
import { useKept } from "@/ui/kept";
import { Face, Icon, Named, Pic, Roll } from "@/ui/parts";
import { printFrame } from "@/ui/print";
import { useFound } from "@/ui/scanner";
import { tellSecond } from "@/ui/second";
import { Back, MenuButton } from "@/ui/side";
import { holdBill, saveBill, takeHeld } from "./actions";
import { afterSaving, dueOf, likely, nameOf, newCart, newLine, rateOf, saleLines, sizeOf, tidy, toSale, withItem, type Box, type Cart, type CartLine, type Due, type PosSet } from "./cart";
import { DoneBox, type JustSold } from "./done";
import { BuyerForm, HoldForm, LateForm, LineForm, OffForm, PinForm, ShiftForm, SizePick, TempForm } from "./windows";

type Props = {
  place: string; boss: boolean; free: boolean; set: PosSet; offers: LiveOffer[]; quick: Quick[]; cats: { id: number; name: string }[]; suppliers: string[]; counters: { id: number; name: string; busy: string }[]; counterId: number | null; counter: string;
  shift: { no: number; since: string } | null; can: { people: boolean; back: boolean; screen: boolean; leave: boolean }; today: string;
};
type Win = null | "hold" | "off" | "temp" | "buyer" | "shift" | "late" | { pin: string; how: How } | { sizes: Item[]; line?: string } | { line: string };
type How = "print" | "plain";

export function Counter(p: Props) {
  const { set, offers } = p;
  const router = useRouter();
  const [box, setBox, , ready] = useKept<Box>(`pos-${p.place}`, { at: 0, carts: [newCart()] });
  const at = Math.min(box.at, box.carts.length - 1), kept = box.carts[at], cart = useMemo(() => tidy(kept), [kept]);
  const [sel, setSel] = useState("");
  const [win, setWin] = useState<Win>(null);
  const [held, setHeld] = useState<HeldRow[]>([]);
  const [view, setView] = useState<"cart" | "pay">("cart");
  const [cam, setCam] = useState(false);
  const [just, setJust] = useState<{ item: Item; sizes: Item[] } | null>(null);
  const [sold, setSold] = useState<JustSold | null>(null);
  const [bad, setBad] = useState("");
  const [printer, setPrinter] = useState(false);
  const [quick, setQuick] = useState({ cat: 0, list: p.quick });
  const finder = useRef<HTMLInputElement>(null), person = useRef<HTMLInputElement>(null);
  const { busy, run } = useAct();
  const due = useMemo(() => dueOf(cart, offers, set), [cart, offers, set]);
  const near = useMemo(() => nearOffers(saleLines(cart), due.lines.map((l) => l.total), offers).slice(0, 2), [cart, due, offers]);
  const line = win && typeof win === "object" && "line" in win && !("sizes" in win) ? cart.lines.find((l) => l.key === win.line) : undefined;

  /* The bill that is on its way to the server cannot change any more. What is scanned meanwhile waits for the next one. */
  const away = useRef(""), came = useRef<Item[]>([]), front = useRef(cart.key);
  useEffect(() => { front.current = cart.key; });
  const locked = useCallback(() => !!away.current && away.current === front.current, []);
  /* Scans that are still looked up: a bill waits for them before it is saved */
  const [asking, setAsking] = useState(0), [later, setLater] = useState<How | "counter" | null>(null);
  const asked = useCallback((step: "start" | "found" | "none") => { setAsking((n) => n + (step === "start" ? 1 : -1)); if (step === "none") setLater(null); }, []);

  const put = useCallback((x: Partial<Cart> | ((c: Cart) => Partial<Cart>)) => { if (locked()) return; setBad(""); setBox((b) => ({ ...b, carts: b.carts.map((c, i) => (i === Math.min(b.at, b.carts.length - 1) ? { ...c, ...(typeof x === "function" ? x(c) : x) } : c)) })); }, [setBox, locked]);
  const putLine = (key: string, x: Partial<CartLine>) => put((c) => ({ lines: c.lines.map((l) => (l.key === key ? { ...l, ...x } : l)) }));
  const drop = (key: string) => put((c) => ({ lines: c.lines.filter((l) => l.key !== key) }));
  const shut = () => { setWin(null); setTimeout(() => finder.current?.focus({ preventScroll: true }), 30); };

  /* ---------- Items ---------- */
  const add = useCallback((x: Item) => {
    if (locked()) { came.current.push(x); return; }
    const line = newLine(x);
    let key = line.key;
    put((c) => { const r = withItem(c, x, line); key = r.key; return r.cart; });
    setTimeout(() => setSel(key), 0);
  }, [put, locked]);
  /** From the camera */
  const scan = async (code: string) => {
    let item: Item | undefined;
    asked("start");
    try {
      const r = await askItems(code);
      if (r.exact) add((item = r.items[0])); else toast(`Nothing found for ${code}`);
    } catch { toast(`No answer from the server for ${code}.`); }
    asked(item ? "found" : "none");
    if (item) try { const { colour, productId } = item, all = await askProduct(productId); setJust({ item, sizes: all.filter((i) => i.colour === colour) }); } catch {}
  };
  const fromQuick = async (x: Quick) => {
    try {
      const all = await askProduct(x.id);
      if (all.length === 1) add(all[0]); else setWin({ sizes: all });
    } catch { toast("No answer from the server."); }
  };
  const otherSize = async (l: CartLine) => { if (l.item) setWin({ sizes: await askProduct(l.item.productId), line: l.key }); };
  /** Prices and stock as they are now */
  const fresh = useCallback(async (c: Cart) => {
    const ids = [...new Set(c.lines.flatMap((l) => (l.item ? [l.item.id] : [])))];
    if (!ids.length) return;
    try {
      const { items } = (await (await fetch(`/api/items?ids=${ids.join(",")}`)).json()) as { items: Item[] };
      setBox((b) => ({ ...b, carts: b.carts.map((k) => (k.key === c.key ? { ...k, lines: k.lines.filter((l) => !l.item || items.some((i) => i.id === l.item!.id)).map((l) => (l.item ? { ...l, item: items.find((i) => i.id === l.item!.id)! } : l)) } : k)) }));
    } catch {}
  }, [setBox]);
  const first = useRef(true);
  useEffect(() => { if (ready && first.current) { first.current = false; box.carts.forEach(fresh); } }, [ready, box.carts, fresh]);

  /* ---------- Bills on hold, and phones that want to print ---------- */
  const look = useCallback(async () => {
    if (document.hidden) return;
    try {
      const r = await fetch(`/api/held${printer ? "?printer=1" : ""}`);
      if (!r.ok) return;
      const x = (await r.json()) as { held: HeldRow[]; prints: number[] };
      setHeld(x.held);
      for (const id of x.prints) { printFrame(`/print/bill/${id}?auto=1`); toast("A bill from a phone is printing"); await new Promise((ok) => setTimeout(ok, 2500)); }
    } catch {}
  }, [printer]);
  useEffect(() => { setPrinter(localStorage.getItem("ffb-printer") === "on"); }, []);
  useEffect(() => { look(); const i = setInterval(look, 5000); return () => clearInterval(i); }, [look]);
  const hold = (label: string, phone = false) => send(cart, () => holdBill({ label: label || cart.buyer?.name || cart.name, cart: { ...cart }, pieces: due.pieces, total: due.toPay, phone }), (r) => { if (!r.ok) { setBad(r.error); return; } look(); });
  /** From the phone to the big screen, where somebody else goes on with it */
  const toCounter = () => (asking ? setLater("counter") : cart.lines.length ? hold("", true) : toast("Add an item first."));
  const take = (id: number) => run(() => takeHeld(id), (r) => {
    if (!r.ok) { toast(r.error); look(); return; }
    const c = { ...newCart(), ...(r.data as Cart) };
    setBox((b) => { const empty = !b.carts[Math.min(b.at, b.carts.length - 1)].lines.length; const carts = empty ? b.carts.map((k, i) => (i === Math.min(b.at, b.carts.length - 1) ? c : k)) : [...b.carts, c]; return { carts, at: empty ? b.at : carts.length - 1 }; });
    fresh(c); look();
  });
  const clean = () => { setView("cart"); setCam(false); setJust(null); setSel(""); };
  const throwAway = () => { if (locked()) return; setBox((b) => afterSaving(b, cart.key, true, [], cart.send)); clean(); };
  /** Sends a bill off, once. When it is saved, it leaves the counter. */
  const send = <T,>(c: Cart, work: () => Promise<Done<T>>, answer: (r: Done<T>) => void) => {
    if (away.current) return;
    away.current = c.key;
    run(work, (r) => {
      const late = came.current;
      away.current = "";
      came.current = [];
      if (r.ok || late.length) setBox((b) => afterSaving(b, c.key, r.ok, late, c.send));
      if (r.ok) clean();
      answer(r);
    });
  };

  /* ---------- Saving ---------- */
  const go = (how: How, pin?: string, more: Partial<Cart> = {}) => {
    if (away.current) return;
    // The last piece is still looked up: it belongs to this bill
    if (asking) { setLater(how); return; }
    const c = { ...cart, ...more }, d = dueOf(c, offers, set);
    if (!c.lines.length) { setBad("Add an item first."); finder.current?.focus(); return; }
    if (set.rules.needShift && !p.shift && !c.late) { setWin("shift"); return; }
    const given = c.mode === "cash" ? (toPaise(c.given) ?? 0) : 0;
    if (given && given < d.now) { setBad(`The customer gave ${rs(given)}, but ${rs(d.now)} is to pay.`); return; }
    if (c !== cart) put(more);
    setBad("");
    send(c, () => saveBill(toSale(c, d), pin), (r) => {
      if (!r.ok) {
        if (r.ask === "pin") { setWin({ pin: r.error, how }); return; }
        if (r.ask === "shift") setWin("shift");
        if (r.ask === "fresh") { fresh(c); router.refresh(); }
        if (r.ask === "customer") person.current?.focus();
        setBad(r.error);
        return;
      }
      if (how === "print") printFrame(`/print/bill/${r.data!.id}?auto=1`);
      const change = given ? given - d.now : 0;
      setSold({ ...r.data!, change, mode: c.mode, lines: [...c.lines.map((l, i) => ({ name: nameOf(l), total: d.lines[i].total })), ...(c.back?.lines ?? []).map((l) => ({ name: `${l.name}, came back`, total: -l.value }))], send: c.send, kept: c.rest === "advance" });
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (later && !asking) { setLater(null); if (later === "counter") toCounter(); else go(later); } }, [later, asking]);

  /* ---------- The second screen ---------- */
  const askUpi = cart.mode === "upi" ? due.now : 0;
  const upi = askUpi > 0 && set.pay.upi ? upiLink(set.pay, set.shop, askUpi) : "";
  useEffect(() => {
    if (!ready || !p.can.screen) return;
    tellSecond({
      counter: p.counter, name: (sold ? sold.name : cart.buyer?.name ?? cart.name).split(" ")[0], points: cart.buyer && set.points.on ? cart.buyer.points : null, earn: due.earn, toPay: due.now, less: due.lineOff + due.offerOff + due.billOff + due.pointsOff, upi, done: sold ? { total: sold.toPay, change: sold.change } : null,
      lines: [...cart.lines.map((l, i) => ({ name: nameOf(l), small: [sizeOf(l) && `Size ${sizeOf(l)}`, l.qty > 1 ? `${l.qty} pieces` : ""].filter(Boolean).join(", "), art: l.item?.art ?? "shirt:sky", photoId: l.item?.photoId ?? null, total: due.lines[i]?.total ?? 0 })), ...(cart.back?.lines ?? []).map((l) => ({ name: l.name, small: "Came back", art: l.art, photoId: l.photoId, total: -l.value }))],
    });
  }, [ready, cart, due, upi, sold, p.counter, p.can.screen, set.points.on]);

  /* ---------- Keys ---------- */
  useKeys("F3", () => person.current?.focus());
  useKeys("F4", () => cart.lines.length && setWin("off"));
  useKeys("F6", () => p.can.back && router.push("/pos/return"));
  useKeys("F8", () => cart.lines.length && setWin("hold"));
  useKeys("F9", () => go("print"));
  const emptyKey = (k: string) => {
    const i = cart.lines.findIndex((l) => l.key === sel), l = cart.lines[i];
    if (k === "ArrowDown" || k === "ArrowUp") { const n = cart.lines[Math.max(0, Math.min(cart.lines.length - 1, i + (k === "ArrowDown" ? 1 : -1)))]; if (n) setSel(n.key); return true; }
    if (!l) return false;
    if (k === "+") { putLine(l.key, { qty: l.qty + 1 }); return true; }
    if (k === "-") { if (l.qty > 1) putLine(l.key, { qty: l.qty - 1 }); return true; }
    if (k === "Delete") { drop(l.key); setSel(cart.lines[i + 1]?.key ?? cart.lines[i - 1]?.key ?? ""); return true; }
    return false;
  };

  const tabs = box.carts.map((c, i) => ({ c, i, n: c.lines.reduce((a, l) => a + l.qty, 0) }));
  const cut = (l: CartLine) => (l.off?.kind === "percent" ? String(l.off.value / 100) : l.item?.offer ? String(l.item.offer / 100) : "");
  const small = (l: CartLine) => {
    if (l.temp) return { text: `Before its stock: ${l.temp.supplier}, ${l.temp.invoice}`, hot: true };
    const x = l.item!;
    if (l.qty > x.stock && !set.rules.sellZero) return { text: x.stock > 0 ? `Only ${x.stock} left` : "Out of stock", hot: true };
    return { text: [x.fit, x.code, `${x.stock} left`, l.price !== null && `list ${rs(x.price)}`].filter(Boolean).join(", "), hot: l.price !== null };
  };
  const pickCat = async (cat: number) => { setQuick({ cat, list: [] }); try { const r = await fetch(`/api/quick${cat ? `?category=${cat}` : ""}`); setQuick({ cat, list: await r.json() }); } catch {} };

  const sending = busy || !!later;
  const rows = (
    <Rows cart={cart} due={due} />
  );
  const buyerField = (box?: boolean) => <BuyerField key={`${cart.key}-${box ? 1 : 0}`} cart={cart} put={put} edit={p.can.people && set.modules.customers ? () => setWin("buyer") : undefined} box={box ? person : undefined} points={set.points.on} />;
  const pay = <PayPart cart={cart} due={due} put={put} set={set} upi={upi} />;

  return (
    <main className="screen pos" data-pace="work" data-view={view} data-saving={sending || undefined}>
      <h1 className="hidden-text">POS counter</h1>
      <div className="screen-head">
        <MenuButton />
        {p.can.leave ? <Back /> : null}
        <div className="bill-tabs" role="tablist" aria-label="Open bills">
          {tabs.map(({ c, i, n }) => (
            <button key={c.key} type="button" role="tab" aria-selected={i === at} className="bill-tab" aria-current={i === at || undefined} onClick={() => { setBox((b) => ({ ...b, at: i })); setBad(""); }}>
              {c.buyer?.name ?? (c.name || (tabs.length > 1 ? `Bill ${i + 1}` : "New bill"))} <small>{many(n, "item")}</small>
            </button>
          ))}
          {held.map((h) => <button key={`h${h.id}`} type="button" className={`bill-tab ${h.phone ? "from-phone" : ""}`} title={`${h.who}, ${showTime(h.at)}, ${rs(h.total)}`} onClick={() => take(h.id)}><Icon name={h.phone ? "phone" : "hanger"} w={2.2} />{h.label} <small>{many(h.pieces, "item")}</small></button>)}
          <button type="button" className="tool" aria-label="Open another bill" title="Open another bill" onClick={() => { setBox((b) => ({ carts: [...b.carts, newCart(cart.send)], at: b.carts.length })); finder.current?.focus(); }}><Icon name="plus" /></button>
          {tabs.length > 1 ? <button type="button" className="tool" aria-label="Throw this bill away" title="Throw this bill away" onClick={throwAway}><Icon name="trash" /></button> : null}
        </div>
        <div className="tools wide-only">
          <button type="button" className="tool" aria-pressed={printer} aria-label="This computer prints the bills of phones" title={`This computer prints the bills of phones: ${printer ? "on" : "off"}`} onClick={() => { const on = !printer; setPrinter(on); localStorage.setItem("ffb-printer", on ? "on" : "off"); toast(on ? "Bills from phones are printed here now." : "Bills from phones are not printed here any more."); }}><Icon name="print" /></button>
          {p.can.screen ? <a className="tool" href="/customer-screen" target="ffb-second" aria-label="Open the screen for the customer" title="Open the screen for the customer"><Icon name="eye" /></a> : null}
          {p.boss ? <button type="button" className="btn btn-line btn-small" onClick={() => setWin("late")}>Late bill<Icon name="clock" /></button> : null}
          <button type="button" className="btn btn-line btn-small" onClick={() => cart.lines.length ? setWin("hold") : toast("Add an item first.")}>Hold bill <span className="key">F8</span></button>
          {p.can.back ? <Link className="btn btn-line btn-small" href="/pos/return">Return or exchange <span className="key">F6</span></Link> : null}
        </div>
      </div>
      {cart.late ? <p className="note"><Icon name="clock" /><span>This is a late bill for {showDay(cart.late.day)}, {cart.late.time}. <button type="button" className="link" onClick={() => setWin("late")}>Change</button></span></p> : null}
      <div className="desk">
        <div className="fields gap cart-side">
          {cam ? <Camera onCode={scan} close={() => setCam(false)} /> : null}
          {cam && just ? <div className="just"><Pic photo={just.item.photoId} art={just.item.art} /><div><strong>{[just.item.name, just.item.colour].filter(Boolean).join(", ")}</strong><small className="soft">{money(just.item.price)}, {just.item.stock} left in {just.item.size || "stock"}</small></div>
            <div className="sizes">{just.sizes.map((z) => <button key={z.id} type="button" className="size" aria-pressed={z.id === just.item.id} disabled={z.stock <= 0} onClick={() => { const l = cart.lines.findLast((k) => k.item?.id === just.item.id); if (l) putLine(l.key, { item: z }); setJust({ ...just, item: z }); }}>{z.size || "One"}{just.sizes.some((o) => o !== z && o.size === z.size) ? ` ${rs(z.price)}` : ""}</button>)}</div></div> : null}
          <ItemFinder box={finder} autoFocus onPick={add} asked={asked} onEmptyKey={emptyKey} none={<button type="button" className="link" onMouseDown={(e) => { e.preventDefault(); setWin("temp"); }}>Not in the list?</button>} after={<button type="button" className="btn scan-btn phone-only" aria-label="Scan with the camera" onClick={() => { setCam(!cam); setJust(null); }}><Icon name="scan" /></button>} />
          <div className="phone-only">{buyerField()}</div>
          {cart.lines.length || cart.back ? (
            <>
              <div className="sheet wide-only">
                <table>
                  <thead><tr><th>Item</th><th>Size</th><th className="num">Pieces</th><th className="num">Price</th><th className="num">Discount</th><th className="num">Amount</th><th aria-label="Remove" /></tr></thead>
                  <tbody>
                    {cart.lines.map((l, i) => {
                      const s = small(l);
                      return (
                        <tr key={l.key} aria-selected={l.key === sel || undefined} onClick={() => setSel(l.key)}>
                          <td><button type="button" className="named plain" onClick={() => setWin({ line: l.key })} title="Price, discount and note"><Pic photo={l.item?.photoId} art={l.item?.art} /><span><strong>{nameOf(l)}</strong><small className={s.hot ? "minus" : undefined}>{s.text}</small></span></button></td>
                          <td>{l.item && sizeOf(l) ? <button type="button" className="cell pick-cell" aria-label={`Size of ${nameOf(l)}`} onClick={() => otherSize(l)}>{sizeOf(l)}<Icon name="chev" /></button> : sizeOf(l)}</td>
                          <td className="num"><Count value={l.qty} label={`Pieces of ${nameOf(l)}`} put={(qty) => putLine(l.key, { qty })} /></td>
                          <td className="num"><button type="button" className="plain" onClick={() => setWin({ line: l.key })}>{money(rateOf(l))}</button></td>
                          <td className="num">{l.off?.kind === "rupees" ? <button type="button" className="plain" onClick={() => setWin({ line: l.key })}>{money(l.off.value)}</button> : <span className="percent"><Percent value={cut(l)} label={`Discount in percent for ${nameOf(l)}`} put={(v) => putLine(l.key, { off: v === (l.item?.offer ?? 0) ? null : { kind: "percent", value: v } })} /><span className="soft">%</span></span>}</td>
                          <td className="num strong">{money(due.lines[i]?.total ?? 0)}</td>
                          <td className="num"><span className="tools end"><button type="button" className="tool" aria-label={`Take out ${nameOf(l)}`} onClick={() => { drop(l.key); finder.current?.focus(); }}><Icon name="close" /></button></span></td>
                        </tr>
                      );
                    })}
                    {cart.back?.lines.map((l, i) => (
                      <tr key={`b${l.lineId}`}>
                        <td><div className="named"><Pic photo={l.photoId} art={l.art} /><span><strong>{l.name}</strong><small className="minus">Came back from bill {cart.back!.code}</small></span></div></td><td>{l.size}</td><td className="num">{l.qty}</td><td /><td />
                        <td className="num strong minus">{money(-l.value)}</td>
                        <td className="num">{i === 0 ? <button type="button" className="tool" aria-label="Take out what came back" onClick={() => put({ back: null })}><Icon name="close" /></button> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="p-lines phone-only">
                {cart.lines.map((l, i) => {
                  const s = small(l);
                  return (
                    <li key={l.key}>
                      <button type="button" className="named plain" onClick={() => setWin({ line: l.key })}><Pic photo={l.item?.photoId} art={l.item?.art} /><span><strong>{nameOf(l)}</strong><small>{[sizeOf(l) && `Size ${sizeOf(l)}`, money(rateOf(l)), due.lines[i]?.off ? `less ${rs(due.lines[i].off)}` : ""].filter(Boolean).join(", ")}</small>{s.hot ? <small className="minus">{s.text}</small> : null}</span></button>
                      <b className="num">{money(due.lines[i]?.total ?? 0)}</b>
                      <div className="step"><button type="button" className="tool" aria-label={`One less of ${nameOf(l)}`} onClick={() => (l.qty > 1 ? putLine(l.key, { qty: l.qty - 1 }) : drop(l.key))}><Icon name={l.qty > 1 ? "minus" : "trash"} /></button><b>{l.qty}</b><button type="button" className="tool" aria-label={`One more of ${nameOf(l)}`} onClick={() => putLine(l.key, { qty: l.qty + 1 })}><Icon name="plus" /></button></div>
                    </li>
                  );
                })}
                {cart.back?.lines.map((l) => <li key={`b${l.lineId}`}><div className="named"><Pic photo={l.photoId} art={l.art} /><span><strong>{l.name}</strong><small className="minus">Came back from {cart.back!.code}</small></span></div><b className="num minus">{money(-l.value)}</b></li>)}
              </ul>
            </>
          ) : <div className="empty pos-empty"><span className="empty-mark"><Icon name="barcode" /></span><h2 className="title">Scan the first piece</h2><p>Or type some letters of the name, the article number or the size.</p></div>}
          {near.length ? <div className="near" role="status">{near.map((n) => <p key={n.id}><Icon name="gift" /><span>{nearWords(n)}: <strong>{n.name}</strong></span></p>)}</div> : null}
          <div className="line-row">
            <div className="tools">
              {cart.lines.length ? <button type="button" className="pick" onClick={() => setWin("off")}>{cart.billOff ? "Change the discount" : "Discount on the bill"}<span className="key">F4</span></button> : null}
              <button type="button" className="pick" onClick={() => setWin("temp")}>Not in the list</button>
              {cart.lines.length ? <button type="button" className="pick" onClick={() => { put(newCart(cart.send)); finder.current?.focus(); }}>Empty the bill</button> : null}
              <span className="phone-only tools">{cart.lines.length ? <button type="button" className="pick" onClick={() => setWin("hold")}>Hold</button> : null}{p.can.back ? <Link className="pick" href="/pos/return">Return</Link> : null}{p.boss ? <button type="button" className="pick" onClick={() => setWin("late")}>Late bill</button> : null}</span>
            </div>
          </div>
          <div>
            <div className="part-head"><h3 className="title">Quick add</h3><div className="picks quick-cats">{[{ id: 0, name: "Sold most" }, ...p.cats].map((c) => <button key={c.id} type="button" className="pick" aria-pressed={quick.cat === c.id} onClick={() => pickCat(c.id)}>{c.name}</button>)}</div></div>
            {quick.list.length ? <div className="rail quick">{quick.list.map((x) => <button key={x.id} type="button" className="piece" onClick={() => fromQuick(x)}><Pic photo={x.photoId} art={x.art} hang /><strong>{x.name}</strong><small>{rs(x.price)}</small></button>)}</div> : <p className="soft">Nothing in stock here.</p>}
          </div>
        </div>
        <aside className="dark panel wide-only" aria-label="Total">
          {buyerField(true)}
          {rows}
          {pay}
          <div className="panel-end">
            {bad ? <p className="bad" role="alert">{bad}</p> : null}
            <button type="button" className="btn btn-wide" data-busy={sending || undefined} onClick={() => go("print")}>{sending ? <span className="gear" /> : null}Save and print<Icon name="print" /><span className="key">F9</span></button>
            <button type="button" className="link center" onClick={() => go("plain")}>Save without paper</button>
          </div>
        </aside>
      </div>

      <section className="phone-pay phone-only" aria-label="Get paid">
        <header><button type="button" className="tool" aria-label="Back to the bill" onClick={() => setView("cart")}><Icon name="left" /></button><h2>Get paid</h2></header>
        <p className="soft">{cart.buyer?.name || cart.name || "Walk-in"}, {many(due.pieces, "item")}</p>
        <p className="big"><Roll>{money(due.now)}</Roll></p>
        {pay}
        <details><summary>How it is counted</summary>{rows}</details>
      </section>
      <div className="dock dark phone-only">
        {bad ? <p className="bad" role="alert">{bad}</p> : null}
        {view === "cart" ? (
          <>
            <div className="grand-row"><span className="soft">{cart.buyer?.name || cart.name || "Walk-in"}<br />{many(due.pieces, "item")}</span><b><Roll>{money(due.toPay)}</Roll></b></div>
            <div className="two-buttons"><button type="button" className="btn btn-line" onClick={toCounter}>To counter</button><button type="button" className="btn" onClick={() => { if (!cart.lines.length) { toast("Add an item first."); return; } setCam(false); setView("pay"); scrollTo(0, 0); }}>Get paid</button></div>
          </>
        ) : <button type="button" className="btn btn-wide" data-busy={sending || undefined} onClick={() => go("plain")}>{sending ? <span className="gear" /> : null}Payment received<Icon name="check" /></button>}
      </div>

      <Window open={win === "off"} close={shut} title="Discount on the bill"><OffForm before={due.gross - due.lineOff - due.offerOff - due.pointsOff + due.charges} now={cart.billOff} max={set.rules.maxDiscount} free={p.free} use={(billOff) => { put({ billOff }); shut(); }} /></Window>
      <Window open={win === "temp"} close={shut} title="Product not in the list" small="For goods that came today and are not in the stock yet."><TempForm suppliers={p.suppliers} add={(t, qty) => { put((c) => ({ lines: [...c.lines, { ...newLine(null, t), qty }] })); shut(); }} /></Window>
      <Window open={win === "buyer"} close={shut} title={cart.buyer ? "Change the customer" : "New customer"}><BuyerForm buyer={cart.buyer} name={cart.name} phone={cart.phone} done={(buyer) => { put({ buyer, name: "", phone: "" }); shut(); }} /></Window>
      <Window open={win === "shift"} close={shut} title="Open the shift" small="No bill can be made before the shift is open."><ShiftForm counters={p.counters} counterId={p.counterId} done={shut} /></Window>
      <Window open={win === "late"} close={shut} title="Late bill"><LateForm now={cart.late} today={p.today} use={(late) => { put({ late }); shut(); }} /></Window>
      <Window open={win === "hold"} close={shut} title="Hold this bill" small="Every counter of this branch can go on with it."><HoldForm label={cart.buyer?.name ?? cart.name} go={(l) => { shut(); hold(l); }} /></Window>
      <Window open={!!win && typeof win === "object" && "pin" in win} close={shut} title="A manager has to agree">{win && typeof win === "object" && "pin" in win ? <PinForm text={win.pin} go={(pin) => { const { how } = win; setWin(null); go(how, pin); }} /> : null}</Window>
      <Window open={!!win && typeof win === "object" && "sizes" in win} close={shut} title="Choose the size">{win && typeof win === "object" && "sizes" in win ? <SizePick items={win.sizes} any={set.rules.sellZero} now={cart.lines.find((l) => l.key === win.line)?.item?.id} pick={(x) => { if (win.line) putLine(win.line, { item: x }); else add(x); shut(); }} /> : null}</Window>
      <Window open={!!line} close={shut} title="This item">{line ? <LineForm line={line} size={line.item && line.item.size ? () => otherSize(line) : undefined} put={(x) => { putLine(line.key, x); shut(); }} /> : null}</Window>
      {sold ? <DoneBox key={sold.id} s={sold} set={set} close={() => { setSold(null); setTimeout(() => finder.current?.focus({ preventScroll: true }), 0); }} /> : null}
      {p.shift || !set.rules.needShift ? null : <button type="button" className="shift-bar" onClick={() => setWin("shift")}><Icon name="lock" />Your shift is not open yet. <b>Open it</b></button>}
    </main>
  );
}

const nearWords = (n: Near) => (n.gift ? `${many(n.pieces ?? 1, "more piece")} ${n.type === "free" ? (n.pieces === 1 ? "is free" : "are free") : "at the lower price"}` : n.pieces ? "One more piece, and it counts" : `${rs(n.rupees ?? 0)} more, and it counts`);

/** A number field that may be empty while someone types */
function Count({ value, label, put }: { value: number; label: string; put: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return <input className="cell num" style={{ minWidth: 0, width: "4.5rem" }} inputMode="numeric" aria-label={label} value={text ?? value} onFocus={(e) => e.target.select()} onChange={(e) => { const t = e.target.value.replace(/\D/g, "").slice(0, 5); setText(t); if (Number(t) > 0) put(Number(t)); }} onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}
function Percent({ value, label, put }: { value: string; label: string; put: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return <input className="cell num" style={{ minWidth: 0, width: "4rem" }} inputMode="decimal" aria-label={label} placeholder="0" value={text ?? value} onFocus={(e) => e.target.select()} onChange={(e) => { const t = e.target.value.replace(/[^\d.]/g, "").slice(0, 5); setText(t); const n = Number(t); if (Number.isFinite(n) && n <= 100) put(Math.round(n * 100)); }} onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

function Rows({ cart, due }: { cart: Cart; due: Due }) {
  const list: [string, number][] = [
    [`Items, ${many(cart.lines.length, "line")}`, due.gross], ["Discount", -due.lineOff], ...due.offers.map((o): [string, number] => [o.name, -o.amount]), ["Discount on the bill", -due.billOff], [`${due.points} points`, -due.pointsOff], ["Round-off", due.round], ["Came back", -due.back], ["Advance", -due.advance],
  ];
  return (
    <dl className="sums">
      {list.filter(([, n], i) => i === 0 || n).map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{money(n)}</dd></div>)}
      <div className="grand"><dt>{due.giveBack ? "Give back" : "To pay"}</dt><dd><Roll>{money(due.giveBack || due.now)}</Roll></dd></div>
    </dl>
  );
}

function PayPart({ cart, due, put, set, upi }: { cart: Cart; due: Due; put: (x: Partial<Cart>) => void; set: PosSet; upi: string }) {
  const b = cart.buyer, given = toPaise(cart.given) ?? 0;
  if (due.giveBack) return (
    <fieldset className="picks pay-modes" aria-label="How the rest goes back">
      {([["cash", "Cash"], ["upi", "UPI"], ["advance", "Advance"]] as const).filter(([k]) => k !== "advance" || cart.back?.canKeep).map(([k, name]) => <label key={k} className="pick"><input type="radio" checked={cart.rest === k} onChange={() => put({ rest: k })} />{name}</label>)}
    </fieldset>
  );
  return (
    <>
      {b && set.points.on && b.points > 0 && cart.billOff?.kind !== "final" ? <Switch checked={cart.points} onChange={(e) => put({ points: e.target.checked })}>Use {b.points} points, {rs(b.points * set.points.worth)} off</Switch> : null}
      {b && b.advance > 0 ? <Switch checked={cart.advance} onChange={(e) => put({ advance: e.target.checked })}>Use the advance of {rs(b.advance)}</Switch> : null}
      <fieldset className="picks pay-modes" aria-label="Paid by">
        {payModes.map((m) => <label key={m} className="pick"><input type="radio" checked={cart.mode === m} onChange={() => put({ mode: m })} />{modeName(m)}</label>)}
      </fieldset>
      {cart.mode === "cash" && due.now ? (
        <div className="given">
          <label className="label"><span>Cash the customer gave</span><input className="input" inputMode="decimal" placeholder={plain(due.now)} value={cart.given} onChange={(e) => put({ given: e.target.value })} /></label>
          <div className="picks">{likely(due.now).map((n) => <button key={n} type="button" className="pick" onClick={() => put({ given: plain(n) })}>{rs(n)}</button>)}</div>
          {given > due.now ? <p className="change-line"><span>Give back</span><b><Roll>{rs(given - due.now)}</Roll></b></p> : null}
        </div>
      ) : null}
      {upi ? <div className="pay-qr"><Qr text={upi} label="QR code for paying with UPI" /><div><strong>Scan to pay {rs(due.now)}</strong><small>{set.pay.qrAmount ? "The amount is already in the code." : "Type the amount in the app."} {set.modules.screen ? "Also shown on the customer's screen." : ""}</small></div></div> : cart.mode === "upi" && due.now ? <p className="soft">With a UPI ID in the settings, a QR code with the amount stands here.</p> : null}
      {cart.mode === "upi" || cart.mode === "card" ? <input className="input" aria-label="Reference" placeholder="Reference, if you want" value={cart.ref} onChange={(e) => put({ ref: e.target.value })} /> : null}
      {set.sellers.names.length ? <label className="sold-by"><span>Sold by</span><select className="input" value={cart.seller ?? ""} onChange={(e) => put({ seller: e.target.value })}><option value="">Nobody</option>{set.sellers.names.map((n) => <option key={n}>{n}</option>)}</select></label> : null}
      {set.modules.whatsapp && set.whatsapp.on ? <Switch checked={cart.send} onChange={(e) => put({ send: e.target.checked })}>Send the bill on WhatsApp</Switch> : null}
    </>
  );
}

/** The customer: a few letters or digits find them, a new number makes a new one */
function BuyerField({ cart, put, edit, box, points }: { cart: Cart; put: (x: Partial<Cart>) => void; edit?: () => void; box?: React.Ref<HTMLInputElement>; points: boolean }) {
  const [text, setText] = useState("");
  const pick = (x: Buyer) => { put({ buyer: x, name: "", phone: "", points: false, advance: false }); setText(""); clear(); };
  // Enter after a number that is new: the cursor goes on to the name
  const name = useRef<HTMLInputElement>(null), [toName, setToName] = useState(false);
  const { list, at, none, keys, clear } = useFound<Buyer>(text, askBuyers("retail"), pick, () => { setToName(true); name.current?.focus(); });
  const b = cart.buyer, digits = text.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
  if (b) return (
    <div className="buyer">
      <Face name={b.name} />
      <Named name={b.name} small={[b.measures.Shirt && `Shirt ${b.measures.Shirt}`, b.measures.Waist && `waist ${b.measures.Waist}`, points && `${b.points} points`, b.advance && `advance ${rs(b.advance)}`, b.due && `${rs(b.due)} open`].filter(Boolean).join(", ") || b.phone} hot={b.due > 0} />
      {b.due > 0 ? <a className="tool" href={`/customers?only=due&id=${b.id}`} aria-label="Take the open amount" title="Take the open amount"><Icon name="wallet" /></a> : null}
      {edit ? <button type="button" className="tool" aria-label="Change this customer" onClick={edit}><Icon name="edit" /></button> : null}
      <button type="button" className="tool" aria-label="Without this customer" onClick={() => put({ buyer: null, points: false, advance: false })}><Icon name="close" /></button>
    </div>
  );
  return (
    <div className="buyer-find">
      <div className="combo">
        <input ref={box} className="input" role="combobox" aria-expanded={list.length > 0} aria-label="Customer" autoComplete="off" placeholder="Customer: name or mobile (F3)" value={text || cart.phone} onChange={(e) => { setText(e.target.value); setToName(false); const d = e.target.value.replace(/\D/g, ""); put({ phone: d.length >= 10 ? d.replace(/^(0|91)(?=\d{10}$)/, "").slice(0, 10) : "", name: "" }); }}
          onKeyDown={(e) => { keys(e); if (e.key === "Escape") { setText(""); put({ phone: "", name: "" }); } }} />
        {list.length ? <div className="options" role="listbox">{list.map((x, i) => <div key={x.id} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); pick(x); }}><Named name={x.name} small={[x.phone, x.due ? `${rs(x.due)} open` : ""].filter(Boolean).join(", ")} face={x.name} /></div>)}</div> : null}
      </div>
      {!list.length && cart.phone && (none || !text) ? <label className="label"><span>New number. Name of the customer</span><input ref={name} autoFocus={toName} className="input" value={cart.name} onChange={(e) => put({ name: e.target.value })} /></label> : null}
      {none && !cart.phone && text.trim().length > 2 && !digits && edit ? <button type="button" className="pick" onClick={() => { put({ name: text.trim() }); edit(); }}>New customer: {text.trim()}</button> : null}
    </div>
  );
}
