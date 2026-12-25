import { t, type Tx } from "@/db";
import { ensureCategory, saveProduct } from "./products";

type P = [name: string, category: string, sub: string, fit: string, fabric: string, colours: string, sizes: string, cost: number, price: number, mrp: number, offer: number, stock: number[]];
const list: P[] = [
  ["Oxford shirt", "Shirts", "Formal", "Slim", "Cotton", "Sky,White", "38,40,42,44", 780, 1499, 1799, 0, [4, 8, 8, 3, 5, 9, 6, 2]],
  ["Checked casual shirt", "Shirts", "Casual", "Regular", "Cotton", "Brick", "38,40,42,44", 640, 1299, 1499, 1000, [3, 6, 0, 4]],
  ["Linen shirt", "Shirts", "Casual", "Regular", "Linen", "Cream", "38,40,42", 690, 1399, 1699, 0, [6, 5, 1]],
  ["Formal trousers", "Trousers", "Formal", "Slim", "Poly viscose", "Navy,Black", "30,32,34,36", 920, 1899, 2199, 0, [2, 6, 7, 4, 5, 6, 3, 2]],
  ["Slim jeans", "Trousers", "Jeans", "Slim", "Denim", "Blue", "28,30,32,34,36", 1050, 1999, 2299, 0, [3, 6, 8, 5, 2]],
  ["Chinos", "Trousers", "Casual", "Regular", "Cotton", "Beige,Olive", "30,32,34", 840, 1699, 1899, 0, [4, 6, 3, 2, 5, 4]],
  ["Polo T-shirt", "T-shirts", "Polo", "Regular", "Cotton", "Olive,Navy", "M,L,XL,XXL", 390, 799, 899, 1000, [6, 6, 4, 2, 7, 8, 5, 3]],
  ["Round neck T-shirt", "T-shirts", "Round neck", "Regular", "Cotton", "Black,White", "S,M,L,XL", 210, 449, 499, 0, [8, 12, 12, 6, 9, 14, 10, 5]],
  ["Festive kurta", "Kurtas", "", "Regular", "Silk blend", "Maroon,Cream", "38,40,42,44", 1150, 2299, 2699, 0, [2, 4, 4, 2, 3, 5, 3, 1]],
  ["Leather belt", "Belts", "", "", "Leather", "Brown,Black", "32,34,36,38", 320, 699, 799, 0, [3, 6, 6, 3, 4, 7, 5, 2]],
];
/** Sample products, marked as samples in their name and article number, to try the software out */
export async function addSample(tx: Tx, who: { id: number; branchId: number }) {
  const [maker] = await tx.insert(t.suppliers).values({ branchId: who.branchId, name: "Sample supplier", address: "Sample Town", note: "Only to try the software out" }).returning({ id: t.suppliers.id });
  for (const [i, [name, category, sub, fit, fabric, colours, sizes, cost, price, mrp, offer, stock]] of list.entries()) {
    const categoryId = await ensureCategory(tx, who.branchId, category);
    let n = 0;
    await saveProduct(tx, who, {
      name: `Sample ${name}`, code: `SAMPLE-${String(i + 1).padStart(2, "0")}`, categoryId, subcategoryId: sub ? await ensureCategory(tx, who.branchId, sub, categoryId) : null, brand: "Sample brand", fabric, pattern: "", fit, unit: "pcs", description: "", offer, supplierId: maker.id,
      variants: colours.split(",").flatMap((colour) => sizes.split(",").map((size) => ({ size, colour, sku: "", barcode: "", cost: cost * 100, price: price * 100, mrp: mrp * 100, wholesale: Math.round((cost * 1.3) / 10) * 1000, reorder: 2, opening: stock[n++] ?? 0 }))),
    });
  }
}
