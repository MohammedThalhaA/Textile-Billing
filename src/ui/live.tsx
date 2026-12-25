"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { showTime } from "@/lib/format";

/**
 * Keeps a page up to date while it is open: asks every few seconds whether something was sold, and only then fetches the new figures.
 * A page in the background asks nothing, and asks at once when it is looked at again.
 */
export function Live({ stamp }: { stamp: string }) {
  const router = useRouter(), seen = useRef(stamp);
  const [time, setTime] = useState("");
  useEffect(() => { seen.current = stamp; }, [stamp]);
  useEffect(() => {
    const tick = () => setTime(showTime(new Date()));
    tick();
    const clock = setInterval(tick, 5000);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => {
    let gone = false, asking = false;
    const look = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      try {
        const r = await fetch("/api/pulse", { cache: "no-store" });
        const now = r.ok ? ((await r.json()) as { stamp: string }).stamp : seen.current;
        if (!gone && now !== seen.current) { seen.current = now; router.refresh(); }
      } catch { /* No line just now. The next look comes soon. */ } finally { asking = false; }
    };
    const every = setInterval(look, 8000);
    document.addEventListener("visibilitychange", look);
    return () => { gone = true; clearInterval(every); document.removeEventListener("visibilitychange", look); };
  }, [router]);
  return <span className="live" title="The figures change by themselves"><i aria-hidden="true" />{time}</span>;
}
