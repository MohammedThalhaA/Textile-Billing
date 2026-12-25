import { inWords, many, money, plain, showDay, showTime } from "@/lib/format";
import { modeName, type Paper, type Settings } from "@/lib/rules";

/* The bill as it comes out of the printer. The same part is used on paper, for the customer's link and in the settings. */
export type PaperBill = {
  kind: "retail" | "wholesale";
  /** Something else than a bill, such as a quotation */
  title?: string;
  /** Who has helped the customer */
  seller?: string;
  until?: string | null;
  /** Number of the old bill, on the paper for goods that came back */
  of?: string;
  code: string;
  at: string | Date;
  day: string;
  late?: boolean;
  maker?: string;
  counter?: string;
  branch: { name: string; address: string; phone: string };
  customer?: { name: string; phone?: string; address?: string; shipping?: string };
  lines: { name: string; code?: string; size?: string; colour?: string; qty: number; rate: number; off: number; total: number; note?: string }[];
  back?: { code: string; bill: string; lines: { name: string; size?: string; qty: number; total: number }[]; total: number; refund?: number; mode?: string; advance?: number };
  gross: number;
  /** Everything taken off the whole bill: offers, discount, points */
  taken: { name: string; amount: number }[];
  round: number;
  charges?: number;
  total: number;
  pays: { mode: string; amount: number }[];
  /** What came in after the day of the bill, and what was taken off because goods came back */
  later?: number;
  credited?: number;
  due: number;
  dueDay?: string | null;
  transport?: string;
  lr?: string;
  points?: number;
  note?: string;
};
type Props = { bill: PaperBill; set: Settings; size: Paper; qr?: string; copy?: string };

const about = (l: { code?: string; size?: string; colour?: string }, code: boolean) => [code && l.code, l.colour, l.size && `size ${l.size}`].filter(Boolean).join(", ");
const saved = (b: PaperBill) => b.lines.reduce((a, l) => a + l.off, 0) + b.taken.reduce((a, x) => a + x.amount, 0);
const paidBy = (b: PaperBill) => b.pays.filter((p) => p.amount > 0).map((p) => (b.pays.length > 1 || b.due ? `${modeName(p.mode)} ${money(p.amount)}` : modeName(p.mode))).join(", ");

/** What is under the line: for an exchange the difference */
const endOf = (b: PaperBill) => {
  const n = b.total - (b.back?.total ?? 0);
  return n < 0 ? { name: b.back?.advance ? "Kept for you" : `Paid back${b.back?.mode ? `, ${modeName(b.back.mode)}` : ""}`, amount: -n } : { name: b.of ? "Total back" : "Total", amount: n };
};

export function BillPaper(p: Props) {
  return p.size === "80" || p.size === "58" ? <Roll {...p} /> : asInvoice(p.bill, p.size) ? <Invoice {...p} /> : <Sheet {...p} />;
}

