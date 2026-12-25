import { sql } from "drizzle-orm";
import {
  bigint, boolean, customType, date, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

/*
 * Money is counted in whole paise, clothes in whole pieces.
 * Each branch has its own products, stock, customers, suppliers and numbers.
 */
const id = () => serial("id").primaryKey();
const paise = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);
const count = (name: string) => integer(name).notNull().default(0);
const word = (name: string) => text(name).notNull().default("");
const at = (name: string) => timestamp(name, { withTimezone: true });
const made = () => at("at").notNull().defaultNow();
const day = (name = "day") => date(name, { mode: "string" }).notNull();
const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

/* ---------- Shop and staff ---------- */
export const branches = pgTable("branches", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  address: word("address"),
  phone: word("phone"),
  managerId: integer("manager_id"),
  active: boolean("active").notNull().default(true),
  at: made(),
}, (t) => [uniqueIndex("branch_code").on(sql`lower(${t.code})`)]);
const branch = () => integer("branch_id").notNull().references(() => branches.id);

export const counters = pgTable("counters", {
  id: id(),
  branchId: branch(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  paper: text("paper").notNull().default("80"),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("counter_code").on(t.branchId, sql`lower(${t.code})`)]);

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  username: text("username"),
  phone: word("phone"),
  email: word("email"),
  role: text("role").$type<Role>().notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  password: text("password"),
  pin: text("pin"),
  mustChange: boolean("must_change").notNull().default(false),
  bigDiscount: boolean("big_discount").notNull().default(false),
  active: boolean("active").notNull().default(true),
  lastLogin: at("last_login"),
  at: made(),
}, (t) => [uniqueIndex("user_name").on(sql`lower(${t.username})`)]);
export type Role = "owner" | "manager" | "cashier" | "accountant";

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  branchId: branch(),
  counterId: integer("counter_id").references(() => counters.id),
  at: made(),
  until: at("until").notNull(),
});

/** A computer or phone on which an owner or manager has signed in once. There the staff can use a PIN. */
export const devices = pgTable("devices", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  branchId: branch(),
  counterId: integer("counter_id").references(() => counters.id),
  userId: integer("user_id").references(() => users.id),
  at: made(),
  seen: at("seen").notNull().defaultNow(),
});

export const tries = pgTable("tries", { key: text("key").primaryKey(), wrong: count("wrong"), until: at("until") });
/** Forms that were saved. A form that comes twice, because the first answer got lost on the way, is saved once. */
export const sent = pgTable("sent", { key: text("key").primaryKey(), at: made() });
export const settings = pgTable("settings", { key: text("key").primaryKey(), value: jsonb("value").notNull() });
export const series = pgTable("series", {
  branchId: branch(),
  kind: text("kind").notNull(),
  next: integer("next").notNull().default(1),
}, (t) => [primaryKey({ columns: [t.branchId, t.kind] })]);

export const audit = pgTable("audit", {
  id: id(),
  branchId: integer("branch_id"),
  userId: integer("user_id"),
  action: text("action").notNull(),
  about: word("about"),
  detail: word("detail"),
  at: made(),
}, (t) => [index("audit_at").on(t.at)]);

