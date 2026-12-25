import { t, type Tx } from "@/db";
import { Stop } from "@/lib/stop";

/** The first bytes say what a file really is. Its name and what the browser says can be anything. */
export function kindOf(b: Uint8Array) {
  const s = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s(1, 4) === "PNG") return "image/png";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  if (s(0, 5) === "%PDF-") return "application/pdf";
  return null;
}
/** Looks at a file that came with a form. Nothing is kept. */
export async function fileIn(file: FormDataEntryValue | null, pdf = false) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > 8e6) throw new Stop("This file is larger than 8 MB.");
  const data = new Uint8Array(await file.arrayBuffer());
  const type = kindOf(data);
  if (!type || (type === "application/pdf" && !pdf)) throw new Stop(pdf ? "Only photos (JPG, PNG, WEBP) and PDF." : "Only photos: JPG, PNG or WEBP.");
  return { name: file.name.slice(0, 120), type, data };
}
export async function keepFile(tx: Tx, who: { id: number }, file: FormDataEntryValue | null, { open = false, pdf = false } = {}) {
  const x = await fileIn(file, pdf);
  if (!x) return null;
  const [f] = await tx.insert(t.files).values({ ...x, open, userId: who.id }).returning({ id: t.files.id });
  return f.id;
}
