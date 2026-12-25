import { monthName, rs, today } from "@/lib/format";
export type TagItem = { name: string; code: string; colour: string; size: string; fit: string; barcode: string; price: number; mrp: number; bought?: string | null };
export type TagLook = { size: string; shop: boolean; code: boolean; mrp: boolean; price: boolean; big: boolean; month: boolean; sheet: boolean };
export const tagSizes: Record<string, { name: string; w: number; h: number; hole?: boolean }> = {
  "50x75": { name: "50 × 75 mm, hangs on a thread", w: 50, h: 75, hole: true }, "50x38": { name: "50 × 38 mm sticker", w: 50, h: 38 }, "50x25": { name: "50 × 25 mm sticker", w: 50, h: 25 }, "38x25": { name: "38 × 25 mm sticker", w: 38, h: 25 },
};
/** How many tags lie beside and below each other on an A4 page with a margin of 5 mm. They touch, so that one cut serves two. */
export const onSheet = (size: string) => {
  const s = tagSizes[size] ?? tagSizes["50x75"], across = Math.floor(200 / s.w), down = Math.floor(286 / s.h);
  return { across, all: across * down };
};
export function TagPaper({ x, look, shop }: { x: TagItem; look: TagLook; shop: string }) {
  const s = tagSizes[look.size] ?? tagSizes["50x75"];
  return (
    <div className={`pp-tag ${s.hole ? "pp-hang" : ""} ${s.h <= 25 ? "pp-low" : ""}`} style={{ width: `${s.w}mm`, height: `${s.h}mm` }}>
      {s.hole ? <i /> : null}
      {look.shop ? <span className="pp-tag-shop">{shop}</span> : null}
      <b>{[x.name, x.colour].filter(Boolean).join(", ")}</b>
      {look.code ? <span>{[x.code, x.fit].filter(Boolean).join(", ")}{look.month ? `, ${monthName(x.bought ?? today())}` : ""}</span> : null}
      <img src={`/barcode/${encodeURIComponent(x.barcode)}`} alt="" />
      <span className="pp-tag-no">{x.barcode}</span>
      <div><strong className={look.big ? "pp-big" : ""}>{x.size}</strong><span>{look.mrp && x.mrp > x.price ? <s>MRP {rs(x.mrp)}</s> : null}{look.price ? <strong>{rs(x.price)}</strong> : null}</span></div>
    </div>
  );
}
