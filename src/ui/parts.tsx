import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { initials } from "@/lib/format";
import { softLine, valueAt, type Point } from "@/lib/line";
import { icons, type IconName } from "./icons";
import { Back, Going, Into, MenuButton, Patch, ShowTab } from "./side";

export type { IconName };
export const vars = (v: Record<string, string | number>) => v as CSSProperties;

export function Icon({ name, w = 2.6, className }: { name: IconName; w?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={icons[name]} />
    </svg>
  );
}

/** Photo of a product, or a drawing until the shop has added one */
export function Pic({ photo, art, hang, className = "", style }: { photo?: number | null; art?: string | null; hang?: boolean; className?: string; style?: CSSProperties }) {
  const url = photo ? `/file/${photo}` : `/art/${encodeURIComponent(art || "shirt:sky")}${hang ? "?hang=1" : ""}`;
  return <b className={`art ${photo ? "photo" : ""} ${className}`} style={{ ...style, backgroundImage: `url("${url}")` }} />;
}
export const Face = ({ name, style }: { name: string; style?: CSSProperties }) => <span className="face" style={style}>{initials(name)}</span>;

/** back: the page this one belongs to. It gets a way back beside its heading. */
export function Page({ title, back, tools, top, children }: { title: ReactNode; back?: string; tools?: ReactNode; top?: ReactNode; children: ReactNode }) {
  return (
    <main className="screen" data-pace="work">
      <div className="screen-head">
        <MenuButton />
        {back ? <Back to={back} /> : null}
        <Patch />
        {typeof title === "string" ? <h1>{title}</h1> : title}
        <div className="tools">{tools}</div>
      </div>
      {top}
      {children}
    </main>
  );
}

export function State({ is = "ok", children }: { is?: "ok" | "off" | "due" | "late"; children: ReactNode }) {
  return (
    <span className="state" data-state={is === "due" || is === "late" ? is : undefined} data-long={typeof children === "string" && children.length > 13 ? "" : undefined}>
      <Icon name={is === "ok" ? "check" : is === "off" ? "minus" : is === "due" ? "clock" : "warn"} />
      {children}
    </span>
  );
}

type NamedProps = { name: ReactNode; small?: ReactNode; href?: string; face?: string; photo?: number | null; art?: string | null; hot?: boolean };
export function Named({ name, small, href, face, photo, art, hot }: NamedProps) {
  return (
    <div className="named">
      {face ? <Face name={face} style={{ width: "2.875rem", height: "2.875rem", fontSize: "1rem", background: "var(--color-ink)" }} /> : (photo || art) && <Pic photo={photo} art={art} />}
      <span>
        <strong className={typeof name === "string" && /^([A-Z0-9]{1,6}(-[A-Z]{1,3})?-\d{3,}|\d{1,2} [A-Z][a-z]{2}( \d{4})?)$/.test(name) ? "number" : undefined}>{href ? <Link href={href} className="open" scroll={false}>{name}<Going /></Link> : name}</strong>
        {small ? <small className={hot ? "minus" : undefined}>{small}</small> : null}
      </span>
    </div>
  );
}

export type Row = { key: string | number; cells: ReactNode[]; on?: boolean; inside?: ReactNode; fresh?: boolean };
/** ">Total" is a number column, "!Actions" has no visible head. On a phone each row becomes a card, titled by the column "main". */
export function Table({ cols, rows, foot, min, main = 0, empty }: { cols: string[]; rows: Row[]; foot?: ReactNode[]; min?: number; main?: number; empty?: ReactNode }) {
  if (!rows.length && empty) return <>{empty}</>;
  const names = cols.map((c) => (/^[>!]/.test(c) ? c.slice(1) : c));
  const isNum = cols.map((c) => c[0] === ">");
  const cells = (list: ReactNode[], title: number) =>
    list.map((x, i) => (
      <td key={i} className={isNum[i] ? "num" : undefined} data-name={cols[i][0] === "!" ? "" : names[i]} data-title={i === title ? "" : undefined} data-none={x === "" || x == null || x === false ? "" : undefined}>
        {x}
      </td>
    ));
  return (
    <div className="sheet">
      <table style={min ? { minWidth: `${min}rem` } : undefined}>
        <thead>
          <tr>
            {cols.map((c, i) => (c[0] === "!" ? <th key={i} aria-label={names[i]} /> : <th key={i} className={isNum[i] ? "num" : undefined}>{names[i]}</th>))}
          </tr>
        </thead>
        <tbody>
          {rows.flatMap((r) => [
            <tr key={r.key} aria-selected={r.on || undefined} data-new={r.fresh ? "" : undefined}>{cells(r.cells, main)}</tr>,
            r.inside ? <tr key={`${r.key}-in`} className="inside"><td colSpan={cols.length}>{r.inside}</td></tr> : null,
          ])}
        </tbody>
        {foot ? <tfoot><tr>{cells(foot, foot.findIndex((x) => x !== "" && x != null))}</tr></tfoot> : null}
      </table>
    </div>
  );
}

