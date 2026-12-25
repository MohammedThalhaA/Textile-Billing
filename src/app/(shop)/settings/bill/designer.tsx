"use client";

import { useState } from "react";
import { papers, type Paper, type Settings } from "@/lib/rules";
import { Field, Fields, Form, Radios, Submit, Switch, Wrong } from "@/ui/form";
import { BillPaper, sampleBill } from "@/ui/paper";
import { PhotoField } from "@/ui/photo";
import { putBill } from "../actions";

/** The paper on the right changes while the switches on the left are pressed */
export function Designer({ set, qr }: { set: Settings; qr: string }) {
  const [bill, setBill] = useState(set.bill);
  const put = (x: Partial<Settings["bill"]>) => setBill({ ...bill, ...x });
  const box = (key: "code" | "maker" | "saved" | "points" | "qr" | "words", word: string) => <Switch name={key} checked={bill[key]} onChange={(e) => put({ [key]: e.target.checked })}>{word}</Switch>;
  return (
    <Form action={putBill} own className="">
      <div className="desk" style={{ "--panel": "36rem" } as React.CSSProperties}>
        <div className="card" style={{ gap: "1.75rem" }}>
          <div className="stack">
            <h2 className="title">Shop logo</h2>
            <p className="soft">On the bill, the login and the side dashboard.</p>
            <PhotoField name="logo" now={set.shop.logoId ? `/file/${set.shop.logoId}` : null} most={600}>Choose a picture</PhotoField>
            {set.shop.logoId ? <Switch name="noLogo">Take the logo away</Switch> : null}
          </div>
          <Fields n={1}>
            <Field label="Words at the end of the bill" name="footer" value={bill.footer} onChange={(e) => put({ footer: e.target.value })} />
            <Field label="Rules for exchange" name="terms" rows={3} value={bill.terms} onChange={(e) => put({ terms: e.target.value })} />
            {set.modules.wholesale ? <Field label="Terms on wholesale invoices" name="tradeTerms" rows={3} value={bill.tradeTerms} onChange={(e) => put({ tradeTerms: e.target.value })} placeholder="Goods once sold are changed within 7 days" /> : null}
          </Fields>
          <div className="form" style={{ "--n": 2 } as React.CSSProperties}>
            {box("code", "Article number")}
            {box("maker", "Who made the bill")}
            {box("saved", "What the customer saved")}
            {box("points", "Points of the customer")}
            {box("qr", "QR code to see the bill on the phone")}
            {box("words", "Amount in words (A4 and A5)")}
          </div>
        </div>
        <aside className="dark panel">
          <Radios name="paper" label="Paper" value={bill.paper} items={Object.entries(papers).map(([value, name]) => ({ value, name }))} onPick={(v) => put({ paper: v as Paper })} />
          <BillPaper bill={sampleBill(set)} set={{ ...set, bill }} size={bill.paper} qr={qr} />
          <Wrong />
          <Submit foot icon="check">Save the design</Submit>
        </aside>
      </div>
    </Form>
  );
}
