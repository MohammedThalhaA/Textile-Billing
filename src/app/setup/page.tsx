import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/server/core";
import { anyone } from "@/server/staff";
import { Sew } from "@/ui/loading";
import { SetupForm } from "./form";

export const metadata: Metadata = { title: "Set up the shop" };
export default async function Setup() {
  if (await anyone(await db())) redirect("/login");
  return (
    <main className="setup ground" data-pace="work">
      <section className="dark setup-side">
        <Sew />
        <h1>Let us open <span className="hot">your shop</span></h1>
        <p>Five minutes, once. You can change everything later in the settings.</p>
        <img src="/brand/logo-on-dark.svg" alt="Freelance Factory" />
      </section>
      <SetupForm code={!!process.env.SETUP_CODE} />
    </main>
  );
}