export function Empty({ icon = "box", title, children, tools }: { icon?: IconName; title: string; children?: ReactNode; tools?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-mark"><Icon name={icon} /></span>
      <h2 className="title">{title}</h2>
      {children ? <p>{children}</p> : null}
      {tools ? <div className="tools">{tools}</div> : null}
    </div>
  );
}

export const Card = ({ title, tools, children, className = "", style }: { title?: ReactNode; tools?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties }) => (
  <section className={`card ${className}`} style={style}>
    {title ? <header><h2 className="title">{title}</h2>{tools}</header> : null}
    {children}
  </section>
);
export const Desk = ({ children, panel, width }: { children: ReactNode; panel: ReactNode; width?: string }) => (
  <div className="desk" style={width ? vars({ "--panel": width }) : undefined}>
    <div className="fields gap">{children}</div>
    {panel}
  </div>
);
export const Panel = ({ children, label }: { children: ReactNode; label?: string }) => <aside className="dark panel" aria-label={label}><Into />{children}</aside>;
export const PanelHead = ({ title, small, face, tools }: { title: ReactNode; small?: ReactNode; face: string; tools?: ReactNode }) => (
  <div className="buyer">
    <Face name={face} />
    <Named name={title} small={small} />
    {tools}
  </div>
);
export const Note = ({ icon = "warn", children }: { icon?: IconName; children: ReactNode }) => <p className="note"><Icon name={icon} /><span>{children}</span></p>;

