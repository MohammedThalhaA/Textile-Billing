"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "./form";
import { icons } from "./icons";

/** Makes a photo from the phone small before it is sent: 1200 pixels are enough for every screen */
export async function shrink(file: File, most = 1200): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, most / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 400_000) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const pen = c.getContext("2d")!, save = (type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.82));
    pen.drawImage(bmp, 0, 0, c.width, c.height);
    let blob = await save("image/webp");
    // An iPhone cannot write WEBP and would make a very large PNG of it
    if (blob && blob.type !== "image/webp") { pen.globalCompositeOperation = "destination-over"; pen.fillStyle = "#fff"; pen.fillRect(0, 0, c.width, c.height); blob = await save("image/jpeg"); }
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + (blob.type === "image/webp" ? ".webp" : ".jpg"), { type: blob.type }) : file;
  } catch {
    return file;
  }
}

/** A photo inside a form. It goes along when the form is saved. */
export function PhotoField({ name, now, stand, children, tall, pdf, most, start }: { name: string; now?: string | null; stand?: string; children: ReactNode; tall?: boolean; pdf?: boolean; most?: number; start?: File | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [word, setWord] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const put = (file: File) => {
    const carry = new DataTransfer();
    carry.items.add(file);
    box.current!.files = carry.files;
    setUrl(file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
    setWord(file.type.startsWith("image/") ? "" : file.name);
  };
  // A photo that was taken on the page before
  useEffect(() => { if (start) put(start); }, [start]);
  const show = url ?? now ?? stand;
  return (
    <label className={`photo-field ${tall ? "is-tall" : ""}`}>
      {show ? <b className={`art ${url || now ? "photo" : ""}`} style={{ backgroundImage: `url("${show}")` }} /> : null}
      <span className="btn btn-line btn-small">{children}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d={icons.camera} /></svg></span>
      {word ? <small>{word}</small> : null}
      <input ref={box} type="file" name={name} accept={pdf ? "image/*,application/pdf" : "image/*"} onChange={async (e) => {
        const field = e.currentTarget, file = field.files?.[0];
        if (!file) return;
        const less = await shrink(file, most);
        if (less.size > 8e6) { toast("This file is larger than 8 MB."); field.value = ""; return; }
        put(less);
      }} />
    </label>
  );
}
