import { describe, expect, test } from "vitest";
import { backValue, countBill, cutOf, pointsFor, spread, type LiveOffer, type SaleLine } from "@/lib/bill";

const line = (rate: number, qty = 1, more: Partial<SaleLine> = {}): SaleLine => ({ productId: 1, categoryId: 1, subcategoryId: null, qty, rate: rate * 100, offer: 0, ...more });
const offer = (type: string, rule: LiveOffer["rule"], more: Partial<LiveOffer> = {}): LiveOffer => ({ id: 1, name: type, type, rule, perBill: 0, combine: false, ...more });
const off = (o: LiveOffer, lines: SaleLine[]) => cutOf(o, lines, lines.map((l) => l.qty * l.rate)).reduce((a, b) => a + b, 0) / 100;

describe("the bill", () => {
  test("adds up, with discount of the line, of the bill and rounding", () => {
    const c = countBill([line(1499), line(1899), line(799, 2, { off: { kind: "percent", value: 1000 } }), line(649)], { billOff: { kind: "percent", value: 500 } });
    expect(c.gross).toBe(564500);
    expect(c.lineOff).toBe(15980);
    expect(c.billOff).toBe(27426);
    expect(c.total % 100).toBe(0);
    expect(c.lines.reduce((a, l) => a + l.total - l.share, 0) + c.round).toBe(c.total);
  });
  test("a typed discount stands in place of the reduction of the product", () => {
    expect(countBill([line(1000, 1, { offer: 1000 })]).total).toBe(90000);
    expect(countBill([line(1000, 1, { offer: 1000, off: { kind: "percent", value: 0 } })]).total).toBe(100000);
    expect(countBill([line(1000, 1, { offer: 1000, off: { kind: "rupees", value: 25000 } })]).total).toBe(75000);
  });
  test("the customer pays the amount that was typed, also with charges and points", () => {
    const c = countBill([line(4186)], { billOff: { kind: "final", value: 400000 }, charges: 5000, points: 40, worth: 100 });
    expect(c.total).toBe(400000);
    expect(c.billOff + c.pointsOff).toBe(418600 + 5000 - 400000);
    expect(countBill([line(100)], { billOff: { kind: "final", value: 99900 } }).total).toBe(10000);
  });
  test("never goes below nothing", () => {
    expect(countBill([line(500)], { billOff: { kind: "rupees", value: 99999900 } }).total).toBe(0);
    expect(countBill([line(500)], { points: 9999, worth: 100 }).pointsOff).toBe(50000);
    expect(countBill([]).total).toBe(0);
  });
  test("points are counted for each full 100 rupees", () => {
    expect(pointsFor(418600, 1)).toBe(41);
    expect(pointsFor(9900, 1)).toBe(0);
  });
  test("parts always add up", () => {
    for (let i = 0; i < 300; i++) {
      const w = Array.from({ length: 1 + (i % 9) }, () => Math.random() * 1000), n = Math.floor(Math.random() * 100000);
      expect(spread(n, w).reduce((a, b) => a + b, 0)).toBe(n);
    }
  });
  test("pieces that come back one by one give the whole line", () => {
    const l = { qty: 3, returned: 0, total: 100000, share: 3333 };
    let sum = 0;
    for (; l.returned < 3; l.returned++) sum += backValue(l, 1);
    expect(sum).toBe(96667);
  });
});

describe("offers", () => {
  test("percent, on some categories only", () => {
    expect(off(offer("category", { value: 1000, categoryIds: [2] }), [line(1000), line(500, 2, { categoryId: 2 })])).toBe(100);
    expect(off(offer("category", { value: 1000, categoryIds: [7] }), [line(500, 1, { subcategoryId: 7 })])).toBe(50);
  });
  test("rupees off each piece, for the first pieces only", () => {
    expect(off(offer("amount", { value: 10000 }, { perBill: 2 }), [line(1000, 3)])).toBe(200);
  });
  test("buy 2 get 1: the cheapest is free", () => {
    const o = offer("free", { buy: 2, get: 1 });
    expect(off(o, [line(1000), line(800)])).toBe(0);
    expect(off(o, [line(1000), line(800), line(600)])).toBe(600);
    expect(off(o, [line(1000, 5), line(600)])).toBe(1600);
    expect(off({ ...o, perBill: 1 }, [line(1000, 5), line(600)])).toBe(600);
  });
  test("two shirts, one free belt", () => {
    const o = offer("free", { buy: 2, get: 1, categoryIds: [1], freeCategoryIds: [2] });
    const belt = line(649, 1, { categoryId: 2, productId: 9 });
    expect(off(o, [line(1499), belt])).toBe(0);
    expect(off(o, [line(1499, 2), belt])).toBe(649);
    expect(off(o, [line(1499, 2), { ...belt, qty: 2 }])).toBe(649);
    expect(off(o, [line(1499, 4), { ...belt, qty: 2 }])).toBe(1298);
  });
  test("the second one at half price", () => {
    expect(off(offer("cheaper", { buy: 1, get: 1, value: 5000 }), [line(1000), line(600)])).toBe(300);
  });
  test("above an amount", () => {
    const o = offer("min", { min: 399900, value: 30000, how: "rupees" });
    expect(off(o, [line(3998)])).toBe(0);
    expect(off(o, [line(3999)])).toBe(300);
    expect(off(offer("min", { min: 100000, value: 1000, how: "percent", max: 15000 }), [line(5000)])).toBe(150);
  });
  test("3 T-shirts for 1199, as often as it fits", () => {
    const o = offer("slabs", { how: "price", slabs: [{ qty: 3, value: 119900 }] });
    expect(off(o, [line(449, 2)])).toBe(0);
    expect(off(o, [line(449, 3)])).toBe(148);
    expect(off(o, [line(449, 7)])).toBe(296);
  });
  test("more pieces, more percent", () => {
    const o = offer("slabs", { how: "percent", slabs: [{ qty: 3, value: 500 }, { qty: 5, value: 1000 }] });
    expect(off(o, [line(100, 2)])).toBe(0);
    expect(off(o, [line(100, 4)])).toBe(20);
    expect(off(o, [line(100, 5)])).toBe(50);
  });
  test("the best one is taken, or all that may be combined", () => {
    const a = offer("percent", { value: 1000 }, { id: 1 }), b = offer("bill", { value: 30000, how: "rupees" }, { id: 2 });
    expect(countBill([line(1000)], { offers: [a, b] }).offers).toEqual([{ id: 2, name: "bill", amount: 30000 }]);
    const both = countBill([line(1000)], { offers: [{ ...a, combine: true }, { ...b, combine: true }] });
    expect(both.offers).toHaveLength(2);
    expect(both.total).toBe(60000);
    expect(both.lines[0].share).toBe(40000);
  });
});