export const files = pgTable("files", {
  id: id(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  data: bytes("data").notNull(),
  /** Anyone with a bill link may see it: product photos and the logo. Papers of suppliers are not open. */
  open: boolean("open").notNull().default(false),
  userId: integer("user_id"),
  at: made(),
});

/* ---------- Products and stock ---------- */
export const categories = pgTable("categories", {
  id: id(),
  branchId: branch(),
  parentId: integer("parent_id"),
  name: text("name").notNull(),
  description: word("description"),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("category_name").on(t.branchId, sql`coalesce(${t.parentId}, 0)`, sql`lower(${t.name})`)]);

export const products = pgTable("products", {
  id: id(),
  branchId: branch(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  categoryId: integer("category_id").references(() => categories.id),
  subcategoryId: integer("subcategory_id").references(() => categories.id),
  brand: word("brand"),
  fabric: word("fabric"),
  pattern: word("pattern"),
  fit: word("fit"),
  unit: text("unit").notNull().default("pcs"),
  description: word("description"),
  /** Always reduced, in hundredths of a percent */
  offer: count("offer"),
  bought: date("bought", { mode: "string" }),
  supplierId: integer("supplier_id"),
  photoId: integer("photo_id").references(() => files.id),
  /** Drawing that stands in for a photo, such as "shirt:sky" */
  art: text("art").notNull().default("shirt:sky"),
  active: boolean("active").notNull().default(true),
  at: made(),
}, (t) => [uniqueIndex("product_code").on(t.branchId, sql`lower(${t.code})`), index("product_name").on(t.branchId, t.name)]);

export const variants = pgTable("variants", {
  id: id(),
  branchId: branch(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  size: word("size"),
  colour: word("colour"),
  sku: text("sku").notNull(),
  barcode: text("barcode").notNull(),
  cost: paise("cost"),
  price: paise("price"),
  mrp: paise("mrp"),
  wholesale: paise("wholesale"),
  wholesaleMin: count("wholesale_min"),
  stock: count("stock"),
  reorder: count("reorder"),
  /** Asked from the supplier, and not here yet */
  ordered: count("ordered"),
  orderedOn: date("ordered_on", { mode: "string" }),
  sort: count("sort"),
  active: boolean("active").notNull().default(true),
  /** The price of one piece on the last bill of the supplier, before any discount. 0 = nobody knows. */
  rate: paise("rate"),
  /** Pieces of a former price. They keep their own barcode and price, and the row goes out of sight with the last of them. Of each size one row is not old. */
  old: boolean("old").notNull().default(false),
}, (t) => [
  uniqueIndex("variant_sku").on(t.branchId, sql`lower(${t.sku})`),
  uniqueIndex("variant_barcode").on(t.branchId, t.barcode),
  index("variant_product").on(t.productId),
]);

/** Every change of a stock number, never edited */
export const moves = pgTable("moves", {
  id: id(),
  branchId: branch(),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer("qty").notNull(),
  before: integer("before").notNull(),
  after: integer("after").notNull(),
  kind: text("kind").notNull(),
  ref: word("ref"),
  refId: integer("ref_id"),
  reason: word("reason"),
  cost: paise("cost"),
  userId: integer("user_id"),
  at: made(),
}, (t) => [index("move_variant").on(t.variantId, t.id), index("move_branch").on(t.branchId, t.id)]);

/* ---------- People ---------- */
export const customers = pgTable("customers", {
  id: id(),
  branchId: branch(),
  kind: text("kind").$type<"retail" | "wholesale">().notNull().default("retail"),
  name: text("name").notNull(),
  contact: word("contact"),
  phone: text("phone").notNull(),
  email: word("email"),
  address: word("address"),
  shipping: word("shipping"),
  birthday: date("birthday", { mode: "string" }),
  limit: paise("credit_limit"),
  advance: paise("advance"),
  points: count("points"),
  measures: jsonb("measures").$type<Record<string, string>>().notNull().default({}),
  note: word("note"),
  active: boolean("active").notNull().default(true),
  at: made(),
}, (t) => [uniqueIndex("customer_phone").on(t.branchId, t.kind, t.phone), index("customer_name").on(t.branchId, t.name)]);

export const suppliers = pgTable("suppliers", {
  id: id(),
  branchId: branch(),
  name: text("name").notNull(),
  phone: word("phone"),
  email: word("email"),
  address: word("address"),
  limit: paise("credit_limit"),
  /** Credit for goods that went back, not used on a purchase yet */
  advance: paise("advance"),
  note: word("note"),
  active: boolean("active").notNull().default(true),
  at: made(),
}, (t) => [uniqueIndex("supplier_phone").on(t.branchId, t.phone).where(sql`${t.phone} <> ''`)]);

/* ---------- Cash ---------- */
export const shifts = pgTable("shifts", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  counterId: integer("counter_id").notNull().references(() => counters.id),
  userId: integer("user_id").notNull().references(() => users.id),
  day: day(),
  status: text("status").$type<"open" | "closed">().notNull().default("open"),
  opening: paise("opening"),
  expected: paise("expected"),
  counted: paise("counted"),
  notes: jsonb("notes").$type<Record<string, number>>().notNull().default({}),
  reason: word("reason"),
  openedAt: at("opened_at").notNull().defaultNow(),
  closedAt: at("closed_at"),
  reviewedBy: integer("reviewed_by"),
  reviewedAt: at("reviewed_at"),
}, (t) => [
  uniqueIndex("one_open_shift").on(t.userId).where(sql`${t.status} = 'open'`),
  uniqueIndex("one_shift_at_counter").on(t.counterId).where(sql`${t.status} = 'open'`),
]);

export const cashMoves = pgTable("cash_moves", {
  id: id(),
  branchId: branch(),
  shiftId: integer("shift_id").notNull().references(() => shifts.id),
  userId: integer("user_id").notNull(),
  dir: text("dir").$type<"in" | "out">().notNull(),
  amount: paise("amount"),
  reason: text("reason").notNull(),
  note: word("note"),
  at: made(),
});

/* ---------- Bills ---------- */
export type BillOffer = { id: number; name: string; amount: number };
export const bills = pgTable("bills", {
  id: id(),
  branchId: branch(),
  /** "opening" is what a customer owed before the shop had this software. It is never counted as a sale. */
  kind: text("kind").$type<"retail" | "wholesale" | "opening">().notNull().default("retail"),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  day: day(),
  at: made(),
  late: boolean("late").notNull().default(false),
  customerId: integer("customer_id").references(() => customers.id),
  customerName: word("customer_name"),
  customerPhone: word("customer_phone"),
  counterId: integer("counter_id").references(() => counters.id),
  shiftId: integer("shift_id").references(() => shifts.id),
  userId: integer("user_id").notNull().references(() => users.id),
  /** Pieces × price, before anything is taken off */
  gross: paise("gross"),
  lineOff: paise("line_off"),
  offerOff: paise("offer_off"),
  billOff: paise("bill_off"),
  pointsOff: paise("points_off"),
  /** Points this bill has brought, and points that were used on it */
  points: count("points"),
  pointsUsed: count("points_used"),
  round: paise("round"),
  charges: paise("charges"),
  total: paise("total"),
  paid: paise("paid"),
  /** Taken off the due by returns */
  credited: paise("credited"),
  due: paise("due"),
  cost: paise("cost"),
  dueDay: date("due_day", { mode: "string" }),
  transport: word("transport"),
  lr: word("lr"),
  note: word("note"),
  /** Who has helped the customer on the floor. A name from the settings, not a login. */
  seller: word("seller"),
  offers: jsonb("offers").$type<BillOffer[]>().notNull().default([]),
  token: text("token").notNull(),
  /** Made by the counter. Sending the same bill twice gives one bill. */
  key: word("key"),
  /** The manager who has agreed with a PIN */
  bossId: integer("boss_id"),
}, (t) => [
  uniqueIndex("bill_key").on(t.key).where(sql`${t.key} <> ''`),
  uniqueIndex("bill_code").on(t.branchId, t.kind, t.no),
  uniqueIndex("bill_token").on(t.token),
  index("bill_day").on(t.branchId, t.day),
  index("bill_customer").on(t.customerId),
]);

export const billLines = pgTable("bill_lines", {
  id: id(),
  billId: integer("bill_id").notNull().references(() => bills.id),
  variantId: integer("variant_id").references(() => variants.id),
  name: text("name").notNull(),
  code: word("code"),
  size: word("size"),
  colour: word("colour"),
  qty: integer("qty").notNull(),
  returned: count("returned"),
  rate: paise("rate"),
  mrp: paise("mrp"),
  /** Taken off this line, without its share of the bill discount */
  off: paise("off"),
  /** Its share of everything that is taken off the whole bill */
  share: paise("share"),
  total: paise("total"),
  cost: paise("cost"),
  /** Sold before it came in: number of the supplier's bill */
  supplierBill: word("supplier_bill"),
  note: word("note"),
}, (t) => [index("line_bill").on(t.billId), index("line_variant").on(t.variantId)]);

export const returns = pgTable("returns", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  billId: integer("bill_id").notNull().references(() => bills.id),
  newBillId: integer("new_bill_id").references(() => bills.id),
  day: day(),
  at: made(),
  userId: integer("user_id").notNull(),
  shiftId: integer("shift_id"),
  customerId: integer("customer_id"),
  total: paise("total"),
  cost: paise("cost"),
  toDue: paise("to_due"),
  toBill: paise("to_bill"),
  toAdvance: paise("to_advance"),
  refund: paise("refund"),
  mode: word("mode"),
  ref: word("ref"),
  bossId: integer("boss_id"),
}, (t) => [uniqueIndex("return_no").on(t.branchId, t.no), index("return_day").on(t.branchId, t.day)]);

export const returnLines = pgTable("return_lines", {
  id: id(),
  returnId: integer("return_id").notNull().references(() => returns.id),
  billLineId: integer("bill_line_id").notNull().references(() => billLines.id),
  variantId: integer("variant_id"),
  name: text("name").notNull(),
  size: word("size"),
  colour: word("colour"),
  qty: integer("qty").notNull(),
  total: paise("total"),
  cost: paise("cost"),
  condition: text("condition").$type<"good" | "damaged">().notNull().default("good"),
  reason: word("reason"),
});

/** Money in and out: sales, dues, advances, refunds, payments to suppliers */
export const payments = pgTable("payments", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  dir: text("dir").$type<"in" | "out">().notNull(),
  kind: text("kind").$type<"sale" | "due" | "advance" | "refund" | "supplier" | "expense">().notNull(),
  mode: text("mode").notNull(),
  amount: paise("amount"),
  ref: word("ref"),
  note: word("note"),
  day: day(),
  at: made(),
  customerId: integer("customer_id"),
  supplierId: integer("supplier_id"),
  billId: integer("bill_id"),
  returnId: integer("return_id"),
  shiftId: integer("shift_id"),
  userId: integer("user_id").notNull(),
  void: boolean("void").notNull().default(false),
}, (t) => [index("payment_day").on(t.branchId, t.day), index("payment_shift").on(t.shiftId), index("payment_customer").on(t.customerId), index("payment_supplier").on(t.supplierId), index("payment_bill").on(t.billId)]);

