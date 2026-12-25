"use client";

import { Field, Fields, Form, Submit, Switch } from "@/ui/form";
import { Card } from "@/ui/parts";
import { setUpShop } from "../login/actions";

export const SetupForm = ({ code }: { code: boolean }) => (
  <Form action={setUpShop} className="stack setup-form">
    <Card title="The shop"><Fields>
      <Field label="Shop name*" name="shop" wide autoFocus />
      <Field label="Phone and WhatsApp" name="phone" inputMode="tel" />
      <Field label="Address" name="address" />
      <Field label="Name of this branch*" name="branch" defaultValue="Main branch" />
      <Field label="Short code*" name="code" maxLength={5} placeholder="MB" note="Stands in front of the bill numbers: MB-0001" />
      <Field label="Counters in this branch*" name="counters" inputMode="numeric" defaultValue="1" />
    </Fields></Card>
    <Card title="You, the owner"><Fields>
      <Field label="Your name*" name="name" />
      <Field label="Username or email*" name="username" autoComplete="username" autoCapitalize="none" />
      <Field label="Password*" name="password" type="password" autoComplete="new-password" note="At least 8 letters or numbers" />
      <Field label="Password once more*" name="again" type="password" autoComplete="new-password" />
      <Field label="PIN for the counter" name="pin" type="password" inputMode="numeric" maxLength={6} autoComplete="off" note="4 to 6 numbers. Opens the shop quickly, and allows large discounts." />
      {code ? <Field label="Setup code*" name="setup" /> : null}
    </Fields></Card>
    <Switch name="sample">Put in sample products to try it out</Switch>
    <Submit icon="out">Open the shop</Submit>
  </Form>
);
