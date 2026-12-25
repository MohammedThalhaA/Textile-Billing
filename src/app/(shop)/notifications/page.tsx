import type { Metadata } from "next";
import { rs, when } from "@/lib/format";
import { tells } from "@/lib/rules";
import { may, need } from "@/server/core";
import { news, newsNow, seenKey, seenOf, type Group, type News } from "@/server/news";
import { Act, Form, Submit, Switch } from "@/ui/form";
import { Card, Empty, link, one, Page, Pager, Tabs, type Query } from "@/ui/parts";
import { readNews, tellMe } from "./actions";
import { Feed, type Line } from "./feed";

export const metadata: Metadata = { title: "Notifications" };
const groups: [Group | "", string][] = [["", "Everything"], ["cash", "Cash and shifts"], ["stock", "Stock"], ["changes", "Changes"], ["money", "Money to come"]];
export default async function Notifications({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("reports");
  const q = await searchParams, tab = one(q.tab), page = Math.max(1, Number(one(q.page)) || 1), size = 20;
  const all = await news(db, me.branchId, set), list = all.filter((x) => x.by !== me.id);
  newsNow(me.branchId, all);
  const seen = await seenOf(db, me.id, list.map((x) => seenKey(me.branchId, x.key)));
  const isNew = (x: News) => !seen.has(seenKey(me.branchId, x.key)), mine = list.filter((x) => !tab || x.group === tab), fresh = mine.filter(isNew), old = mine.filter((x) => !isNew(x));
  const line = ({ key, icon, name, small, at, href, act }: News): Line => ({ key, icon, name, small, time: when(at), href, act });
  return (
    <Page title="Notifications" tools={fresh.length ? <Act icon="check" line action={readNews.bind(null, fresh.map((x) => x.key), true)}>All read</Act> : null}>
      <div className="stack">
      <Tabs items={groups.map(([k, name]) => ({ name, href: link("/notifications", q, { tab: k, page: null }), on: tab === k, n: list.filter((x) => isNew(x) && (!k || x.group === k)).length }))} />
      <div className="cols">
        <Card title="New">{fresh.length ? <Feed fresh rows={fresh.map(line)} /> : <Empty icon="check" title="Nothing new">What happens in the shop is shown here: cash that does not match, sizes that are out, prices that were changed.</Empty>}</Card>
        {may(me, "settings", set) ? (
          <Card title="Tell me about">
            <Form action={tellMe} key={JSON.stringify(set.tell)}>
              <div className="gapped">{(Object.keys(tells) as (keyof typeof tells)[]).map((k) => <Switch key={k} name={k} defaultChecked={set.tell[k]}>{k === "returns" ? `Returns of ${rs(set.rules.maxReturn)} and more` : tells[k]}</Switch>)}</div>
              <Submit small>Save</Submit>
            </Form>
          </Card>
        ) : null}
      </div>
      {old.length ? <Card title="Earlier"><Feed rows={old.slice((page - 1) * size, page * size).map(line)} /><Pager path="/notifications" query={q} page={page} size={size} all={old.length} /></Card> : null}
      </div>
    </Page>
  );
}
