/** The computer's keys as a keyboard (G2), on every tab that has the panel: Z to M and Q to U play two octaves from the
 *  page's octave, − and = move the octave. Each key remembers the note it started, so the octave changing while a key is
 *  held can't leave a note on (its key-up ends the note it began), and everything held is let go when the keys stop being
 *  heard (a tab without the panel, the window losing the keyboard). No DOM here: the view hands it the keys, and the element
 *  that has the focus to `focusTakes`. */
export const LOWER = "zsxdcvgbhnjm", UPPER = "q2w3e4r5t6y7u";

/** The computer key for the i-th note from the octave's C (0 to 24), or "". */
export const keyFor = (i: number) => (i < 12 ? LOWER[i] : UPPER[i - 12]) ?? "";

export interface Player {
  octave: number;
  playNote(note: number): void;
  endNote(note: number): void;
  tell(): void;
}

export class ComputerKeys {
  /** key -> the note it started */
  private held = new Map<string, number>();
  constructor(private readonly m: Player) {}

  get base() {
    return 48 + 12 * this.m.octave;
  }
  noteOf(key: string): number | null {
    const a = LOWER.indexOf(key), b = UPPER.indexOf(key);
    return a >= 0 ? this.base + a : b >= 0 ? this.base + 12 + b : null;
  }
  /** A key went down; whether it was one of ours (the caller then keeps the browser from acting on it). */
  down(raw: string, repeat = false): boolean {
    const k = raw.toLowerCase();
    if (k === "-" || k === "=") {
      if (!repeat) this.octave(k === "=" ? 1 : -1);
      return true;
    }
    const n = this.noteOf(k);
    if (n === null) return false;
    if (repeat || this.held.has(k)) return true;
    this.held.set(k, n);
    this.m.playNote(n);
    return true;
  }
  /** A key went up: the note that key started ends, whatever the octave is now. */
  up(raw: string) {
    const k = raw.toLowerCase();
    const n = this.held.get(k);
    if (n === undefined) return;
    this.held.delete(k);
    this.m.endNote(n);
  }
  octave(by: number) {
    this.m.octave = Math.max(-3, Math.min(3, this.m.octave + by));
    this.m.tell();
  }
  /** Every note a key holds ends. */
  releaseAll() {
    const notes = [...this.held.values()];
    this.held.clear();
    for (const n of notes) this.m.endNote(n);
  }
  get holding() {
    return this.held.size;
  }
}

/** The parts of an element `focusTakes` looks at (a DOM element has them). */
export interface Focused {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}
/** Input types that take no typing: a letter pressed there is the keys'. */
const NO_TYPING = new Set(["button", "submit", "reset", "checkbox", "radio", "file", "image", "color"]);
/** Whether a key pressed with focus on `t` belongs to that element: a field that takes typing (a text or number box, a text
 *  area, a list, an editable part, a range slider). On a tab, a button, a link, a knob or a key of the panel the letters
 *  play notes. */
export function focusTakes(t: unknown): boolean {
  const el = t as Focused | null;
  if (!el || typeof el !== "object") return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName ?? "").toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag !== "input") return false;
  const type = (el.getAttribute?.("type") ?? "text").toLowerCase();
  return !NO_TYPING.has(type);
}
