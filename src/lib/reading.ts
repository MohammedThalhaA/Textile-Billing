import { z } from "zod";
import { isDay, today } from "./format";
import { cleanSize, tidy } from "./importing";

/* The photo of a supplier's bill. What was read is cleaned here, and each line is looked up among the articles of the shop.
   No AI and no database in this file, so that it can be tested. */

/** The shape of the answer. What a bill does not say is null, never a guess. */
export const answer = z.object({
  is_bill: z.boolean().describe("true when this is a bill, invoice, estimate or delivery note with items on it"),
  supplier: z.string().nullable().describe("The business that wrote the bill, as printed at the top"),
  supplier_phone: z.string().nullable(),
  bill_number: z.string().nullable(),
  bill_date: z.string().nullable().describe("YYYY-MM-DD"),
  lines: z.array(z.object({
    name: z.string().describe("The article, without size, colour and article number"),
    article: z.string().nullable().describe("Article, design or style number of the supplier"),
    colour: z.string().nullable(),
    sizes: z.array(z.object({ size: z.string(), pieces: z.number().nullable() })).describe("Every size of this line. pieces is null when the bill only gives the pieces of all sizes together"),
    pieces: z.number().nullable().describe("All pieces of this line"),
    rate: z.number().nullable().describe("Rupees for one piece"),
    amount: z.number().nullable().describe("Rupees of the whole line as printed"),
    box: z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() }).nullable().describe("Where the line stands on the picture, in pixels"),
  })),
  discount: z.number().nullable().describe("Rupees that come off the whole bill"),
  added: z.number().nullable().describe("Rupees that are added to the items: taxes, transport, packing"),
  total: z.number().nullable().describe("The final amount of the bill in rupees"),
});
export type Answer = z.infer<typeof answer>;

export type Box = { left: number; top: number; right: number; bottom: number };
export type SizeQty = { size: string; qty: number };
/** counted: the bill says how many of each size. Otherwise the pieces are only spread and have to be counted. */
export type ReadLine = { name: string; code: string; colour: string; sizes: SizeQty[]; counted: boolean; qty: number; cost: number; off: number; box: Box | null };
export type ReadBill = { supplier: string; phone: string; invoice: string; day: string; lines: ReadLine[]; off: number; other: number; total: number };

const paise = (n: number | null) => (n && Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 100), 1e11) : 0);
const whole = (n: number | null) => (n && Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 100_000) : 0);
const short = (s: string | null, most: number) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, most);

/** 26 pieces in 4 sizes: 6, 7, 7, 6. The middle sizes get what is left over. */
export function spread(all: number, n: number): number[] {
  if (n < 1) return [];
  const out = Array.from({ length: n }, () => Math.floor(all / n));
  const middle = out.map((_, i) => i).sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b);
  for (let left = all % n, i = 0; left > 0; left--, i++) out[middle[i]]++;
  return out;
}

export function cleanBill(a: Answer, now = today()): ReadBill {
  const lines = a.lines.slice(0, 400).flatMap((l): ReadLine[] => {
    const name = tidy(short(l.name, 120)), code = short(l.article, 30);
    if (!name && !code) return [];
    const by = new Map<string, number>();
    let counted = true;
    for (const s of l.sizes) {
      const size = cleanSize(s.size).size.slice(0, 20);
      if (!size) continue;
      if (s.pieces === null) counted = false;
      by.set(size, (by.get(size) ?? 0) + whole(s.pieces));
    }
    let sizes = [...by].map(([size, qty]) => ({ size, qty }));
    const said = sizes.reduce((x, s) => x + s.qty, 0), qty = whole(l.pieces) || said;
    if (!sizes.length) sizes = [{ size: "", qty }];
    else if (sizes.length === 1 && !sizes[0].qty) { sizes[0].qty = qty; counted = true; }
    else if (!counted) { const parts = spread(qty, sizes.length); sizes = sizes.map((s, i) => ({ ...s, qty: parts[i] })); }
    const sum = paise(l.amount), cost = paise(l.rate) || (sum && qty ? Math.round(sum / qty) : 0), less = cost * qty - sum;
    // A smaller amount than pieces × rate is a discount on the line. Less than a rupee is only rounding.
    const box = l.box && l.box.right > l.box.left && l.box.bottom > l.box.top ? l.box : null;
    return [{ name: name || code, code, colour: tidy(short(l.colour, 40)), sizes, counted, qty, cost, off: sum && less >= 100 ? less : 0, box }];
  });
  const phone = (a.supplier_phone ?? "").replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, ""), date = short(a.bill_date, 10);
  return { supplier: tidy(short(a.supplier, 80)), phone: /^\d{10}$/.test(phone) ? phone : "", invoice: short(a.bill_number, 40), day: isDay(date) && date <= now ? date : "", lines, off: paise(a.discount), other: paise(a.added), total: paise(a.total) };
}
/** What the lines, the discount and what was added come to. With `total` it shows whether everything was read. */
export const billSum = (b: { lines: { qty: number; cost: number; off: number }[]; off: number; other: number }) => b.lines.reduce((a, l) => a + l.qty * l.cost - l.off, 0) - b.off + b.other;

