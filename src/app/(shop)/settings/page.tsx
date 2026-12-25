import type { Metadata } from "next";
import { plain } from "@/lib/format";
import { need } from "@/server/core";
import { Card, Page } from "@/ui/parts";
import { Field, Fields, Form, Submit, Switch } from "@/ui/form";
import { MotionButton } from "@/ui/side";
import { putShop } from "./actions";
import { SettingTabs } from "./tabs";

export const metadata: Metadata = { title: "Settings" };
export default async function ShopSettings() {
  const { set: { shop, rules, points, sellers } } = await need("settings");
  return (
    <Page title="Settings" tools={<MotionButton />} top={<SettingTabs at={0} />}>
      <Form action={putShop}>
        <div className="cols even">
          <div className="fields gap">
            <Card title="Shop">
              <Fields>
                <Field label="Shop name*" name="name" defaultValue={shop.name} />
                <Field label="Name for wholesale" name="wholesaleName" defaultValue={shop.wholesaleName} placeholder="If it is another one" />
                <Field label="Kind of business" name="business" defaultValue={shop.business} />
                <Field label="Phone and WhatsApp" name="phone" inputMode="tel" defaultValue={shop.phone} />
                <Field label="Email" name="email" type="email" defaultValue={shop.email} />
                <Field label="Exchange possible for (days)" name="exchangeDays" inputMode="numeric" defaultValue={shop.exchangeDays} note="Later than this needs a manager" />
                <Field label="Address" name="address" defaultValue={shop.address} wide rows={2} />
              </Fields>
            </Card>
            <Card title="Points for customers">
              <Fields>
                <Field label="Points for each ₹100" name="per100" inputMode="numeric" defaultValue={points.per100} />
                <Field label="1 point is worth ₹" name="worth" inputMode="decimal" defaultValue={plain(points.worth)} />
              </Fields>
              <Switch name="on" defaultChecked={points.on}>Customers collect points and can pay with them</Switch>
            </Card>
          </div>
          <div className="fields gap">
            <Card title="Rules at the counter">
              <div className="gapped">
                <Switch name="round" defaultChecked={rules.round}>Round the bill to the full rupee</Switch>
                <Switch name="needShift" defaultChecked={rules.needShift}>A shift has to be open for a bill</Switch>
                <Switch name="belowCost" defaultChecked={rules.belowCost}>Selling below cost needs a manager</Switch>
                <Switch name="sellZero" defaultChecked={rules.sellZero}>Sell when the stock says zero</Switch>
              </div>
            </Card>
            <Card title="Salespeople">
              <Fields>
                <Field label="Names, one in each line" name="sellers" rows={3} wide defaultValue={sellers.names.join("\n")} note="They help customers and need no login. The counter asks who has sold, and the analysis shows how much." />
                <Field label="Commission %" name="commission" inputMode="decimal" defaultValue={sellers.percent ? sellers.percent / 100 : ""} note="Of what they sold, less what came back" />
              </Fields>
            </Card>
          </div>
        </div>
        <div className="save-line"><Submit small icon="check">Save the settings</Submit></div>
      </Form>
    </Page>
  );
}
