import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/db";
import { many, num, rs, when } from "@/lib/format";
import { wayOf } from "@/lib/prices";
import { need } from "@/server/core";
import { checkImport, undoHours } from "@/server/importing";
import { categoryList } from "@/server/products";
import { Btn, Icon, link, Named, one, Page, Pager, State, Table, Tabs, Tiles, type Query } from "@/ui/parts";
import { Act } from "@/ui/form";
import { takeBack } from "../actions";
import { Way } from "../way";
import { CheckFoot, Cell, Matcher, PriceWay } from "./parts";

export const metadata: Metadata = { title: "Import products" };
export default async function ImportFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { me, set, db } = await need("products.edit", "import");
  const q = await searchParams, id = Number((await params).id) || 0, path = `/products/import/${id}`;
  const [x] = await db.select().from(t.imports).where(and(eq(t.imports.id, id), eq(t.imports.branchId, me.branchId)));
  if (!x) notFound();
  if (x.status === "done" || x.status === "undone") {
    const r = JSON.parse(x.result) as { products: number; sizes: number; there: number; pieces: number; left: number; own?: number[] }, own = x.status === "done" ? (r.own?.length ?? 0) : 0;
    return (
      <Page title={x.name} tools={x.status === "done" && x.doneAt && Date.now() - x.doneAt.getTime() < undoHours * 36e5 ? <Act line icon="left" action={takeBack.bind(null, x.id)} ask="All products and pieces of this file go out again.">Take this import back</Act> : null}>
        <Tiles list={[["hanger", "New products", num(r.products), when(x.doneAt)], ["ruler", "New sizes", num(r.sizes)], ["check", "Were here already", num(r.there)], ["box", "Pieces", num(r.pieces)], ["minus", "Left out", num(r.left)]]} />
        {own ? <div className="card"><header><h2 className="title">{many(own, "size")} got a new barcode for the new price</h2>{set.modules.tags ? <Btn href={`/products/tags?import=${x.id}`} icon="tag">Print their tags</Btn> : null}</header><p className="soft">The pieces from before keep their own barcode and price. Put the new tags on the new pieces.</p></div> : null}
        <div className="card finished"><span className="face"><Icon name={x.status === "done" ? "check" : "left"} w={3.4} /></span><h2 className="title">{x.status === "done" ? "Everything is in" : "This import was taken back"}</h2><p className="soft">{x.status === "done" ? "Print the price tags now, or look at the products." : "Its products and pieces are out again."}</p>
          <div className="tools"><Btn href="/products" icon="hanger">See the products</Btn><Btn href="/products/import" icon="sheet" line>Another file</Btn></div></div>
      </Page>
    );
  }
  const lines = await checkImport(db, x);
  const bad = lines.filter((l) => l.bad), ready = lines.filter((l) => !l.bad);
  const nobody = lines.filter((l) => !l.supplier).length, chosen = x.options.supplier ?? "";
  const suppliers = set.modules.buying ? await db.select({ id: t.suppliers.id, name: t.suppliers.name }).from(t.suppliers).where(and(eq(t.suppliers.branchId, me.branchId), eq(t.suppliers.active, true))).orderBy(asc(t.suppliers.name)) : null;
  if (x.status === "match" || one(q.step) !== "check") {
    const kinds = new Map<string, { n: number; rows: number[]; field: string }>();
    for (const l of bad) { const w = l.bad!.word.replace(/ row \d+$/, " another row").replace(/ belongs to .*/, " belongs to another article"), k = kinds.get(w) ?? { n: 0, rows: [], field: l.bad!.field }; k.n++; k.rows.push(l.row); kinds.set(w, k); }
    return (
      <Page title="Import products" tools={<Way at={2} />}>
        <Matcher id={x.id} name={x.name} rows={x.raw.length} known={x.options.known === "yes"} heads={x.heads} map={x.map} tries={x.heads.map((_, i) => [...new Set(x.raw.slice(0, 40).map((r) => r[i]).filter(Boolean))].slice(0, 3).join(", "))} options={x.options}
          ready={ready.length} all={lines.length} pieces={ready.reduce((a, l) => a + l.qty, 0)} articles={new Set(ready.map((l) => l.code || l.name)).size}
          kinds={[...kinds].map(([word, k]) => ({ word, n: k.n, rows: [...new Set(k.rows)].slice(0, 3), field: k.field })).sort((a, b) => b.n - a.n).slice(0, 5)}
          cats={x.map.includes("category") ? null : (await categoryList(db, me.branchId)).filter((c) => !c.parentId).map((c) => c.name)} suppliers={suppliers} nobody={nobody} />
      </Page>
    );
  }
  const only = one(q.only) || (bad.length ? "bad" : "all"), page = Math.max(1, Number(one(q.page)) || 1), size = 60;
  const maker = chosen.startsWith("new:") ? chosen.slice(4) : suppliers?.find((s) => String(s.id) === chosen)?.name;
  const fresh = ready.filter((l) => !l.was), there = ready.filter((l) => l.was);
  const way = wayOf(x.options.prices), stays = x.options.stock === "no", other = ready.filter((l) => l.other), like = other.find((l) => l.was)?.was ? other.find((l) => l.was)! : null;
  const list = only === "bad" ? bad : only === "new" ? fresh : only === "there" ? there : only === "price" ? other : lines;
  const tab = (name: string, key: string, n: number) => ({ name, n, on: only === key, href: link(path, q, { only: key, page: null, step: "check" }) });
  const cell = (l: (typeof lines)[number], field: string, value: string, w: number) => <Cell key={field} id={x.id} at={l.key} field={field} value={value} bad={l.bad?.field === field} width={w} label={`${field}, row ${l.row}`} />;
  return (
    <Page title="Import products" tools={<Way at={3} />}>
      <div className="fields gap">
        <Tiles list={[["check", "Ready", num(ready.length), `of ${num(lines.length)} rows`], ["hanger", "New products", num(new Set(fresh.filter((l) => !l.product).map((l) => l.code || l.name)).size)], ["sheet", x.options.stock === "no" ? "Already here, stock stays" : "Already here, stock is added", num(there.length)], ["edit", "To correct", num(bad.length)], ["box", "Pieces", num(ready.reduce((a, l) => a + l.qty, 0))]]} />
        <Tabs items={[tab("To correct", "bad", bad.length), tab("New", "new", fresh.length), tab("Already here", "there", there.length), ...(other.length ? [tab("New price", "price", other.length)] : []), tab("All", "all", lines.length)]} />
        {other.length ? <PriceWay id={x.id} way={way} n={other.length} stays={stays} like={like ? `${[like.name, like.colour, like.size].filter(Boolean).join(", ")}: ${[like.cost && like.was!.cost && like.cost !== like.was!.cost ? `bought at ${rs(like.was!.cost)} before, now ${rs(like.cost)}` : "", like.price !== like.was!.price ? `sold at ${rs(like.was!.price)} before, now ${rs(like.price)}` : ""].filter(Boolean).join("; ")}` : ""} /> : null}
        {maker && nobody ? <p className="soft">Supplier: <strong>{maker}</strong>{nobody < lines.length ? ", where the file names none" : ""}</p> : null}
        <Table main={2} cols={["Row", "Status", "Product name", "Colour", "Size", "Category", ">Cost", ">Selling", ">Now", ">Coming", ">After"]} rows={list.slice((page - 1) * size, page * size).map((l) => {
          const wrong = l.bad?.field;
          return {
            key: l.key, cells: [l.row, l.bad ? <State key="s" is={wrong === "size" ? "due" : "late"}>{l.bad.word}</State> : l.other ? <State key="s" is={way === "ask" ? "due" : "ok"}>{way === "ask" ? "New price" : stays ? (way === "own" ? "Old price stays" : "Takes the new price") : way === "own" ? "New, own barcode" : "Added, new price"}</State> : <State key="s">{l.was ? "Already here" : l.product ? "New size" : "New"}</State>,
              wrong === "name" ? cell(l, "name", l.name, 12) : <Named key="n" name={l.name} small={[l.code, l.barcode, l.supplier, l.note, l.other && l.was ? `in the shop ${l.was.cost ? `bought at ${rs(l.was.cost)}, ` : ""}sold at ${rs(l.was.price)}` : ""].filter(Boolean).join(", ")} />, l.colour, cell(l, "size", l.size, 4.5), l.category || x.options.category || "Other", wrong === "cost" ? cell(l, "cost", "", 5.5) : rs(l.cost), cell(l, "price", l.price ? String(l.price / 100) : "", 5.5),
              num(l.was?.stock ?? 0), wrong === "qty" ? cell(l, "qty", "", 4) : <strong key="q">+{num(l.qty)}</strong>, <strong key="a">{num((l.was?.stock ?? 0) + (l.was && x.options.stock === "no" ? 0 : l.qty))}</strong>],
          };
        })} />
        {bad.some((l) => l.bad!.field === "barcode") && only === "bad" ? <p className="soft">A barcode that is used twice: empty the wrong one here, and the software makes a new one. {bad.filter((l) => l.bad!.field === "barcode").slice(0, 12).map((l) => <span key={l.key} className="code-fix">Row {l.row} {cell(l, "barcode", l.barcode, 10)}</span>)}</p> : null}
        <Pager path={path} query={{ ...q, step: "check" }} page={page} size={size} all={list.length} />
        <CheckFoot id={x.id} ready={ready.length} bad={bad.length} noPrice={bad.some((l) => l.bad!.field === "price")} unclear={bad.some((l) => l.bad!.field === "size")} missing={x.options.missing ?? ""} hasCost={x.map.includes("cost")} words={many(ready.length, "row")} />
      </div>
    </Page>
  );
}
