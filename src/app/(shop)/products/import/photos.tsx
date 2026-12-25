"use client";
import { useState } from "react";
import { shrink } from "@/ui/photo";
import { Icon } from "@/ui/parts";
import { putPhoto } from "../actions";

/** Photos whose file name is the article number go to their products by themselves */
export function Photos() {
  const [s, setS] = useState<{ at: number; all: number; found: number; lost: string[] } | null>(null);
  const send = async (files: File[]) => {
    const now = { at: 0, all: files.length, found: 0, lost: [] as string[] };
    setS({ ...now });
    for (const f of files) {
      const d = new FormData();
      const less = await shrink(f);
      d.set("photo", new File([less], f.name, { type: less.type }));
      const r = await putPhoto(d).catch(() => null);
      if (r?.ok && (r.data as { found: string | null })?.found) now.found++; else now.lost.push(f.name);
      now.at++;
      setS({ ...now, lost: [...now.lost] });
    }
  };
  return (
    <div className="gapped">
      <p className="soft">Choose all photos at once. Each one finds its product by its name: OX-204.jpg belongs to article OX-204.</p>
      {s ? <><div className="tape" role="progressbar" aria-valuenow={s.at} aria-valuemax={s.all} aria-label="Photos"><i style={{ "--done": (s.at / Math.max(1, s.all)) * 100 } as React.CSSProperties} /></div><p>{s.found} of {s.all === 1 ? "1 photo has found its" : `${s.all} photos have found their`} product.{s.lost.length ? ` No article for: ${s.lost.slice(0, 5).join(", ")}${s.lost.length > 5 ? ` and ${s.lost.length - 5} more` : ""}.` : ""}</p></> : null}
      <label className="btn btn-line btn-small photo-many" data-busy={(s && s.at < s.all) || undefined}>Choose photos<Icon name="camera" /><input type="file" accept="image/*" multiple onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) send(f); }} /></label>
    </div>
  );
}
