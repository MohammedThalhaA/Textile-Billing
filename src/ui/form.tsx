"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { newKey } from "@/lib/format";
import type { Done } from "@/lib/stop";
import { icons, type IconName } from "./icons";
import { useScanner } from "./scanner";
import "./motion.js";

type Kit = { start(): () => void; isOn(): boolean; setOn(on: boolean): void; toast(text: string): void };
const kit = () => (window as unknown as { FactoryUI: Kit }).FactoryUI;
export const toast = (text: string) => kit().toast(text);

const Glyph = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
);

type Bad = { field?: string; text: string } | null;
const State = createContext<{ busy: boolean; bad: Bad }>({ busy: false, bad: null });

/** Runs an action, says what happened, and goes where the action sends */
export function useAct() {
  const [busy, start] = useTransition();
  const router = useRouter();
  const lost = useRef("");
  /** The work gets a key. When the answer got lost, the next try takes the same key along, so that nothing is saved twice. */
  const run = <T,>(work: (once: string) => Promise<Done<T>>, then?: (r: Done<T>) => void) =>
    start(async () => {
      let r: Done<T>;
      const once = lost.current || newKey();
      try {
        r = await work(once);
        lost.current = "";
      } catch {
        lost.current = once;
        r = { ok: false, error: "No answer from the server. Please check the internet and try once more." };
      }
      if (!r.ok && r.ask === "saved") router.refresh();
      if (r.ok) {
        if (r.say) toast(r.say);
        // Busy until the next page is there: a second press on the way there would save once more
        if (r.go) { const to = r.go; start(() => router.push(to, { scroll: false })); }
      } else if (!then) toast(r.error);
      then?.(r);
    });
  return { busy, run };
}

type FormProps = Omit<ComponentProps<"form">, "action"> & {
  action: (data: FormData) => Promise<Done<never> | Done>;
  /** Empties the fields after saving */
  clear?: boolean;
  onDone?: (data: unknown) => void;
  /** The page shows <Wrong /> itself, near its button */
  own?: boolean;
  children: ReactNode;
};
/** What is wrong with the form around it */
export function Wrong() {
  const { bad } = useContext(State);
  return bad ? <p className="bad" role="alert">{bad.text}</p> : null;
}
/** A form that keeps what was typed when something is wrong */
export function Form({ action, clear, onDone, own, children, className = "stack", ...rest }: FormProps) {
  const { busy, run } = useAct();
  const [bad, setBad] = useState<Bad>(null);
  const form = useRef<HTMLFormElement>(null), going = useRef(false);
  return (
    <State.Provider value={{ busy, bad }}>
      <form
        ref={form}
        className={className}
        noValidate
        {...rest}
        onSubmit={(e) => {
          e.preventDefault();
          // A window with its own form may stand inside another form
          e.stopPropagation();
          if (busy || going.current) return;
          going.current = true;
          const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          setBad(null);
          run((once) => { data.set("once", once); return action(data) as Promise<Done>; }, (r) => {
            going.current = false;
            if (!r.ok) {
              setBad({ field: r.field, text: r.error });
              const el = r.field ? form.current?.elements.namedItem(r.field) : null;
              if (el instanceof HTMLElement) el.focus();
              return;
            }
            if (clear) form.current?.reset();
            onDone?.(r.data);
          });
        }}
      >
        {children}
        {own ? null : <Wrong />}
      </form>
    </State.Provider>
  );
}

/** `foot`: the last button of a side panel. It stays in sight while the rest of a long panel scrolls behind it. */
export function Submit({ children, icon, keys, small, line, foot, name, value }: { children: ReactNode; icon?: IconName; keys?: string; small?: boolean; line?: boolean; foot?: boolean; name?: string; value?: string }) {
  const { busy } = useContext(State);
  const ref = useRef<HTMLButtonElement>(null);
  useKeys(keys ?? "", () => ref.current?.click());
  const button = (
    <button ref={ref} className={`btn ${small ? "btn-small" : "btn-wide"} ${line ? "btn-line" : ""}`} data-busy={busy || undefined} name={name} value={value}>
      {busy ? <span className="gear" /> : null}
      {children}
      {icon && !busy ? <Glyph name={icon} /> : null}
      {keys ? <span className="key">{keys}</span> : null}
    </button>
  );
  return foot ? <div className="panel-end">{button}</div> : button;
}

