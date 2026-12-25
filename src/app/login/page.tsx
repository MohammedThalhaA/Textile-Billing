import { and, asc, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { t } from "@/db";
import { db, DEVICE, me, settings } from "@/server/core";
import { digest } from "@/server/secret";
import { anyone, wayBack } from "@/server/staff";
import { initials } from "@/lib/format";
import { one, Pic, vars, type Query } from "@/ui/parts";
import { ChangeForm, Forgot, PinForm, SignInForm, WayBackForm } from "./forms";

export const metadata: Metadata = { title: "Sign in" };
const hello = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 16 ? "Good afternoon" : "Good evening";
};

export default async function Login({ searchParams }: { searchParams: Query }) {
  const q = await searchParams;
  const d = await db();
  if (!(await anyone(d))) redirect("/setup");
  const who = await me();
  if (who && !who.mustChange && !q.change) redirect("/");
  const set = await settings();
  const key = (await cookies()).get(DEVICE)?.value;
  const [device] = key ? await d.select().from(t.devices).where(eq(t.devices.id, digest(key))) : [];
  const staff = device
    ? await d.select({ id: t.users.id, name: t.users.name }).from(t.users)
        .where(and(eq(t.users.active, true), isNotNull(t.users.pin), or(eq(t.users.branchId, device.branchId), isNull(t.users.branchId)))).orderBy(asc(t.users.role), asc(t.users.name)).limit(12)
    : [];
  const [mine] = who ? await d.select({ username: t.users.username }).from(t.users).where(eq(t.users.id, who.id)) : [];
  const change = !!who, forgot = !change && one(q.forgot) !== "";
  const owner = !staff.length || one(q.owner) !== "" || change || forgot;
  const badges = [["polo:olive", 197], ["shirt:blue", 212], ["jeans:denim", 328], ["blazer:navy", 343]] as const;
  return (
    <div className={`login ground ${owner ? "owner" : ""}`}>
      <header className="login-top">
        {set.shop.logoId ? <img className="mark" src={`/file/${set.shop.logoId}`} alt="" /> : <span className="mark">{initials(set.shop.name)}</span>}
        <strong>{set.shop.name}</strong>
        {change || !staff.length ? null : <Link href={owner ? "/login" : "/login?owner=1"} className="who">{owner ? "Staff with PIN" : "Owner login"}</Link>}
      </header>
      <main className="hero">
        <span className="hello">{who && !who.mustChange ? who.name : change || forgot ? "One more step" : owner ? "Welcome back" : hello()}</span>
        <h1 data-in="words" data-now=""><Words text="Every size," /> <span className="line"><Words text="billed right" from={2} /></span></h1>
        <div className="dome">
          <div className="stage">
            <div className="disc" />
            {badges.map(([a, deg]) => <span key={a} className="badge" style={vars({ "--a": `${deg}deg` })}><Pic art={a} /></span>)}
          </div>
          {who ? <ChangeForm first={who.mustChange} username={mine?.username ?? null} /> : forgot ? (wayBack() ? <WayBackForm /> : <Forgot />) : owner ? <SignInForm first={!device} /> : <PinForm staff={staff} />}
        </div>
        <div className="side phone-off" style={{ left: "var(--pad)", top: "9rem", maxWidth: "19rem" }}>{owner ? <><strong>Every branch</strong>Look at sales, stock and cash from anywhere.</> : <><strong>Phone or computer</strong>Start a bill beside the trial room and finish it at the counter.</>}</div>
        <div className="side right" style={{ right: "var(--pad)", top: "9rem", maxWidth: "17rem" }}>{owner ? <><strong>Managers too</strong>Each one sees only the own branch.</> : <><strong>Your own PIN</strong>Each bill shows who made it.</>}</div>
      </main>
      <footer className="made">Made by <img src="/brand/logo.svg" alt="Freelance Factory" /></footer>
    </div>
  );
}
const Words = ({ text, from = 0 }: { text: string; from?: number }) => <>{text.split(" ").map((w, i) => <span key={i}><span className="w"><span style={vars({ "--i": i + from })}>{w}</span></span>{" "}</span>)}</>;