/* ---------- Which article is it? ---------- */
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const same: Record<string, string> = { trousers: "trouser", pants: "trouser", pant: "trouser", shirts: "shirt", kurtas: "kurta", jeans: "jean", shorts: "short", vests: "vest", belts: "belt", blazers: "blazer", suits: "suit", grey: "gray" };
const empty = new Set(["the", "and", "for", "of", "with", "men", "mens", "gents", "pcs", "pc", "size", "sizes", "item", "art", "no"]);
/** "FORMAL TROUSERS (Navy)" becomes formal, trouser, navy */
export const words = (s: string) => [...new Set(s.toLowerCase().normalize("NFC").replace(/\bt[\s-]*shirts?\b|\btees?\b/g, "tshirt").replace(/men'?s\b/g, " ").split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !empty.has(w)).map((w) => same[w] ?? w))];
/** One letter wrong, one missing or one too many */
function nearly(a: string, b: string) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return true;
  if (s.length < 5 || l.length - s.length > 1 || /\d/.test(s + l)) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.length === l.length ? s.slice(i + 1) === l.slice(i + 1) : s.slice(i) === l.slice(i + 1);
}
/** 0 = nothing in common, 1 = the same words */
export function alike(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const rest = [...b];
  const hits = a.filter((w) => { const i = rest.findIndex((x) => nearly(w, x)); if (i >= 0) rest.splice(i, 1); return i >= 0; }).length;
  return (2 * hits) / (a.length + b.length);
}
/** The one that fits clearly better than all others, or nothing */
function best<T>(list: { x: T; n: number }[], least: number): T | null {
  const top = [...list].sort((a, b) => b.n - a.n);
  return top[0] && top[0].n >= least && (!top[1] || top[0].n - top[1].n > 0.05) ? top[0].x : null;
}
/** One article in one colour */
export type Article = { productId: number; name: string; code: string; brand: string; colour: string; sizes: string[]; codes: string[] };
export type Match = { productId: number; colour: string };
export function findArticle(l: Pick<ReadLine, "name" | "code" | "colour" | "sizes">, list: Article[]): Match | null {
  const code = plain(l.code), hue = words(l.colour);
  if (code.length >= 2) {
    const exact = list.find((a) => a.codes.some((c) => plain(c) === code));
    if (exact) return { productId: exact.productId, colour: exact.colour };
    const same = list.filter((a) => plain(a.code) === code);
    if (same.length) {
      const all = [...hue, ...words(l.name)];
      const at = same.length === 1 && !hue.length ? same[0] : best(same.map((x) => ({ x, n: hue.length ? alike(hue, words(x.colour)) : words(x.colour).some((w) => all.includes(w)) ? 1 : 0 })), 0.6);
      if (at) return { productId: at.productId, colour: at.colour };
      // The article is there, but not in this colour
      return hue.length ? { productId: same[0].productId, colour: l.colour } : null;
    }
  }
  const mine = [...new Set([...words(l.name), ...hue])], sizes = l.sizes.map((s) => s.size).filter(Boolean);
  if (!mine.length) return null;
  const hit = best(list.map((x) => {
    const brand = words(x.brand), theirs = words(x.name), said = mine.filter((w) => theirs.includes(w) || !brand.includes(w));
    // The colour counts, and an article without any of these sizes is less likely
    return { x, n: alike(said, [...new Set([...theirs, ...words(x.colour)])]) - (sizes.length && !sizes.some((s) => x.sizes.includes(s)) ? 0.15 : 0) };
  }), 0.75);
  if (hit) return { productId: hit.productId, colour: hit.colour };
  // The same name in a colour that the shop does not have yet
  if (!hue.length) return null;
  const name = words(l.name).filter((w) => !hue.includes(w)), ids = [...new Set(list.map((x) => x.productId))];
  const near = best(ids.map((id) => { const x = list.find((a) => a.productId === id)!, brand = words(x.brand); return { x, n: alike(name.filter((w) => !brand.includes(w)), words(x.name).filter((w) => !brand.includes(w))) }; }), 0.85);
  return near && !list.some((x) => x.productId === near.productId && (!x.colour || alike(hue, words(x.colour)) > 0.6)) ? { productId: near.productId, colour: l.colour } : null;
}
const firm = new Set(["pvt", "ltd", "limited", "private", "co", "company", "m", "s", "ms", "llp"]);
export function findSupplier(b: Pick<ReadBill, "supplier" | "phone">, list: { id: number; name: string; phone: string }[]): number {
  const same = b.phone ? list.find((s) => s.phone === b.phone) : undefined;
  if (same) return same.id;
  const mine = words(b.supplier).filter((w) => !firm.has(w));
  return best(list.map((s) => ({ x: s.id, n: alike(mine, words(s.name).filter((w) => !firm.has(w))) })), 0.8) ?? 0;
}

/* ---------- The picture ---------- */
const even = (n: number) => { const f = Math.floor(n), r = n - f; return r > 0.5 || (r === 0.5 && f % 2) ? f + 1 : f; };
/** The largest size that Claude looks at without making it smaller. A picture of this size gives places that fit it exactly. */
export function sizeFor(width: number, height: number, edge = 2576, most = 4784): [number, number] {
  const fits = (w: number, h: number) => Math.ceil(w / 28) * 28 <= edge && Math.ceil(h / 28) * 28 <= edge && Math.ceil(w / 28) * Math.ceil(h / 28) <= most;
  if (fits(width, height)) return [width, height];
  if (height > width) { const [h, w] = sizeFor(height, width, edge, most); return [w, h]; }
  const aspect = width / height;
  let lo = 1, hi = width;
  while (lo + 1 < hi) { const mid = Math.floor((lo + hi) / 2); if (fits(mid, Math.max(even(mid / aspect), 1))) lo = mid; else hi = mid; }
  return [lo, Math.max(even(lo / aspect), 1)];
}
