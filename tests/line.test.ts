import { expect, test } from "vitest";
import { softLine, valueAt, type Point } from "@/lib/line";

/** Heights along the path, 20 steps per piece */
function heights(path: string) {
  const out: number[] = [], [start, ...parts] = path.slice(1).split("C").map((p) => p.trim().split(/\s+/).map(Number));
  let y = start[1];
  for (const [, y1, , y2, , y3] of parts) {
    for (let i = 0; i <= 20; i++) { const t = i / 20, u = 1 - t; out.push(u ** 3 * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3); }
    y = y3;
  }
  return out;
}
test("a line goes through its points and never swings over them", () => {
  const points: Point[] = [[0, 100], [10, 100], [20, 40], [30, 40], [40, 38], [50, 0]], path = softLine(points), all = heights(path);
  expect(path.startsWith("M0 100C")).toBe(true);
  expect(path.endsWith(" 50 0")).toBe(true);
  expect(path.split("C")).toHaveLength(points.length);
  // Heights go down on a screen: sales that only climb give a line that only climbs
  for (let i = 1; i < all.length; i++) expect(all[i]).toBeLessThanOrEqual(all[i - 1] + 0.01);
  expect(Math.min(...all)).toBeGreaterThanOrEqual(-0.01);
  expect(Math.max(...all)).toBeLessThanOrEqual(100.01);
});
test("one point or none does not break it", () => {
  expect(softLine([])).toBe("");
  expect(softLine([[0, 5]])).toBe("M0 5");
  expect(softLine([[0, 5], [0, 5]])).not.toContain("NaN");
});
test("the height between two points, and nothing after the last one", () => {
  const points: Point[] = [[0, 0], [0.5, 100], [0.8, 100]];
  expect(valueAt(points, 0)).toBe(0);
  expect(valueAt(points, 0.25)).toBe(50);
  expect(valueAt(points, 0.7)).toBe(100);
  expect(valueAt(points, 0.9)).toBeNull();
});