function Roll({ bill: b, set, size, qr, copy }: Props) {
  const { shop, bill: look } = set;
  return (
    <section className={`pp-roll pp-${size}`}>
      {shop.logoId ? <img className="pp-logo" src={`/file/${shop.logoId}`} alt="" /> : null}
      <h2>{shop.name}</h2>
      <p>{b.branch.address || shop.address}{b.branch.phone || shop.phone ? <><br />Phone {b.branch.phone || shop.phone}</> : null}</p>
      {copy ? <p className="pp-copy">{copy}</p> : null}
      {b.of ? <p className="pp-copy">Goods that came back</p> : null}
      <div className="pp-row pp-top"><span>{b.of ? "Return" : "Bill"} {b.code}</span><span>{showDay(b.day)}{b.late ? "" : `, ${showTime(b.at)}`}</span></div>
      {b.customer?.name ? <div className="pp-row"><span>{b.customer.name}</span><span>{b.customer.phone}</span></div> : null}
      <div className="pp-lines">
        {b.lines.map((l, i) => (
          <div key={i} className="pp-row">
            <span>{l.name}<small>{[about(l, look.code), `${l.qty}\u00a0×\u00a0${money(l.rate)}`, l.off ? `less\u00a0${money(l.off)}` : ""].filter(Boolean).join(", ")}</small>{l.note ? <small>{l.note}</small> : null}</span>
            <span>{money(l.total)}</span>
          </div>
        ))}
        {b.back?.lines.map((l, i) => <div key={`b${i}`} className="pp-row"><span>{l.name}<small>Came back from bill {b.back!.bill}{l.size ? `, size ${l.size}` : ""}, {l.qty}</small></span><span>{money(-l.total)}</span></div>)}
      </div>
      {b.taken.map((x) => <div key={x.name} className="pp-row"><span>{x.name}</span><span>{money(-x.amount)}</span></div>)}
      {b.charges ? <div className="pp-row"><span>{b.kind === "wholesale" ? "Transport and other" : "Other charges"}</span><span>{money(b.charges)}</span></div> : null}
      {b.round ? <div className="pp-row"><span>Round-off</span><span>{money(b.round)}</span></div> : null}
      <div className="pp-row pp-total"><span>{endOf(b).name}</span><span>{money(endOf(b).amount)}</span></div>
      {b.of ? <><p>From bill {b.of}</p>{b.pays.map((p) => <div key={p.mode} className="pp-row"><span>{p.mode}</span><span>{money(p.amount)}</span></div>)}</> : paidBy(b) ? <div className="pp-row"><span>Paid</span><span>{paidBy(b)}</span></div> : null}
      {b.later ? <div className="pp-row"><span>Paid later</span><span>{money(b.later)}</span></div> : null}
      {b.credited ? <div className="pp-row"><span>Taken off, goods came back</span><span>{money(b.credited)}</span></div> : null}
      {b.due ? <div className="pp-row pp-strong"><span>Still to pay</span><span>{money(b.due)}</span></div> : null}
      {look.saved && !b.of && saved(b) > 0 ? <p className="pp-strong">You saved {money(saved(b))}</p> : null}
      {look.points && b.points != null ? <p>Your points now: {b.points}</p> : null}
      {qr && look.qr ? <><img className="pp-qr" src={qr} alt="QR code of this bill" /><p>Scan to see this bill on your phone.</p></> : null}
      {b.of ? null : <p>{look.footer}</p>}
      {look.terms && !b.of ? <p className="pp-small">{look.terms}</p> : null}
      {b.seller ? <p className="pp-small">Served by {b.seller}</p> : null}
      {look.maker && b.maker ? <p className="pp-small">Made by {b.maker}{b.counter ? `, ${b.counter}` : ""}</p> : null}
    </section>
  );
}