type FieldProps = Omit<ComponentProps<"input">, "list"> & { label: string; note?: ReactNode; wide?: boolean | 2; options?: readonly (string | { value: string | number; name: string })[]; suggest?: string[]; rows?: number };
/** A field. Star in the label = has to be filled in */
export function Field({ label, note, wide, options, suggest, rows, name, className, ...rest }: FieldProps) {
  const { bad } = useContext(State);
  const list = useId();
  const wrong = !!bad?.field && bad.field === name;
  const common = { name, className: `input ${className ?? ""}`, "aria-invalid": wrong || undefined };
  return (
    <label className={`label ${wide === 2 ? "two" : wide ? "all" : ""}`}>
      <span>{label.replace("*", "")}{label.includes("*") ? <em> *</em> : null}</span>
      {options ? (
        <select {...common} {...(rest as unknown as ComponentProps<"select">)}>
          {options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.name}</option>))}
        </select>
      ) : rows ? (
        <textarea {...common} rows={rows} {...(rest as unknown as ComponentProps<"textarea">)} />
      ) : (
        <input autoComplete="off" {...common} list={suggest ? list : undefined} max={rest.type === "date" ? "9999-12-31" : undefined} {...rest} />
      )}
      {suggest ? <datalist id={list}>{suggest.map((s) => <option key={s} value={s} />)}</datalist> : null}
      {note ? <small>{note}</small> : null}
    </label>
  );
}
export const Fields = ({ n = 2, children }: { n?: number; children: ReactNode }) => <div className={`form ${n > 3 ? "form-many" : ""}`} style={{ "--n": n } as React.CSSProperties}>{children}</div>;
export const Hidden = ({ name, value }: { name: string; value: string | number }) => <input type="hidden" name={name} value={value} readOnly />;
export const Switch = ({ children, name, ...rest }: ComponentProps<"input"> & { children?: ReactNode }) => (
  <label className="switch"><input type="checkbox" name={name} {...rest} /><i />{children ? <span>{children}</span> : null}</label>
);
export function Radios({ name, label, items, value, onPick }: { name: string; label: string; items: readonly { value: string; name: string }[]; value: string; onPick?: (v: string) => void }) {
  return (
    <fieldset className="picks" aria-label={label}>
      {items.map((x) => (
        <label key={x.value} className="pick">
          {onPick ? <input type="radio" name={name} value={x.value} checked={x.value === value} onChange={() => onPick(x.value)} /> : <input type="radio" name={name} value={x.value} defaultChecked={x.value === value} />}
          {x.name}
        </label>
      ))}
    </fieldset>
  );
}

/** A button that does one thing at once. ask = a question before things that cannot be taken back. */
export function Act({ action, children, icon, ask, line, wide, tool, className }: { action: () => Promise<Done>; children?: ReactNode; icon?: IconName; ask?: string; line?: boolean; wide?: boolean; tool?: string; className?: string }) {
  const { busy, run } = useAct();
  const [open, setOpen] = useState(false);
  const go = () => run(action, (r) => { setOpen(false); if (!r.ok) toast(r.error); });
  return (
    <>
      <button type="button" className={className ?? (tool ? "tool" : `btn ${wide ? "btn-wide" : "btn-small"} ${line ? "btn-line" : ""}`)} aria-label={tool} title={tool} data-busy={busy || undefined} onClick={() => (ask ? setOpen(true) : go())}>
        {busy ? <span className="gear" /> : null}{children}{icon && !busy ? <Glyph name={icon} /> : null}
      </button>
      {ask ? (
        <Window open={open} close={() => setOpen(false)} title="Are you sure?">
          <p className="soft">{ask}</p>
          <div className="two-buttons">
            <button type="button" className="btn btn-line" onClick={() => setOpen(false)}>No, go back</button>
            <button type="button" className="btn" data-busy={busy || undefined} onClick={go}>{busy ? <span className="gear" /> : null}Yes</button>
          </div>
        </Window>
      ) : null}
    </>
  );
}

/**
 * A window that is closed with a click of the mouse gives the cursor back to the field from before, but Edge and Chrome then take no
 * letters there: the next scan would be lost. Leaving the field and coming back repairs it.
 */
export const wake = () => setTimeout(() => {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) { el.blur(); el.focus({ preventScroll: true }); }
});

