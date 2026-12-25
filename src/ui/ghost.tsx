"use client";
import { usePathname } from "next/navigation";
import { useLayoutEffect, type ReactNode } from "react";
import { vars } from "./parts";
import { Back, MenuButton, Patch } from "./side";

/**
 * The pattern of a page. At the click it lies there already, with the heading and every card in its place, and the
 * page then only fills it in. It is made of the same boxes as the pages, so nothing jumps.
 *   name  the heading, if it is always the same
 *   up    what stands above everything, from left to right
 *   in    what the page is made of, from top to bottom
 *   side  how many lines the dark panel on the right has, if there is one. broad: that panel is a wide one.
 *   tools how many buttons stand beside the heading, if not one
 *   back  where its way back leads, if it has one
 */
type Plan = { name?: ReactNode; up?: string; in: string; side?: number; broad?: boolean; tools?: number; back?: string };
const plans: Record<string, Plan> = {
  "/dashboard": { name: <>Today in <span className="hot">the shop</span></>, in: "lead news four", tools: 2 },
  "/pos": { in: "find empty rail", side: 5, tools: 2 },
  "/pos/return": { name: "Return or exchange", in: "find title rows" },
  "/wholesale": { name: "Wholesale invoices", up: "4t", in: "tabs find rows", side: 6, tools: 2 },
  "/wholesale/new": { name: "Wholesale billing", in: "find empty form", side: 6, tools: 2 },
  "/wholesale/sales": { name: "Wholesale sales", in: "4t even card", tools: 4 },
  "/cashier": { name: "My cashier", up: "6", in: "card title few", side: 4, tools: 3 },
  "/notifications": { name: "Notifications", in: "tabs notes", tools: 0 },
  "/products": { name: "Product catalogue", in: "find picks rows", tools: 5 },
  "/products/new": { name: "Add product", back: "/products", in: "card card", side: 7, tools: 0 },
  "/products/import": { name: "Import products", in: "drop low title empty", side: 5, tools: 3 },
  "/products/tags": { name: "Price tags", in: "find empty", side: 7, tools: 0 },
  "/categories": { name: "Categories", in: "find rows", side: 6, tools: 2 },
  "/stock": { name: "Stock", up: "tabs", in: "5 find picks rows", tools: 2 },
  "/stock/adjust": { name: "Stock adjustment", in: "find title few", side: 6, tools: 0 },
  "/stock/ledger": { name: "Stock", up: "tabs", in: "find picks more rows" },
  "/stock/transfers": { name: "Stock transfer", up: "tabs", in: "rows" },
  "/stock/transfers/new": { name: "New transfer", in: "find empty", side: 7, tools: 0 },
  "/stock/counts": { name: "Stock", up: "tabs", in: "rows" },
  "/stock/damage": { name: "Stock", up: "tabs", in: "find title rows", side: 7, tools: 3 },
  "/stock/reorder": { name: "Stock", up: "tabs", in: "picks rows" },
  "/stock/report": { name: "Stock report", in: "4t tabs find rows", tools: 4 },
  "/analysis": { name: "Sales analysis", in: "5t wide four", tools: 4 },
  "/offers": { name: "Discounts and offers", in: "tabs rows", side: 8, tools: 2 },
  "/customers": { name: "Customers", in: "find picks rows", side: 4, tools: 4 },
  "/suppliers": { name: "Suppliers", in: "find rows", side: 6, tools: 2 },
  "/bills": { in: "find picks rows", tools: 4 },
  "/purchases": { name: "Purchases", in: "find picks rows", tools: 3 },
  "/purchases/new": { name: "New purchase", in: "form find empty", side: 6, tools: 3 },
  "/purchases/photo": { name: "Read a bill photo", in: "even", tools: 0 },
  "/payments": { name: "Payments", up: "4t tabs", in: "even", tools: 9 },
  "/expenses": { name: "Expenses", in: "3t find picks rows", side: 8, tools: 4 },
  "/day-closing": { up: "tabs gap", in: "4t even", side: 6, tools: 2 },
  "/returns": { name: "Returns", in: "5t tabs rows", tools: 4 },
  "/users": { name: "User management", up: "tabs", in: "rows", side: 8 },
  "/users/branches": { name: "User management", up: "tabs", in: "few title few", side: 6, tools: 2 },
  "/users/rights": { name: "User management", up: "tabs", in: "rows", side: 5, tools: 0 },
  "/settings": { name: "Settings", up: "tabs", in: "even" },
  "/settings/bill": { name: "Settings", up: "tabs", in: "tall", side: 12, broad: true, tools: 0 },
  "/settings/connect": { name: "Settings", up: "tabs", in: "even", tools: 0 },
  "/settings/modules": { name: "Settings", up: "tabs", in: "three", tools: 0 },
};

