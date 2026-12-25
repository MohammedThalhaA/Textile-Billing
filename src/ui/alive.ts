/**
 * What lies further down waits, and rises when it is reached. This only looks and marks, the movement is in styles/alive.css:
 *   data-later  not reached yet
 *   data-came   just reached
 */
const RISES = ".screen :is(.tile, .cols > *, .stack > .card, .stack > section, .fields > .card)";

export function alive() {
  const isOn = () => document.documentElement.dataset.motion === "on";
  // React has to have taken an element over first, else it finds a mark that it did not write
  const ready = (el: Element) => Object.keys(el).some((k) => k.startsWith("__react"));
  const met = new WeakSet<Element>();
  let again = 0;
  const seen = new IntersectionObserver((list) => {
    for (const e of list) {
      if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
      const el = e.target as HTMLElement;
      seen.unobserve(el);
      delete el.dataset.later;
      el.dataset.came = "";
    }
  }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
  const look = () => {
    if (!isOn()) return;
    const fresh = [...document.querySelectorAll<HTMLElement>(RISES)].filter((el) => !met.has(el)), mine = fresh.filter(ready);
    // Measures everything first and marks after
    const low = mine.filter((el) => { met.add(el); const box = el.getBoundingClientRect(); return box.height > 0 && box.top > innerHeight - 24; });
    for (const el of low) if (!el.parentElement?.closest("[data-later]")) { el.dataset.later = ""; seen.observe(el); }
    clearTimeout(again);
    if (mine.length < fresh.length) again = window.setTimeout(look, 250);
  };
  const added = new MutationObserver((list) => { if (list.some((m) => m.addedNodes.length)) look(); });
  const start = () => {
    if (isOn()) { look(); return; }
    document.querySelectorAll<HTMLElement>("[data-later]").forEach((el) => delete el.dataset.later);
  };
  start();
  added.observe(document.body, { childList: true, subtree: true });
  addEventListener("motionchange", start);
  return () => {
    clearTimeout(again);
    added.disconnect();
    seen.disconnect();
    removeEventListener("motionchange", start);
  };
}
