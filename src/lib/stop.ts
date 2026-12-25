/** Something the person in front of the screen has to know. The text is shown, and nothing is saved. */
export class Stop extends Error {
  field?: string;
  /** The page can ask for more: "pin" of a manager, "shift", "customer" or "fresh" */
  ask?: string;
  constructor(text: string, more: { field?: string; ask?: string } = {}) {
    super(text);
    this.field = more.field;
    this.ask = more.ask;
  }
}
export type Done<T = unknown> =
  | { ok: true; say?: string; go?: string; data?: T }
  | { ok: false; error: string; field?: string; ask?: string };