const Wait = ({ h = 1.125, w = "100%", i = 0, r }: { h?: number; w?: string; i?: number; r?: number }) => <div className="wait" style={{ ...vars({ "--i": i }), height: `${h}rem`, width: w, borderRadius: r ? `${r}rem` : undefined }} />;
const times = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const wide = (i: number) => `${[82, 64, 90, 71, 77, 60, 86][i % 7]}%`;
const Lines = ({ n = 5, i = 0 }: { n?: number; i?: number }) => <>{times(n, (k) => <Wait key={k} w={wide(k + i)} i={k + i} />)}</>;
const Card = ({ i = 0, n = 6, high }: { i?: number; n?: number; high?: number }) => <section className="card ghost-card" style={{ minHeight: high ? `${high}rem` : undefined }}><Wait h={1.5} w="45%" i={i} r={0.75} /><Lines n={n} i={i} /></section>;
const Chart = ({ high }: { high: number }) => <section className="card ghost-card ghost-chart" style={{ minHeight: `${high}rem` }}><Wait h={1.5} w="38%" r={0.75} /><div>{[5, 8, 6.5, 10, 9, 12, 14, 7, 9.5, 8.5, 11, 10, 13, 16].map((h, i) => <Wait key={i} h={h} i={i} />)}</div></section>;
const Figures = ({ n, small, lead }: { n: number; small?: boolean; lead?: boolean }) => (
  <div className={`tiles ${lead ? "tiles-lead" : ""}`} style={vars({ "--n": n })}>
    {times(n, (i) => (
      <div key={i} className={`tile ghost-tile ${i ? "" : "hot-tile"}`} style={vars({ "--i": i })}>
        <div className="ghost-name"><Wait h={lead ? 2.75 : 2.5} w={lead ? "2.75rem" : "2.5rem"} i={i} r={lead ? 1 : 0.875} /><Wait w="58%" i={i} /></div>
        <Wait h={lead && !i ? 2.75 : 1.75} w={i ? "46%" : "38%"} i={i + 1} r={0.75} />
        {small || lead ? <Wait h={0.875} w="34%" i={i + 2} /> : null}
      </div>
    ))}
  </div>
);
const Panel = ({ n, className = "" }: { n: number; className?: string }) => <aside className={`dark panel ghost-panel ${className}`}><Wait h={2.5} w="70%" i={2} r={1} /><Lines n={n} i={3} /><Wait h={4} i={6} r={2} /></aside>;

