/** G2: played at once, keys on screen and on the computer's keyboard right under the panel (app.tsx and Keyboard.tsx: the
 *  full keys on this tab, a compact strip on the others; the computer's keys work on every tab with the panel). The sound's settings in words, in the sections of the mock-up. Notes off is in the
 *  header, on every tab. */
import type { Model } from "../model.js";
import { KNOBS, factoryName, type KnobDef } from "../params.js";
import { Untested } from "./bits.js";

export function PlayView({ m }: { m: Model }) {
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
          <label>Velocity <input type="range" id="velocity" min={1} max={127} value={m.velocity} onInput={(e) => ((m.velocity = Number(e.currentTarget.value)), m.tell())} /> {m.velocity}</label>
        </div>
        {why && <p class="dim" id="play-why">{why}</p>}
        <p class="dim small">Held notes are let go by Notes off, when the window loses the keyboard, when you go to a tab without the panel, and when the tab closes. The letters play wherever the focus is, except while a field that takes typing has it (a number box, a list, the velocity slider): there they go to the field.</p>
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
      <p class="dim">Values marked ≈ come from the manual's ranges on an even curve: the A-Station's own curves weren't measured. The LFO speed has no ≈: it is the
        OS's own arithmetic, checked on our unit. Knob values are read from the unit's current sound when it connects and when another program is chosen on it, and follow its CCs. <Untested id="dumps" /></p>
    </>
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
          return <tr key={k.id}><td>{k.label} <span class="mono">{k.print(m.selection)}</span></td><td>{v === null ? <span class="dim">not read</span> : `${v} · ${m.sayOf(k)}`}</td></tr>;
        })}
      </tbody></table>
    </div>
  );
}
