"use client";
import { useRef, useState } from "react";
import { Form } from "@/ui/form";
import { Icon } from "@/ui/parts";
import { Sew } from "@/ui/loading";
import { takeFile } from "./actions";

/** Drop a file here, or choose one. It starts at once. */
export function Drop() {
  const [over, setOver] = useState(false);
  const [name, setName] = useState("");
  const box = useRef<HTMLInputElement>(null);
  return (
    <Form className="" action={async (d) => { const r = await takeFile(d); if (!r.ok) { setName(""); if (box.current) box.current.value = ""; } return r; }}>
      <label className="drop" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => {
        e.preventDefault(); setOver(false);
        if (!e.dataTransfer.files.length || !box.current) return;
        box.current.files = e.dataTransfer.files; setName(e.dataTransfer.files[0].name); box.current.form?.requestSubmit();
      }}>
        {name ? <Sew /> : <span className="face"><Icon name="sheet" /></span>}
        <strong>{name ? `Reading ${name}` : "Bring in your product list"}</strong>
        <span className="soft">{name ? "One moment, please." : "Excel or CSV. Drop the file here, or choose it."}</span>
        {name ? null : <span className="btn btn-small">Choose the file<Icon name="sheet" /></span>}
        <input ref={box} type="file" name="file" accept=".xlsx,.csv,.txt,.tsv,.xls" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setName(f.name); e.target.form?.requestSubmit(); } }} />
      </label>
    </Form>
  );
}
