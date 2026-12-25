import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const key = (text: string, salt: Buffer) =>
  new Promise<Buffer>((ok, no) => scrypt(text.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? no(e) : ok(k))));
/** Passwords and PINs are never kept, only what this makes of them */
export async function hide(text: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await key(text, salt)).toString("base64url")}`;
}
export async function matches(text: string, kept: string | null | undefined) {
  const [salt, hash] = (kept ?? "AAAA.AAAA").split(".").map((x) => Buffer.from(x, "base64url"));
  const now = await key(text, salt);
  return hash.length === now.length && timingSafeEqual(hash, now);
}
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const digest = (text: string) => createHash("sha256").update(text).digest("base64url");
