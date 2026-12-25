import { describe, expect, it } from "vitest";
import { alike, billSum, cleanBill, findArticle, findSupplier, sizeFor, spread, words, type Answer, type Article } from "@/lib/reading";
import { addSizes } from "@/server/products";
import { articles } from "@/server/reading";
import { shop } from "./shop";

type L = Answer["lines"][number];
const line = (x: Partial<L>): L => ({ name: "Oxford shirt", article: null, colour: null, sizes: [], pieces: null, rate: null, amount: null, box: null, ...x });
const bill = (lines: L[], x: Partial<Answer> = {}): Answer => ({ is_bill: true, supplier: "SAMPLE GARMENTS", supplier_phone: "+91 90000 00001", bill_number: "SG/2218", bill_date: "2026-12-24", lines, discount: null, added: null, total: null, ...x });
const NOW = "2026-12-25";

describe("What was read from a bill is cleaned", () => {
  it("rupees become paise, sizes get the names of the shop", () => {
    const b = cleanBill(bill([line({ name: "OXFORD SHIRT", article: "OX-204", colour: "SKY", sizes: [{ size: "38.0", pieces: 4 }, { size: "4O", pieces: 6 }], pieces: 10, rate: 780.5, amount: 7805 }), line({ name: "Polo", sizes: [{ size: "2XL", pieces: 3 }, { size: "Small", pieces: 2 }], rate: 390 })], { total: 9755 }), NOW);
    expect(b).toMatchObject({ supplier: "Sample Garments", phone: "9000000001", invoice: "SG/2218", day: "2026-12-24", total: 975500 });
    expect(b.lines[0]).toMatchObject({ name: "Oxford Shirt", code: "OX-204", colour: "Sky", cost: 78050, qty: 10, counted: true, off: 0, sizes: [{ size: "38", qty: 4 }, { size: "40", qty: 6 }] });
    expect(b.lines[1]).toMatchObject({ qty: 5, sizes: [{ size: "XXL", qty: 3 }, { size: "S", qty: 2 }] });
    expect(billSum(b)).toBe(975500);
  });
  it("pieces that stand only as a sum are spread and marked for counting", () => {
    const b = cleanBill(bill([line({ sizes: ["38", "40", "42", "44"].map((size) => ({ size, pieces: null })), pieces: 26, rate: 780 }), line({ sizes: [{ size: "L", pieces: null }], pieces: 6, rate: 100 }), line({ pieces: 12, rate: 100 })]), NOW);
    expect(b.lines[0]).toMatchObject({ counted: false, qty: 26, sizes: [{ size: "38", qty: 6 }, { size: "40", qty: 7 }, { size: "42", qty: 7 }, { size: "44", qty: 6 }] });
    // One size has all of them, and nothing has to be counted
    expect(b.lines[1]).toMatchObject({ counted: true, sizes: [{ size: "L", qty: 6 }] });
    expect(b.lines[2]).toMatchObject({ counted: true, sizes: [{ size: "", qty: 12 }] });
  });
  it("the price comes from the amount when it is missing, and a smaller amount is a discount", () => {
    const b = cleanBill(bill([line({ pieces: 10, amount: 5000 }), line({ pieces: 10, rate: 500, amount: 4750 }), line({ pieces: 3, rate: 33.33, amount: 100 })]), NOW);
    expect(b.lines.map((l) => [l.cost, l.off])).toEqual([[50000, 0], [50000, 25000], [3333, 0]]);
  });
  it("nothing is guessed: no day, no phone and no price stay empty", () => {
    const b = cleanBill(bill([line({ pieces: 2 }), line({ name: " " })], { supplier: null, supplier_phone: "044-2345", bill_number: null, bill_date: "2027-01-01" }), NOW);
    expect(b).toMatchObject({ supplier: "", phone: "", invoice: "", day: "", total: 0, off: 0, other: 0 });
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0].cost).toBe(0);
    expect(cleanBill(bill([], { bill_date: "24/12/2026" }), NOW).day).toBe("");
  });
  it("numbers that make no sense do not come through", () => {
    const b = cleanBill(bill([line({ pieces: -4, rate: -10, sizes: [{ size: "M", pieces: -4 }], box: { left: 50, top: 10, right: 20, bottom: 30 } })], { discount: -5, added: Number.NaN }), NOW);
    expect(b.lines[0]).toMatchObject({ qty: 0, cost: 0, box: null, sizes: [{ size: "M", qty: 0 }] });
    expect([b.off, b.other]).toEqual([0, 0]);
  });
  it("discount and transport belong to the sum", () => {
    const b = cleanBill(bill([line({ pieces: 10, rate: 100 })], { discount: 50, added: 120, total: 1070 }), NOW);
    expect(billSum(b)).toBe(b.total);
  });
  it("spreads evenly, the middle sizes first", () => {
    expect(spread(26, 4)).toEqual([6, 7, 7, 6]);
    expect(spread(5, 3)).toEqual([2, 2, 1]);
    expect(spread(0, 2)).toEqual([0, 0]);
    expect(spread(5, 0)).toEqual([]);
  });
});

const list: Article[] = [
  { productId: 1, name: "Oxford shirt", code: "OX-204", brand: "Sample", colour: "Sky", sizes: ["38", "40", "42"], codes: ["OX204-SKY-38", "890100001"] },
  { productId: 1, name: "Oxford shirt", code: "OX-204", brand: "Sample", colour: "White", sizes: ["38", "40", "42"], codes: ["OX204-WHI-38"] },
  { productId: 2, name: "Formal trouser", code: "FT-118", brand: "Sample", colour: "Navy", sizes: ["30", "32"], codes: [] },
  { productId: 3, name: "Polo T-shirt", code: "PT-045", brand: "", colour: "Olive", sizes: ["M", "L"], codes: [] },
  { productId: 4, name: "Linen shirt", code: "LS-01", brand: "", colour: "Sky", sizes: ["38", "40"], codes: [] },
];
const seek = (name: string, code = "", colour = "", sizes: string[] = []) => findArticle({ name, code, colour, sizes: sizes.map((size) => ({ size, qty: 1 })) }, list);

