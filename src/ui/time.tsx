import { addDays, isDay, monthEnd, monthName, monthStart, showDay, shortDay, today, weekStart } from "@/lib/format";
import { Choose } from "./form";
import { link, one, Picks } from "./parts";

export type Span = { key: string; from: string; to: string; /** For a button: "December" */ name: string; /** For a sentence: "in December" */ say: string };
type Asked = Record<string, string | string[] | undefined>;
const noYear = (day: string) => monthName(day).replace(` ${today().slice(0, 4)}`, "");
/** The days that a report is about, from the address: ?time=month, or ?time=days&from=…&to=… */
export function spanOf(q: Asked, first = "month"): Span {
  const day = today(), month = monthStart(day), before = monthStart(addDays(month, -1)), april = `${Number(day.slice(5, 7)) > 3 ? day.slice(0, 4) : Number(day.slice(0, 4)) - 1}-04-01`;
  const make = (key: string, from: string, to: string, name: string, say: string): Span => ({ key, from, to, name, say });
  switch (one(q.time) || first) {
    case "today": return make("today", day, day, "Today", "today");
    case "yesterday": return make("yesterday", addDays(day, -1), addDays(day, -1), "Yesterday", "yesterday");
    case "week": return make("week", weekStart(day), day, "This week", "this week");
    case "last": return make("last", before, monthEnd(before), noYear(before), `in ${noYear(before)}`);
    case "year": return make("year", april, day, "Since 1 April", `since ${showDay(april)}`);
    case "all": return make("all", "2000-01-01", day, "All", "in all");
    case "days": {
      let from = isDay(one(q.from)) ? one(q.from) : month, to = isDay(one(q.to)) ? one(q.to) : day;
      if (from > to) [from, to] = [to, from];
      return make("days", from, to, "Dates", from === to ? `on ${showDay(from)}` : `from ${shortDay(from)} to ${showDay(to)}`);
    }
    default: return make("month", month, day, noYear(day), `in ${noYear(day)}`);
  }
}
/** Buttons for the time, and two fields for any other days */
export function TimePick({ path, q, span, keys = ["today", "week", "month", "last", "year"] }: { path: string; q: Asked; span: Span; keys?: string[] }) {
  return (
    <div className="tools time-pick">
      <Picks label="Time" items={[...keys, "days"].map((k) => ({ name: spanOf({ ...q, time: k }).name, on: span.key === k, href: link(path, q, { time: k, page: null, id: null, ...(k === "days" ? { from: span.from < "2001" ? monthStart(today()) : span.from, to: span.to } : { from: null, to: null }) }) }))} />
      {span.key === "days" ? <><Choose name="from" label="From" type="date" value={span.from} /><Choose name="to" label="To" type="date" value={span.to} /></> : null}
    </div>
  );
}
