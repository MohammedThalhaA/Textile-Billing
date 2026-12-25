import { countBill, pointsFor, type BillOff, type LiveOffer, type Off, type Sums } from "@/lib/bill";
import { newKey } from "@/lib/format";
import { payModes, type Settings } from "@/lib/rules";
import type { Buyer } from "@/server/customers";
import type { Item } from "@/server/items";
import type { SaleSent } from "@/server/selling";

export type Temp = { name: string; size: string; supplier: string; invoice: string; cost: number; price: number };
export type CartLine = { key: string; item: Item | null; temp: Temp | null; qty: number; price: number | null; off: Off | null; note: string };
export type CartBack = { billId: number; code: string; canKeep: boolean; left: number; lines: { lineId: number; name: string; size: string; art: string | null; photoId: number | null; qty: number; good: boolean; reason: string; value: number }[] };
export type PayMode = (typeof payModes)[number];
export type Cart = {
  key: string; buyer: Buyer | null; name: string; phone: string; lines: CartLine[]; billOff: BillOff | null; points: boolean; advance: boolean;
  mode: PayMode; ref: string; given: string; note: string; late: { day: string; time: string; reason: string } | null; back: CartBack | null; rest: "cash" | "upi" | "advance"; send: boolean; /** Who has helped the customer */ seller?: string;
};
export type PosSet = Pick<Settings, "points" | "pay" | "whatsapp" | "modules" | "rules" | "sellers"> & { shop: string };

export const newCart = (send = true): Cart => ({ key: newKey(), buyer: null, name: "", phone: "", lines: [], billOff: null, points: false, advance: false, mode: "cash", ref: "", given: "", note: "", late: null, back: null, rest: "cash", send });
export const newLine = (item: Item | null, temp: Temp | null = null): CartLine => ({ key: newKey(), item, temp, qty: 1, price: null, off: null, note: "" });
/** A bill that was kept or put on hold with a way to pay that is not offered any more starts again with cash */
export const tidy = (c: Cart): Cart => (payModes.includes(c.mode) ? c : { ...c, mode: "cash" });

/** One more of this piece. The same piece again is one line with two pieces. */
export function withItem(c: Cart, x: Item, line = newLine(x)): { cart: Cart; key: string } {
  const same = c.lines.find((l) => l.item?.id === x.id && l.price === null && !l.off);
  return same ? { key: same.key, cart: { ...c, lines: c.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1, item: x } : l)) } } : { key: line.key, cart: { ...c, lines: [...c.lines, line] } };
}

/** The bills that are open at a counter */
export type Box = { at: number; carts: Cart[] };
const untouched = (c: Cart) => !c.lines.length && !c.back && !c.buyer && !c.name && !c.phone;
/**
 * The answer for one bill is there. Saved: it leaves the counter. What was scanned while it was on its way belongs to the next
 * customer: it stands on a bill of its own, so that no piece leaves the shop without a bill and none gets on the wrong one.
 */
export function afterSaving(b: Box, key: string, saved: boolean, came: Item[], send: boolean): Box {
  const now = Math.min(b.at, b.carts.length - 1), i = b.carts.findIndex((c) => c.key === key), gone = saved && i >= 0;
  let carts = gone ? b.carts.filter((c) => c.key !== key) : b.carts;
  let at = !gone ? now : i === now ? 0 : now > i ? now - 1 : now;
  if (came.length || !carts.length) {
    let free = carts.findIndex((c) => c.key !== key && untouched(c));
    if (free < 0) free = (carts = [...carts, newCart(send)]).length - 1;
    carts = carts.map((c, n) => (n === free ? came.reduce((k, x) => withItem(k, x).cart, c) : c));
    if (gone && i === now) at = free;
  }
  return { at, carts };
}

export const nameOf = (l: CartLine) => (l.item ? [l.item.name, l.item.colour].filter(Boolean).join(", ") : l.temp!.name);
export const listPrice = (l: CartLine) => l.item?.price ?? l.temp!.price;
export const rateOf = (l: CartLine) => l.price ?? listPrice(l);
export const sizeOf = (l: CartLine) => l.item?.size ?? l.temp!.size;

export const saleLines = (c: Cart) => c.lines.map((l) => ({ productId: l.item?.productId ?? null, categoryId: l.item?.categoryId ?? null, subcategoryId: l.item?.subcategoryId ?? null, qty: l.qty, rate: rateOf(l), offer: l.item?.offer ?? 0, off: l.off }));

export type Due = Sums & { points: number; back: number; toPay: number; giveBack: number; advance: number; now: number; earn: number };
/** Everything the counter shows about the money of a bill */
export function dueOf(c: Cart, offers: LiveOffer[], set: PosSet): Due {
  const lines = saleLines(c);
  const base = { offers, billOff: c.billOff, round: set.rules.round, worth: set.points.worth };
  const plainSums = countBill(lines, base);
  const points = c.points && c.buyer && set.points.on && c.billOff?.kind !== "final" ? Math.min(c.buyer.points, Math.floor(plainSums.total / Math.max(1, set.points.worth))) : 0;
  const s = points > 0 ? countBill(lines, { ...base, points }) : plainSums;
  const back = Math.min(c.back?.left ?? 0, s.total), toPay = s.total - back, advance = c.advance && c.buyer ? Math.min(c.buyer.advance, toPay) : 0;
  return { ...s, points: Math.max(0, points), back, toPay, giveBack: (c.back?.left ?? 0) - back, advance, now: toPay - advance, earn: (c.buyer || c.phone) && set.points.on ? pointsFor(s.total, set.points.per100) : 0 };
}
export function toSale(c: Cart, d: Due): SaleSent {
  const pays: SaleSent["pays"] = d.now ? [{ mode: c.mode, amount: d.now, ref: c.mode === "cash" ? "" : c.ref }] : [];
  if (d.advance) pays.push({ mode: "advance", amount: d.advance, ref: "" });
  return {
    key: c.key, kind: "retail", customerId: c.buyer?.id ?? null, name: c.name, phone: c.phone, lines: c.lines.map((l) => ({ variantId: l.item?.id ?? null, qty: l.qty, price: l.price, off: l.off, note: l.note, temp: l.temp })),
    billOff: c.billOff, points: d.points, pays, total: d.total, note: c.note, dueDay: "", transport: "", lr: "", late: c.late, seller: c.seller ?? "",
    back: c.back ? { billId: c.back.billId, lines: c.back.lines.map(({ lineId, qty, good, reason }) => ({ lineId, qty, good, reason })) } : null,
    rest: c.rest === "advance" ? { how: "advance", mode: "cash", ref: "" } : { how: "refund", mode: c.rest, ref: "" },
  };
}
/** Notes a customer is likely to give: ₹4,186 is paid with ₹4,200, ₹4,500 or ₹5,000 */
export const likely = (paise: number) => [...new Set([10000, 50000, 100000, 200000].map((n) => Math.ceil(paise / n) * n))].filter((n) => n > paise).slice(0, 3);

/** Puts what came back into the bill that is open at the counter */
export function backToCounter(place: string, back: CartBack, buyer: Buyer | null) {
  const key = `pos-${place}`;
  let box: { at: number; carts: Cart[] } = { at: 0, carts: [] };
  try { box = { ...box, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; } catch {}
  const at = Math.min(box.at, box.carts.length - 1), now = box.carts[at];
  if (now && !now.back) box.carts[at] = { ...now, back, buyer: now.buyer ?? buyer };
  else { box.carts.push({ ...newCart(), back, buyer }); box.at = box.carts.length - 1; }
  localStorage.setItem(key, JSON.stringify(box));
}