export const allocations = pgTable("allocations", {
  id: id(),
  paymentId: integer("payment_id").notNull().references(() => payments.id),
  billId: integer("bill_id"),
  purchaseId: integer("purchase_id"),
  amount: paise("amount"),
}, (t) => [index("allocation_payment").on(t.paymentId), index("allocation_purchase").on(t.purchaseId), index("allocation_bill").on(t.billId)]);

/* ---------- Buying ---------- */
export const purchases = pgTable("purchases", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  invoice: text("invoice").notNull(),
  invoiceDay: day("invoice_day"),
  day: day(),
  goods: paise("goods"),
  off: paise("off"),
  other: paise("other"),
  total: paise("total"),
  paid: paise("paid"),
  /** Taken off by goods that went back */
  credited: paise("credited"),
  due: paise("due"),
  cancelled: boolean("cancelled").notNull().default(false),
  /** What the shop owed before it had this software. It has no goods. */
  opening: boolean("opening").notNull().default(false),
  note: word("note"),
  fileId: integer("file_id"),
  userId: integer("user_id").notNull(),
  at: made(),
}, (t) => [uniqueIndex("purchase_no").on(t.branchId, t.opening, t.no), index("purchase_supplier").on(t.supplierId)]);

export const purchaseLines = pgTable("purchase_lines", {
  id: id(),
  purchaseId: integer("purchase_id").notNull().references(() => purchases.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  name: text("name").notNull(),
  size: word("size"),
  colour: word("colour"),
  billed: integer("billed").notNull(),
  received: integer("received").notNull(),
  rate: paise("rate"),
  off: paise("off"),
  total: paise("total"),
  price: paise("price"),
}, (t) => [index("purchase_line").on(t.purchaseId)]);

export const expenses = pgTable("expenses", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  day: day(),
  category: text("category").notNull(),
  vendor: word("vendor"),
  billNo: word("bill_no"),
  billDay: date("bill_day", { mode: "string" }),
  amount: paise("amount"),
  mode: text("mode").notNull(),
  note: word("note"),
  fileId: integer("file_id"),
  /** Written down by mistake. It stays in the list, crossed out. */
  void: boolean("void").notNull().default(false),
  userId: integer("user_id").notNull(),
  at: made(),
}, (t) => [index("expense_day").on(t.branchId, t.day)]);

