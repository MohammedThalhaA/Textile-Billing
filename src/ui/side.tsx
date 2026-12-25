"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { icons, type IconName } from "./icons";
import { initials } from "@/lib/format";
import { leave, changeBranch } from "@/app/login/actions";
import { alive } from "./alive";
import "./motion.js";

export type Place = { name: string; icon: IconName; href?: string; n?: number; inside?: { name: string; href: string }[] };
const Glyph = ({ name, w = 2.3, className }: { name: IconName; w?: number; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} data-i={name}><path d={icons[name]} /></svg>
);

/** Inside a link: says from the click on that this one was meant, until its page is there. So the choice shows at once, also on a slow line. */
export function Going() {
  const { pending } = useLinkStatus();
  return <i className="going" data-on={pending || undefined} aria-hidden="true" />;
}

const size = "(min-width: 62rem)", wide = () => matchMedia(size).matches;
/** Closed on a wide screen: only the icons stay. On a narrow one the dashboard comes in over the page instead. */
const onlyIcons = () => wide() && document.documentElement.dataset.dash === "icons";
const watchIcons = (tell: () => void) => {
  const seen = new MutationObserver(tell), screen = matchMedia(size);
  seen.observe(document.documentElement, { attributeFilter: ["data-dash"] });
  screen.addEventListener("change", tell);
  return () => { seen.disconnect(); screen.removeEventListener("change", tell); };
};
function flip() {
  const root = document.documentElement;
  if (wide()) {
    root.dataset.dash = root.dataset.dash === "icons" ? "shown" : "icons";
    try { localStorage.setItem("dash", root.dataset.dash); } catch {}
  } else root.dataset.drawer = root.dataset.drawer === "open" ? "" : "open";
}
const shut = () => { document.documentElement.dataset.drawer = ""; };
/** With icons only, a name comes up beside the icon that is meant */
function beside({ target }: { target: EventTarget }) {
  const on = (target as Element).closest<HTMLElement>("a, button");
  if (!on || !onlyIcons()) return;
  const at = on.getBoundingClientRect();
  on.style.setProperty("--mid", `${at.top + at.height / 2}px`);
}
/** Moves the list, and nothing but the list, until this stands in it */
function intoList(on?: Element | null) {
  const list = on?.closest("nav");
  if (!on || !list) return;
  const a = on.getBoundingClientRect(), b = list.getBoundingClientRect();
  list.scrollTop += Math.min(0, a.top - b.top) || Math.max(0, a.bottom - b.bottom);
}

/** Brings the side dashboard back */
export const MenuButton = () => (
  <button type="button" className="dash-open no-print" aria-controls="dash" aria-label="Show the side dashboard, Ctrl B" onClick={flip}><i /><i /><i /></button>
);

