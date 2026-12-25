export type Point = [x: number, y: number];

/** How high a line through these points is at x. After its last point it is not there any more. */
export function valueAt(points: Point[], x: number) {
  const next = points.findIndex((p) => p[0] >= x);
  if (next < 0) return null;
  const [b, high] = points[next], [a, low] = points[Math.max(0, next - 1)];
  return b > a ? low + ((high - low) * (x - a)) / (b - a) : high;
}

/**
 * A soft line through points from left to right, as the path of an SVG. It never swings above or below them:
 * where nothing was sold it runs flat, and sales that only climb are drawn as a line that only climbs.
 */
export function softLine(points: Point[]) {
  const last = points.length - 1, no = (n: number) => String(Math.round(n * 100) / 100);
  if (last < 0) return "";
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0] || 1));
  // How steep the line is at each point: between two slopes of one direction their harmonic mean, at a turn flat
  const at = points.map((_, i) => {
    const a = slope[i - 1] ?? slope[0] ?? 0, b = slope[i] ?? a;
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  let path = `M${no(points[0][0])} ${no(points[0][1])}`;
  for (let i = 0; i < last; i++) {
    const [x, y] = points[i], [x2, y2] = points[i + 1], third = (x2 - x) / 3;
    path += `C${[x + third, y + at[i] * third, x2 - third, y2 - at[i + 1] * third, x2, y2].map(no).join(" ")}`;
  }
  return path;
}
