import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { num, when } from "@/lib/format";
import { need } from "@/server/core";
import { undoHours } from "@/server/importing";
import { Btn, Card, Desk, Empty, Named, Note, Page, Panel, State, Table, Tools } from "@/ui/parts";
import { Act } from "@/ui/form";
import { dropImport, takeBack } from "./actions";
import { Drop } from "./drop";
import { Photos } from "./photos";
import { Way } from "./way";

export const metadata: Metadata = { title: "Import products" };
export default async function Import() {
  const { me, db } = await need("products.edit", "import");
  const list = await db.select({ id: t.imports.id, name: t.imports.name, status: t.imports.status, at: t.imports.at, doneAt: t.imports.doneAt, result: t.imports.result, who: t.users.name }).from(t.imports).leftJoin(t.users, eq(t.users.id, t.imports.userId)).where(and(eq(t.imports.branchId, me.branchId))).orderBy(desc(t.imports.id)).limit(20);
  return (
    <Page title="Import products" tools={<Way at={1} />}>
      <Desk panel={
        <Panel>
          <h2 className="title">Any list works</h2>
          <p className="soft">The columns may have any name and any order. The software guesses what they mean, and you check it in the next step.</p>
          <ul className="ticks"><li>Sizes below each other, or side by side as 38, 40, 42</li><li>Article written only in its first row</li><li>Titles above the table</li><li>Up to 20,000 rows in one file</li></ul>
          <Btn href="/export/template" icon="down" line wide>Empty sample file</Btn>
          <Note icon="lock">Nothing is saved before you have seen every row. An import can be taken back for {undoHours} hours.</Note>
        </Panel>
      }>
        <Drop />
        <Card title="Photos for many products"><Photos /></Card>
        <h2 className="title">Files before</h2>
        <Table cols={["File", "Status", ">New products", ">Pieces", ">Left out", "Who", "!Actions"]} empty={<Empty icon="sheet" title="No file yet">Your imports are listed here.</Empty>} rows={list.map((x) => {
          const r = x.result ? (JSON.parse(x.result) as { products: number; pieces: number; left: number }) : null;
          const open = x.status === "match" || x.status === "check";
          return {
            key: x.id, cells: [<Named key="n" name={x.name} small={when(x.at)} href={`/products/import/${x.id}`} />, open ? <State key="s" is="due">Not finished</State> : x.status === "undone" ? <State key="s" is="off">Taken back</State> : <State key="s">Done</State>, r ? num(r.products) : "", r ? num(r.pieces) : "", r ? num(r.left) : "", x.who,
              <Tools key="a">{open ? <Act tool="Put away" icon="trash" action={dropImport.bind(null, x.id)} ask={`"${x.name}" will be put away. Nothing of it was saved.`} /> : null}
                {x.status === "done" && x.doneAt && Date.now() - x.doneAt.getTime() < undoHours * 36e5 ? <Act tool="Take back" icon="left" action={takeBack.bind(null, x.id)} ask="All products and pieces of this file go out again." /> : null}</Tools>],
          };
        })} />
      </Desk>
    </Page>
  );
}
