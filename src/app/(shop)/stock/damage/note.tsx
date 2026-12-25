"use client";

import { useState, type ReactNode } from "react";
import { damageReasons } from "@/lib/rules";
import type { Item } from "@/server/items";
import { ItemFinder, titleOf } from "@/ui/finder";
import { Field, Fields, Form, Hidden, Radios, Submit, Wrong } from "@/ui/form";
import { Icon, Named, Note } from "@/ui/parts";
import { PhotoField } from "@/ui/photo";
import { putDamage } from "./actions";

export function NoteDamage({ suppliers, today, focus, children }: { suppliers: { id: number; name: string }[]; today: string; focus: boolean; children: ReactNode }) {
  const [item, setItem] = useState<Item | null>(null);
  const [kind, setKind] = useState("damaged");
  return (
    <div className="desk">
      <div className="fields gap">
        <ItemFinder autoFocus={focus} hint="Scan or type the damaged piece|Scan the damaged piece" onPick={setItem} showCost />
        {children}
      </div>
      <aside className="dark panel" aria-label="Note damage">
        <Form key={item?.id ?? 0} action={putDamage} onDone={() => setItem(null)} own className="fields gap">
          <h2 className="title">Note damage</h2>
          <Radios name="kind" label="What kind" value={kind} onPick={setKind} items={[{ value: "damaged", name: "Damaged" }, { value: "defective", name: "Defective" }]} />
          <Hidden name="variantId" value={item?.id ?? ""} />
          {item ? <div className="picked"><Named name={`${titleOf(item)}${item.size ? `, ${item.size}` : ""}`} small={`${item.code}, ${item.stock} in stock`} photo={item.photoId} art={item.art} /><button type="button" className="tool" aria-label="Another piece" onClick={() => setItem(null)}><Icon name="close" /></button></div> : <p className="soft">First scan or type the piece on the left.</p>}
          <Fields>
            <Field label="Pieces*" name="qty" inputMode="numeric" defaultValue="1" /><Field label="Date*" name="day" type="date" max={today} defaultValue={today} />
            <Field label="Reason*" name="reason" wide suggest={damageReasons} placeholder={kind === "damaged" ? "Stain on the collar" : "Zip does not close"} />
            <Field label="Supplier" name="supplierId" wide options={[{ value: "", name: "The supplier of the product" }, ...suppliers.map((s) => ({ value: s.id, name: s.name }))]} />
            <Field label="Note" name="note" wide />
          </Fields>
          <PhotoField name="photo" most={1400}>Add a photo</PhotoField>
          <Wrong />
          <Submit foot keys="F9">Save</Submit>
          <Note icon="box">The piece leaves the stock that can be sold.</Note>
        </Form>
      </aside>
    </div>
  );
}
