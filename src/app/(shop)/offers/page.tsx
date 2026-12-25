import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, ne } from "drizzle-orm";
import { t } from "@/db";
import { addDays, many, num, plain, rs, showDay, today } from "@/lib/format";
import { kindWords, offerStates, scopeWords, spanWords, type OfferState } from "@/lib/offers";
import { may, need } from "@/server/core";
import { customerList } from "@/server/customers";
import { lossesOf, lossWords, offerRows, scopeNames, type Names, type OfferRow } from "@/server/offers";
import { Chats } from "@/ui/chats";
import { Act, Opener } from "@/ui/form";
import { Btn, Desk, Empty, link, Named, Note, one, Page, Panel, State, Sums, Table, Tabs, ToolLink, Tools, type Query } from "@/ui/parts";
import { dropOffer, switchOffer } from "./actions";
import { OfferForm, type OfferStart } from "./form";

export const metadata: Metadata = { title: "Discounts and offers" };
const looks: Record<OfferState, "ok" | "due" | "off"> = { active: "ok", planned: "due", paused: "off", draft: "off", over: "off" };
const blank = (day: string): OfferStart => ({ id: null, draft: false, name: "", description: "", type: "category", value: "", how: "rupees", buy: "2", get: "1", min: "", max: "", slabHow: "price", slabs: [{ qty: "3", value: "" }], on: { by: "all", categories: [], products: [] }, gift: { by: "all", categories: [], products: [] }, from: day, to: addDays(day, 14), perBill: "", combine: false, counters: [] });

/** What was saved, as the form shows it */
function formOf(o: OfferRow, names: Names, day: string): OfferStart {
  const r = o.rule, list = (ids: number[] | undefined, all: Record<number, string>) => (ids ?? []).map((id) => ({ id, name: all[id] ?? "Not there any more" }));
  const scope = (c?: number[], p?: number[]) => ({ by: c?.length ? ("categories" as const) : p?.length ? ("products" as const) : ("all" as const), categories: list(c, names.categories), products: list(p, names.products) });
  const percent = ["percent", "category", "product", "cheaper"].includes(o.type) || r.how === "percent";
  return {
    ...blank(day), id: o.id, draft: o.status === "draft", name: o.name, description: o.description, type: o.type as OfferStart["type"], value: r.value ? (percent ? String(r.value / 100) : plain(r.value)) : "", how: r.how === "percent" ? "percent" : "rupees",
    buy: String(r.buy ?? 2), get: String(r.get ?? 1), min: r.min ? plain(r.min) : "", max: r.max ? plain(r.max) : "", slabHow: r.how === "percent" ? "percent" : "price", slabs: r.slabs?.length ? r.slabs.map((s) => ({ qty: String(s.qty), value: r.how === "price" ? plain(s.value) : String(s.value / 100) })) : [{ qty: "3", value: "" }],
    on: scope(r.categoryIds, r.productIds), gift: scope(r.freeCategoryIds, r.freeProductIds), from: o.from, to: o.to, perBill: o.perBill ? String(o.perBill) : "", combine: o.combine, counters: o.counterIds,
  };
}

