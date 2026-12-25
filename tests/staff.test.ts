import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { alone, t } from "@/db";
import { digest, hide } from "@/server/secret";
import { byPassword, byPin, managerPin, newOwnerPassword, ownPassword, savePerson, startSession, type Person } from "@/server/staff";
import { shop } from "./shop";

/* Who may come in, and what an owner can do who forgot the password. All names and passwords here are made up for the test. */
let s: Awaited<ReturnType<typeof shop>>;
const word = "test-word-one", next = "test-word-two";
beforeAll(async () => {
  s = await shop();
  await s.db.update(t.users).set({ username: "boss", email: "boss@example.com", password: await hide(word), pin: await hide("482913") }).where(eq(t.users.id, s.owner.id));
  await s.db.update(t.users).set({ pin: await hide("1357") }).where(eq(t.users.id, s.cashier.id));
  await s.db.update(t.users).set({ pin: await hide("2468") }).where(eq(t.users.id, s.there.id));
});
const person = (x: Partial<Person>): Person => ({ id: null, name: "New one", username: "", phone: "", email: "", role: "cashier", branchId: s.a.id, password: "", pin: "9753", mustChange: false, bigDiscount: false, active: true, ...x });

describe("coming in", () => {
  test("with the username or the email, in any spelling", async () => {
    expect((await byPassword(s.db, " BOSS ", word)).id).toBe(s.owner.id);
    expect((await byPassword(s.db, "Boss@Example.com", word)).id).toBe(s.owner.id);
  });
  test("a wrong password and an unknown name get the same answer", async () => {
    await expect(byPassword(s.db, "boss", "something else")).rejects.toThrow("Username or password is not right.");
    await expect(byPassword(s.db, "nobody", word)).rejects.toThrow("Username or password is not right.");
  });
  test("after five wrong tries even the right one has to wait", async () => {
    for (let i = 0; i < 4; i++) await expect(byPin(s.db, s.cashier.id, "0000", s.a.id)).rejects.toThrow("not right");
    await expect(byPin(s.db, s.cashier.id, "0000", s.a.id)).rejects.toThrow("wait 5 minutes");
    await expect(byPin(s.db, s.cashier.id, "1357", s.a.id)).rejects.toThrow("Too many wrong tries");
    await s.db.delete(t.tries);
    expect((await byPin(s.db, s.cashier.id, "1357", s.a.id)).name).toBe("Cashier");
  });
  test("a PIN is only good in the own branch, the one of the owner in all", async () => {
    await expect(byPin(s.db, s.cashier.id, "1357", s.b.id)).rejects.toThrow("not right");
    expect((await byPin(s.db, s.owner.id, "482913", s.b.id)).name).toBe("Owner");
  });
  test("a cashier or a manager of another branch cannot allow anything", async () => {
    await expect(managerPin(s.db, s.a.id, "1357")).rejects.toThrow("not the PIN of a manager");
    await expect(managerPin(s.db, s.a.id, "2468")).rejects.toThrow("not the PIN of a manager");
    expect((await managerPin(s.db, s.b.id, "2468")).name).toBe("Other");
    expect((await managerPin(s.db, s.a.id, "482913")).name).toBe("Owner");
  });
});

describe("people", () => {
  test("a manager looks after the own cashiers and nobody else", async () => {
    const boss = { id: s.there.id, role: "manager" as const, branchId: s.b.id };
    await expect(savePerson(s.db, boss, person({ role: "manager" }))).rejects.toThrow("Only the owner");
    await expect(savePerson(s.db, boss, person({ id: s.cashier.id, name: "Taken over" }))).rejects.toThrow("Only the owner");
    await expect(savePerson(s.db, boss, person({ id: s.owner.id, name: "Taken over" }))).rejects.toThrow("Only the owner");
  });
  test("the last owner stays the owner", async () => {
    await expect(savePerson(s.db, { id: s.owner.id, role: "owner", branchId: s.a.id }, person({ id: s.owner.id, name: "Owner", username: "boss", role: "cashier", pin: "" }))).rejects.toThrow();
    await expect(savePerson(s.db, { id: s.owner.id, role: "owner", branchId: s.a.id }, person({ id: s.owner.id, name: "Owner", username: "boss", role: "owner", pin: "", active: false }))).rejects.toThrow();
  });
});

