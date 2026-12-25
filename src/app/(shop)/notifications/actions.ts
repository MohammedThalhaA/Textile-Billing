"use server";

import { read, yes, z } from "@/lib/fields";
import { tells } from "@/lib/rules";
import { save } from "@/server/core";
import { markSeen } from "@/server/news";
import { log, writeSettings } from "@/server/shared";

export async function readNews(keys: string[], say?: boolean) {
  return save("reports", null, async (tx, who) => {
    await markSeen(tx, who, z.array(z.string().max(80)).max(200).parse(keys));
    return say ? { say: "All read." } : {};
  });
}
export async function tellMe(form: FormData) {
  return save("settings", null, async (tx, who) => {
    const x = read(z.object(Object.fromEntries(Object.keys(tells).map((k) => [k, yes]))), form);
    await writeSettings(tx, "tell", x);
    await log(tx, who, "Changed the notifications");
    return { say: "Saved." };
  });
}
