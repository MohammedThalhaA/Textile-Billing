"use client";
import { useEffect, useRef, useState } from "react";
import { initials, money, rs } from "@/lib/format";
import { Qr } from "@/lib/qr";
import { Icon, Named, Pic, Roll } from "@/ui/parts";
import { hearSecond, type Second as State } from "@/ui/second";

export function Second({ shop, logo }: { shop: string; logo: number }) {
  const [s, setS] = useState<State | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => hearSecond(setS), []);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [s?.lines.length]);
  const lines = s?.lines ?? [], idle = !lines.length && !s?.done;
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  return (
    <div className="customer ground">
      <main data-pace="work">
        <section>
          <header>{logo ? <img className="face" src={`/file/${logo}`} alt="" /> : <span className="face">{initials(shop)}</span>}<strong>{shop}</strong><button type="button" className="soft plain" title="Full screen" onClick={full}>{s?.counter || "Full screen"}</button></header>
          {s?.done ? <h1>Thank you{s.name ? `, ${s.name}` : ""}. <span className="hot">Come again!</span></h1> : idle ? <h1>Welcome to <span className="hot">{shop}</span></h1> : <h1>Hello{s?.name ? ` ${s.name}` : ""}, <span className="hot">nice choice.</span></h1>}
          {idle || s?.done ? <div className="rail" aria-hidden="true">{["shirt:sky", "trousers:navy", "polo:olive", "jeans:denim", "kurta:maroon", "tee:black"].map((a) => <span key={a} className="piece"><Pic art={a} hang /></span>)}</div> : null}
          <ul ref={list}>{(s?.done ? [] : lines).map((l, i) => <li key={i}><Named name={l.name} small={l.small} art={l.art} photo={l.photoId} /><span className={`num ${l.total < 0 ? "minus" : ""}`}>{money(l.total)}</span></li>)}</ul>
          {!idle && !s?.done ? <footer><span>{s!.less ? <>You save <strong>{rs(s!.less)}</strong></> : null}</span><span>{s!.points !== null ? `${s!.points} points${s!.earn ? `, and ${s!.earn} more with this bill` : ""}` : null}</span></footer> : null}
        </section>
        <aside className="dark">
          {s?.done ? <><span className="empty-mark"><Icon name="check" /></span><span className="soft">Paid</span><strong className="num">{money(s.done.total)}</strong>{s.done.change > 0 ? <b>Your change: {rs(s.done.change)}</b> : null}</>
            : idle ? <><span className="empty-mark"><Icon name="hanger" /></span><b>Your bill is shown here</b></>
            : <><span className="soft">To pay</span><strong className="num"><Roll>{money(s!.toPay)}</Roll></strong>{s!.upi ? <><Qr text={s!.upi} label="QR code for paying with UPI" /><b>Scan with any UPI app</b><p className="soft">The amount is already in the code</p></> : null}</>}
        </aside>
      </main>
    </div>
  );
}
