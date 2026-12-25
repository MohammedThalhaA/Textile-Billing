import type { OfferRule } from "@/db/schema";

/*
 * How a bill is counted. The counter, the phone and the server use this one file, so what the
 * cashier sees is what is saved. Money in whole paise, percent in hundredths (1000 = 10%).
 */
export type Off = { kind: "percent" | "rupees"; value: number };
export type SaleLine = {
  productId: number | null; categoryId: number | null; subcategoryId: number | null;
  qty: number;
  /** Price of one piece */
  rate: number;
  /** The product is always reduced by this */
  offer: number;
  /** Typed at the counter, stands in place of the reduction of the product */
  off?: Off | null;
};
export type LiveOffer = { id: number; name: string; type: string; rule: OfferRule; perBill: number; combine: boolean };
export type BillOff = { kind: "percent" | "rupees" | "final"; value: number };

const add = (l: number[]) => l.reduce((a, b) => a + b, 0);
const part = (n: number, percent: number) => Math.round((n * percent) / 10000);
/** Shares an amount in whole paise. The parts always add up to it. */
export function spread(amount: number, weights: number[]) {
  let left = amount, rest = add(weights);
  return weights.map((w) => {
    const p = rest > 1e-9 ? Math.round((left * w) / rest) : 0;
    left -= p;
    rest -= w;
    return p;
  });
}

/* ---------- Offers ---------- */
type Group = { categoryIds?: number[]; productIds?: number[] };
const within = (l: SaleLine, g: Group) =>
  (!g.categoryIds?.length && !g.productIds?.length) || (l.productId !== null && !!g.productIds?.includes(l.productId)) || !!g.categoryIds?.some((c) => c === l.categoryId || c === l.subcategoryId);

/** What one offer takes off each line. nets = what the lines cost before it. */
export function cutOf(o: LiveOffer, lines: SaleLine[], nets: number[]): number[] {
  const r = o.rule, value = r.value ?? 0;
  const raw = lines.map(() => 0);
  // Every piece on its own, the dearest first
  const pieces = (g: Group) => lines.flatMap((l, i) => (nets[i] > 0 && within(l, g) ? Array.from({ length: l.qty }, (_, n) => ({ id: `${i}.${n}`, i, price: nets[i] / l.qty })) : [])).sort((a, b) => b.price - a.price);
  const mine = pieces(r);
  const most = o.perBill || Infinity;
  switch (o.type) {
    case "percent": case "category": case "product":
      for (const p of mine.slice(0, most)) raw[p.i] += (p.price * value) / 10000;
      break;
    case "amount":
      for (const p of mine.slice(0, most)) raw[p.i] += Math.min(p.price, value);
      break;
    case "free": case "cheaper": {
      const buy = r.buy || 1, get = r.get || 1;
      const other = !!(r.freeCategoryIds?.length || r.freeProductIds?.length);
      const gifts = (other ? pieces({ categoryIds: r.freeCategoryIds, productIds: r.freeProductIds }) : [...mine]).reverse();
      // As many cheapest pieces as there are bought ones beside them
      for (let k = Math.min(gifts.length, most * get); k > 0; k--) {
        const chosen = new Set(gifts.slice(0, k).map((p) => p.id));
        if (mine.filter((p) => !chosen.has(p.id)).length < Math.ceil(k / get) * buy) continue;
        for (const p of gifts.slice(0, k)) raw[p.i] += o.type === "free" ? p.price : (p.price * value) / 10000;
        break;
      }
      break;
    }
    case "min": case "bill": {
      const on = lines.map((l, i) => (within(l, r) ? nets[i] : 0)), sum = add(on);
      if (!sum || sum < (r.min ?? 0)) break;
      const off = r.how === "percent" ? (sum * value) / 10000 : Math.min(value, sum);
      on.forEach((n, i) => { raw[i] = (off * n) / sum; });
      break;
    }
    case "slabs": {
      const slabs = [...(r.slabs ?? [])].filter((s) => s.qty > 0).sort((a, b) => b.qty - a.qty);
      if (r.how === "price") {
        // "3 for ₹1,199", as often as it fits
        let at = 0;
        for (let n = 0; n < most; n++) {
          const s = slabs.find((x) => x.qty <= mine.length - at);
          if (!s) break;
          const group = mine.slice(at, at + s.qty), sum = add(group.map((p) => p.price));
          at += s.qty;
          if (sum > s.value) for (const p of group) raw[p.i] += ((sum - s.value) * p.price) / sum;
        }
      } else {
        const s = slabs.find((x) => x.qty <= mine.length);
        if (s) for (const p of mine) raw[p.i] += (p.price * s.value) / 10000;
      }
    }
  }
  const sum = add(raw);
  const all = Math.round(r.max ? Math.min(r.max, sum) : sum);
  return spread(all, raw).map((c, i) => Math.min(nets[i], Math.max(0, c)));
}

export type Used = { id: number; name: string; amount: number };
/** The offer that is best for the customer: one alone, or all together that may be combined */
export function bestOffers(lines: SaleLine[], nets: number[], offers: LiveOffer[]): { used: Used[]; cuts: number[] } {
  let best = { used: [] as Used[], cuts: lines.map(() => 0) }, top = 0;
  const look = (list: LiveOffer[]) => {
    const used: Used[] = [], cuts = lines.map(() => 0);
    for (const o of list) {
      const c = cutOf(o, lines, nets.map((n, i) => n - cuts[i])), amount = add(c);
      if (!amount) continue;
      used.push({ id: o.id, name: o.name, amount });
      c.forEach((n, i) => { cuts[i] += n; });
    }
    const all = add(cuts);
    if (all > top) { top = all; best = { used, cuts }; }
  };
  const friends = offers.filter((o) => o.combine);
  // Those on the whole bill come last
  if (friends.length > 1) look([...friends].sort((a, b) => Number(/^(min|bill)$/.test(a.type)) - Number(/^(min|bill)$/.test(b.type))));
  for (const o of offers) look([o]);
  return best;
}

