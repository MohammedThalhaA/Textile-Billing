import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { daysBetween, money, num, rs, today, when } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { may, need } from "@/server/core";
import { buyerOf } from "@/server/customers";
import { openShift } from "@/server/money";
import { offersNow } from "@/server/offers";
import { billList, billOf } from "@/server/selling";
import { Find } from "@/ui/form";
import { Btn, Empty, Named, one, Page, State, Table, ToolLink, type Query } from "@/ui/parts";
import { Return } from "./return";

export const metadata: Metadata = { title: "Return or exchange" };
export default async function ReturnPage({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("return", "returns");
  const q = await searchParams, find = one(q.q);
  const id = Number(one(q.id)) || 0;
  const found = find && !id ? await billList(db, me.branchId, { q: find, size: 12 }) : null;
  // The whole number, the code on the paper or Enter: then the bill opens by itself
  const hit = found?.rows.find((b) => b.code.toLowerCase() === find.toLowerCase()) ?? (found?.all === 1 && (one(q.enter) || find.includes("/b/") || find.replace(/\D/g, "").length >= 10) ? found.rows[0] : null);
  // Found with the code of a piece: this piece is the one that comes back
  const extra = found?.piece ? `&piece=${encodeURIComponent(find)}` : "";
  if (hit) redirect(`/pos/return?id=${hit.id}${extra}`);
  const [bill, shift] = await Promise.all([id ? billOf(db, { id, branchId: me.branchId }) : null, openShift(db, me.id, me.branchId)]);
  const last = !bill && !find ? await billList(db, me.branchId, { size: 8 }) : null;
  const list = found ?? last;
  const [buyer, offers] = bill ? await Promise.all([bill.customerId ? buyerOf(db, me.branchId, bill.customerId) : null, set.modules.offers ? offersNow(db, me.branchId, today(), shift?.counterId ?? me.counterId) : []]) : [null, []];
  const finder = <Find jump icon="scan" hint="Scan the old bill or the piece, or type a bill number, phone or name|Old bill, piece, phone or name" />;
  return (
    <Page title="Return or exchange" tools={bill?.kind === "wholesale" ? <Btn href={`/wholesale?id=${bill.id}`} line>Back to the invoice</Btn> : <Btn href="/pos" line>Back to the counter</Btn>}>
      {bill ? (
        <Return key={bill.id} piece={one(q.piece)} finder={finder} place={`${me.branchId}-${me.id}`} offers={bill.kind === "wholesale" ? [] : offers} days={set.shop.exchangeDays} most={set.rules.maxReturn} trusted={me.role === "owner" || me.role === "manager"} shift={!!shift || !set.rules.needShift}
          set={{ shop: set.shop.name, points: set.points, pay: set.pay, whatsapp: set.whatsapp, modules: set.modules, rules: set.rules, sellers: set.sellers }} buyer={buyer} canBill={bill.kind !== "wholesale" && may(me, "bill", set)}
          bill={{ id: bill.id, trade: bill.kind === "wholesale", code: bill.code, day: bill.day, age: daysBetween(bill.day, today()), who: bill.who, name: bill.customerName, customer: !!bill.customerId, total: bill.total, due: bill.due, modes: bill.pays.map((p) => modeName(p.mode)).join(", "), most: Math.max(0, bill.total - bill.charges - bill.returns.reduce((a, r) => a + r.total, 0)),
            lines: bill.lines.map(({ id, barcode, name, code, size, colour, qty, returned, total, share, rate, art, photoId, productId, variantId }) => ({ id, barcode: barcode ?? "", name, code, size, colour, qty, returned, total, share, rate, art, photoId, productId, variantId })) }} />
      ) : (
        <div className="fields gap">
          {finder}
          {last ? <h3 className="title">The last bills</h3> : found?.piece ? <h3 className="title">Bills with {found.piece}</h3> : null}
          <Table cols={["Bill", "Customer", "!Items", ">Total", "Came back", "!Open"]} empty={<Empty icon="search" title={find ? `No bill found for ${find}` : "No bill yet"}>Try the number on the bill, the mobile number or the name. Each branch has its own bills.</Empty>}
            rows={(list?.rows ?? []).map((b) => ({ key: b.id, cells: [<Named key="b" name={b.code} small={when(b.at)} href={`/pos/return?id=${b.id}${extra}`} />, b.customerName || "Walk-in", b.customerPhone, <strong key="t">{money(b.total)}</strong>, b.back ? <State key="s" is="due">{rs(b.back)}</State> : "", <ToolLink key="o" href={`/pos/return?id=${b.id}${extra}`} icon="right" label={`Open ${b.code}`} />] }))} />
          {found && found.all > 12 ? <p className="soft">{num(found.all)} bills fit. Type more of the number or the name.</p> : null}
        </div>
      )}
    </Page>
  );
}
