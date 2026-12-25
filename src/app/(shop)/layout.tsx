import { asc, eq } from "drizzle-orm";
import type { ReactNode } from "react";
import { t } from "@/db";
import { may, need } from "@/server/core";
import { roles, type Module, type Right } from "@/lib/rules";
import { waiting } from "@/server/news";
import { Side, type Place } from "@/ui/side";

export default async function Shop({ children }: { children: ReactNode }) {
  const { me, set, db } = await need();
  const can = (r: Right, m?: Module) => may(me, r, set) && (!m || set.modules[m]);
  const [person] = await db.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, me.id));
  const branches = person.branchId === null ? await db.select({ id: t.branches.id, name: t.branches.name }).from(t.branches).where(eq(t.branches.active, true)).orderBy(asc(t.branches.id)) : [];
  const n = await waiting(db, me, set, { news: can("reports") && me.role !== "cashier" });
  type P = Place | false;
  const group = (name: string, icon: Place["icon"], ...list: (false | [string, string])[]): P => {
    const inside = list.filter((x) => !!x).map(([name, href]) => ({ name, href }));
    return inside.length > 0 && { name, icon, inside };
  };
  const cashier = me.role === "cashier";
  const places: P[] = cashier
    ? [
        can("bill") && { name: "POS Counter", icon: "barcode", href: "/pos" },
        can("cash") && { name: "My Cashier", icon: "wallet", href: "/cashier" },
        can("bill") && { name: "Recent Bills", icon: "print", href: "/bills" },
        can("cash", "dayclose") && { name: "Day Closing", icon: "lock", href: "/day-closing" },
      ]
    : [
        can("reports") && { name: "Dashboard", icon: "home", href: "/dashboard" },
        can("bill") && { name: "POS Counter", icon: "barcode", href: "/pos" },
        can("wholesale", "wholesale") && group("Wholesale", "box", ["Wholesale Billing", "/wholesale/new"], ["Invoices", "/wholesale"], can("reports") && ["Wholesale Sales", "/wholesale/sales"]),
        can("cash") && { name: "My Cashier", icon: "wallet", href: "/cashier" },
        can("reports") && { name: "Notifications", icon: "bell", href: "/notifications", n: n.news },
        group("Products", "hanger", can("products") && ["Product Catalogue", "/products"], can("products.edit", "import") && ["Import", "/products/import"], can("products", "tags") && ["Price Tags", "/products/tags"]),
        can("products.edit") && { name: "Categories", icon: "grid", href: "/categories" },
        group("Inventory Hub", "sheet", can("products") && ["Stock and Counts", "/stock"], can("stock", "stock") && ["Stock Adjustment", "/stock/adjust"], can("stock", "transfer") && ["Stock Transfer", "/stock/transfers"], can("reports") && ["Stock Report", "/stock/report"]),
        can("reports") && { name: "Sales Analysis", icon: "chart", href: "/analysis" },
        can("offers", "offers") && { name: "Discounts & Offers", icon: "gift", href: "/offers" },
        can("people", "customers") && { name: "Customers", icon: "people", href: "/customers" },
        can("buy", "buying") && { name: "Suppliers", icon: "truck", href: "/suppliers" },
        group("Accounts", "book", (can("bill") || can("reports")) && ["Sales & Invoices", "/bills"], can("buy", "buying") && ["Purchases", "/purchases"], can("reports", "money") && ["Payments", "/payments"], can("reports", "money") && ["Expenses", "/expenses"], can("cash", "dayclose") && ["Day Closing", "/day-closing"], can("reports", "returns") && ["Returns", "/returns"]),
        can("users") && { name: "User Management", icon: "user", href: "/users" },
        can("settings") && { name: "Settings", icon: "set", href: "/settings" },
      ];
  return (
    <div className="app ground">
      <Side places={places.filter((x) => !!x)} shop={set.shop.name} logo={set.shop.logoId} branch={me.branch} branches={branches} who={me.name} role={cashier ? `Cashier, ${me.branch.name}` : roles[me.role]} />
      {children}
    </div>
  );
}
