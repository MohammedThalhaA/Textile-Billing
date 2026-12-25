import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { t } from "@/db";
import { when } from "@/lib/format";
import { lastBackup } from "@/server/backup";
import { DEVICE, need } from "@/server/core";
import { digest } from "@/server/secret";
import { Btn, Card, Icon, Named, Note, Page } from "@/ui/parts";
import { Act, Field, Fields, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { forgetDevice, nameDevice, putConnect } from "../actions";
import { SettingTabs } from "../tabs";

export const metadata: Metadata = { title: "Payments, WhatsApp, devices" };
export default async function Connect() {
  const { set: { pay, whatsapp: w }, db, me } = await need("settings");
  const devices = await db.select({ d: t.devices, branch: t.branches.name, counter: t.counters.name }).from(t.devices).innerJoin(t.branches, eq(t.branches.id, t.devices.branchId)).leftJoin(t.counters, eq(t.counters.id, t.devices.counterId))
    .where(me.role === "owner" ? undefined : eq(t.devices.branchId, me.branchId)).orderBy(asc(t.devices.at));
  const mine = (await cookies()).get(DEVICE)?.value, last = await lastBackup(db);
  const here = mine ? digest(mine) : "";
  return (
    <Page title="Settings" top={<SettingTabs at={2} />}>
      <div className="cols even">
        <Form action={putConnect}>
          <Card title="UPI and bank">
            <div className="stack">
              <Fields>
                <Field label="UPI ID" name="upi" defaultValue={pay.upi} placeholder="name@bank" autoCapitalize="none" note="Goes into the QR code with the amount" />
                <Field label="Name shown to the customer" name="upiName" defaultValue={pay.upiName} />
                <Field label="Bank" name="bank" defaultValue={pay.bank} />
                <Field label="Account name" name="accountName" defaultValue={pay.accountName} />
                <Field label="Account number" name="account" inputMode="numeric" defaultValue={pay.account} />
                <Field label="IFSC" name="ifsc" defaultValue={pay.ifsc} maxLength={11} />
              </Fields>
              <Switch name="qrAmount" defaultChecked={pay.qrAmount}>Put the amount of the bill into the QR code</Switch>
            </div>
          </Card>
          <Card title="WhatsApp">
            <div className="gapped">
              <Switch name="wa_on" defaultChecked={w.on}>Send bills on WhatsApp</Switch>
              <Switch name="wa_link" defaultChecked={w.link}>Add a link to the bill</Switch>
              <Switch name="wa_birthday" defaultChecked={w.birthday}>Tell me about birthdays, with a wish to send</Switch>
              <Switch name="wa_dues" defaultChecked={w.dues}>Tell me about open dues, with a reminder to send</Switch>
              <Fields n={1}>
                <Field label="Remind after how many days" name="wa_duesAfter" inputMode="numeric" defaultValue={w.duesAfter} />
                <Field label="Words with a bill" name="wa_bill" rows={3} defaultValue={w.bill} note="{name}, {shop}, {bill}, {amount} and {day} are filled in by themselves" />
                <Field label="Words for open dues" name="wa_due" rows={3} defaultValue={w.due} />
                <Field label="Birthday wish" name="wa_wish" rows={2} defaultValue={w.wish} />
              </Fields>
              <Note icon="chat">WhatsApp opens with the finished message, and you press send. No extra cost and no contract is needed for this.</Note>
            </div>
          </Card>
          <Submit icon="check">Save</Submit>
        </Form>
        <div className="fields gap">
          <Card title="Devices where a PIN is enough">
            <ul className="feed">
              {devices.map(({ d, branch, counter }) => (
                <li key={d.id}>
                  <span className="dot"><Icon name="phone" /></span>
                  <Named name={d.id === here ? `${d.name} (this one)` : d.name} small={`${branch}${counter ? `, ${counter}` : ""}. Last used ${when(d.seen)}`} />
                  <div className="tools">
                    <Opener tool="Give it a name" icon="edit" title="Name of this device"><WindowForm action={nameDevice}><Hidden name="id" value={d.id} /><Field label="Name*" name="name" defaultValue={d.name} /><Submit>Save</Submit></WindowForm></Opener>
                    <Act tool="Remove" icon="trash" ask="PINs will not work on this device until the owner or a manager signs in there again." action={forgetDevice.bind(null, d.id)} />
                  </div>
                </li>
              ))}
              {devices.length ? null : <li><span className="soft">None yet. Switch on "Staff may use their PIN on this device" when you sign in.</span></li>}
            </ul>
          </Card>
          <Card title="Printers and scanner">
            <div className="gapped">
              <p className="soft">Any printer that Windows, Android or the iPhone knows works. The size of the paper is chosen for each counter in User management. A USB or Bluetooth scanner works at once, without setting anything.</p>
              <Btn href="/print/test" icon="print" line>Print a test bill</Btn>
            </div>
          </Card>
          <Card title="Backup">
            <div className="gapped">
              <p className="soft">All bills, products, customers, payments and the stock ledger of every branch in one Excel file. Do it once a week and keep the file somewhere else.</p>
              {me.role === "owner" ? <Btn href="/export/all" icon="down" line>Download everything</Btn> : <p className="soft">Only the owner can download it.</p>}
              {last ? <p className="soft">Last time: {when(last)}</p> : null}
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
