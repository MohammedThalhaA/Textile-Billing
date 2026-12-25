import type { OfferRule } from "@/db/schema";
import { plain, rs, shortDay } from "./format";

/** The kinds of offers a shop can make */
export const offerKinds = {
  percent: "Percent off everything",
  category: "Percent off a category",
  product: "Percent off some products",
  amount: "Rupees off each piece",
  free: "Buy some, get some free",
  cheaper: "Buy some, get some cheaper",
  slabs: "A price for several pieces",
  min: "Off above an amount",
  bill: "Off the whole bill",
} as const;
export type OfferKind = keyof typeof offerKinds;
export const kindList = Object.keys(offerKinds) as OfferKind[];

export type OfferState = "draft" | "planned" | "active" | "paused" | "over";
export const offerStates: Record<OfferState, string> = { active: "Active", planned: "Planned", paused: "Paused", draft: "Draft", over: "Over" };
export const stateOf = (o: { status: string; from: string; to: string }, day: string): OfferState =>
  o.status === "draft" ? "draft" : o.to < day ? "over" : o.status === "paused" ? "paused" : o.from > day ? "planned" : "active";

const pc = (n: number) => `${n / 100}%`;
/** In the list: "Buy 2, get 1" */
export function kindWords(type: string, r: OfferRule): string {
  const off = r.how === "percent" ? pc(r.value ?? 0) : rs(r.value ?? 0);
  switch (type) {
    case "percent": return `${pc(r.value ?? 0)} off`;
    case "category": return `Category, ${pc(r.value ?? 0)} off`;
    case "product": return `Product, ${pc(r.value ?? 0)} off`;
    case "amount": return `${rs(r.value ?? 0)} off each piece`;
    case "free": return `Buy ${r.buy ?? 1}, get ${r.get ?? 1}`;
    case "cheaper": return `Buy ${r.buy ?? 1}, get ${r.get ?? 1} at ${pc(r.value ?? 0)} off`;
    case "slabs": return [...(r.slabs ?? [])].sort((a, b) => a.qty - b.qty).map((s) => (r.how === "price" ? `${s.qty} for ${rs(s.value)}` : `${s.qty}: ${pc(s.value)} off`)).join(", ");
    case "min": return `${off} off above ${rs(r.min ?? 0)}`;
    case "bill": return `${off} off the bill`;
  }
  return type;
}
/** What it is good for: "Shirts, Polo T-shirt" */
export function scopeWords(r: OfferRule, names: { categories: Record<number, string>; products: Record<number, string> }) {
  const say = (c?: number[], p?: number[]) => {
    const l = [...(c ?? []).map((i) => names.categories[i]), ...(p ?? []).map((i) => names.products[i])].filter(Boolean);
    return l.length > 3 ? `${l.slice(0, 2).join(", ")} and ${l.length - 2} more` : l.join(", ");
  };
  const on = say(r.categoryIds, r.productIds), gift = say(r.freeCategoryIds, r.freeProductIds);
  return gift ? `${on || "Everything"}, with ${gift}` : on || "Everything";
}
export const spanWords = (o: { from: string; to: string }) => `${shortDay(o.from)} to ${shortDay(o.to)}`;

/** One sentence for the person who makes the offer: this is what will happen at the counter */
export function offerSays(type: string, r: OfferRule, on: string, gift: string, perBill: number): string {
  const v = r.value ?? 0, off = r.how === "percent" ? pc(v) : rs(v), of = on || "any item", pieces = (n: number) => (n === 1 ? "1 piece" : `${n} pieces`);
  const most = perBill ? ` At most ${type === "free" || type === "cheaper" || (type === "slabs" && r.how === "price") ? `${perBill} ${perBill === 1 ? "time" : "times"}` : pieces(perBill)} on one bill.` : "";
  const cap = r.max ? ` Never more than ${rs(r.max)}.` : "";
  switch (type) {
    case "percent": case "category": case "product": return v ? `Each piece of ${of} gets ${pc(v)} off. A shirt of ₹1,000 costs ₹${plain(100000 - Math.round(v * 10))}.${cap}${most}` : "";
    case "amount": return v ? `Each piece of ${of} costs ${rs(v)} less.${cap}${most}` : "";
    case "free": case "cheaper": {
      const buy = r.buy ?? 1, get = r.get ?? 1, last = type === "free" ? `${get === 1 ? "is" : "are"} free` : `${get === 1 ? "costs" : "cost"} ${pc(v)} less`;
      return gift ? `With ${pieces(buy)} of ${of} on the bill, ${pieces(get)} of ${gift} ${last}.${cap}${most}` : `Of ${buy + get} pieces of ${of}, the ${get === 1 ? "cheapest" : `${get} cheapest`} ${last}.${cap}${most}`;
    }
    case "slabs": {
      const l = [...(r.slabs ?? [])].filter((s) => s.qty > 0).sort((a, b) => a.qty - b.qty);
      return l.length ? `${l.map((s) => (r.how === "price" ? `${s.qty} pieces of ${of} cost ${rs(s.value)} together` : `from ${pieces(s.qty)} of ${of}: ${pc(s.value)} off`)).join(", ").replace(/^f/, "F")}.${cap}${most}` : "";
    }
    case "min": return v && r.min ? `A bill with ${on ? on : "goods"} for ${rs(r.min)} or more gets ${off} off.${cap}` : "";
    case "bill": return v ? `Every bill${on ? ` with ${on}` : ""} gets ${off} off.${cap}` : "";
  }
  return "";
}