/* ---------- Stock jobs ---------- */
export const transfers = pgTable("transfers", {
  id: id(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  fromId: integer("from_id").notNull().references(() => branches.id),
  toId: integer("to_id").notNull().references(() => branches.id),
  day: day(),
  status: text("status").$type<"draft" | "transit" | "done" | "cancelled">().notNull().default("draft"),
  note: word("note"),
  userId: integer("user_id").notNull(),
  at: made(),
  sentAt: at("sent_at"),
  sentBy: integer("sent_by"),
  doneAt: at("done_at"),
  doneBy: integer("done_by"),
});
export const transferLines = pgTable("transfer_lines", {
  id: id(),
  transferId: integer("transfer_id").notNull().references(() => transfers.id, { onDelete: "cascade" }),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer("qty").notNull(),
  received: integer("received"),
  reason: word("reason"),
  cost: paise("cost"),
  toVariantId: integer("to_variant_id"),
});

export const counts = pgTable("counts", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  categoryId: integer("category_id"),
  status: text("status").$type<"open" | "done" | "cancelled">().notNull().default("open"),
  userId: integer("user_id").notNull(),
  at: made(),
  doneAt: at("done_at"),
  doneBy: integer("done_by"),
});
export const countLines = pgTable("count_lines", {
  id: id(),
  countId: integer("count_id").notNull().references(() => counts.id, { onDelete: "cascade" }),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  expected: integer("expected").notNull(),
  counted: integer("counted"),
  note: word("note"),
  cost: paise("cost"),
}, (t) => [uniqueIndex("count_line").on(t.countId, t.variantId)]);