describe("Each line finds its article", () => {
  it("by the number, with or without the dash", () => {
    expect(seek("Shirt", "ox 204", "Sky")).toEqual({ productId: 1, colour: "Sky" });
    expect(seek("Anything", "890100001")).toEqual({ productId: 1, colour: "Sky" });
    expect(seek("Trouser", "FT118")).toEqual({ productId: 2, colour: "Navy" });
    // The colour stands in the name
    expect(seek("Oxford white", "OX204")).toEqual({ productId: 1, colour: "White" });
  });
  it("a colour that the shop does not have yet stays with its article", () => {
    expect(seek("Oxford shirt", "OX-204", "Maroon")).toEqual({ productId: 1, colour: "Maroon" });
  });
  it("the same name in a new colour is the same article", () => {
    expect(seek("Oxford shirt", "", "Black")).toEqual({ productId: 1, colour: "Black" });
    expect(seek("Formal trousers", "", "Grey")).toEqual({ productId: 2, colour: "Grey" });
    expect(seek("Oxford shirt black", "", "Black")).toEqual({ productId: 1, colour: "Black" });
    // Only a part of the name is not enough
    expect(seek("Trouser", "", "Grey")).toBeNull();
  });
  it("two colours and no word about it: a person decides", () => {
    expect(seek("Oxford shirt", "OX-204")).toBeNull();
    expect(seek("Oxford shirt")).toBeNull();
  });
  it("by the name, also when it is written a little differently", () => {
    expect(seek("Oxford shirts", "", "Sky")).toEqual({ productId: 1, colour: "Sky" });
    expect(seek("Formal Trousers Navy")).toEqual({ productId: 2, colour: "Navy" });
    expect(seek("Polo Tee", "", "Olive")).toEqual({ productId: 3, colour: "Olive" });
    expect(seek("Oxfrd shirt sky")).toEqual({ productId: 1, colour: "Sky" });
  });
  it("something else is a new product", () => {
    expect(seek("Cotton kurta", "", "Maroon")).toBeNull();
    expect(seek("Shirt")).toBeNull();
    expect(seek("Casual shirt", "", "Black")).toBeNull();
  });
  it("words are compared one to one", () => {
    expect(words("Men's T Shirts (Navy)")).toEqual(["tshirt", "navy"]);
    expect(alike(["shirt"], [])).toBe(0);
    expect(alike(["shirt", "sky"], ["shirt", "sky"])).toBe(1);
  });
  it("Tamil names work too", () => {
    const own: Article[] = [{ productId: 9, name: "பருத்தி சட்டை", code: "", brand: "", colour: "", sizes: ["40"], codes: [] }];
    expect(findArticle({ name: "பருத்தி சட்டை", code: "", colour: "", sizes: [] }, own)).toEqual({ productId: 9, colour: "" });
  });
});

describe("The supplier", () => {
  const all = [{ id: 5, name: "Sample Garments", phone: "9000000001" }, { id: 6, name: "Second Textiles Pvt Ltd", phone: "" }];
  it("is found by the phone or the name", () => {
    expect(findSupplier({ supplier: "Other name", phone: "9000000001" }, all)).toBe(5);
    expect(findSupplier({ supplier: "M/s Second Textiles", phone: "" }, all)).toBe(6);
    expect(findSupplier({ supplier: "Third Fashions", phone: "9000000009" }, all)).toBe(0);
    expect(findSupplier({ supplier: "", phone: "" }, all)).toBe(0);
  });
});

describe("The size of the picture", () => {
  it("keeps to the limits and to the shape", () => {
    expect(sizeFor(800, 600)).toEqual([800, 600]);
    for (const [w, h] of [[4000, 3000], [3000, 4000], [9000, 700], [1200, 6000], [2576, 2576]]) {
      const [a, b] = sizeFor(w, h);
      expect(Math.ceil(a / 28) * Math.ceil(b / 28)).toBeLessThanOrEqual(4784);
      expect(Math.max(Math.ceil(a / 28), Math.ceil(b / 28)) * 28).toBeLessThanOrEqual(2576);
      expect(Math.abs(a / b / (w / h) - 1)).toBeLessThan(0.01);
    }
  });
});

describe("New sizes of an article", () => {
  it("take the prices of its other sizes, and come once only", async () => {
    const s = await shop(), p = await s.product("Oxford shirt", [["38", 0], ["40", 0]], 129000, 78000);
    const colour = p.v[0].colour;
    await s.db.transaction((tx) => addSizes(tx, s.who, p.id, colour, ["44", "44", "40"], 80000));
    const v = await s.db.query.variants.findMany({ where: (v, { eq }) => eq(v.productId, p.id) });
    expect(v.map((x) => x.size).sort()).toEqual(["38", "40", "44"]);
    expect(v.find((x) => x.size === "44")).toMatchObject({ price: 129000, cost: 80000, stock: 0, colour });
    // Another colour becomes its own row
    await s.db.transaction((tx) => addSizes(tx, s.who, p.id, "Maroon", ["40"]));
    const all = await articles(s.db, s.a.id);
    expect(all.filter((a) => a.productId === p.id).map((a) => a.colour).sort()).toEqual([colour, "Maroon"].sort());
    // Another branch cannot do it
    await expect(s.db.transaction((tx) => addSizes(tx, s.there, p.id, colour, ["46"]))).rejects.toThrow("not there any more");
  });
});
