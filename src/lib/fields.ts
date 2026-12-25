import { z } from "zod";
import { isDay, toPaise } from "./format";
import { Stop } from "./stop";

/* Everything that comes from a browser goes through these, with messages people understand. */
const asText = (v: unknown) => (v == null ? "" : String(v).normalize("NFC").trim());

export const text = (name: string, { need = false, max = 200 } = {}) =>
  z.preprocess(asText, z.string().min(need ? 1 : 0, `${name} is missing.`).max(max, `${name} is too long.`));
export const paise = (name: string, { need = false, min = 0 } = {}) =>
  z.preprocess(asText, z.string().transform((v, c) => {
    const n = toPaise(v);
    if (n === null) c.addIssue({ code: "custom", message: `${name}: write only the amount, for example 1499.` });
    else if (need && !v) c.addIssue({ code: "custom", message: `${name} is missing.` });
    else if (n < min) c.addIssue({ code: "custom", message: min > 0 ? `${name} has to be more than 0.` : `${name} cannot be below 0.` });
    else if (n > 1e12) c.addIssue({ code: "custom", message: `${name} is too large.` });
    return n ?? 0;
  }));
export const whole = (name: string, { need = false, min = 0, max = 1_000_000 } = {}) =>
  z.preprocess(asText, z.string().transform((v, c) => {
    const clean = v.replace(/,/g, "");
    if (!clean && need) c.addIssue({ code: "custom", message: `${name} is missing.` });
    else if (clean && !/^-?\d+$/.test(clean)) c.addIssue({ code: "custom", message: `${name}: write a whole number.` });
    const n = Number(clean) || 0;
    if (n < min || n > max) c.addIssue({ code: "custom", message: n < min ? `${name} cannot be below ${min}.` : `${name} is too large.` });
    return n;
  }));
/** "10" or "12.5" percent, kept as 1000 or 1250 */
export const percentOf = (name: string) =>
  z.preprocess(asText, z.string().transform((v, c) => {
    const n = Number(v.replace("%", "") || 0);
    if (!Number.isFinite(n) || n < 0 || n > 100) c.addIssue({ code: "custom", message: `${name}: write a number from 0 to 100.` });
    return Math.round(n * 100) || 0;
  }));
export const day = (name: string, { need = true } = {}) =>
  z.preprocess(asText, z.string().refine((v) => (v ? isDay(v) : !need), `${name} is missing.`));
export const someDay = (name: string) => day(name, { need: false }).transform((v) => v || null);
export const phone = (name: string, { need = false } = {}) =>
  z.preprocess((v) => asText(v).replace(/[^\d]/g, "").replace(/^(0|91)(?=\d{10}$)/, ""), z.string().refine((v) => (v ? /^\d{10}$/.test(v) : !need), `${name} needs 10 digits.`));
export const mail = z.preprocess(asText, z.string().refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), "This email address is not complete."));
export const idOf = (name: string) => z.preprocess((v) => Number(v) || 0, z.number().int().positive(`Choose ${name}.`));
export const someId = z.preprocess((v) => Number(v) || null, z.number().int().positive().nullable());
export const yes = z.preprocess((v) => v === true || v === "on" || v === "true" || v === "1", z.boolean());
export const oneOf = <const T extends readonly string[]>(list: T, name: string) => z.enum(list, `Choose ${name}.`);

export function read<T extends z.ZodType>(shape: T, from: FormData | unknown): z.output<T> {
  let data = from;
  if (from instanceof FormData) {
    const o: Record<string, unknown> = {};
    for (const k of new Set(from.keys())) {
      const all = from.getAll(k);
      o[k] = k.endsWith("[]") ? all : all[all.length - 1];
    }
    data = o;
  }
  const r = shape.safeParse(data);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  throw new Stop(first.message, { field: first.path.join(".") });
}
export { z };
