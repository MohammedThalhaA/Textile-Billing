import { toPaise } from "./format";

/* Reading the product list of any shop: guessing what each column holds, cleaning it, and saying what is wrong. No database here. */
export const targets = {
  name: "Product name", code: "Article number", category: "Category", sub: "Subcategory", brand: "Brand", colour: "Colour", size: "Size", fit: "Fit", fabric: "Fabric", pattern: "Pattern",
  qty: "Pieces", cost: "Buying price", price: "Selling price", mrp: "MRP", wholesale: "Wholesale price", offer: "Offer in %", barcode: "Barcode", reorder: "Tell me below", unit: "Unit", supplier: "Supplier", description: "Description", skip: "Leave out",
} as const;
export type Target = keyof typeof targets;
export const targetName = (t: string) => (t.startsWith("size:") ? `Pieces of size ${t.slice(5)}` : targets[t as Target] ?? "Leave out");

// The first pattern that fits wins, so the special ones stand before the general ones
const guesses: [Target, RegExp][] = [
  ["barcode", /bar ?code|\bean\b|\bupc\b|scan code/], ["mrp", /\bm\.?r\.?p\b|max.*price|printed price/], ["wholesale", /whole ?sale|\bws\b|dealer/], ["cost", /cost|purchase|pur\b|pur\.|buy|landing|\bcp\b|supplier price/],
  ["supplier", /^(?!.*(code|\bno\b|bill|invoice|phone|mobile|price|rate)).*(supplier|vendor|\bparty\b)/],
  ["price", /sell|sale ?(price|rate)|retail|\bsp\b|\brate\b|\bprice\b|our price/], ["offer", /offer|disc/], ["reorder", /re-?order|min.*(stock|qty)|low stock|tell/], ["qty", /qty|quantity|stock|pieces|\bpcs\b|closing|opening|balance|on hand|\bnos\b/],
  ["sub", /sub ?-?cat|sub ?-?group|sub ?type/], ["category", /categ|group|department|section|item type|^type$/], ["code", /art(icle)?\b|style|design|model|item (code|no)|product (code|no)|\bcode\b|\bsku\b|d\.? ?no/], ["brand", /brand|make\b|company|manufact/],
  ["colour", /colou?r|shade/], ["size", /size/], ["fit", /\bfit\b/], ["fabric", /fabric|material|cloth\b/], ["pattern", /pattern|print\b/], ["unit", /unit|uom/], ["name", /name|item|product|particular|title/], ["description", /descr|detail/],
];
const words: Record<string, string> = { SMALL: "S", MEDIUM: "M", MED: "M", LARGE: "L", LRG: "L", LAR: "L", "EXTRA LARGE": "XL", "X LARGE": "XL", "X-LARGE": "XL", "DOUBLE XL": "XXL", "2XL": "XXL", "FREE SIZE": "Free", FREE: "Free", FS: "Free", "ONE SIZE": "Free" };
/** "4O" becomes 40, "Lrg" becomes L, "38.0" becomes 38 */
export function cleanSize(raw: string): { size: string; clear: boolean } {
  let s = raw.trim().replace(/\s+/g, " ").toUpperCase().replace(/\.0+$/, "").replace(/^SIZE[ :-]*/, "").replace(/(?<=\d) ?(CM|INCH|IN|")$/, "");
  if (!s) return { size: "", clear: true };
  if (words[s]) return { size: words[s], clear: true };
  if (/^[\dOIL]{2}$/.test(s) && /\d/.test(s)) s = s.replace(/O/g, "0").replace(/[IL]/g, "1");
  const clear = /^\d{1,3}(\.5)?$/.test(s) || /^(X{0,5}S|M|X{0,6}L|[3-9]XL|10XL)$/.test(s) || /^\d{1,3} ?[-/X] ?\d{1,3}( ?Y| ?YRS)?$/.test(s) || /^\d{1,2} ?(Y|YR|YRS|M)$/.test(s) || /^(S|M|L|X{1,4}L) ?[-/] ?(M|L|X{1,4}L)$/.test(s) || /^\d{2}[SRL]$/.test(s);
  return { size: s, clear };
}
const sizeHead = (h: string) => {
  const s = h.trim().replace(/\s*(qty|pcs|pieces|stock)\.?$/i, "").replace(/^size[ :_-]*/i, "");
  if (!s || s.length > 9) return "";
  const c = cleanSize(s);
  const n = Number(c.size);
  return c.clear && c.size && (!/^\d+$/.test(c.size) || (n >= 2 && n <= 60)) && c.size !== "Free" ? c.size : "";
};
export function guessMap(heads: string[], rows: string[][]): string[] {
  const used = new Set<string>();
  const wide = heads.map(sizeHead);
  const isWide = wide.filter(Boolean).length >= 2;
  const out = heads.map((h, i) => {
    if (isWide && wide[i]) return `size:${wide[i]}`;
    const s = h.toLowerCase().replace(/[_\s]+/g, " ").trim();
    const hit = guesses.find(([k, r]) => !used.has(k) && !(isWide && (k === "size" || (k === "qty" && /total/.test(s)))) && r.test(s));
    if (!hit || /total|amount|value|remark|serial|^s\.? ?no|^sl|date/.test(s)) return "skip";
    // A price column has to hold numbers
    if (["cost", "price", "mrp", "wholesale", "qty"].includes(hit[0])) {
      const some = rows.slice(0, 50).map((r) => r[i]).filter(Boolean);
      if (some.length && some.filter((x) => amount(x) === null).length > some.length / 2) return "skip";
    }
    used.add(hit[0]);
    return hit[0];
  });
  // "Type" is often the fit: Slim, Regular
  heads.forEach((h, i) => {
    if (used.has("fit") || !/type|style|fit/i.test(h) || !["category", "code", "skip"].includes(out[i])) return;
    const some = rows.slice(0, 80).map((r) => r[i]).filter(Boolean);
    if (some.length && some.filter((x) => /^(slim|slm|reg|regular|relax|relaxed|skinny|straight|loose|tapered)( fit)?$/i.test(x)).length > some.length * 0.6) { out[i] = "fit"; used.add("fit"); }
  });
  // Without a name the description or the article has to stand for it
  if (!out.includes("name")) { const d = out.indexOf("description"); if (d >= 0) out[d] = "name"; }
  return out;
}

const amount = (s: string) => toPaise(s.replace(/₹|rs\.?|inr|\/-/gi, "").trim());
const pieces = (s: string) => { const t = s.replace(/,/g, "").replace(/ ?(pcs|nos|pc)\.?$/i, "").trim(); if (!t || t === "-") return 0; const n = Number(t); return Number.isInteger(n) ? n : null; };
const fits: Record<string, string> = { slm: "Slim", slim: "Slim", "slim fit": "Slim", reg: "Regular", regular: "Regular", "regular fit": "Regular", relax: "Relaxed", rlx: "Relaxed", skn: "Skinny", str: "Straight" };
export const tidy = (s: string) => (s && (s === s.toUpperCase() || s === s.toLowerCase()) && /[a-z]/i.test(s) ? s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (m) => m.toUpperCase()) : s);

export type Options = { missing?: string; stock?: string; prices?: string; sizes?: string; category?: string; skipBad?: string; supplier?: string };
export const askSupplier = "Which supplier are these products from?";
/** The supplier for all rows that name none: the number of one that is here, or "new:" and a name */
export const supplierChosen = (choice = "") => /^(\d+|new:\s*\S.*)$/.test(choice);
export type Line = {
  key: string; row: number; name: string; code: string; category: string; sub: string; brand: string; colour: string; size: string; fit: string; fabric: string; pattern: string; unit: string; supplier: string; description: string; barcode: string;
  qty: number; cost: number; price: number; mrp: number; wholesale: number; offer: number; reorder: number; bad: { field: string; word: string } | null; note: string;
};
/** Makes one line for each article, colour and size */
export function toLines(x: { heads: string[]; raw: string[][]; first: number; map: string[]; edits: Record<string, string>; options: Options }): Line[] {
  const { raw, map, edits, options: o } = x;
  const col = Object.fromEntries(map.map((m, i) => [m, i]).filter(([m]) => m !== "skip")) as Record<string, number>;
  const wide = map.map((m, i) => [m, i] as const).filter(([m]) => m.startsWith("size:"));
  const out: Line[] = [];
  const last: Record<string, string> = {};
  raw.forEach((r, i) => {
    if (!r.some(Boolean)) return;
    const get = (k: string) => (col[k] === undefined ? "" : r[col[k]] ?? "");
    // "TOTAL" at the end of a list is not an article
    if (/^(grand )?total/i.test(r.find(Boolean) ?? "") && !get("code")) return;
    // In many lists the article is written only in its first row
    const own = !!(get("name") || get("code"));
    const carry = (k: string) => { const v = get(k); if (own) { last[k] = v; return v; } return v || last[k] || ""; };
    const base = Object.fromEntries(["name", "code", "category", "sub", "brand", "fit", "fabric", "pattern", "unit", "supplier", "description", "cost", "price", "mrp", "wholesale", "offer"].map((k) => [k, carry(k)]));
    const colour = get("colour") || (own ? "" : last.colour ?? "");
    last.colour = colour;
    if (!own && !get("size") && !get("barcode") && !wide.some(([, c]) => r[c]) && !get("colour")) return;
    const list = wide.length ? wide.filter(([, c]) => r[c] && r[c] !== "0" && r[c] !== "-").map(([m, c]) => ({ size: m.slice(5), qty: r[c] })) : [{ size: get("size"), qty: get("qty") }];
    if (wide.length && !list.length) list.push(...wide.map(([m]) => ({ size: m.slice(5), qty: "0" })));
    for (const s of list) {
      const key = `${i}|${wide.length ? s.size : ""}`;
      const e = (k: string, v: string) => edits[`${key}|${k}`] ?? edits[`${i}|*|${k}`] ?? v;
      const size = cleanSize(e("size", s.size));
      const cost = amount(e("cost", base.cost)), mrp = amount(e("mrp", base.mrp)), whole = amount(base.wholesale), qty = pieces(e("qty", s.qty));
      let price = amount(e("price", base.price));
      if (!price && price !== null) {
        if (col.price === undefined && mrp) price = mrp;
        else if (o.missing === "mrp" && mrp) price = mrp;
        else if (o.missing?.startsWith("+") && cost) price = Math.round((cost * (100 + Number(o.missing.slice(1)))) / 1e4) * 100;
      }
      const name = e("name", base.name) || base.description || [base.brand, base.code].filter(Boolean).join(" ");
      const line: Line = {
        key, row: x.first + i, name: tidy(name).slice(0, 120), code: base.code.slice(0, 30), category: tidy(e("category", base.category)).slice(0, 60), sub: tidy(base.sub).slice(0, 60), brand: base.brand.slice(0, 60), colour: tidy(e("colour", colour)).slice(0, 40), size: size.size.slice(0, 20),
        fit: fits[base.fit.toLowerCase()] ?? base.fit.slice(0, 60), fabric: base.fabric.slice(0, 60), pattern: base.pattern.slice(0, 60), unit: /^(set|pair|box|pack)/i.exec(base.unit)?.[1].toLowerCase() ?? "pcs", supplier: base.supplier.trim().slice(0, 80), description: (col.name === undefined ? "" : base.description).slice(0, 500),
        // The barcode of a row with many sizes cannot belong to all of them
        barcode: wide.length > 1 ? "" : e("barcode", get("barcode")).replace(/\s/g, "").slice(0, 40), qty: qty ?? 0, cost: cost ?? 0, price: price ?? 0, mrp: Math.max(mrp ?? 0, price ?? 0), wholesale: whole ?? 0,
        offer: Math.min(10000, Math.round((Number(base.offer.replace("%", "")) || 0) * 100)), reorder: pieces(get("reorder")) ?? 0, bad: null, note: "",
      };
      const wrong = (field: string, word: string) => { line.bad ??= { field, word }; };
      if (!line.name) wrong("name", "No name");
      if (price === null || price < 0) wrong("price", "Price is not a number");
      else if (!price) wrong("price", "No price");
      if (cost === null || cost < 0) wrong("cost", "Cost is not a number");
      if (qty === null) wrong("qty", "Pieces are not clear");
      else if (qty < 0) wrong("qty", "Pieces below zero");
      if (!size.clear && o.sizes !== "ok") wrong("size", "Size not clear");
      if (line.barcode && !/^[\x21-\x7e]+$/.test(line.barcode)) wrong("barcode", "Barcode not clear");
      if (/^\d(\.\d+)?e\+\d+$/i.test(line.barcode)) wrong("barcode", "Excel has cut the barcode");
      out.push(line);
    }
  });
  // The same code on two rows
  const seen = new Map<string, Line>();
  for (const l of out) {
    if (!l.barcode) continue;
    const was = seen.get(l.barcode);
    if (!was) seen.set(l.barcode, l);
    else if (sameThing(was, l)) l.note = was.price === l.price && was.cost === l.cost ? "Twice in the file, the pieces are added" : "Twice in the file, at two prices";
    else l.bad ??= { field: "barcode", word: `Barcode is also in row ${was.row}` };
  }
  return out;
}
export const articleKey = (l: { code: string; name: string; brand?: string }) => (l.code ? `c:${l.code.toLowerCase()}` : `n:${l.name.toLowerCase()}|${(l.brand ?? "").toLowerCase()}`);
export const lineKey = (l: { code: string; name: string; brand?: string; colour: string; size: string }) => `${articleKey(l)}|${l.colour.toLowerCase()}|${l.size.toLowerCase()}`;
const sameThing = (a: Line, b: Line) => lineKey(a) === lineKey(b);
