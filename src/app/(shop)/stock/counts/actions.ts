"use server";

import { idOf, read, someId, text, yes, z } from "@/lib/fields";
import { many, rs } from "@/lib/format";
import { save } from "@/server/core";
import { dropCount, finishCount, startCount } from "@/server/counts";

export async function newCount(form: FormData) {
  return save("stock", "counts", async (tx, who) => {
    const x = read(z.object({ name: text("Name", { max: 80 }), categoryId: someId }), form), c = await startCount(tx, who, x);
    return { say: `${c.code}: ${many(c.sizes, "size")} to count.`, go: `/stock/counts?id=${c.id}` };
  });
}
export async function endCount(input: { id: number; missing: boolean }) {
  return save("stock", "counts", async (tx, who) => {
    const c = await finishCount(tx, who, read(z.object({ id: idOf("the count"), missing: yes }), input));
    return { say: c.wrong ? `${c.code} is finished. ${many(c.wrong, "size")} corrected, ${rs(c.value)}.` : `${c.code} is finished. Everything was right.`, go: `/stock/counts?id=${c.id}` };
  });
}
export async function stopCount(id: number) {
  return save("stock", "counts", async (tx, who) => {
    const c = await dropCount(tx, who, read(idOf("the count"), id));
    return { say: `${c.code} is given up. The stock stays as it was.`, go: "/stock/counts" };
  });
}
