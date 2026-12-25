"use client";

import Link from "next/link";
import { Icon, Named, type IconName } from "@/ui/parts";
import { readNews } from "./actions";

export type Line = { key: string; icon: IconName; name: string; small: string; time: string; href?: string; act?: string };
/** Opening one of them makes it read */
export function Feed({ rows, fresh }: { rows: Line[]; fresh?: boolean }) {
  const seen = (key: string) => () => { if (fresh) void readNews([key]); };
  return (
    <ul className="feed">
      {rows.map((r) => (
        <li key={r.key}>
          <span className={`dot ${fresh ? "now" : ""}`}><Icon name={r.icon} /></span>
          <Named name={r.name} small={r.small} />
          <time>{r.time}</time>
          {r.href && r.act ? <Link href={r.href} className="pick" onClick={seen(r.key)}>{r.act}</Link> : null}
        </li>
      ))}
    </ul>
  );
}
