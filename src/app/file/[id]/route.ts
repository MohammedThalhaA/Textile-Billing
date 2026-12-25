import { eq } from "drizzle-orm";
import { t } from "@/db";
import { db, me } from "@/server/core";
/** Photos and papers that are kept in the database */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) return new Response(null, { status: 404 });
  const [f] = await (await db()).select().from(t.files).where(eq(t.files.id, id));
  // Papers of suppliers are only for people who are signed in. 404 also tells nobody that the file is there.
  if (!f || (!f.open && !(await me()))) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: { "content-type": f.type, "cache-control": `${f.open ? "public" : "private"}, max-age=31536000, immutable`, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
  });
}