export function Side({ places, shop, logo, branch, branches, who, role }: { places: Place[]; shop: string; logo: number; branch: { id: number; name: string }; branches: { id: number; name: string }[]; who: string; role: string }) {
  const path = usePathname();
  const [, start] = useTransition();
  const all = places.flatMap((p) => (p.href ? [p.href] : (p.inside ?? []).map((x) => x.href)));
  // The longest address that fits, so that /wholesale/new does not also light /wholesale
  const now = all.filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
  const [open, setOpen] = useState<string | null>(null);
  // With icons only: the group whose pages stand beside its icon
  const small = useSyncExternalStore(watchIcons, onlyIcons, () => false);
  const [pages, setPages] = useState<string | null>(null);
  useEffect(() => {
    shut();
    const on = document.querySelector('.dash [aria-current="page"]');
    intoList(small ? on?.closest(".dash nav > ul > li") : on);
    setOpen(null);
  }, [path, small]);
  useEffect(() => setPages(null), [small]);
  useLayoutEffect(() => {
    // They begin level with the icon, and end inside the screen
    const group = document.querySelector<HTMLElement>(".dash [data-pages]"), list = group?.querySelector("ul");
    if (group && list) list.style.top = `${Math.max(12, Math.min(group.getBoundingClientRect().top, innerHeight - list.offsetHeight - 12))}px`;
    if (!pages) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.("[data-pages]")) setPages(null); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pages]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "b") { e.preventDefault(); flip(); }
      if (e.key === "Escape") {
        // From the pages of a group back to its icon
        document.querySelector<HTMLElement>(".dash [data-pages]:has(ul :focus) > button")?.focus();
        setPages(null);
        shut();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // On a phone a tap on the page that is open already only puts the dashboard away
  const item = (href: string, inside: ReactNode) => <Link href={href} onClick={() => { setPages(null); if (href === path) shut(); }} aria-current={href === now ? "page" : undefined}>{inside}<Going /></Link>;
  return (
    <>
      <aside className="dash no-print" id="dash" aria-label="Side dashboard" onPointerOver={beside} onFocus={beside}>
        <div className="dash-box">
          <header>
            {logo ? <img className="mark" src={`/file/${logo}`} alt="" /> : <span className="mark">{initials(shop)}</span>}
            <div>
              <strong>{shop}</strong>
              {branches.length > 1 ? (
                <label className="branch">{branch.name}<Glyph name="chev" />
                  <select aria-label="Branch" value={branch.id} onChange={(e) => { const id = Number(e.target.value); start(async () => { await changeBranch(id); }); }}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                </label>
              ) : <span className="branch">{branch.name}</span>}
            </div>
            <button type="button" className="dash-hide dash-fold" aria-controls="dash" aria-expanded={!small} aria-label={`${small ? "Open" : "Close"} the side dashboard, Ctrl B`} title={small ? undefined : "Close (Ctrl B)"} onClick={flip}><Glyph name="fold" w={2.6} /><i /><i /><i /><span className="tip">Open (Ctrl B)</span></button>
          </header>
          <nav aria-label="Main" onScroll={() => setPages(null)}>
            <ul>
              {places.map((p) => {
                const inside = <><Glyph name={p.icon} /><span className="tip">{p.name}</span>{p.n ? <b>{p.n > 99 ? "99+" : p.n}</b> : null}</>;
                if (p.href) return <li key={p.name}>{item(p.href, inside)}</li>;
                const here = p.inside!.some((x) => x.href === now);
                const shown = open === p.name ? !here : open === null ? here : here && open !== `-${p.name}`;
                return (
                  <li key={p.name} data-open={shown ? "" : undefined} data-here={here ? "" : undefined} data-pages={pages === p.name ? "" : undefined}
                    onPointerEnter={(e) => { if (small && e.pointerType === "mouse") setPages(p.name); }}
                    onPointerLeave={(e) => { if (e.pointerType === "mouse") setPages(null); }}
                    onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setPages(null); }}>
                    <button type="button" aria-expanded={small ? pages === p.name : shown} onClick={(e) => {
                      // The mouse has them open already when it clicks
                      if (small) setPages(pages === p.name && (e.nativeEvent as PointerEvent).pointerType !== "mouse" ? null : p.name);
                      else setOpen(shown ? (here ? p.name : null) : here ? null : p.name);
                    }}>{inside}<Glyph name="chev" className="turn" /></button>
                    <ul data-name={p.name}>{p.inside!.map((x) => <li key={x.href}>{item(x.href, x.name)}</li>)}</ul>
                  </li>
                );
              })}
            </ul>
          </nav>
          <footer>
            <Link href="/login?change=1" title="Change your password"><span className="face" aria-hidden="true">{initials(who)}</span><span className="tip"><strong>{who}</strong><small>{role}</small></span></Link>
            <button type="button" className="dash-hide" aria-label="Sign out" title={small ? undefined : "Sign out"} onClick={() => start(async () => { await leave(); })}><Glyph name="exit" w={2.6} /><span className="tip">Sign out</span></button>
          </footer>
        </div>
      </aside>
      <div className="dash-shade" onClick={shut} />
    </>
  );
}