/** A small window over the page */
export function Window({ open, close, title, small, children, wide }: { open: boolean; close: () => void; title: ReactNode; small?: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Not on the server and not in the first picture of the page: there it has nowhere to hang yet
  const [used, setUsed] = useState(false);
  useEffect(() => { if (open) setUsed(true); }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) {
      d.showModal();
      (d.querySelector<HTMLElement>("[data-first]") ?? d.querySelector<HTMLElement>("input:not([type=hidden], [type=radio], [type=checkbox]), select"))?.focus();
    }
    if (!open && d?.open) { d.close(); wake(); }
  }, [open, used]);
  if (!used) return null;
  // It hangs on the page itself, because a form may not stand inside a form
  return createPortal(
    <dialog ref={ref} className={`over ${wide ? "over-wide" : ""}`} onClose={close} onKeyDown={(e) => e.stopPropagation()} onMouseDown={(e) => { if (e.target === ref.current) close(); }}>
      {open ? (
        <section className="card window">
          <header><h2 className="title">{title}</h2><button type="button" className="tool" aria-label="Close" onClick={close}><Glyph name="close" /></button></header>
          {small ? <p className="soft">{small}</p> : null}
          {children}
        </section>
      ) : null}
    </dialog>,
    document.body,
  );
}
/** A button that opens a small window with a form inside. It closes itself when the form was saved. */
export function Opener({ button, icon, line, wide, tool, title, small, big, children }: { button?: ReactNode; icon?: IconName; line?: boolean; wide?: boolean; tool?: string; title: ReactNode; small?: ReactNode; big?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={tool ? "tool" : `btn ${wide ? "btn-wide" : "btn-small"} ${line ? "btn-line" : ""}`} aria-label={tool} title={tool} onClick={() => setOpen(true)}>{button}{icon ? <Glyph name={icon} /> : null}</button>
      <Window open={open} close={() => setOpen(false)} title={title} small={small} wide={big}><Closer.Provider value={() => setOpen(false)}>{children}</Closer.Provider></Window>
    </>
  );
}
const Closer = createContext<(() => void) | null>(null);
/** A form inside an Opener */
export function WindowForm(props: FormProps) {
  const close = useContext(Closer);
  return <Form {...props} onDone={(d) => { props.onDone?.(d); close?.(); }} />;
}

/** The search field of a list. Writes into the address, so that the page can be sent and gone back to. */
/** With `jump`, Enter also asks the page to open the only thing that fits (?enter=1) */
/** A long hint would be cut off on a phone. Behind the | stands a shorter one for it. */
export function useHint(hint: string) {
  const [long, short = long] = hint.split("|"), [small, setSmall] = useState(false);
  useEffect(() => setSmall(matchMedia("(max-width: 49.99rem)").matches), []);
  return small ? short : long;
}
export function Find({ hint, icon = "search", name = "q", jump }: { hint: string; icon?: IconName; name?: string; jump?: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (box.current) box.current.value = new URLSearchParams(location.search).get(name) ?? ""; }, [name]);
  useKeys("F2", () => { box.current?.focus(); box.current?.select(); });
  const go = (v: string, enter = false) => {
    const u = new URL(location.href);
    if (jump && enter && v.trim()) u.searchParams.set("enter", "1"); else u.searchParams.delete("enter");
    if (v.trim()) u.searchParams.set(name, v.trim()); else u.searchParams.delete(name);
    u.searchParams.delete("page");
    u.searchParams.delete("id");
    start(() => router.replace(u.pathname + u.search, { scroll: false }));
  };
  // Where things are scanned to open them, it works from everywhere on the page
  useScanner(box, (code) => { clearTimeout(wait.current); if (box.current) { box.current.value = code; box.current.focus({ preventScroll: true }); } go(code, true); }, { home: false, wanted: () => !!jump && !document.querySelector("[data-items]") });
  return (
    <div className="field field-small find" data-busy={busy || undefined}>
      <i>{busy ? <span className="gear" /> : <Glyph name={icon} />}</i>
      <input ref={box} type="search" aria-label="Find" placeholder={useHint(hint)} autoComplete="off" onChange={(e) => { clearTimeout(wait.current); const v = e.target.value; wait.current = setTimeout(() => go(v), 220); }} onKeyDown={(e) => { if (e.key === "Enter") { clearTimeout(wait.current); go(e.currentTarget.value, true); } }} />
      <span className="key">F2</span>
    </div>
  );
}

/** Keys such as F2 or Escape. Works everywhere on the page, not while a small window is open. */
export function useKeys(key: string, act: () => void) {
  const last = useRef(act);
  useEffect(() => { last.current = act; });
  useEffect(() => {
    if (!key) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== key || e.repeat || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]") && key !== "Escape") return;
      e.preventDefault();
      last.current();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [key]);
}

/** A field in the address that is not a search, such as a day or a category */
export function Choose({ name, label, options, value, type }: { name: string; label: string; options?: { value: string | number; name: string }[]; value: string; type?: "date" | "month" }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const go = (v: string) => {
    const u = new URL(location.href);
    if (v) u.searchParams.set(name, v); else u.searchParams.delete(name);
    u.searchParams.delete("page");
    start(() => router.replace(u.pathname + u.search, { scroll: false }));
  };
  return options ? (
    <select className="choose" aria-label={label} title={label} value={value} data-busy={busy || undefined} onChange={(e) => go(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.name}</option>)}</select>
  ) : (
    <input className="choose" type={type} aria-label={label} title={label} defaultValue={value} key={value} onChange={(e) => { if (e.target.value) go(e.target.value); }} />
  );
}