/** An offer that the bill has almost reached, so that the cashier can tell the customer */
export type Near = { id: number; name: string; type: string; pieces?: number; rupees?: number; gift?: boolean };
export function nearOffers(lines: SaleLine[], nets: number[], offers: LiveOffer[]): Near[] {
  const count = (g: Group) => add(lines.map((l, i) => (nets[i] > 0 && within(l, g) ? l.qty : 0)));
  const list = offers.flatMap((o): Near[] => {
    const r = o.rule, me = { id: o.id, name: o.name, type: o.type }, most = o.perBill || Infinity;
    if (o.type === "free" || o.type === "cheaper") {
      const buy = r.buy || 1, get = r.get || 1, have = count(r);
      if (r.freeCategoryIds?.length || r.freeProductIds?.length) {
        const earned = Math.min(most, Math.floor(have / buy)) * get, there = count({ categoryIds: r.freeCategoryIds, productIds: r.freeProductIds });
        return earned > there ? [{ ...me, gift: true, pieces: earned - there }] : have > 0 && have === buy - 1 ? [{ ...me, pieces: 1 }] : [];
      }
      const rest = have % (buy + get);
      return rest >= buy && Math.floor(have / (buy + get)) < most ? [{ ...me, gift: true, pieces: buy + get - rest }] : [];
    }
    if (o.type === "slabs") {
      const have = count(r), slabs = [...(r.slabs ?? [])].filter((s) => s.qty > 1).sort((a, b) => a.qty - b.qty);
      if (!have || !slabs.length) return [];
      if (r.how === "price") {
        let left = have, times = 0;
        for (; times < most; times++) { const s = [...slabs].reverse().find((x) => x.qty <= left); if (!s) break; left -= s.qty; }
        return left && times < most && slabs[0].qty - left === 1 ? [{ ...me, pieces: 1 }] : [];
      }
      return slabs.some((s) => s.qty === have + 1) ? [{ ...me, pieces: 1 }] : [];
    }
    if (o.type === "min") {
      const sum = add(lines.map((l, i) => (within(l, r) ? nets[i] : 0))), min = r.min ?? 0;
      return sum < min && sum >= min * 0.6 ? [{ ...me, rupees: min - sum }] : [];
    }
    return [];
  });
  const rank = (n: Near) => (n.gift ? 0 : n.pieces ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b));
}

/* ---------- The bill ---------- */
export type Sums = {
  lines: { gross: number; off: number; total: number; share: number }[];
  pieces: number; gross: number; lineOff: number; offerOff: number; billOff: number; pointsOff: number; charges: number; round: number; total: number; offers: Used[];
};
export function countBill(lines: SaleLine[], x: { offers?: LiveOffer[]; billOff?: BillOff | null; points?: number; worth?: number; charges?: number; round?: boolean } = {}): Sums {
  const own = lines.map((l) => {
    const gross = l.qty * l.rate;
    const off = l.off ? (l.off.kind === "percent" ? part(gross, Math.min(10000, l.off.value)) : Math.min(gross, l.off.value)) : part(gross, l.offer);
    return { gross, off, total: gross - off };
  });
  const nets = own.map((l) => l.total);
  const best = x.offers?.length ? bestOffers(lines, nets, x.offers) : { used: [], cuts: nets.map(() => 0) };
  const after = nets.map((n, i) => n - best.cuts[i]), sub = add(after), charges = x.charges ?? 0;
  const pointsOff = Math.min(sub, (x.points ?? 0) * (x.worth ?? 0));
  const b = x.billOff, rest = sub - pointsOff;
  const billOff = !b ? 0 : Math.min(rest, b.kind === "percent" ? part(sub, Math.min(10000, b.value)) : b.kind === "rupees" ? b.value : Math.max(0, rest + charges - b.value));
  const exact = rest - billOff + charges;
  const total = x.round === false || b?.kind === "final" ? exact : Math.round(exact / 100) * 100;
  const down = spread(billOff + pointsOff, after);
  return {
    lines: own.map((l, i) => ({ ...l, share: best.cuts[i] + down[i] })), pieces: add(lines.map((l) => l.qty)), gross: add(own.map((l) => l.gross)), lineOff: add(own.map((l) => l.off)), offerOff: add(best.cuts), billOff, pointsOff, charges,
    round: total - exact, total, offers: best.used,
  };
}
/** Points for a bill: so many for each full ₹100 */
export const pointsFor = (total: number, per100: number) => Math.floor(Math.max(0, total) / 10000) * per100;

/** What was really paid for some pieces of an old line. When all pieces are back, it adds up to the whole line. */
export function backValue(l: { qty: number; returned: number; total: number; share: number }, n: number) {
  const paid = (k: number) => Math.round(((l.total - l.share) * k) / l.qty);
  return paid(l.returned + n) - paid(l.returned);
}

/** Pays the oldest papers first. Gives back what was paid on each, and what is left over. */
export function oldestFirst<T extends { id: number; due: number }>(list: T[], amount: number) {
  let left = amount;
  const parts: { id: number; amount: number }[] = [];
  for (const x of list) {
    if (left <= 0) break;
    const a = Math.min(left, x.due);
    if (a > 0) parts.push({ id: x.id, amount: a });
    left -= a;
  }
  return { parts, left };
}