export default async function Offers({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("offers", "offers");
  const q = await searchParams, tab = one(q.tab), day = today();
  const [list, cats, counters, [person]] = await Promise.all([
    offerRows(db, me.branchId), db.select().from(t.categories).where(and(eq(t.categories.branchId, me.branchId), eq(t.categories.active, true))).orderBy(asc(t.categories.name)),
    db.select({ id: t.counters.id, name: t.counters.name }).from(t.counters).where(and(eq(t.counters.branchId, me.branchId), eq(t.counters.active, true))).orderBy(asc(t.counters.id)), db.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, me.id)),
  ]);
  const branches = person.branchId === null ? await db.select({ id: t.branches.id, name: t.branches.name }).from(t.branches).where(and(eq(t.branches.active, true), ne(t.branches.id, me.branchId))) : [];
  const names = await scopeNames(db, me.branchId, list.map((o) => o.rule));
  const rows = tab ? list.filter((o) => o.state === tab) : list, count = (s: OfferState) => list.filter((o) => o.state === s).length;
  const fresh = one(q.new) === "1" || !list.length, like = fresh ? list.find((o) => o.id === Number(one(q.from))) : undefined;
  const now = fresh ? undefined : (list.find((o) => o.id === Number(one(q.id))) ?? rows[0]);
  // From the stock report: an offer for one product that does not sell
  const productId = fresh ? Number(one(q.product)) || 0 : 0, [product] = productId ? await db.select({ id: t.products.id, name: t.products.name }).from(t.products).where(and(eq(t.products.id, productId), eq(t.products.branchId, me.branchId))) : [];
  const start: OfferStart = now ? formOf(now, names, day) : like ? { ...formOf(like, names, day), id: null, draft: false, name: like.name, from: day, to: addDays(day, 14) } : product ? { ...blank(day), type: "product", name: `${product.name} offer`, value: "10", on: { by: "products", categories: [], products: [product] } } : blank(day);
  const losses = now && now.state !== "over" ? await lossesOf(db, me.branchId, now) : [];
  const whats = set.modules.whatsapp && set.whatsapp.on && set.modules.customers && may(me, "people", set) && now && (now.state === "active" || now.state === "planned");
  const people = whats ? (await customerList(db, me.branchId, { kind: "retail", size: 200 })).rows.filter((c) => c.active) : [];
  const catList = cats.filter((c) => !c.parentId).flatMap((c) => [{ id: c.id, name: c.name }, ...cats.filter((s) => s.parentId === c.id).map((s) => ({ id: s.id, name: names.categories[s.id] }))]);
  const tabs: [string, OfferState | ""][] = [["All", ""], ["Active", "active"], ["Planned", "planned"], ["Paused", "paused"], ["Drafts", "draft"], ["Over", "over"]];

  return (
    <Page title="Discounts and offers" tools={<>{may(me, "reports", set) && list.length ? <Btn href="/export/offers" icon="sheet" line>Excel</Btn> : null}<Btn href="/offers?new=1" icon="plus">New offer</Btn></>}>
      <Desk panel={
        <Panel label={now?.name ?? "New offer"}>
          <div className="line-row">
            <h2 className="title">{now?.name ?? "New offer"}</h2>
            {now ? <Tools>
              <ToolLink href={`/offers?new=1&from=${now.id}`} icon="plus" label="Make a new one like this" />
              {now.used ? null : <Act action={dropOffer.bind(null, now.id)} icon="trash" tool="Delete" ask={`Delete ${now.name}?`} />}
            </Tools> : null}
          </div>
          {now?.used ? <Sums rows={[[`On ${many(now.used, "bill")}`, rs(now.sales)], ["Discount given", rs(now.given)]]} /> : null}
          {losses.length ? <Note>{many(losses.length, "article")} would sell below the buying price: {lossWords(losses)}.</Note> : null}
          {whats ? <Opener button="Tell the customers" icon="chat" line wide big title="Tell the customers" small="WhatsApp opens for one customer after the other with the message ready."><Chats people={people.map((c) => ({ id: c.id, name: c.name, phone: c.phone, words: { name: c.name, shop: set.shop.name, offer: now.name, from: showDay(now.from), to: showDay(now.to) } }))} text="Hello {name}, {offer} at {shop}, from {from} to {to}. We are happy to see you." words={["name", "shop", "offer", "from", "to"]} none="No customer with a number yet." /></Opener> : null}
          <OfferForm key={now ? `${now.id}-${JSON.stringify([now.rule, now.status, now.from, now.to])}` : `new-${like?.id ?? ""}-${product?.id ?? ""}`} start={start} cats={catList} counters={counters} branches={branches} today={day} />
        </Panel>
      }>
        <Tabs items={tabs.filter(([, s]) => !s || s === tab || s !== "draft" || count("draft")).map(([name, s]) => ({ name, n: s ? count(s) || undefined : list.length || undefined, on: tab === s, href: link("/offers", {}, { tab: s }) }))} />
        <Table cols={["Offer", "Kind", "From, to", ">Used", ">Discount given", ">Sales", "Status", "!Actions"]} empty={<Empty icon="gift" title={tab ? `No offer is ${offerStates[tab as OfferState]?.toLowerCase()}` : "No offer yet"} tools={tab ? null : <Btn href="/offers?new=1" icon="plus">Make the first one</Btn>}>Percent off, buy two get one, three for one price: the counter counts it by itself.</Empty>}
          rows={rows.map((o) => ({
            key: o.id, on: o.id === now?.id, cells: [
              <Named key="n" name={o.name} small={scopeWords(o.rule, names)} href={link("/offers", { tab }, { id: o.id })} />, kindWords(o.type, o.rule), <span key="d" className="nowrap">{spanWords(o)}</span>, num(o.used), rs(o.given), rs(o.sales), <State key="s" is={looks[o.state]}>{offerStates[o.state]}</State>,
              <Tools key="a"><ToolLink href={link("/offers", { tab }, { id: o.id })} icon="edit" label={`Change ${o.name}`} />{o.state === "over" || o.state === "draft" ? <ToolLink href={`/offers?new=1&from=${o.id}`} icon="plus" label="Make a new one like this" /> : <Act action={switchOffer.bind(null, o.id)} icon={o.state === "paused" ? "right" : "pause"} tool={o.state === "paused" ? "Go on with it" : "Pause it"} />}</Tools>,
            ],
          }))} />
        <Note icon="gift">On the bill the software picks the best offer by itself, and the cashier sees which one it was. {list.some((o) => o.state === "active") ? null : <Link href="/offers?new=1">Start one now</Link>}</Note>
      </Desk>
    </Page>
  );
}
