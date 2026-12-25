import { today } from "@/lib/format";
import { db, may, me, settings } from "@/server/core";
import { everything } from "@/server/backup";
import { sheets } from "@/server/exports";
import { log } from "@/server/shared";
import { writeSheet } from "@/server/sheet";
/** Every list as an Excel file */
export async function GET(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const who = await me(), set = await settings(), { what } = await params, s = sheets[what];
  if (!who) return Response.redirect(new URL("/login", req.url));
  if (what === "all") {
    if (who.role !== "owner") return new Response("Only the owner can download everything.", { status: 403 });
    const all = await db();
    await log(all, who, "Downloaded everything");
    return everything(all, set.shop.name);
  }
  if (!s) return new Response("Not found", { status: 404 });
  if ((s.right && !may(who, s.right, set)) || (s.module && !set.modules[s.module]) || (s.owner && who.role !== "owner")) return new Response("You are not allowed to download this.", { status: 403 });
  return writeSheet(await s.make({ db: await db(), me: who, set, q: new URL(req.url).searchParams }), what === "stock" || what === "template" ? undefined : what.endsWith("-sample") ? what : `${what}-${today()}`);
}
