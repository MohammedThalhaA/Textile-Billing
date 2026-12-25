import type { Metadata } from "next";
import { modules, type Module } from "@/lib/rules";
import { need } from "@/server/core";
import { Card, Foot, Icon, Named, Page, type IconName } from "@/ui/parts";
import { Form, Submit, Switch } from "@/ui/form";
import { putModules } from "../actions";
import { SettingTabs } from "../tabs";

export const metadata: Metadata = { title: "Modules" };
const groups: [string, [IconName, string, string, Module?][]][] = [
  ["The base", [["user", "Login, staff and branches", "Everything needs it"], ["set", "Shop settings and bill design", "Needs login"], ["grid", "Categories", "Needs login"], ["hanger", "Products with size and colour", "Needs categories"], ["barcode", "POS billing", "Needs products and shifts"], ["wallet", "Shifts and cash counting", "Needs login"], ["chart", "Dashboard and sales reports", "Needs billing"], ["lock", modules.dayclose, "Needs shifts and billing", "dayclose"]]],
  ["Stock and buying", [["sheet", modules.import, "Needs products", "import"], ["tag", modules.tags, "Needs products", "tags"], ["edit", modules.stock, "Needs products", "stock"], ["truck", modules.buying, "Needs the ledger", "buying"], ["camera", modules.photo, "Needs purchases and a key for reading", "photo"], ["check", modules.counts, "Needs the ledger", "counts"], ["warn", modules.damage, "Needs the ledger", "damage"], ["home", modules.transfer, "Needs two branches", "transfer"]]],
  ["Selling and money", [["people", modules.customers, "Needs billing", "customers"], ["swap", modules.returns, "Needs billing", "returns"], ["rupee", modules.money, "Needs customers, suppliers", "money"], ["gift", modules.offers, "Needs billing", "offers"], ["box", modules.wholesale, "Needs products", "wholesale"], ["phone", modules.screen, "Needs billing", "screen"], ["chat", modules.whatsapp, "Needs billing", "whatsapp"]]],
];
export default async function Modules() {
  const { set } = await need("settings");
  return (
    <Page title="Settings" top={<SettingTabs at={3} />}>
      <Form action={putModules}>
        <div className="cols three">
          {groups.map(([title, list]) => (
            <Card key={title} title={title}>
              <ul className="feed">
                {list.map(([icon, name, needs, key]) => (
                  <li key={name} className="mod"><span className="dot"><Icon name={icon} /></span><Named name={name} small={needs} />{key ? <Switch name={key} defaultChecked={set.modules[key]} aria-label={name} /> : <span className="soft">Always on</span>}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
        <Foot end={<Submit small icon="check">Save</Submit>}>What is switched off also leaves the side dashboard. Nothing is deleted.</Foot>
      </Form>
    </Page>
  );
}
