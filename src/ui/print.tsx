"use client";
import { useEffect } from "react";
import { icons } from "./icons";
/** A roll has no fixed length: the paper gets exactly as long as the bill, so that nothing is cut and no paper is lost */
function fitRoll() {
  const roll = document.querySelector<HTMLElement>(".on-screen .pp-roll");
  if (!roll) return;
  const style = document.getElementById("roll-size") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "roll-size" }));
  // On the screen it has 8 mm more room above and below than on paper
  const high = Math.ceil((roll.offsetHeight / 96) * 25.4 - 8) + 1;
  style.textContent = `@page{size:${roll.classList.contains("pp-58") ? 58 : 80}mm ${high}mm;margin:0}`;
}
/** Opens the print window of the browser when all pictures have arrived */
export function PrintNow({ on = true }: { on?: boolean }) {
  useEffect(() => {
    if (!on) return;
    let gone = false;
    (async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }))));
      if (!gone) { fitRoll(); window.print(); }
    })();
    return () => { gone = true; };
  }, [on]);
  return null;
}
export const PrintButton = () => <button type="button" className="btn btn-small no-print" onClick={() => { fitRoll(); window.print(); }}>Print</button>;
/** Prints a page of the program without leaving this one */
export function printFrame(url: string) {
  document.querySelector(".print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.title = "Printing";
  frame.src = url;
  document.body.append(frame);
}
/** A button that prints another page of the program */
export function PrintIt({ url, tool, children }: { url: string; tool?: string; children?: React.ReactNode }) {
  const go = () => printFrame(`${url}${url.includes("?") ? "&" : "?"}auto=1`);
  return tool ? <button type="button" className="tool" aria-label={tool} title={tool} onClick={go}><Glyph /></button> : <button type="button" className="btn btn-small btn-line" onClick={go}>{children}<Glyph /></button>;
}
const Glyph = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons.print} /></svg>;
