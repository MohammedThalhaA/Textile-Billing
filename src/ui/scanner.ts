"use client";

import { useEffect, useRef, useState, type KeyboardEvent as Key, type RefObject } from "react";

export type Box = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isBox = (el: Element | null): el is Box => !!el && el.matches("textarea, select, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=file], [type=range], [type=color])");
/** A field for words, where a code may be meant to stand: a reference, a note, the number of a parcel */
export const forWords = (el: Box) => !el.matches("select, [inputmode=numeric], [inputmode=decimal], [type=number], [type=date], [type=month], [type=tel]");
/** Writes into a field as if somebody had typed it, so that React takes notice */
export function write(el: Box, value: string) {
  const kind = el instanceof HTMLSelectElement ? HTMLSelectElement : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(kind === HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

/** A page may want some codes for itself before they go into a field: a piece of the open bill that comes back. True when it has taken the code. */
const firsts = new Set<{ current: (code: string) => boolean }>();
export function useScanFirst(want: (code: string) => boolean) {
  const now = useRef(want);
  useEffect(() => { now.current = want; });
  useEffect(() => { firsts.add(now); return () => { firsts.delete(now); }; }, []);
}

/**
 * A scanner is a keyboard that types very fast and presses Enter at the end. Its code belongs to the bill, wherever the cursor stands: in the
 * field for the pieces it would otherwise become twenty thousand shirts. `take` gets the code, and the field it has landed in with what stood
 * there before. With `home`, letters that are typed while no field is chosen go into `own`, the field for scanning.
 */
export function useScanner(own: RefObject<HTMLInputElement | null>, take: (code: string, spot: Box | null, before: string) => void, { wanted, home = true }: { wanted?: () => boolean; home?: boolean } = {}) {
  const now = useRef({ take, wanted });
  useEffect(() => { now.current = { take, wanted }; });
  useEffect(() => {
    let code = "", at = 0, slowest = 0, spot: Element | null = null, before = "";
    const on = (e: KeyboardEvent) => {
      if (!e.isTrusted || e.key === "Shift") return;
      const me = own.current, over = document.querySelector("dialog[open]");
      // A small window keeps its keys for itself. After saving, the next scan closes it.
      const mine = !!me && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && (!over || over.contains(me) || over.matches(".done-box")) && now.current.wanted?.() !== false;
      if (!mine) { code = ""; return; }
      const gap = e.timeStamp - at;
      if (e.key.length === 1) {
        if (code && gap <= 60) slowest = Math.max(slowest, gap);
        else { code = ""; slowest = 0; spot = document.activeElement; before = isBox(spot) ? spot.value : ""; }
        code += e.key;
        at = e.timeStamp;
        if (home && !over && e.key !== " " && !isBox(document.activeElement)) me.focus({ preventScroll: true });
        return;
      }
      const found = code;
      code = "";
      // Nobody types four letters and Enter this fast, and for short codes it has to be faster still
      if ((e.key !== "Enter" && e.key !== "Tab") || found.length < 4 || gap > 120 || (found.length < 6 && slowest > 35)) return;
      const box = isBox(spot) && spot !== me ? spot : null;
      // Some fields want codes themselves: the search for a bill, the barcode of a new product
      if (box?.matches("[type=search], [data-scan]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // In the field for scanning itself every code is meant for the field
      if (spot !== me && [...firsts].some((f) => f.current(found))) {
        if (box) write(box, before);
        else if (me.value) write(me, "");
        if (document.activeElement === me) me.blur();
        return;
      }
      now.current.take(found, box, before);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [own, home]);
}

/**
 * A list that comes from the server while somebody types. Enter takes the marked entry, but never one that belongs to older letters: when the
 * answer is still on its way, Enter waits for it. Then the only entry is taken at once, and several are shown.
 */
export function useFound<T>(text: string, ask: (q: string, signal: AbortSignal) => Promise<T[]>, take: (x: T) => void, /** Enter, and nothing fits */ nobody?: () => void) {
  const [list, setList] = useState<T[]>([]), [at, setAt] = useState(0), [asked, setAsked] = useState("");
  const now = useRef({ ask, take, nobody }), early = useRef(false);
  useEffect(() => { now.current = { ask, take, nobody }; });
  useEffect(() => {
    early.current = false;
    if (text.trim().length < 2) { setList([]); setAsked(""); return; }
    const c = new AbortController(), t = setTimeout(async () => {
      try {
        const found = await now.current.ask(text, c.signal);
        if (c.signal.aborted) return;
        setAt(0);
        setAsked(text);
        const sure = early.current && found.length === 1, lost = early.current && !found.length;
        early.current = false;
        setList(sure ? [] : found);
        if (sure) now.current.take(found[0]);
        if (lost) now.current.nobody?.();
      } catch {}
    }, 140);
    return () => { clearTimeout(t); c.abort(); };
  }, [text]);
  const keys = (e: Key) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(list.length - 1, a + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
    if (e.key === "Enter") {
      e.preventDefault();
      if (asked !== text) early.current = text.trim().length > 1;
      else if (list[at]) take(list[at]);
      else nobody?.();
    }
  };
  /** Nothing fits what stands in the field now */
  const none = !!asked && asked === text && !list.length;
  return { list, at, none, keys, clear: () => setList([]) };
}
