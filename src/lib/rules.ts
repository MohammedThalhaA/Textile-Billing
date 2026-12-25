import type { Role } from "@/db/schema";

/* ---------- What each kind of person may do ---------- */
export const rights = {
  bill: "Make bills",
  wholesale: "Wholesale bills",
  return: "Returns",
  products: "See products and stock",
  "products.edit": "Add or change products",
  people: "Add or change customers and suppliers",
  buy: "Purchases and supplier payments",
  "buy.cancel": "Cancel a purchase",
  stock: "Adjust or transfer stock",
  cash: "Collect dues, open and close shifts",
  reports: "Reports and expenses",
  offers: "Make or change offers",
  settings: "Shop settings",
  users: "Staff and counters",
} as const;
export type Right = keyof typeof rights;
export const roles: Record<Role, string> = { owner: "Owner", manager: "Manager", cashier: "Cashier", accountant: "Accountant" };
export type RightTable = Record<Exclude<Role, "owner">, Partial<Record<Right, boolean>>>;
export const standardRights: RightTable = {
  manager: Object.fromEntries(Object.keys(rights).map((k) => [k, true])),
  cashier: { bill: true, return: true, products: true, people: true, cash: true },
  accountant: { products: true, buy: true, cash: true, reports: true },
};

/* ---------- Parts that a shop can switch off ---------- */
export const modules = {
  dayclose: "Day closing",
  import: "Import from Excel",
  tags: "Price tags with barcode",
  stock: "Stock adjustment and ledger",
  buying: "Suppliers and purchases",
  photo: "Read a bill photo",
  counts: "Stock count",
  damage: "Damaged goods and returns to suppliers",
  transfer: "Stock transfer",
  customers: "Customers and credit",
  returns: "Return and exchange",
  money: "Payments and expenses",
  offers: "Discounts and offers",
  wholesale: "Wholesale billing",
  screen: "Customer screen",
  whatsapp: "WhatsApp",
} as const;
export type Module = keyof typeof modules;
export const moduleNeeds: Partial<Record<Module, Module[]>> = {
  photo: ["buying"], damage: ["stock"], counts: ["stock"],
};

/* ---------- Settings, with what a new shop starts with ---------- */
export const standard = {
  shop: {
    name: "My Shop", wholesaleName: "", business: "Menswear", phone: "", email: "", address: "", exchangeDays: 7, logoId: 0,
  },
  rules: {
    round: true, needShift: true, belowCost: true, sellZero: false,
    maxDiscount: 1000, maxReturn: 200000, priceChange: true, creditPin: false, cashierProfit: false,
  },
  points: { on: true, per100: 1, worth: 100 },
  bill: {
    paper: "80" as Paper, footer: "Thank you, come again.", code: true, maker: true, saved: true, points: false, qr: true, words: true,
    terms: "Exchange within 7 days with this bill and the tag. Altered clothes are not taken back.",
    /** On wholesale invoices */
    tradeTerms: "",
  },
  pay: { upi: "", upiName: "", qrAmount: true, bank: "", accountName: "", account: "", ifsc: "" },
  whatsapp: {
    on: true, link: true, birthday: false, dues: true, duesAfter: 30,
    bill: "Hello {name}, thank you for shopping at {shop}. Your bill {bill} for {amount} is ready.",
    due: "Hello {name}, {amount} is open at {shop} since {day}. Please pay when you can. Thank you.",
    wish: "Happy birthday {name}! From all of us at {shop}.",
  },
  /** People on the floor who help customers, without a login. percent = what they get of their sales, in hundredths */
  sellers: { names: [] as string[], percent: 0 },
  tags: { size: "50x75", mrp: true, perRow: 3 },
  tell: { cash: true, out: true, price: true, returns: true, late: true, undone: true, dues: true, staff: true, bills: false },
  rights: standardRights,
  modules: Object.fromEntries(Object.keys(modules).map((k) => [k, k !== "photo"])) as Record<Module, boolean>,
};
/** What the notifications tell about */
export const tells: Record<keyof (typeof standard)["tell"], string> = {
  cash: "Cash that does not match", out: "Sizes that are out", price: "Prices that were changed", returns: "Large returns", late: "Bills added late, and what was agreed with a PIN",
  undone: "Payments and purchases that were cancelled", dues: "Customers who pay late", staff: "Changes of staff and settings", bills: "Each new bill",
};
export type Paper = "58" | "80" | "A5" | "A4";
export const papers: Record<Paper, string> = { "80": "80 mm roll", "58": "58 mm roll", A4: "A4", A5: "A5" };
export type Settings = typeof standard;

export const modes = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank", credit: "Credit", advance: "Advance", return: "Goods given back" } as const;
export type Mode = keyof typeof modes;
/** The ways to pay that are offered. Old papers can still show another one. */
export const payModes = ["cash", "upi", "card"] as const;
export const modeName = (m: string) => modes[m as Mode] ?? m;

export const units = ["pcs", "set", "pair", "box", "pack"];
export const sizeSets: Record<string, string[]> = {
  "S to XXL": ["S", "M", "L", "XL", "XXL"],
  "Shirt 38 to 44": ["38", "40", "42", "44"],
  "Waist 28 to 38": ["28", "30", "32", "34", "36", "38"],
  "Belt 32 to 40": ["32", "34", "36", "38", "40"],
};
export const expenseKinds = [
  "Rent", "Electricity", "Internet", "Transport", "Advertising", "Packaging", "Maintenance", "Office supplies", "Professional fees", "Salary", "Tea and snacks", "Other",
];
export const cashReasons = { out: ["Tea and snacks", "Transport", "Packaging", "Given to the owner", "Taken to the bank", "Cleaning", "Other"], in: ["Change from the bank", "Given by the owner", "From another counter", "Other"] };
export const adjustReasons = ["Damaged", "Missing", "Found", "Correction", "Count difference", "Other"];
export const damageReasons = ["Stain", "Torn", "Hole", "Stitching open", "Zip or button broken", "Colour faded", "Wrong size label", "Came damaged", "Other"];
export const missingReasons = ["Not in the box", "Stayed in the other branch", "Damaged on the way", "Other"];
export const returnReasons = ["Size does not fit", "Did not like it", "Colour is different", "Stitching problem", "Fabric problem", "Wrong item billed", "Other"];
export const moveNames: Record<string, string> = {
  opening: "Opening stock", sale: "Sale", return: "Return", purchase: "Purchase", cancel: "Purchase cancelled", import: "Import", adjust: "Adjustment",
  count: "Stock count", damage: "Damaged", fixed: "Repaired", gone: "Back to the supplier", replaced: "Replaced by supplier", sent: "Transfer out", came: "Transfer in", back: "Transfer cancelled", late: "Late bill", undo: "Import taken back",
};
/** The same, sorted into what somebody looks for */
export const moveGroups: Record<string, { name: string; kinds: string[] }> = {
  sold: { name: "Sold", kinds: ["sale", "late"] }, return: { name: "Came back", kinds: ["return"] }, purchase: { name: "Purchased", kinds: ["purchase", "cancel"] }, adjust: { name: "Adjusted", kinds: ["adjust"] }, count: { name: "Counted", kinds: ["count"] },
  damage: { name: "Damaged", kinds: ["damage", "fixed", "gone", "replaced"] }, transfer: { name: "Between branches", kinds: ["sent", "came", "back"] }, start: { name: "Opening and import", kinds: ["opening", "import", "undo"] },
};
