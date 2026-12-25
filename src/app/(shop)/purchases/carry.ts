import type { Item } from "@/server/items";
import type { Lost } from "./actions";

/** What was read from a photo, on its way into a purchase */
export type Carried = {
  supplierId: number; invoice: string; day: string; off: number; other: number; photo: File | null;
  lines: { productId: number; colour: string; sizes: { size: string; qty: number }[]; qty: number; cost: number; off: number }[]; all: Item[]; lost: Lost[];
};
/** It stays in the memory of the open page, because a photo is too large for the storage of a browser. `photo` belongs to the purchase that is not finished yet. */
export const carried: { bill: Carried | null; photo: File | null } = { bill: null, photo: null };