describe("an own password", () => {
  const given = "for-the-first-day", mine = "chosen-by-myself";
  test("the one from the first day has to go, and it is not asked again", async () => {
    const p = await savePerson(s.db, { id: s.owner.id, role: "owner", branchId: s.a.id }, person({ name: "Meena", username: "meena", role: "manager", pin: "", password: given, mustChange: true }));
    const who = { id: p.id, branchId: s.a.id, sessionId: digest(await startSession(s.db, p, s.a.id, null, 30)) };
    await expect(ownPassword(s.db, who, { current: "", password: given })).rejects.toThrow("another password than the one you were given");
    await expect(ownPassword(s.db, who, { current: "", password: "short" })).rejects.toThrow("at least 8");
    await ownPassword(s.db, who, { current: "", password: mine });
    expect(await byPassword(s.db, "meena", mine)).toMatchObject({ id: p.id, mustChange: false });
  });
  test("later the current one is needed, and other devices are signed out", async () => {
    const p = await byPassword(s.db, "meena", mine), here = digest(await startSession(s.db, p, s.a.id, null, 30)), there = digest(await startSession(s.db, p, s.a.id, null, 30)), who = { id: p.id, branchId: s.a.id, sessionId: here };
    await expect(ownPassword(s.db, who, { current: given, password: next })).rejects.toThrow("The current password is not right.");
    await ownPassword(s.db, who, { current: mine, password: next });
    expect((await byPassword(s.db, "meena", next)).id).toBe(p.id);
    const open = (await s.db.select().from(t.sessions).where(eq(t.sessions.userId, p.id))).map((x) => x.id);
    expect(open).toContain(here);
    expect(open).not.toContain(there);
  });
  test("who has only a PIN has no password to change", async () => {
    await expect(ownPassword(s.db, { id: s.cashier.id, branchId: s.a.id, sessionId: "" }, { current: "", password: next })).rejects.toThrow("sign in with a PIN");
  });
});

describe("the owner forgot the password", () => {
  afterEach(() => { delete process.env.RESET_CODE; });
  test("without a code on the server, or with a short one, the way is closed", async () => {
    await expect(newOwnerPassword(s.db, { code: "", username: "boss", password: next })).rejects.toThrow("closed");
    process.env.RESET_CODE = "short";
    await expect(newOwnerPassword(s.db, { code: "short", username: "boss", password: next })).rejects.toThrow("closed");
  });
  test("guessing the code is slowed down", async () => {
    process.env.RESET_CODE = "made-up-code-1";
    for (let i = 0; i < 5; i++) await expect(newOwnerPassword(s.db, { code: `guess ${i}`, username: "boss", password: next })).rejects.toThrow();
    await expect(newOwnerPassword(s.db, { code: "made-up-code-1", username: "boss", password: next })).rejects.toThrow("Too many wrong tries");
    await s.db.delete(t.tries);
  });
  test("only an owner gets a new password this way", async () => {
    process.env.RESET_CODE = "made-up-code-1";
    await expect(newOwnerPassword(s.db, { code: "made-up-code-1", username: "cashier", password: next })).rejects.toThrow("Write one of these: boss.");
  });
  test("the new password works, the old one and old sign-ins do not", async () => {
    process.env.RESET_CODE = "made-up-code-1";
    const key = await startSession(s.db, s.owner, s.a.id, null, 30);
    await newOwnerPassword(s.db, { code: " made-up-code-1 ", username: "Boss", password: next });
    expect((await byPassword(s.db, "boss", next)).id).toBe(s.owner.id);
    await expect(byPassword(s.db, "boss", word)).rejects.toThrow("not right");
    expect(await s.db.select().from(t.sessions).where(eq(t.sessions.id, digest(key)))).toHaveLength(0);
    expect((await s.db.select().from(t.audit)).some((a) => a.action.startsWith("New owner password"))).toBe(true);
  });
});

test("the database of a shop is open in one program only", async () => {
  const at = mkdtempSync(path.join(tmpdir(), "ffb-test-")), other = mkdtempSync(path.join(tmpdir(), "ffb-test-"));
  await alone(at);
  await alone(at); // the same program may ask again
  // Another program: the same lines of code in a process of its own
  const { createHash } = await import("node:crypto");
  const name = (p: string) => `menswear-billing-${createHash("sha256").update(process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p)).digest("hex").slice(0, 16)}`;
  const door = process.platform === "win32" ? `\\\\.\\pipe\\${name(other)}` : path.join(tmpdir(), `${name(other)}.sock`);
  const child = spawn(process.execPath, ["-e", `require("node:net").createServer((c) => c.end()).listen(${JSON.stringify(door)}, () => console.log("open"))`], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok) => child.stdout.once("data", ok));
  await expect(alone(other)).rejects.toThrow("already open in another window");
  // The other program is gone, as after a power cut: it opens again
  await new Promise((ok) => { child.once("exit", ok); child.kill("SIGKILL"); });
  await alone(other);
  rmSync(at, { recursive: true }); rmSync(other, { recursive: true });
});
