/* An article comes in at another price than the pieces that are in the shop. No database here, so that the screens and the server think alike. */

/** own = the new pieces get a barcode and a price of their own; all = they join the others, and all get the new price; ask = nobody has chosen yet */
export type Way = "own" | "all" | "ask";
export const wayOf = (s?: string): Way => (s === "own" ? "own" : s === "all" || s === "yes" ? "all" : "ask");
export const ways = [{ value: "own", name: "Create as new" }, { value: "all", name: "Add to the old ones" }] as const;
export const wayWords: Record<Way, string> = {
  own: "The new pieces get their own barcode at the new price. The pieces in the shop keep their barcode and their price.",
  all: "The new pieces are added to the stock of the old ones, and all of them have the new price from now on.",
  ask: "Choose one of the two.",
};
export const askWay = "Some prices are not the same as in the shop. Choose what happens with the new pieces.";

type Deal = { rate: number; cost?: number; price: number };
/** Is it bought and sold at the price of these pieces? A buying price that nobody knows makes no difference. */
export const samePrice = (v: { cost: number; rate: number; price: number }, x: Deal) => v.price === x.price && (!v.cost || !x.rate || x.rate === v.cost || x.rate === v.rate || x.cost === v.cost);

/** One row for each size and colour: the one of today, not what is left of a former price */
export function newest<T extends { size: string; colour: string; old: boolean }>(items: T[]): T[] {
  const of = new Map<string, T>();
  for (const i of items) { const k = `${i.colour}|${i.size}`.toLowerCase(); if (of.get(k)?.old ?? true) of.set(k, i); }
  return [...of.values()];
}
