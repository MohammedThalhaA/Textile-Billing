"use client";
import { useEffect } from "react";
import { icons } from "@/ui/icons";
const why: Record<string, [string, string]> = {
  "database-missing": ["The database is not connected", "This copy has no database address yet. Fill in DATABASE_URL in the settings of the host and deploy once more."],
  "database-address": ["The database address is not right", "DATABASE_URL has to begin with postgresql://. Correct it in the settings of the host and deploy once more."],
  "database-closed": ["The database does not answer", "Nothing is lost. Please try once more. If it stays like this, check DATABASE_URL and the database at its provider."],
};
export default function Problem({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [title, text] = why[error.digest ?? ""] ?? ["This page did not open", "Nothing is lost. Please check the internet and try once more."];
  useEffect(() => console.error(error), [error]);
  return (
    <main className="alone ground">
      <div className="empty"><span className="empty-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons.warn} /></svg></span><h2 className="title">{title}</h2><p>{text}</p><button className="btn btn-small" onClick={() => retry()}>Try once more</button></div>
    </main>
  );
}