function Part({ of }: { of: string }) {
  const n = parseInt(of);
  if (n) return <Figures n={n} small={of.endsWith("t")} />;
  switch (of) {
    case "lead": return <Figures n={6} lead />;
    case "tabs": return <div className="tabs ghost-tabs">{times(5, (i) => <span key={i}><Wait w="5rem" i={i} /></span>)}</div>;
    case "find": return <div className="field field-small find ghost-find"><Wait w="min(16rem, 60%)" /></div>;
    case "picks": return <div className="picks ghost-picks">{times(5, (i) => <Wait key={i} h={2.75} w={`${[3.75, 5.5, 6.5, 5, 6][i]}rem`} i={i} r={2} />)}</div>;
    case "more": return <div className="picks ghost-picks wide-only">{times(6, (i) => <Wait key={i} h={2.75} w={`${[5, 6, 4.5, 7, 5.5, 6][i]}rem`} i={i + 2} r={2} />)}</div>;
    case "title": return <Wait h={1.75} w="11rem" r={0.75} />;
    case "rows": case "few": return <div className="sheet ghost-sheet">{times(of === "few" ? 3 : 9, (i) => <div key={i}><Wait h={2.25} i={i} r={0.75} /><Wait w={wide(i)} i={i + 1} /><Wait w="70%" i={i + 2} /><Wait i={i + 3} /></div>)}</div>;
    case "form": return <div className="form form-many ghost-form" style={vars({ "--n": 4 })}>{times(4, (i) => <div key={i}><Wait h={1} w="55%" i={i} /><div className="ghost-box" /></div>)}</div>;
    case "drop": return <div className="drop" />;
    case "empty": return <div className="empty ghost-empty" />;
    case "rail": return <div><Wait h={1.75} w="8rem" r={0.75} /><div className="rail quick ghost-rail" /></div>;
    case "low": return <Card high={12.5} n={2} />;
    case "card": return <Card high={18} />;
    case "tall": return <Card high={44} n={12} />;
    case "gap": return <div />;
    case "wide": return <div className="cols"><Chart high={26} /><Card i={3} n={7} /></div>;
    case "notes": return <div className="cols"><Card high={26} n={5} /><Card i={3} n={9} /></div>;
    case "news": return <div className="cols"><Chart high={25.75} /><Panel n={6} className="calm" /></div>;
    case "even": return <div className="cols even">{times(2, (i) => <Card key={i} i={i * 3} high={26} />)}</div>;
    case "three": case "four": return <div className="cols three">{times(of === "four" ? 4 : 3, (i) => <Card key={i} i={i * 2} n={5} high={20} />)}</div>;
    case "board": return <div className="jobs">{times(4, (i) => <section key={i} className={i === 2 ? "ready" : ""}><Wait h={1.75} w="50%" i={i} r={0.75} /><article className="job ghost-job"><Lines n={4} i={i + 1} /></article></section>)}</div>;
  }
  return null;
}
const Parts = ({ list = "" }: { list?: string }) => <>{list.split(" ").filter(Boolean).map((of, i) => <Part key={i} of={of} />)}</>;

export function Ghost() {
  const path = usePathname(), plan = plans[path] ?? { in: "find rows" }, pos = path === "/pos";
  // The page takes the place of its pattern in the middle of the movement, and goes on where the pattern was (it began 130 ms ahead, see alive.css)
  useLayoutEffect(() => {
    const from = performance.now();
    return () => queueMicrotask(() => {
      const page = document.querySelector<HTMLElement>("main.screen:not([aria-busy])");
      page?.style.setProperty("--since", `${Math.round(performance.now() - from) + 130}ms`);
      page?.setAttribute("data-soft", "");
      // What comes onto the page later, for example after a click on a tab, begins its own movement at the start again
      setTimeout(() => { page?.style.removeProperty("--since"); page?.removeAttribute("data-soft"); }, 3000);
    });
  }, []);
  return (
    <main className={`screen ${pos ? "pos" : ""}`} data-pace="work" aria-busy="true">
      <div className="screen-head">
        <MenuButton />
        {pos ? <div className="bill-tabs ghost-picks"><Wait h={2.75} w="9rem" r={2} /></div> : <>{plan.back ? <Back to={plan.back} /> : null}<Patch />{plan.name ? <h1>{plan.name}</h1> : <Wait h={2.625} w="min(18rem, 50%)" r={1} />}</>}
        <div className={`tools ${pos ? "wide-only" : ""}`}>{times(plan.tools ?? 1, (i) => <div key={i} className={i > 5 ? "wide-only" : undefined}><Wait h={2.875} w={`${[9, 8, 10, 9, 7.5, 11, 8, 10, 12][i]}rem`} i={i + 2} r={2} /></div>)}</div>
      </div>
      {plan.up ? <div className="stack ghost-up"><Parts list={plan.up} /></div> : null}
      {plan.side ? (
        <div className="desk" style={plan.broad ? vars({ "--panel": "36rem" }) : undefined}><div className="fields gap"><Parts list={plan.in} /></div><Panel n={plan.side} className={pos ? "wide-only" : ""} /></div>
      ) : <div className={/rows/.test(plan.in) ? "fields gap" : "stack"}><Parts list={plan.in} /></div>}
    </main>
  );
}
