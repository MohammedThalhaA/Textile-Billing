"use client";
import { useEffect, useRef, useState } from "react";

/** State that survives a closed window. Used for half-finished bills and purchases. The third value empties it. */
export function useKept<T>(key: string, first: T): [T, React.Dispatch<React.SetStateAction<T>>, () => void, boolean] {
  const [value, setValue] = useState<T>(first);
  const [ready, setReady] = useState(false);
  const start = useRef(first);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s) setValue({ ...start.current, ...JSON.parse(s) }); } catch {}
    setReady(true);
  }, [key]);
  useEffect(() => { if (ready) try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }, [key, value, ready]);
  return [value, setValue, () => { setValue(start.current); try { localStorage.removeItem(key); } catch {} }, ready];
}
