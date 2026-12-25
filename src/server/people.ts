import { and, eq, sql } from "drizzle-orm";
import { t, type Tx } from "@/db";
import { many, today, toPaise } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { nextCode } from "./shared";
import { readSheet } from "./sheet";
import { token } from "./secret";

type Who = { id: number; branchId: number };
/** What a list of people brought, in one sentence or two */
export const peopleSay = (r: { made: number; there: number; left: number[] }, one: string) =>
  `${r.made ? `${many(r.made, `new ${one}`)}` : `No new ${one}`}.${r.there ? ` ${r.there} ${r.there === 1 ? "was" : "were"} here already.` : ""}${r.left.length ? ` Not taken, the phone needs 10 digits: row ${r.left.slice(0, 5).join(", ")}${r.left.length > 5 ? ` and ${r.left.length - 5} more` : ""}.` : ""}`;
/** Customers or suppliers from an Excel file: Name, Phone, Email, Address, Credit Limit, Balance */
export async function importPeople(tx: Tx, who: Who, what: "customer" | "supplier", file: File) {
  const { heads, rows, first } = await readSheet(file);
  const at = (r: RegExp) => heads.findIndex((h) => r.test(h.toLowerCase()));
  const phone = at(/phone|mobile|contact|whats/), email = at(/mail/), address = at(/address|place|city|area/), limit = at(/limit/), open = at(/balance|due|outstanding|opening|pending|to pay/), kind = at(/type|kind/), birthday = at(/birth|dob/);
  const name = heads.findIndex((h, i) => ![phone, email, address, limit, open, kind].includes(i) && /name|customer|supplier|vendor|party|shop/.test(h.toLowerCase()));
  if (name < 0) throw new Stop('The file needs a column "Name".');
  let made = 0, there = 0;
  const left: number[] = [];
  for (const [i, r] of rows.entries()) {
    const get = (c: number) => (c < 0 ? "" : r[c]);
    const no = get(phone).replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
    if (!get(name)) continue;
    // A customer is found by the phone number, so it has to be there
    if (what === "customer" ? !/^\d{10}$/.test(no) : no && no.length !== 10) { left.push(first + i); continue; }
    const due = Math.max(0, toPaise(get(open)) ?? 0), credit = Math.max(0, toPaise(get(limit)) ?? 0);
    const base = { branchId: who.branchId, name: get(name).slice(0, 80), phone: no, email: get(email).slice(0, 120), address: get(address).slice(0, 300), limit: credit };
    if (what === "supplier") {
      const [old] = await tx.select({ id: t.suppliers.id }).from(t.suppliers).where(and(eq(t.suppliers.branchId, who.branchId), no ? eq(t.suppliers.phone, no) : sql`lower(${t.suppliers.name}) = ${base.name.toLowerCase()}`));
      if (old) { there++; continue; }
      const [s] = await tx.insert(t.suppliers).values(base).returning({ id: t.suppliers.id });
      if (due) { const n = await nextCode(tx, who.branchId, "opening"); await tx.insert(t.purchases).values({ branchId: who.branchId, ...n, supplierId: s.id, invoice: "From before", invoiceDay: today(), day: today(), opening: true, goods: due, total: due, due, userId: who.id }); }
    } else {
      const k = /whole/i.test(get(kind)) ? ("wholesale" as const) : ("retail" as const), b = get(birthday);
      const [old] = await tx.select({ id: t.customers.id }).from(t.customers).where(and(eq(t.customers.branchId, who.branchId), eq(t.customers.phone, no), eq(t.customers.kind, k)));
      if (old) { there++; continue; }
      const [c] = await tx.insert(t.customers).values({ ...base, kind: k, birthday: /^\d{4}-\d{2}-\d{2}$/.test(b) ? b : null }).returning({ id: t.customers.id });
      if (due) await openingDue(tx, who, { id: c.id, name: base.name, phone: no }, due);
    }
    made++;
  }
  return { made, there, left };
}
/** What a customer owed before the shop had this software */
export async function openingDue(tx: Tx, who: Who, c: { id: number; name: string; phone: string }, due: number) {
  const n = await nextCode(tx, who.branchId, "opening");
  await tx.insert(t.bills).values({ branchId: who.branchId, ...n, kind: "opening", day: today(), customerId: c.id, customerName: c.name, customerPhone: c.phone, userId: who.id, gross: due, total: due, due, token: token() });
}
