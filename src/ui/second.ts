"use client";
/** What the second screen, turned to the customer, shows. The counter tells it on every change. */
export type Second = {
  counter: string; name: string; lines: { name: string; small: string; art: string | null; photoId: number | null; total: number }[]; toPay: number; less: number; points: number | null; earn: number; upi: string; done: { total: number; change: number } | null;
};
let channel: BroadcastChannel | null = null;
export function tellSecond(s: Second) {
  try {
    localStorage.setItem("ffb-second", JSON.stringify(s));
    (channel ??= new BroadcastChannel("ffb-second")).postMessage(s);
  } catch {}
}
export function hearSecond(on: (s: Second) => void) {
  try { const s = localStorage.getItem("ffb-second"); if (s) on(JSON.parse(s)); } catch {}
  const c = new BroadcastChannel("ffb-second");
  c.onmessage = (e) => on(e.data);
  return () => c.close();
}
