"use server";

import { day, idOf, oneOf, paise, read, someDay, someId, text, yes, z } from "@/lib/fields";
import { rs } from "@/lib/format";
import { payModes } from "@/lib/rules";
import { save } from "@/server/core";
import { dropExpense, saveExpense } from "@/server/expenses";
import { keepFile } from "@/server/files";
import { once } from "@/server/shared";

const expense = z.object({ id: someId, day: day("Date"), category: text("Category", { need: true, max: 60 }), vendor: text("To whom", { max: 80 }), amount: paise("Amount", { need: true, min: 1 }), billNo: text("Bill number", { max: 40 }), /** An older expense may have been paid by the bank */ mode: oneOf([...payModes, "bank"] as const, "how it is paid"), billDay: someDay("Bill date"), note: text("What for"), drawer: yes });
export async function putExpense(form: FormData) {
  return save("reports", "money", async (tx, who) => {
    await once(tx, form);
    const x = read(expense, form), fileId = await keepFile(tx, who, form.get("paper"), { pdf: true });
    const row = await saveExpense(tx, who, { ...x, fileId });
    return { say: `${row.code}, ${rs(row.amount)} is saved.`, go: x.id ? `/expenses?id=${row.id}` : undefined };
  });
}
export async function dropIt(form: FormData) {
  return save("reports", "money", async (tx, who) => {
    const x = read(z.object({ id: idOf("the expense"), reason: text("Reason", { max: 120 }) }), form);
    return { say: `${(await dropExpense(tx, who, x.id, x.reason)).code} is cancelled.`, go: "/expenses" };
  });
}
