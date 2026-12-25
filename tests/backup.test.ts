import ExcelJS from "exceljs";
import { beforeAll, describe, expect, test } from "vitest";
import { t } from "@/db";
import { today } from "@/lib/format";
import { standard } from "@/lib/rules";
import { everything, lastBackup } from "@/server/backup";
import { createPurchase, saveSupplier } from "@/server/buying";
import { saveCustomer } from "@/server/customers";
import { saveExpense } from "@/server/expenses";
import { returnOnly, returnShape, saleShape, sell } from "@/server/selling";
import { log } from "@/server/shared";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, book: ExcelJS.Workbook, head: string;
const set = structuredClone(standard), day = today();
const rows = (name: string) => { const x: unknown[][] = []; book.getWorksheet(name)!.eachRow((r) => x.push((r.values as unknown[]).slice(1))); return x; };
/** A row as heads and values */
const first = (name: string) => { const [h, r] = rows(name); return Object.fromEntries(h.map((k, i) => [k, r[i]])); };

beforeAll(async () => {
  s = await shop();
  set.rules.needShift = false;
  const shirt = await s.product("Oxford shirt", [["38", 10]], 100000, 60000);
  const arun = await saveCustomer(s.db, s.who, { kind: "retail", name: "அருண் Kumar", phone: "9000000001", limit: 500000 });
  const bill = await s.db.transaction((tx) => sell(tx, s.who, set, saleShape.parse({ key: "backup-key-1", kind: "retail", customerId: arun.id, name: "", phone: "", lines: [{ variantId: shirt.v[0].id, qty: 3, note: "" }], pays: [{ mode: "upi", amount: 200000, ref: "R1" }, { mode: "credit", amount: 100000, ref: "" }], total: 300000, note: "" })));
  const line = await s.db.query.billLines.findFirst({ where: (l, { eq }) => eq(l.billId, bill.id) });
  await s.db.transaction((tx) => returnOnly(tx, s.who, set, returnShape.parse({ billId: bill.id, lines: [{ lineId: line!.id, qty: 1, good: true, reason: "Size does not fit" }], rest: { how: "refund", mode: "upi", ref: "" } })));
  const mill = await saveSupplier(s.db, s.who, { id: null, name: "Sample Mills", phone: "9000000002", email: "", address: "", limit: 0, note: "", active: true });
  await createPurchase(s.db, s.who, { supplierId: mill.id, invoice: "SM/1", invoiceDay: day, day, lines: [{ variantId: shirt.v[0].id, billed: 5, received: 5, rate: 61000, off: 0, price: 0 }], off: 0, other: 0, note: "", paid: 0, mode: "bank", ref: "", drawer: false });
  await s.db.transaction((tx) => saveExpense(tx, s.who, { day, category: "Rent", vendor: "Building owner", billNo: "", billDay: null, amount: 3500050, mode: "bank", note: "", drawer: false }));
  // More rows than one part holds, so that the parts have to fit together
  await s.db.insert(t.moves).values(Array.from({ length: 4100 }, (_, i) => ({ branchId: s.a.id, variantId: shirt.v[0].id, qty: 1, before: i, after: i + 1, kind: "count" })));
  const r = everything(s.db, "Sample Menswear");
  head = r.headers.get("content-disposition")!;
  book = new ExcelJS.Workbook();
  await book.xlsx.load(await r.arrayBuffer());
}, 60000);

describe("the file with everything", () => {
  test("has every list, and its name says which shop and which day", () => {
    expect(head).toBe(`attachment; filename="sample-menswear-everything-${day}.xlsx"`);
    expect(book.worksheets.map((w) => w.name)).toEqual(["Products", "Bills", "Bill items", "Returns", "Payments", "Customers", "Suppliers", "Purchases", "Purchase items", "Expenses", "Stock ledger", "Shifts", "Cash in and out", "Day closings", "Offers", "Staff", "Changes"]);
  });
  test("money is in rupees, names keep their letters", () => {
    expect(first("Bills")).toMatchObject({ Branch: "Main", Bill: "SM-0001", Kind: "Counter", Date: day, Customer: "அருண் Kumar", Total: 3000, Paid: 2000, "Taken off by returns": 1000, "Still to pay": 0 });
    expect(first("Bill items")).toMatchObject({ Item: "Oxford shirt", Size: "38", Pieces: 3, "Came back": 1, Rate: 1000, Amount: 3000 });
    expect(first("Returns")).toMatchObject({ Return: "SM-R-0001", "Old bill": "SM-0001", Pieces: 1, Amount: 1000, Condition: "Good", Reason: "Size does not fit" });
    expect(first("Expenses")).toMatchObject({ Category: "Rent", "To whom": "Building owner", Amount: 35000.5 });
    expect(first("Purchases")).toMatchObject({ Supplier: "Sample Mills", "Their bill": "SM/1", Total: 3050, "Still to pay": 3050 });
    expect(first("Suppliers")).toMatchObject({ Name: "Sample Mills", "We have to pay": 3050 });
    expect(rows("Payments").slice(1).map((r) => [r[1], r[4], r[6]])).toEqual([["SM-0001", "Bill", 2000], ["SM-EX-0001", "Expense", 35000.5]]);
  });
  test("long lists are complete, each row once", () => {
    const ledger = rows("Stock ledger").slice(1), counted = ledger.filter((r) => r[7] === "Stock count");
    expect(counted).toHaveLength(4100);
    expect(new Set(counted.map((r) => r[10])).size).toBe(4100);
  });
  test("no passwords and no PINs", () => {
    expect(rows("Staff")[0]).toEqual(["Name", "Role", "Branch", "Login name", "Phone", "Email", "Active"]);
    expect(rows("Staff").slice(1).map((r) => r[0])).toEqual(["Owner", "Cashier", "Other"]);
  });
  test("the shop sees when it was done the last time", async () => {
    expect(await lastBackup(s.db)).toBeNull();
    await log(s.db, s.who, "Downloaded everything");
    expect(Date.now() - (await lastBackup(s.db))!.getTime()).toBeLessThan(60000);
  });
});
