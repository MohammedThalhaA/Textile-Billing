import { and, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { need } from "@/server/core";
import { categoryList } from "@/server/products";
import { guessArt } from "@/ui/art";
import { Btn, Desk, Empty, Named, Note, one, Page, Panel, State, Table, Tools, type Query } from "@/ui/parts";
import { Act, Field, Fields, Find, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { dropCategory, importCategories, putCategory } from "./actions";

export const metadata: Metadata = { title: "Categories" };
export default async function Categories({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("products.edit");
  const q = await searchParams;
  const all = await categoryList(db, me.branchId);
  const n = await db.select({ main: t.products.categoryId, sub: t.products.subcategoryId, n: sql<number>`count(*)::int` }).from(t.products).where(and(eq(t.products.branchId, me.branchId), eq(t.products.active, true))).groupBy(t.products.categoryId, t.products.subcategoryId);
  const many = (id: number) => n.filter((x) => x.main === id || x.sub === id).reduce((a, x) => a + x.n, 0);
  const find = one(q.q).toLowerCase();
  const mains = all.filter((c) => !c.parentId);
  const list = mains.flatMap((m) => [m, ...all.filter((c) => c.parentId === m.id)]).filter((c) => !find || c.name.toLowerCase().includes(find));
  const now = one(q.new) ? undefined : (all.find((c) => c.id === Number(one(q.id))) ?? list[0]);
  return (
    <Page title="Categories" tools={<>
      <Opener button="Import" icon="sheet" line title="Import categories" small="An Excel or CSV file with the columns Category Name, Parent Category and Status."><Btn href="/export/categories-sample" icon="down" line wide>Sample Excel file</Btn><WindowForm action={importCategories}><Field label="File*" name="file" type="file" accept=".xlsx,.csv,.txt" /><Submit>Import</Submit></WindowForm></Opener>
      <Btn href="/categories?new=1" icon="plus">Add category</Btn></>}>
      <Desk panel={
        <Panel>
          <h2 className="title">{now?.name ?? "New category"}</h2>
          <Form action={putCategory} key={now?.id ?? "new"}>
            <Hidden name="id" value={now?.id ?? ""} />
            <Fields n={1}>
              <Field label="Category name*" name="name" defaultValue={now?.name} autoFocus={!now} />
              <Field label="Belongs to" name="parentId" defaultValue={now?.parentId ?? ""} options={[{ value: "", name: "Nothing, it is a main category" }, ...mains.filter((m) => m.id !== now?.id).map((m) => ({ value: m.id, name: m.name }))]} note="Two steps only: main and sub" />
              <Field label="Description" name="description" defaultValue={now?.description} />
            </Fields>
            <Switch name="active" defaultChecked={now?.active ?? true}>Active</Switch>
            <Submit foot>Save</Submit>
          </Form>
          <Note icon="box">Each branch has its own categories. A stock transfer makes a missing one by itself.</Note>
        </Panel>
      }>
        <Find hint="Find a category" />
        <Table cols={["Category", "Type", "Description", ">Products", "Status", "!Actions"]} empty={<Empty icon="grid" title={find ? "Nothing fits" : "No categories yet"}>Start with the main ones: Shirts, Trousers, T-shirts, Kurtas, Belts and more.</Empty>} rows={list.map((c) => ({
          key: c.id, on: c.id === now?.id,
          cells: [
            c.parentId ? <span key="n" className="sub-name"><i /><Named name={c.name} href={`/categories?id=${c.id}`} /></span> : <Named key="n" name={c.name} art={guessArt(c.name)} href={`/categories?id=${c.id}`} />,
            c.parentId ? <span className="soft" key="t">Sub</span> : "Main", c.description, many(c.id), c.active ? <State>Active</State> : <State is="off">Switched off</State>,
            <Tools key="a"><Act tool={`Delete ${c.name}`} icon="trash" ask={`"${c.name}" will be deleted for good.`} action={dropCategory.bind(null, c.id)} /></Tools>,
          ],
        }))} />
      </Desk>
    </Page>
  );
}