export const damages = pgTable("damages", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  day: day(),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer("qty").notNull(),
  kind: text("kind").$type<"damaged" | "defective">().notNull(),
  reason: text("reason").notNull(),
  supplierId: integer("supplier_id"),
  status: text("status").$type<"kept" | "sent" | "settled" | "written" | "fixed">().notNull().default("kept"),
  note: word("note"),
  /** A photo, so that the supplier can see it */
  fileId: integer("file_id"),
  cost: paise("cost"),
  userId: integer("user_id").notNull(),
  at: made(),
});

export const supplierReturns = pgTable("supplier_returns", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  day: day(),
  want: text("want").$type<"replace" | "credit">().notNull(),
  status: text("status").$type<"open" | "part" | "done">().notNull().default("open"),
  note: word("note"),
  total: paise("total"),
  userId: integer("user_id").notNull(),
  at: made(),
});
export const supplierReturnLines = pgTable("supplier_return_lines", {
  id: id(),
  returnId: integer("return_id").notNull().references(() => supplierReturns.id),
  damageId: integer("damage_id").references(() => damages.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer("qty").notNull(),
  replaced: count("replaced"),
  reason: word("reason"),
  cost: paise("cost"),
});

/* ---------- The extras ---------- */
export type OfferRule = {
  /** percent in hundredths, or an amount in paise */
  value?: number;
  buy?: number;
  get?: number;
  min?: number;
  /** Never more than this comes off */
  max?: number;
  /** "price" is for slabs: 3 pieces for ₹1,199 */
  how?: "percent" | "rupees" | "price";
  categoryIds?: number[];
  productIds?: number[];
  /** What is free or cheaper, when it is something else than what is bought */
  freeCategoryIds?: number[];
  freeProductIds?: number[];
  slabs?: { qty: number; value: number }[];
};
export const offers = pgTable("offers", {
  id: id(),
  branchId: branch(),
  name: text("name").notNull(),
  description: word("description"),
  type: text("type").notNull(),
  rule: jsonb("rule").$type<OfferRule>().notNull(),
  from: day("from_day"),
  to: day("to_day"),
  counterIds: jsonb("counter_ids").$type<number[]>().notNull().default([]),
  perBill: count("per_bill"),
  combine: boolean("combine").notNull().default(false),
  status: text("status").$type<"draft" | "on" | "paused">().notNull().default("on"),
  userId: integer("user_id"),
  at: made(),
});
export const offerUses = pgTable("offer_uses", {
  id: id(),
  offerId: integer("offer_id").notNull().references(() => offers.id),
  billId: integer("bill_id").notNull().references(() => bills.id),
  amount: paise("amount"),
});

/** Not used any more: the owner did not want alterations. The table stays, so that no shop loses what is in it. */
export const alterations = pgTable("alterations", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  /** The bill the piece was sold with */
  billId: integer("bill_id"),
  /** The bill with which the charge was paid. Empty as long as it is open. */
  paidBillId: integer("paid_bill_id"),
  variantId: integer("variant_id"),
  customerId: integer("customer_id"),
  customerName: word("customer_name"),
  phone: word("phone"),
  item: text("item").notNull(),
  work: text("work").notNull(),
  charge: paise("charge"),
  ready: date("ready_day", { mode: "string" }),
  status: text("status").$type<"new" | "tailor" | "ready" | "given">().notNull().default("new"),
  tailor: word("tailor"),
  toldAt: at("told_at"),
  givenAt: at("given_at"),
  userId: integer("user_id").notNull(),
  at: made(),
}, (t) => [index("alteration_status").on(t.branchId, t.status)]);

