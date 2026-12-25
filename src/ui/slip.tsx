import type { Paper, Settings } from "@/lib/rules";
import { PaperHead } from "./paper";

type Line = [name: string, value: string, big?: "big" | "strong"];
export type Slip = { title: string; code: string; small?: string; parts: { name?: string; rows: Line[] }[]; end?: string[]; sign: [string, string] };
type Branch = Parameters<typeof PaperHead>[0]["branch"] & { name: string };
/** The paper of a shift or a day: names on the left, amounts on the right. For the roll and for a sheet. */
export function SlipPaper({ set, branch, size, slip: s }: { set: Settings; branch: Branch; size: Paper; slip: Slip }) {
  if (size === "80" || size === "58")
    return (
      <section className={`pp-roll pp-${size}`}>
        <h2>{set.shop.name}</h2>
        <p>{branch.name}</p>
        <p className="pp-copy">{s.title}</p>
        <div className="pp-row pp-top"><span>{s.code}</span><span>{s.small}</span></div>
        {s.parts.filter((p) => p.rows.length).map((p, i) => (
          <div key={i} className="pp-lines">
            {p.name ? <div className="pp-row pp-strong"><span>{p.name}</span></div> : null}
            {p.rows.map(([a, b, big], j) => <div key={j} className={`pp-row ${big === "big" ? "pp-total" : big ? "pp-strong" : ""}`}><span>{a}</span><span>{b}</span></div>)}
          </div>
        ))}
        {s.end?.map((x) => <p key={x} className="pp-small">{x}</p>)}
        <div className="pp-row pp-signs">{s.sign.map((x) => <span key={x}>{x}</span>)}</div>
      </section>
    );
  return (
    <section className={`pp-sheet pp-${size}`}>
      <PaperHead set={set} branch={branch} title={s.title}>{s.code}{s.small ? <><br />{s.small}</> : null}</PaperHead>
      <div className="pp-parts">
        {s.parts.filter((p) => p.rows.length).map((p, i) => (
          <dl key={i}>
            {p.name ? <dt className="pp-name">{p.name}</dt> : null}
            {p.rows.map(([a, b, big], j) => <div key={j} className={big === "big" ? "pp-total" : big ? "pp-strong" : undefined}><dt>{a}</dt><dd>{b}</dd></div>)}
          </dl>
        ))}
      </div>
      {s.end?.length ? <div className="pp-pay">{s.end.map((x) => <p key={x}>{x}</p>)}</div> : null}
      <footer>{s.sign.map((x) => <p key={x} className="pp-sign">{x}</p>)}</footer>
    </section>
  );
}