/** What makes one article, whatever its size */
const articleKey = (l: PaperBill["lines"][number]) => [l.name, l.code, l.colour, l.rate, l.note].join("|");
/** Wholesale: one row for each article, with its sizes beside it, such as 38 × 4, 40 × 8 */
export function byArticle(list: PaperBill["lines"]) {
  const out: PaperBill["lines"] = [];
  for (const l of list) {
    const same = out.find((o) => articleKey(o) === articleKey(l)), size = l.size ? `${l.size}\u00a0×\u00a0${l.qty}` : "";
    if (same) Object.assign(same, { qty: same.qty + l.qty, off: same.off + l.off, total: same.total + l.total, size: [same.size, size].filter(Boolean).join(", ") });
    else out.push({ ...l, size });
  }
  return out;
}
function Sheet({ bill: b, set, size, qr, copy }: Props) {
  const { shop, bill: look, pay } = set, trade = b.kind === "wholesale", lines = trade ? byArticle(b.lines) : b.lines;
  const name = trade && shop.wholesaleName ? shop.wholesaleName : shop.name, terms = b.title ? "" : trade ? look.tradeTerms : look.terms;
  const off = b.lines.some((l) => l.off);
  return (
    <section className={`pp-sheet pp-${size}`}>
      <header>
        <div className="pp-shop">
          {shop.logoId ? <img className="pp-logo" src={`/file/${shop.logoId}`} alt="" /> : null}
          <div><h2>{name}</h2><p>{b.branch.address || shop.address}{b.branch.phone || shop.phone ? <><br />Phone: {b.branch.phone || shop.phone}</> : null}</p></div>
        </div>
        <div className="pp-end"><b>{copy ?? b.title ?? (b.of ? "Credit note" : trade ? "Invoice" : "Bill")}</b><p>{b.code}<br />{showDay(b.day)}{b.late ? "" : `, ${showTime(b.at)}`}{b.until ? <><br />Good until {showDay(b.until)}</> : null}{look.maker && b.maker ? <><br />Made by {b.maker}</> : null}</p></div>
      </header>
      {b.customer?.name ? <div className="pp-to"><div><span>{b.title ? "For" : "Billed to"}</span><strong>{b.customer.name}</strong><p>{[b.customer.phone, b.customer.address].filter(Boolean).join(", ")}</p></div>{b.customer.shipping ? <div><span>Goods go to</span><p>{b.customer.shipping}</p></div> : null}</div> : null}
      <table>
        <thead><tr><th>#</th><th>{trade ? "Description" : "Item"}</th><th>{trade ? "Sizes" : "Size"}</th><th className="num">{trade ? "Quantity" : "Pieces"}</th><th className="num">{trade ? "Wholesale" : "Rate"}</th>{off ? <th className="num">Discount</th> : null}<th className="num">Amount</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td>{l.name}<small>{[look.code && l.code, l.colour, l.note].filter(Boolean).join(", ")}</small></td><td>{l.size}</td><td className="num">{l.qty}</td><td className="num">{money(l.rate)}</td>{off ? <td className="num">{l.off ? money(l.off) : ""}</td> : null}<td className="num">{money(l.total)}</td></tr>
          ))}
          {b.back?.lines.map((l, i) => <tr key={`b${i}`}><td /><td>{l.name}<small>Came back from bill {b.back!.bill}</small></td><td>{l.size}</td><td className="num">{l.qty}</td><td />{off ? <td /> : null}<td className="num">{money(-l.total)}</td></tr>)}
        </tbody>
      </table>
      <div className="pp-foot">
        <div className="pp-pay">
          {qr && look.qr ? <img src={qr} alt="QR code of this bill" /> : null}
          <p>{b.of ? <>From bill {b.of}<br />{b.pays.map((p) => <span key={p.mode}>{p.mode}: {money(p.amount)}<br /></span>)}</> : paidBy(b) ? <>Paid by {paidBy(b)}<br /></> : null}{b.later ? <>Paid later: {money(b.later)}<br /></> : null}{b.credited ? <>Taken off, goods came back: {money(b.credited)}<br /></> : null}{b.due ? <>Still to pay: <b>{money(b.due)}</b>{b.dueDay ? `, before ${showDay(b.dueDay)}` : ""}<br /></> : null}{look.words ? <b>{inWords(endOf(b).amount)}</b> : null}
            {b.transport || b.lr ? <><br />Sent with {b.transport}{b.lr ? `, LR ${b.lr}` : ""}</> : null}</p>
        </div>
        <dl>
          <div><dt>Items, {many(b.lines.reduce((a, l) => a + l.qty, 0), "piece")}</dt><dd>{money(b.lines.reduce((a, l) => a + l.total, 0))}</dd></div>
          {b.back ? <div><dt>Came back</dt><dd>{money(-b.back.total)}</dd></div> : null}
          {b.taken.map((x) => <div key={x.name}><dt>{x.name}</dt><dd>{money(-x.amount)}</dd></div>)}
          {b.charges ? <div><dt>Transport and other</dt><dd>{money(b.charges)}</dd></div> : null}
          {b.round ? <div><dt>Round-off</dt><dd>{money(b.round)}</dd></div> : null}
          <div className="pp-total"><dt>{endOf(b).name}</dt><dd>{money(endOf(b).amount)}</dd></div>
        </dl>
      </div>
      {b.kind === "wholesale" && pay.account ? <p className="pp-bank">Bank: {pay.bank}, {pay.accountName}, account {pay.account}, IFSC {pay.ifsc}</p> : null}
      <footer><p>{b.of ? "" : <>{terms ? <>{terms}<br /></> : null}{b.note && trade ? b.note : look.footer}</>}</p><p className="pp-sign">For {name}</p></footer>
    </section>
  );
}

/* ---------- The wholesale invoice: one table that fills an A4 page ---------- */
/** Quotations and goods that came back keep their own paper */
export const asInvoice = (b: PaperBill, size: Paper) => b.kind === "wholesale" && size === "A4" && !b.title && !b.of && !b.back;
/** The margin belongs to the paper itself, so it is there whatever is chosen in the print window */
export const invoicePage = "@page{size:A4;margin:0}";

