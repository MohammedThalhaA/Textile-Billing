import { drizzle as onServer } from "drizzle-orm/postgres-js";
import { drizzle as onDisk } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { homedir, tmpdir } from "node:os";
import { mkdirSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { createHash } from "node:crypto";
import path from "node:path";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
/** The database, or a step in it that is saved as a whole or not at all */
export type Tx = DB;

const folder = path.join(process.cwd(), "drizzle");

/** On this computer: a folder. Not in the project, because that lies in OneDrive, which would copy it while it is in use. */
export const dataDir = () => process.env.DATA_DIR || path.join(homedir(), "ff-billing", "data");

const mine = ((globalThis as unknown as { ffbOpen?: Set<string> }).ffbOpen ??= new Set<string>());
/**
 * Two programs in the same folder would damage the database, so the second one is refused. The sign for it is a small door that only
 * one program can hold. The computer closes it by itself when the program ends, also after a power cut.
 */
export async function alone(at: string) {
  const full = path.resolve(at), name = `menswear-billing-${createHash("sha256").update(process.platform === "win32" ? full.toLowerCase() : full).digest("hex").slice(0, 16)}`;
  const door = process.platform === "win32" ? `\\\\.\\pipe\\${name}` : path.join(tmpdir(), `${name}.sock`);
  if (mine.has(door)) return;
  const hold = () => new Promise<void>((ok, no) => { const s = createServer((c) => c.end()); s.once("error", no); s.listen(door, () => { s.unref(); mine.add(door); ok(); }); });
  try { await hold(); } catch (e) {
    // Where such a door cannot be made at all, the software works without it
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") return;
    const used = await new Promise<boolean>((ok) => { const c = connect(door, () => { c.destroy(); ok(true); }); c.once("error", () => ok(false)); });
    if (used) throw new Error(`The database in ${full} is already open in another window of this program. Close that one first: two at once would damage it.`);
    rmSync(door, { force: true });
    await hold().catch(() => {});
  }
}

export async function open(dir?: string): Promise<DB> {
  if (process.env.DATABASE_URL && dir === undefined) {
    const { default: postgres } = await import("postgres");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const db = onServer(postgres(process.env.DATABASE_URL, { max: Number(process.env.DATABASE_POOL) || 10, onnotice: () => {} }), { schema });
    const build = () => migrate(db, { migrationsFolder: folder });
    // In the cloud two copies of the program can start in the same moment. The slower one looks again when the tables are there.
    await build().catch(async () => { await new Promise((ok) => setTimeout(ok, 1500)); await build(); });
    return db as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const at = dir ?? dataDir();
  if (!at.startsWith("memory:")) { mkdirSync(at, { recursive: true }); await alone(at); }
  const db = onDisk(await PGlite.create(at), { schema });
  await migrate(db, { migrationsFolder: folder });
  return db as unknown as DB;
}

const place = globalThis as unknown as { ffb?: Promise<DB> };
/** One connection for the whole program. It is opened by the first page that needs it. */
export function database(): Promise<DB> {
  // Many helpers work at the same time during a build. They must never open, or even create, the database of a shop.
  if (process.env.NEXT_PHASE === "phase-production-build") return Promise.reject(new Error("The database stays closed while the software is built."));
  place.ffb ??= open().catch((e) => {
    place.ffb = undefined;
    throw e;
  });
  return place.ffb;
}
export * as t from "./schema";