/** The figures of an amount run in one after another, later only those that change. The right amount stands there from the start. */
export const Roll = ({ children: text }: { children: string }) => (
  <span className="roll" role="img" aria-label={text}>{[...text].map((c, i, all) => <i key={`${all.length - i}${c}`} style={vars({ "--i": i })}>{c}</i>)}</span>
);
/** Sign, name, figure, a small line below it. Then where a click leads to, what its label says, and what is drawn beside the figure. */
export type Tile = [icon: IconName, name: ReactNode, figure: ReactNode, small?: ReactNode, more?: { href?: string; hint?: string; art?: ReactNode }];
/** The first figure is the orange one. "lead": as on the dashboard, with the first one wide and the sign above the name. */
export function Tiles({ list, lead, n }: { list: Tile[]; lead?: boolean; n?: number }) {
  return (
    <dl className={`tiles ${lead ? "tiles-lead" : ""}`} style={vars({ "--n": n ?? list.length })}>
      {list.map(([icon, name, figure, small, x], i) => (
        <div key={i} className={`tile ${i ? "" : "hot-tile"}`} style={vars({ "--i": i, "--len": typeof figure === "string" ? figure.length : 1 })}>
          <dt><span className="tile-icon"><Icon name={icon} w={2.2} /></span>{x?.href ? <Link href={x.href} className="open" title={x.hint}>{name}<Going /></Link> : <span>{name}</span>}</dt>
          <dd><b>{typeof figure === "string" ? <Roll>{figure}</Roll> : figure}</b></dd>
          {small ? <small>{small}</small> : null}
          {x?.art}
        </div>
      ))}
    </dl>
  );
}
/** The last days as small columns, today in orange. As long as there is nothing, nothing is drawn. */
export function Week({ days }: { days: number[] }) {
  const top = Math.max(0, ...days);
  return top ? <span className="week" aria-hidden="true">{days.map((d, i) => <i key={i} style={vars({ "--h": Math.round((Math.max(0, d) / top) * 100), "--i": i })} />)}</span> : null;
}
/** The sales of today as a line that climbs until now, over that of the day before. Points: how far the day is, 0 to 1, and what was sold until then. */
export function DayLine({ today, before }: { today: Point[]; before: Point[] }) {
  const [x, sum] = today[today.length - 1], old = before[before.length - 1][1], top = Math.max(1, sum, old), high = (n: number) => 100 - (n / top) * 100;
  const path = (points: Point[]) => softLine(points.map(([a, n]) => [a * 100, high(n)])), line = path(today);
  // The word stands at the right end, under both lines. They only climb: what is free where the word begins is free as far as it goes.
  const under = Math.max(high(valueAt(before, 0.55) ?? old), x > 0.45 ? high(valueAt(today, 0.55) ?? sum) : 0);
  return (
    <span className="day-line" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="under"><path d={`${line}V100H0Z`} /></svg>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">{old ? <path d={path(before)} className="before" /> : null}<path d={line} /></svg>
      {old ? <em style={{ top: `${under}%` }}>Yesterday</em> : null}
      <i style={{ left: `${x * 100}%`, top: `${high(sum)}%` }} />
    </span>
  );
}
export function Sums({ rows, grand }: { rows: [ReactNode, ReactNode][]; grand?: [ReactNode, ReactNode] }) {
  return (
    <dl className="sums">
      {rows.map(([a, b], i) => <div key={i}><dt>{a}</dt><dd>{b}</dd></div>)}
      {grand ? <div className="grand"><dt>{grand[0]}</dt><dd>{typeof grand[1] === "string" ? <Roll>{grand[1]}</Roll> : grand[1]}</dd></div> : null}
    </dl>
  );
}
export function Todo({ rows }: { rows: { icon: IconName; name: ReactNode; small?: ReactNode; end?: ReactNode; href?: string }[] }) {
  return (
    <ul className="todo">
      {rows.map((r, i) => (
        <li key={i}>
          <span className="dot"><Icon name={r.icon} /></span>
          <Named name={r.name} small={r.small} href={r.href} />
          {r.end ? <span className="num">{r.end}</span> : null}
        </li>
      ))}
    </ul>
  );
}
/** One colour for all, orange for the largest. "none" is said over drawn lanes as long as there is nothing. */
export function Lanes({ rows, none }: { rows: { key: string | number; name: ReactNode; value: ReactNode; size: number }[]; none?: ReactNode }) {
  const top = Math.max(1, ...rows.map((r) => r.size));
  if (!rows.length) return <div className="lanes lanes-none"><p className="soft">{none}</p>{[100, 64, 38].map((w, i) => <i key={w} aria-hidden="true" style={vars({ "--w": w, "--i": i })} />)}</div>;
  return (
    <div className="lanes">
      {rows.map((r) => (
        <div key={r.key}>
          <span>{r.name}</span>
          <span className="num" style={{ fontWeight: 600 }}>{r.value}</span>
          {r.size > 0 ? <i style={vars({ "--w": (r.size / top) * 100 })} /> : null}
        </div>
      ))}
    </div>
  );
}