const amount = (paise: number) => money(paise).replace("₹", "");
const letterSizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL", "6XL"];
/** Numbers first, then S to XXL, then everything else as it came */
const rank = (size: string) => { const n = Number(size), i = letterSizes.indexOf(size.toUpperCase()); return Number.isFinite(n) ? n : i < 0 ? 2000 : 1000 + i; };
/** How many lines a text needs in so many millimetres, rather one too many than one too few */
const linesIn = (text: string | undefined, mm: number, letter = 1.9) => (text ? text.split("\n").reduce((n, x) => n + Math.max(1, Math.ceil((x.length * letter) / mm)), 0) : 0);
const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);

function Invoice({ bill: b, set, qr, copy }: Props) {
  const { shop, bill: look, pay } = set, rows = byArticle(b.lines), name = shop.wholesaleName || shop.name, code = qr && look.qr ? qr : "";
  const address = b.branch.address || shop.address, phone = b.branch.phone || shop.phone, pieces = sum(b.lines.map((l) => l.qty)), goods = sum(b.lines.map((l) => l.total));
  const off = b.lines.some((l) => l.off), about = (l: PaperBill["lines"][number]) => [look.code && l.code, l.colour, l.note].filter(Boolean).join(", ");

  /* Each size gets a column of its own. Where they do not fit beside each other, they stand in one column as 38 × 4, 40 × 8. */
  const sizes = [...new Set(b.lines.flatMap((l) => (l.size ? [l.size] : [])))].sort((x, y) => rank(x) - rank(y));
  const room = off ? 52 : 72, wide = Math.min(9, room / Math.max(1, sizes.length)), grid = sizes.length > 0 && wide >= 7.2 && sizes.every((s) => s.length <= (wide < 9 ? 3 : 4)), text = sizes.length > 0 && !grid;
  const has = (size: string, row?: PaperBill["lines"][number]) => sum(b.lines.filter((l) => l.size === size && (!row || articleKey(l) === articleKey(row))).map((l) => l.qty)) || "";
  const product = room + 46 - (grid ? wide * sizes.length : text ? 56 : 0), cells = 5 + (grid ? sizes.length : text ? 1 : 0) + (off ? 1 : 0);

  const facts: [string, string][] = [["Invoice no.", b.code], ["Date", `${showDay(b.day)}${b.late ? "" : `, ${showTime(b.at)}`}`]];
  if (b.due && b.dueDay) facts.push(["Pay before", showDay(b.dueDay)]);
  if (b.transport) facts.push(["Sent with", b.transport]);
  if (b.lr) facts.push(["LR number", b.lr]);
  const before: [string, string][] = [["Goods", amount(goods)], ...b.taken.map((x): [string, string] => [x.name, amount(-x.amount)])];
  if (b.charges) before.push(["Transport and other", amount(b.charges)]);
  if (b.round) before.push(["Round-off", amount(b.round)]);
  const after = b.pays.filter((p) => p.amount > 0).map((p): [string, string] => [p.mode === "advance" ? "From the advance" : `Paid by ${modeName(p.mode)}`, amount(p.amount)]);
  if (b.later) after.push(["Paid later", amount(b.later)]);
  if (b.credited) after.push(["Goods came back", amount(b.credited)]);
  const words = look.words ? inWords(b.total) : "", notes: [string, string][] = [];
  if (b.note) notes.push(["Note", b.note]);
  if (look.tradeTerms) notes.push(["Terms", look.tradeTerms]);
  if (pay.account) notes.push(["Bank", [pay.bank, pay.accountName, `account ${pay.account}`, pay.ifsc && `IFSC ${pay.ifsc}`].filter(Boolean).join(", ")]);
  if (!notes.length && look.footer) notes.push(["", look.footer]);

  /* Which rows go on which page, in millimetres. Everything but the rows has its place on each page, the money and the signatures stand on the last one. */
  const top = 9.3 + Math.max(shop.logoId ? 18 : 0, linesIn(name, 105, 4.2) * 8.2 + 1 + (linesIn(address, 100) + (phone ? 1 : 0)) * 5);
  const who = Math.max(sum(facts.map(([, v]) => 3.3 + linesIn(v, 46, 2) * 5)), 16.8 + (linesIn(b.customer?.address, 100) + (b.customer?.phone ? 1 : 0)) * 5 + (b.customer?.shipping ? 6.5 + linesIn(b.customer.shipping, 100) * 5 : 0));
  const end = Math.max((before.length + after.length + (b.due ? 1 : 0)) * 9 + 11.5, (words ? 10.8 + linesIn(words, 106, 2.2) * 5.4 : 0) + 6.3 + sum(notes.map(([k, v]) => (k ? 6 : 1.5) + linesIn(v, 106) * 5)));
  const free = (last: boolean) => 275 - top - who - (grid ? 15.6 : 12) - 9.6 - (last ? end + 30.3 : 0);
  const high = (pad: number) => (l: PaperBill["lines"][number]) => 2 * pad + 0.3 + Math.max(linesIn(l.name, product - 3) * 5 + linesIn(about(l), product - 3, 1.7) * 4.4, text ? linesIn(l.size, 53) * 5 : 0);
  const tight = sum(rows.map(high(2.2))) > free(true), tall = rows.map(high(tight ? 1.1 : 2.2)), pages: { from: number; to: number }[] = [];
  for (let from = 0; ; ) {
    if (from >= rows.length || sum(tall.slice(from)) <= free(true)) { pages.push({ from, to: rows.length }); break; }
    let to = from + 1;
    while (to < rows.length - 1 && sum(tall.slice(from, to + 1)) <= free(false)) to++;
    pages.push({ from, to });
    from = to;
  }

  return pages.map(({ from, to }, p) => {
    const last = p === pages.length - 1;
    return (
      <section key={p} className={`pp-inv${tight ? " is-tight" : ""}`}>
        <div className="pi-box">
          <div className="pi-top">
            <div className="pi-shop">{shop.logoId ? <img src={`/file/${shop.logoId}`} alt="" /> : null}<div><h2>{name}</h2><p>{address}{address && phone ? <br /> : null}{phone ? <>Phone: {phone}</> : null}</p></div></div>
            <div className="pi-what"><b>INVOICE</b>{copy ? <span>{copy}</span> : null}{pages.length > 1 ? <span>Page {p + 1} of {pages.length}</span> : null}</div>
          </div>
          <div className="pi-who">
            <div className="pi-to">
              <span className="pi-lab">Billed to</span><strong>{b.customer?.name}</strong>
              <p>{b.customer?.address}{b.customer?.address && b.customer.phone ? <br /> : null}{b.customer?.phone ? <>Phone: {b.customer.phone}</> : null}</p>
              {b.customer?.shipping ? <p><span className="pi-lab">Goods go to</span><br />{b.customer.shipping}</p> : null}
            </div>
            <div className="pi-fill"><table className="pi-facts"><tbody>{facts.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table></div>
          </div>
          <div className="pi-goods pi-fill">
            <table>
              <colgroup><col style={{ width: "9mm" }} /><col />{grid ? sizes.map((s) => <col key={s} style={{ width: `${wide}mm` }} />) : text ? <col style={{ width: "56mm" }} /> : null}<col style={{ width: "14mm" }} /><col style={{ width: "22mm" }} />{off ? <col style={{ width: "20mm" }} /> : null}<col style={{ width: "27mm" }} /></colgroup>
              <thead>
                <tr><th rowSpan={grid ? 2 : 1} className="pi-mid">No.</th><th rowSpan={grid ? 2 : 1}>Product</th>{grid ? <th colSpan={sizes.length} className="pi-mid">{sizes.length > 3 ? "Pieces of each size" : sizes.length > 1 ? "Sizes" : "Size"}</th> : text ? <th>Pieces of each size</th> : null}<th rowSpan={grid ? 2 : 1} className="pi-num">Total pieces</th><th rowSpan={grid ? 2 : 1} className="pi-num">Rate ₹</th>{off ? <th rowSpan={grid ? 2 : 1} className="pi-num">Discount ₹</th> : null}<th rowSpan={grid ? 2 : 1} className="pi-num">Amount ₹</th></tr>
                {grid ? <tr>{sizes.map((s) => <th key={s} className="pi-size">{s}</th>)}</tr> : null}
              </thead>
              <tbody>
                {rows.slice(from, to).map((l, i) => (
                  <tr key={i} className="pi-row"><td className="pi-mid">{from + i + 1}</td><td>{l.name}<small>{about(l)}</small></td>{grid ? sizes.map((s) => <td key={s} className="pi-size">{has(s, l)}</td>) : text ? <td>{l.size}</td> : null}<td className="pi-num">{l.qty}</td><td className="pi-num">{amount(l.rate)}</td>{off ? <td className="pi-num">{l.off ? amount(l.off) : ""}</td> : null}<td className="pi-num">{amount(l.total)}</td></tr>
                ))}
                <tr className="pi-rest">{Array.from({ length: cells }, (_, i) => <td key={i} />)}</tr>
                {last ? (
                  <tr className="pi-sum"><td /><td>Total</td>{grid ? sizes.map((s) => <td key={s} className="pi-size">{has(s)}</td>) : text ? <td /> : null}<td className="pi-num">{pieces}</td><td />{off ? <td /> : null}<td className="pi-num">{amount(goods)}</td></tr>
                ) : <tr className="pi-sum"><td colSpan={cells} className="pi-num">More on page {p + 2}</td></tr>}
              </tbody>
            </table>
          </div>
          {last ? <>
            <div className="pi-end">
              <div className="pi-words">
                {words ? <div><span className="pi-lab">Amount in words</span><strong>{words}</strong></div> : null}
                <div>{notes.map(([k, v]) => <p key={k}>{k ? <><span className="pi-lab">{k}</span><br /></> : null}{v}</p>)}</div>
              </div>
              <div className="pi-fill"><table className="pi-sums"><tbody>
                {before.map(([k, v], i) => <tr key={i}><td>{k}</td><td>{v}</td></tr>)}
                <tr className="pi-total"><td>Total</td><td>{money(b.total)}</td></tr>
                {after.map(([k, v], i) => <tr key={i}><td>{k}</td><td>{v}</td></tr>)}
                {b.due ? <tr className="pi-due"><td>Still to pay</td><td>{money(b.due)}</td></tr> : null}
              </tbody></table></div>
            </div>
            <div className="pi-sign">
              {code ? <div className="pi-qr"><img src={code} alt="QR code of this bill" /><p>Scan to see this<br />bill on the phone</p></div> : null}
              <div><span>Received by</span><span className="pi-lab">Name and signature</span></div>
              <div><span>For <b>{name}</b></span><span className="pi-lab">Signature</span></div>
            </div>
          </> : null}
        </div>
      </section>
    );
  });
}

export const sampleBill = (set: Settings): PaperBill => ({
  kind: "retail", code: "SAMPLE-1042", at: "2026-12-24T13:12:00Z", day: "2026-12-24", maker: "Priya", counter: "Counter 1", branch: { name: "", address: set.shop.address, phone: set.shop.phone },
  customer: { name: "Sample customer", phone: "" },
  lines: [
    { name: "Oxford shirt", code: "OX-204", size: "40", colour: "Sky", qty: 1, rate: 149900, off: 0, total: 149900 },
    { name: "Formal trousers", code: "FT-118", size: "34", colour: "Navy", qty: 1, rate: 189900, off: 0, total: 189900 },
    { name: "Polo T-shirt", code: "PT-045", size: "L", colour: "Olive", qty: 2, rate: 79900, off: 15980, total: 143820 },
  ],
  gross: 499600, taken: [], round: 80 - 100, total: 483600, pays: [{ mode: "upi", amount: 483600 }], due: 0, points: 48,
});
export const rupeeField = plain;

/** The top of every other A4 paper: statement, receipt, transfer, lists */
export const PaperHead = ({ set, branch, title, children }: { set: Settings; branch: { address: string; phone: string }; title: string; children: React.ReactNode }) => (
  <header>
    <div className="pp-shop">
      {set.shop.logoId ? <img className="pp-logo" src={`/file/${set.shop.logoId}`} alt="" /> : null}
      <div><h2>{set.shop.name}</h2><p>{branch.address || set.shop.address}{branch.phone || set.shop.phone ? <><br />Phone: {branch.phone || set.shop.phone}</> : null}</p></div>
    </div>
    <div className="pp-end"><b>{title}</b><p>{children}</p></div>
  </header>
);
