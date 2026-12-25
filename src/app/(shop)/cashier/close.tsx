"use client";

import type { ReactNode } from "react";
import { money, rs, toPaise } from "@/lib/format";
import { Field, Fields, Form, Hidden, Submit } from "@/ui/form";
import { useKept } from "@/ui/kept";
import { Card, Note, PanelHead, Sums } from "@/ui/parts";
import { closeShift } from "./actions";

const notes = [500, 200, 100, 50, 20, 10];
/** Counting the drawer and closing the shift. What is typed stays when the page is left. */
export function CloseShift({ id, title, small, name, expected, needReview, children }: { id: number; title: string; small: string; name: string; expected: number; needReview: boolean; children: ReactNode }) {
  const [n, setN, empty] = useKept<Record<string, string>>(`shift-${id}`, {});
  const coins = toPaise(n.coins ?? "") ?? 0, counted = notes.reduce((a, v) => a + (Number(n[v]) || 0) * v * 100, 0) + coins;
  const any = Object.values(n).some((v) => v !== ""), diff = counted - expected;
  return (
    <div className="desk">
      <div className="fields gap">
        <Card title="Count the notes" tools={<span className="soft">Coins are put in as one amount</span>}>
          <div className="notes two">
            {notes.map((v) => (
              <div key={v}><b>₹{v}</b><span className="soft">×</span><input className="cell num" inputMode="numeric" aria-label={`Notes of ${v}`} placeholder="0" value={n[v] ?? ""} onFocus={(e) => e.target.select()} onChange={(e) => setN({ ...n, [v]: e.target.value.replace(/\D/g, "").slice(0, 5) })} /><span className="num strong">{rs((Number(n[v]) || 0) * v * 100)}</span></div>
            ))}
            <div><b>Coins</b><span className="soft">₹</span><input className="cell num" inputMode="decimal" aria-label="Coins in rupees" placeholder="0" value={n.coins ?? ""} onFocus={(e) => e.target.select()} onChange={(e) => setN({ ...n, coins: e.target.value })} /><span className="num strong">{rs(coins)}</span></div>
          </div>
        </Card>
        {children}
      </div>
      <aside className="dark panel" aria-label="Close the shift">
        <PanelHead title={title} small={small} face={name} />
        <Sums rows={[["Expected", money(expected)], ["Counted", any ? money(counted) : "Not counted yet"]]} grand={any ? [diff < 0 ? "Missing" : diff > 0 ? "Too much" : "It matches", money(Math.abs(diff))] : undefined} />
        <Form action={async (f) => { if (!any) return { ok: false, error: "Count the notes first. When the drawer is empty, write 0." }; return closeShift(f); }} onDone={empty}>
          <Hidden name="id" value={id} /><Hidden name="counted" value={String(counted / 100)} /><Hidden name="notes" value={JSON.stringify({ ...Object.fromEntries(notes.map((v) => [v, Number(n[v]) || 0])), 1: Math.round(coins / 100) })} />
          {any && diff ? <Fields n={1}><Field label="Why does it not match?*" name="reason" placeholder="Change given twice" /></Fields> : null}
          <Submit foot icon="lock">Close the shift</Submit>
        </Form>
        <Note icon="lock">{needReview ? "After closing, no more bills can be made in this shift. A manager looks at it then." : "After closing, no more bills can be made in this shift."}</Note>
      </aside>
    </div>
  );
}
