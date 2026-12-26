/** G2: played at once, keys on screen and on the computer's keyboard right under the panel. The sound's settings in words,
 *  in the sections of the mock-up. Notes off is in the header, on every tab. */
import { useEffect, useRef } from "preact/hooks";
import type { Model } from "../model.js";
import { KNOBS, factoryName, type KnobDef } from "../params.js";
import { noteName } from "../meaning.js";
import { Untested } from "./bits.js";

const LOWER = "zsxdcvgbhnjm", UPPER = "q2w3e4r5t6y7u";
const BLACK = new Set([1, 3, 6, 8, 10]);

export function PlayView({ m }: { m: Model }) {
  const base = 48 + 12 * m.octave;
  const held = useRef(new Set<string>());
  useEffect(() => {
    const noteOf = (k: string) => {
      const a = LOWER.indexOf(k), b = UPPER.indexOf(k);
      return a >= 0 ? base + a : b >= 0 ? base + 12 + b : null;
    };
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && /INPUT|SELECT|TEXTAREA/.test(t.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === "-" || k === "=") return void (m.octave = Math.max(-3, Math.min(3, m.octave + (k === "=" ? 1 : -1))), m.tell());
      const n = noteOf(k);
      if (n === null || held.current.has(k)) return;
      held.current.add(k);
      m.playNote(n);
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), n = noteOf(k);
      if (!held.current.delete(k) || n === null) return;
      m.endNote(n);
    };
    const blur = () => (held.current.clear(), m.notesOff());
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", blur);
    return () => (removeEventListener("keydown", down), removeEventListener("keyup", up), removeEventListener("blur", blur));
  }, [m, base]);
  const keys = Array.from({ length: 25 }, (_, i) => base + i);
  const white = keys.filter((n) => !BLACK.has(n % 12));
  const why = m.cantSend;
  const r = m.panel?.ram;
  const bank = r ? (r[24] ?? 0) >> 5 : 0;
  return (
    <>
      <div class="card">
        <h3>Play <Untested id="ccs" /></h3>
        <div class="row">
          <label>Channel <select id="channel" value={m.channel} onChange={(e) => m.setChannel(Number(e.currentTarget.value))}>
            {Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select></label>
          <span class="dim">the A-Station's MIDI Rx channel{m.txChannel ? `, read from it (it sends on ${m.txChannel})` : ""}</span>
          <label>Octave <button id="oct-down" onClick={() => ((m.octave = Math.max(-3, m.octave - 1)), m.tell())}>−</button> {noteName(base)} <button id="oct-up" onClick={() => ((m.octave = Math.min(3, m.octave + 1)), m.tell())}>+</button></label>
          <label>Velocity <input type="range" min={1} max={127} value={m.velocity} onInput={(e) => ((m.velocity = Number(e.currentTarget.value)), m.tell())} /> {m.velocity}</label>
        </div>
        {why && <p class="dim" id="play-why">{why}</p>}
        <div class="keyboard" role="group" aria-label="Keyboard: keys Z to M and Q to U on the computer, − and = for the octave">
          {white.map((n, i) => <PianoKey key={n} m={m} n={n} cls="white" left={i * 40} />)}
          {keys.filter((n) => BLACK.has(n % 12)).map((n) => <PianoKey key={n} m={m} n={n} cls="black" left={white.filter((w) => w < n).length * 40 - 13} />)}
        </div>
        <p class="dim">Computer keys Z to M and Q to U; − and = change the octave. Held notes are let go by Notes off, when the window loses the keyboard, and when the tab closes.</p>
      </div>
      <div class="grid">
        <div class="card">
          <h3>Program</h3>
          <table><tbody>
            <tr><td>Display</td><td>{r ? "as on the panel above" : "not read"}</td></tr>
            <tr><td>Bank</td><td>{bank ? `${bank} (${bank <= 2 ? "factory sounds, unless overwritten" : "your own"})` : "not read"}</td></tr>
            {m.mode === "demo" && m.unit && <tr><td>Demo program</td><td>{m.unit.program} · {factoryName(m.unit.program) ?? "user"} (the demo plays a patch of ours for its category)</td></tr>}
            <tr><td>Knobs</td><td><label><input type="radio" name="knobsby" checked={m.knobsBy === "knob"} onChange={() => ((m.knobsBy = "knob"), m.tell())} /> as the unit's own knob</label> <label><input type="radio" name="knobsby" checked={m.knobsBy === "cc"} onChange={() => ((m.knobsBy = "cc"), m.tell())} /> as their CC</label></td></tr>
          </tbody></table>
          <p class="dim">As the unit's own knob, a turn does just what turning it on the unit does, FUNCTION on shift included; as a CC, it sets the value directly.</p>
        </div>
        <Section m={m} title="Filter" ids={["cutoff", "resonance", "filterLfo2", "keyTrack", "filterModEnv"]} />
        <Section m={m} title="Amp envelope" ids={["ampA", "ampD", "ampS", "ampR"]} />
        <Section m={m} title="Mod envelope" ids={["modA", "modD", "modS", "modR"]} />
        <Section m={m} title={`Oscillator ${m.selection.osc + 1} (osc select)`} ids={["semitone", "detune", "pw", "oscModEnv", "oscLfo1"]} />
        <Section m={m} title="Mixer and LFOs" ids={["mix12", "osc3", "level", "lfoSpeed", "lfoDelay", "volume", "porta"]} />
      </div>
      <p class="dim">Values in real units come from the manual's ranges on an even curve; the A-Station's own curves weren't measured, so they're marked ≈.
        Knob values are read from the unit's current sound when it connects, then follow its CCs. <Untested id="dumps" /></p>
    </>
  );
}

function PianoKey({ m, n, cls, left }: { m: Model; n: number; cls: string; left: number }) {
  const on = m.notes.has(n);
  return (
    <button class={`pk ${cls} ${on ? "on" : ""}`} style={{ left: `${left}px` }} aria-label={noteName(n)} tabIndex={-1}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), m.playNote(n))}
      onPointerUp={() => m.endNote(n)} onPointerCancel={() => m.endNote(n)} onPointerLeave={(e) => e.buttons && m.endNote(n)} />
  );
}

function Section({ m, title, ids }: { m: Model; title: string; ids: string[] }) {
  const ks = ids.map((id) => KNOBS.find((k) => k.id === id)).filter((k): k is KnobDef => !!k);
  return (
    <div class="card">
      <h3>{title}</h3>
      <table><tbody>
        {ks.map((k) => {
          const v = m.valueOf(k);
          return <tr key={k.id}><td>{k.label} <span class="mono">{k.print(m.selection)}</span></td><td>{v === null ? <span class="dim">not read</span> : `${v} · ${k.say(v)}`}</td></tr>;
        })}
      </tbody></table>
    </div>
  );
}