/** Prices for a buyer, before anything is sold */
export const quotes = pgTable("quotes", {
  id: id(),
  branchId: branch(),
  no: integer("no").notNull(),
  code: text("code").notNull(),
  day: day(),
  until: date("until_day", { mode: "string" }),
  customerId: integer("customer_id").references(() => customers.id),
  name: text("name").notNull(),
  phone: word("phone"),
  /** The form as it was, so that it can be made into an invoice */
  cart: jsonb("cart").notNull(),
  pieces: count("pieces"),
  total: paise("total"),
  note: word("note"),
  billId: integer("bill_id"),
  userId: integer("user_id").notNull(),
  at: made(),
}, (t) => [uniqueIndex("quote_no").on(t.branchId, t.no)]);

/** Bills on hold and bills started on a phone */
export const held = pgTable("held", {
  id: id(),
  branchId: branch(),
  kind: text("kind").$type<"retail" | "wholesale">().notNull().default("retail"),
  label: word("label"),
  cart: jsonb("cart").notNull(),
  pieces: count("pieces"),
  total: paise("total"),
  phone: boolean("from_phone").notNull().default(false),
  userId: integer("user_id").notNull(),
  at: made(),
});

/** Bills made on a phone that the printer at the counter shall print */
export const prints = pgTable("prints", { id: id(), branchId: branch(), billId: integer("bill_id").notNull(), at: made() });

export const dayCloses = pgTable("day_closes", {
  id: id(),
  branchId: branch(),
  day: day(),
  status: text("status").$type<"sent" | "ok">().notNull().default("sent"),
  bills: count("bills"),
  gross: paise("gross"),
  returns: paise("returns"),
  net: paise("net"),
  expected: paise("expected"),
  counted: paise("counted"),
  profit: paise("profit"),
  detail: jsonb("detail").$type<Record<string, number>>().notNull().default({}),
  note: word("note"),
  userId: integer("user_id").notNull(),
  at: made(),
  okBy: integer("ok_by"),
  okAt: at("ok_at"),
}, (t) => [uniqueIndex("close_day").on(t.branchId, t.day)]);

export const imports = pgTable("imports", {
  id: id(),
  branchId: branch(),
  userId: integer("user_id").notNull(),
  name: text("name").notNull(),
  heads: jsonb("heads").$type<string[]>().notNull(),
  raw: jsonb("raw").$type<string[][]>().notNull(),
  map: jsonb("map").$type<string[]>().notNull().default([]),
  /** Cells that were corrected on the screen: "12|38|price" */
  edits: jsonb("edits").$type<Record<string, string>>().notNull().default({}),
  options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
  /** What this import has made, for taking it back */
  products: jsonb("products").$type<number[]>().notNull().default([]),
  status: text("status").$type<"match" | "check" | "done" | "undone">().notNull().default("match"),
  result: word("result"),
  at: made(),
  doneAt: at("done_at"),
});

/** Messages a person has put away */
export const seen = pgTable("seen", {
  userId: integer("user_id").notNull(),
  key: text("key").notNull(),
  at: made(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })]);