/** Starts the movement once for the whole program: that of the kit, and the cards that answer to the hand */
export function Effects() {
  useEffect(() => {
    const stops = [(window as unknown as { FactoryUI: { start(): () => void } }).FactoryUI.start(), alive()];
    return () => stops.forEach((stop) => stop());
  }, []);
  return null;
}
/** The sign of the page, sewn on beside its heading */
const signs: [string, IconName][] = [
  ["/pos/return", "swap"], ["/pos", "barcode"], ["/dashboard", "home"], ["/wholesale", "box"], ["/cashier", "wallet"], ["/notifications", "bell"], ["/products/import", "sheet"], ["/products/tags", "tag"],
  ["/products", "hanger"], ["/categories", "grid"], ["/stock/transfers", "truck"], ["/stock/counts", "scan"], ["/stock/damage", "needle"], ["/stock/report", "chart"], ["/stock", "box"], ["/analysis", "chart"], ["/offers", "gift"], ["/customers", "people"],
  ["/suppliers", "truck"], ["/purchases", "box"], ["/payments", "rupee"], ["/expenses", "wallet"], ["/returns", "swap"], ["/bills", "print"], ["/day-closing", "lock"], ["/users", "user"], ["/settings", "set"],
];
export function Patch() {
  const path = usePathname(), sign = signs.find(([to]) => path === to || path.startsWith(to + "/"))?.[1];
  return sign ? <span className="patch" aria-hidden="true"><Glyph name={sign} w={2.4} /></span> : null;
}
/** Goes to where somebody came from, which is still as they left it. Opened without a page before it, it goes to the page this one belongs to:
    from /products/12 to /products, and from there to the first page. That one, the dashboard, is the only one without a way back. */
export function Back() {
  const router = useRouter(), path = usePathname(), to = path.slice(0, path.lastIndexOf("/")) || "/";
  const before = () => {
    const way = (window as unknown as { navigation?: { currentEntry: { index: number } | null; entries(): { url: string | null }[] } }).navigation;
    return way?.entries()[(way.currentEntry?.index ?? 0) - 1]?.url;
  };
  if (path === "/dashboard") return null;
  return (
    <Link href={to} className="btn btn-small btn-line way-back" aria-label="Back" title="Back" onNavigate={(e) => {
      const url = before();
      if (!url || /\/(login|setup)\b/.test(url)) return;
      e.preventDefault();
      router.back();
    }}><Glyph name="left" w={2.6} /><span>Back</span><Going /></Link>
  );
}
/** Something was chosen from a list. Where it stands below the list (always on a phone), it slides into view. */
export function Into() {
  const ref = useRef<HTMLElement>(null), q = useSearchParams(), was = useRef<string | null>(null);
  const key = ["id", "new", "edit", "pay"].map((k) => q.get(k) ?? "").join("|");
  useEffect(() => {
    const box = ref.current?.parentElement, first = was.current === null, same = was.current === key;
    was.current = key;
    if (!box || same || key === "|||") return;
    const r = box.getBoundingClientRect();
    if (r.top > innerHeight * 0.55 || r.bottom < innerHeight * 0.2) box.scrollIntoView({ block: "start", behavior: first || document.documentElement.dataset.motion !== "on" ? "auto" : "smooth" });
  }, [key]);
  return <i ref={ref} style={{ display: "none" }} />;
}
/** On a phone the tabs are wider than the screen. The one that is open slides into view. */
export function ShowTab() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current?.parentElement, on = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft += on.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - on.offsetWidth) / 2;
  });
  return <i ref={ref} style={{ display: "none" }} />;
}
export function MotionButton() {
  const [on, setOn] = useState(true);
  useEffect(() => setOn(document.documentElement.dataset.motion === "on"), []);
  return (
    <button type="button" className="motion" onClick={() => { (window as unknown as { FactoryUI: { setOn(b: boolean): void } }).FactoryUI.setOn(!on); setOn(!on); }}>
      <i><Glyph name={on ? "pause" : "right"} /></i><span>{on ? "Pause movement" : "Play movement"}</span>
    </button>
  );
}
