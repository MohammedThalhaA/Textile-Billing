import QRCode from "qrcode";

/** A QR code as one path, drawn in the browser or on the server */
function pathOf(text: string) {
  const { modules: m } = QRCode.create(text, { errorCorrectionLevel: "M" });
  let d = "";
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) { let w = 1; while (x + w < m.size && m.get(y, x + w)) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w; }
  return { size: m.size, d };
}
export function Qr({ text, label, className = "qr" }: { text: string; label: string; className?: string }) {
  const { size, d } = pathOf(text);
  return <svg className={className} viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={label} shapeRendering="crispEdges"><path fill="#fff" d={`M-2-2h${size + 4}v${size + 4}h-${size + 4}z`} /><path d={d} fill="#000" /></svg>;
}
/** For <img> */
export function qrImage(text: string) {
  const { size, d } = pathOf(text);
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${d}"/></svg>`)}`;
}
/** Any UPI app reads this, with the amount in it */
export const upiLink = (pay: { upi: string; upiName: string; qrAmount: boolean }, shop: string, paise: number, note = "") => {
  const q = new URLSearchParams({ pa: pay.upi, pn: pay.upiName || shop, cu: "INR", ...(pay.qrAmount && paise > 0 ? { am: (paise / 100).toFixed(2) } : {}), ...(note ? { tn: note } : {}) });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
};
