/* Money is kept in whole paise. Days are "2026-12-25", always in Indian time. */
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat("en-IN");

/** A key that nobody else has. Works also where the address is not safe (http in the shop's own network). */
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, "0")).join("");

const nice = (text: string) => text.replace("-", "\u2212");
/** ₹1,499.00 */
export const money = (paise: number) => nice(inr.format(paise / 100));
/** ₹1,499, for tiles and lists. Paise are shown only when there are any. */
export const rs = (paise: number) => nice((paise % 100 ? inr : inr0).format(paise / 100));
/** For a field: 1499 or 1499.50 */
export const plain = (paise: number) => (paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100));
export const num = (n: number) => nice(whole.format(n));
/** ₹1.2 L on the scale of a chart */
export const short = (paise: number) => {
  const r = paise / 100;
  const cut = (n: number) => String(Math.round(n * 10) / 10);
  return r >= 1e7 ? `₹${cut(r / 1e7)} Cr` : r >= 1e5 ? `₹${cut(r / 1e5)} L` : r >= 1000 ? `₹${cut(r / 1000)} k` : `₹${Math.round(r)}`;
};
export const percent = (part: number, of: number) => (of ? `${Math.round((part / of) * 1000) / 10}%` : "0%");

/** "1,499.50" to 149950. null when it is not an amount. */
export function toPaise(text: string): number | null {
  const clean = String(text).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "").replace("\u2212", "-");
  if (!clean) return 0;
  if (!/^-?\d+(\.\d{1,})?$/.test(clean)) return null;
  const n = Math.round(Number(clean) * 100);
  return Number.isSafeInteger(n) ? n : null;
}

const zone = "Asia/Kolkata";
const iso = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayOf = (at: Date) => iso.format(at);
export const today = () => dayOf(new Date());
const noon = (day: string) => new Date(`${day}T12:00:00+05:30`);
export const addDays = (day: string, n: number) => dayOf(new Date(noon(day).getTime() + n * 864e5));
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / 864e5);
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
export const monthEnd = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return `${day.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const weekStart = (day: string) => addDays(day, -((noon(day).getUTCDay() + 6) % 7));
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: zone, ...o });
const long = fmt({ day: "numeric", month: "short", year: "numeric" });
const small = fmt({ day: "numeric", month: "short" });
const clock = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
const week = fmt({ weekday: "short" });
const months = fmt({ month: "long", year: "numeric" });
/** 25 Dec 2026 */
export const showDay = (day: string | null) => (day ? long.format(noon(day)).replace("Sept", "Sep") : "");
/** 25 Dec */
export const shortDay = (day: string | null) => (day ? small.format(noon(day)).replace("Sept", "Sep") : "");
export const weekday = (day: string) => week.format(noon(day));
export const monthName = (day: string) => months.format(noon(day));
/** 6:42 pm */
export const showTime = (at: Date | string) => clock.format(new Date(at)).toLowerCase().replace(/\u202f/g, " ");
/** Today, 6:42 pm */
export const when = (at: Date | string | null) => {
  if (!at) return "";
  const d = dayOf(new Date(at));
  const n = daysBetween(d, today());
  return `${n === 0 ? "Today" : n === 1 ? "Yesterday" : showDay(d)}, ${showTime(at)}`;
};
export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(noon(text).getTime()) && dayOf(noon(text)) === text;

export const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  // Tamil letters join marks to the letter before, so the first whole letter is taken
  const first = (s = "") => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s)].map((x) => x.segment);
  return (w.length > 1 ? (first(w[0])[0] ?? "") + (first(w[1])[0] ?? "") : first(w[0]).slice(0, 2).join("")).toUpperCase();
};
export const many = (n: number, one: string, more = one + "s") => `${num(n)} ${n === 1 ? one : more}`;

const ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const upTo99 = (n: number) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? `-${ones[n % 10]}` : ""));
function words(n: number): string {
  if (n < 100) return upTo99(n);
  for (const [size, name] of [[1e7, "crore"], [1e5, "lakh"], [1000, "thousand"], [100, "hundred"]] as const)
    if (n >= size) {
      const rest = n % size;
      return `${words(Math.floor(n / size))} ${name}${rest ? (rest < 100 ? " and " : " ") + words(rest) : ""}`;
    }
  return "";
}
/** Four thousand one hundred and eighty-six rupees only */
export const inWords = (paise: number) => {
  const r = Math.floor(Math.abs(paise) / 100), p = Math.abs(paise) % 100;
  const text = `${words(r)} ${r === 1 ? "rupee" : "rupees"}${p ? ` and ${words(p)} paise` : ""} only`;
  return text[0].toUpperCase() + text.slice(1);
};

/** "arun kumar" typed in a hurry becomes "Arun Kumar". Names that already have a capital, and Tamil names, stay as they are. */
export const properName = (n: string) => (n === n.toLowerCase() ? n.replace(/(^|[\s.])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()) : n);
