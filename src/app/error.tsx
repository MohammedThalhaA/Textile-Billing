"use client";
import { useEffect } from "react";
import { icons } from "@/ui/icons";
export default function Problem({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="alone ground">
      <div className="empty"><span className="empty-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons.warn} /></svg></span><h2 className="title">This page did not open</h2><p>Nothing is lost. Please check the internet and try once more.</p><button className="btn btn-small" onClick={() => reset()}>Try once more</button></div>
    </main>
  );
}
