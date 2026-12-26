/** G2: played at once, on every tab with the panel. The computer's keys (one handler for the page, playkeys.ts) and the keys on
 *  screen, each labelled with its computer key and the Cs with their names; a slide across the keys plays each in turn. A key
 *  meant for a focused button, field or control is left to it. Everything held is let go when the keys go away. */
import { useEffect, useRef } from "preact/hooks";
import type { Model } from "../model.js";
import { noteName } from "../meaning.js";
import { ComputerKeys, keyFor } from "../playkeys.js";

const BLACK = new Set([1, 3, 6, 8, 10]);
const WHITE_W = 40;

/** Whether a key pressed with focus on `t` belongs to that element (a field, a button, a link, a control of the panel). */
export function focusTakes(t: EventTarget | null): boolean {
  const el = t as (HTMLElement & { closest?: (s: string) => Element | null }) | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.closest("[data-playkeys]")) return false;
  if (el.isContentEditable) return true;
  return !!el.closest("input, select, textarea, button, a[href], summary, [role=tab], [role=button], [role=slider], [role=dialog], [role=alertdialog]");
}

/** The page's computer keys, while `on` (a tab with the panel). Let go of everything when they stop. */
export function usePlayKeys(m: Model, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const keys = new ComputerKeys(m);
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || focusTakes(e.target)) return;
      if (keys.down(e.key, e.repeat)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => keys.up(e.key); // always: a note started here must end, wherever the focus went since
    const blur = () => (keys.releaseAll(), m.notesOff());
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", blur);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", blur);
      keys.releaseAll();
    };
  }, [m, on]);
}

/** The keys on screen: two octaves from the page's octave, with the octave buttons. */
export function Keyboard({ m, compact = false }: { m: Model; compact?: boolean }) {
  const base = 48 + 12 * m.octave;
  const held = useRef(new Set<number>());
  // a pointer let go anywhere ends what it held; leaving the tab ends it too
  useEffect(() => {
    const end = () => {
      for (const n of [...held.current]) m.endNote(n);
      held.current.clear();
    };
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    return () => (removeEventListener("pointerup", end), removeEventListener("pointercancel", end), end());
  }, [m]);
  const down = (n: number) => {
    if (held.current.has(n)) return;
    held.current.add(n);
    m.playNote(n);
  };
  const up = (n: number) => {
    if (!held.current.delete(n)) return;
    m.endNote(n);
  };
  const keys = Array.from({ length: 25 }, (_, i) => base + i);
  const white = keys.filter((n) => !BLACK.has(n % 12));
  const oct = (by: number) => ((m.octave = Math.max(-3, Math.min(3, m.octave + by))), m.tell());
  return (
    <div class={`keys${compact ? " compact" : ""}`} data-playkeys>
      <div class="row">
        <span role="group" aria-label="Octave" class="row">
          <span>Octave</span>
          <button id="oct-down" aria-label="Octave down" onClick={() => oct(-1)}>−</button>
          <span id="oct-now">{noteName(base)}</span>
          <button id="oct-up" aria-label="Octave up" onClick={() => oct(1)}>+</button>
        </span>
        <span class="dim small">Computer keys Z to M and Q to U (shown on the keys); − and = change the octave. Notes off, at the top, lets go of everything.</span>
      </div>
      <div class="keyboard" role="group" aria-label="Keyboard: keys Z to M and Q to U on the computer, − and = for the octave" style={{ width: `${white.length * WHITE_W + 1}px` }}>
        {white.map((n, i) => <PianoKey key={n} m={m} n={n} i={n - base} cls="white" left={i * WHITE_W} down={down} up={up} held={held.current} />)}
        {keys.filter((n) => BLACK.has(n % 12)).map((n) => <PianoKey key={n} m={m} n={n} i={n - base} cls="black" left={white.filter((w) => w < n).length * WHITE_W - 13} down={down} up={up} held={held.current} />)}
      </div>
    </div>
  );
}

function PianoKey({ m, n, i, cls, left, down, up, held }: { m: Model; n: number; i: number; cls: string; left: number; down: (n: number) => void; up: (n: number) => void; held: Set<number> }) {
  const on = m.notes.has(n);
  const letter = keyFor(i).toUpperCase();
  const c = n % 12 === 0;
  return (
    <button class={`pk ${cls} ${on ? "on" : ""}`} style={{ left: `${left}px` }} aria-label={`${noteName(n)}${letter ? `, computer key ${letter}` : ""}`} tabIndex={-1} data-note={n}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // a touch is captured by the key it began on: let go of that, so a slide reaches the next key
        if (e.pointerType !== "mouse") (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
        down(n);
      }}
      onPointerEnter={(e) => e.buttons & 1 && down(n)}
      onPointerLeave={() => held.has(n) && up(n)}
      onPointerUp={() => up(n)}>
      <span class="pk-key" aria-hidden="true">{letter}</span>
      {c && <span class="pk-name" aria-hidden="true">{noteName(n)}</span>}
    </button>
  );
}