/** Columns for days or hours. Only the one meant is orange, and only it and the top one carry a number. "none" is said over drawn columns as long as there is nothing. */
export function Chart({ bars, now, show, none }: { bars: { name: string; value: number; tip?: string }[]; now: number; show: (n: number) => string; none?: ReactNode }) {
  const most = Math.max(0, ...bars.map((b) => b.value));
  if (most <= 0 && none) return (
    <div className="chart-none">
      <div aria-hidden="true">{[34, 48, 40, 58, 52, 70, 86, 38, 50, 44, 62, 55, 76, 96].map((h, i) => <i key={i} style={vars({ "--h": h, "--i": i })} />)}</div>
      <div className="none-box">{none}</div>
    </div>
  );
  const step = niceStep(most / 3);
  const top = step * 3;
  const best = bars.findIndex((b) => b.value === most);
  return (
    <div className="chart" data-full={most > top * 0.93 ? "" : undefined} role="img" aria-label={bars.map((b) => `${b.tip ?? b.name} ${show(b.value)}`).join(", ")}>
      <div className="scale">{[3, 2, 1, 0].map((n) => <span key={n}>{show(step * n)}</span>)}</div>
      <div className="days" data-many={bars.length > 16 ? "" : undefined} style={vars({ "--n": Math.max(2, bars.length) })}>
        {bars.map((b, i) => (
          <div key={i} className={`day ${i === now ? "is-now" : ""}`} style={vars({ "--h": top ? (Math.max(0, b.value) / top) * 100 : 0, "--i": i })} data-tip={`${b.tip ?? b.name}: ${show(b.value)}`} tabIndex={0}>
            {b.value > 0 && (i === now || i === best) ? <b>{show(b.value)}</b> : null}
            <span>{b.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function niceStep(raw: number) {
  if (raw <= 0) return 0;
  const unit = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * unit >= raw) ?? 10) * unit;
}

export type TabItem = { name: string; href: string; on?: boolean; n?: number };
export const Tabs = ({ items }: { items: TabItem[] }) => (
  <nav className="tabs" aria-label="Parts of this page">
    {items.map((x) => <Link key={x.name} href={x.href} aria-current={x.on ? "page" : undefined}>{x.name}{x.n ? <> <b>{x.n}</b></> : null}<Going /></Link>)}
    <ShowTab />
  </nav>
);
export const Picks = ({ items, label = "Show" }: { items: TabItem[]; label?: string }) => (
  <nav className="picks" aria-label={label}>
    {items.map((x) => <Link key={x.name} href={x.href} scroll={false} className="pick" aria-current={x.on ? "true" : undefined}>{x.name}{x.n != null ? <b>{x.n}</b> : null}<Going /></Link>)}
  </nav>
);
export const Btn = ({ href, icon, line, wide, children, keys }: { href: string; icon?: IconName; line?: boolean; wide?: boolean; children: ReactNode; keys?: string }) => {
  const inside = <>{children}{icon ? <Icon name={icon} /> : null}{keys ? <span className="key">{keys}</span> : null}</>;
  const look = `btn ${wide ? "btn-wide" : "btn-small"} ${line ? "btn-line" : ""}`;
  // Files are fetched by the browser itself, pages by the program
  return /^\/(export|file)/.test(href) ? <a href={href} className={look} download>{inside}</a> : <Link href={href} className={look}>{inside}<Going /></Link>;
};
export const ToolLink = ({ href, icon, label }: { href: string; icon: IconName; label: string }) => <Link href={href} className="tool" aria-label={label} title={label} scroll={false}><Icon name={icon} /><Going /></Link>;
export const Tools = ({ children }: { children: ReactNode }) => <div className="tools">{children}</div>;
export const Foot = ({ children, end }: { children?: ReactNode; end?: ReactNode }) => <div className="foot-line"><span>{children}</span><span>{end}</span></div>;

/** Keeps what is in the address and changes only what is given. null takes it out. */
export function link(path: string, now: Record<string, string | string[] | undefined>, change: Record<string, string | number | null | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...now, ...change })) if (v != null && v !== "" && !Array.isArray(v)) q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
export type Query = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
/** Splits long lists into pages */
export const Pager = ({ path, query, page, size, all }: { path: string; query: Record<string, string | string[] | undefined>; page: number; size: number; all: number }) => {
  const last = Math.max(1, Math.ceil(all / size));
  if (all <= size) return <Foot>{all ? `${all} in the list` : ""}</Foot>;
  return (
    <Foot end={<span className="tools">
      {page > 1 ? <ToolLink href={link(path, query, { page: page - 1 })} icon="left" label="Page before" /> : null}
      <span>Page {page} of {last}</span>
      {page < last ? <ToolLink href={link(path, query, { page: page + 1 })} icon="right" label="Next page" /> : null}
    </span>}>{(page - 1) * size + 1} to {Math.min(all, page * size)} of {all}</Foot>
  );
};
