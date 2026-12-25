"use client";

import { useState } from "react";
import { fill, waLink } from "@/lib/wa";
import { Field, Fields } from "./form";
import { icons } from "./icons";

export type Person = { id: number; name: string; phone: string; words: Record<string, string> };
/** The same message for many people. WhatsApp opens for each of them with the text ready, and the shop presses Send. */
export function Chats({ people, text, words, none = "Nobody is in this list." }: { people: Person[]; text: string; words: string[]; none?: string }) {
  const [say, setSay] = useState(text), [gone, setGone] = useState<number[]>([]);
  if (!people.length) return <p className="soft">{none}</p>;
  return (
    <div className="stack">
      <Fields n={1}><Field label="Message" name="say" rows={4} value={say} onChange={(e) => setSay((e.target as unknown as HTMLTextAreaElement).value)} note={`Filled in for each person: ${words.map((w) => `{${w}}`).join(", ")}`} /></Fields>
      <ul className="chat-list">
        {people.map((p) => (
          <li key={p.id} data-gone={gone.includes(p.id) || undefined}>
            <span className="named"><span><strong>{p.name}</strong><small>{fill(say, p.words)}</small></span></span>
            <a className={`btn btn-small ${gone.includes(p.id) ? "btn-line" : ""}`} href={waLink(p.phone, fill(say, p.words))} target="_blank" rel="noreferrer" onClick={() => setGone((g) => [...g, p.id])}>
              {gone.includes(p.id) ? "Opened" : "Open"}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[gone.includes(p.id) ? "check" : "chat"]} /></svg>
            </a>
          </li>
        ))}
      </ul>
      <p className="soft">{gone.length} of {people.length} opened. WhatsApp opens with the message ready, you press Send there.</p>
    </div>
  );
}
