import { count, eq } from "drizzle-orm";
import { t, type DB } from "@/db";
import type { Me } from "@/server/core";
import { Tabs } from "@/ui/parts";

/** A manager sees only the cashiers and counters of the own branch */
export async function UserTabs({ db, me, at }: { db: DB; me: Me; at: string }) {
  const rows = await db.select({ role: t.users.role, n: count() }).from(t.users).where(me.role === "owner" ? undefined : eq(t.users.branchId, me.branchId)).groupBy(t.users.role);
  const n = (r: string) => rows.find((x) => x.role === r)?.n ?? 0;
  const tab = (name: string, key: string, href: string, k?: number) => ({ name, href, on: at === key, n: k });
  return (
    <Tabs items={[
      ...(me.role === "owner" ? [tab("Everyone", "all", "/users", rows.reduce((a, x) => a + x.n, 0)), tab("Managers", "manager", "/users?tab=manager", n("manager"))] : []),
      tab("Cashiers", "cashier", "/users?tab=cashier", n("cashier")),
      ...(me.role === "owner" ? [tab("Accountants", "accountant", "/users?tab=accountant", n("accountant"))] : []),
      tab("Branches and counters", "branches", "/users/branches"),
      ...(me.role === "owner" ? [tab("What they may do", "rights", "/users/rights")] : []),
    ]} />
  );
}
