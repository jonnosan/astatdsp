/** W5, Voices (DSP): a DSP program of ours on OS 3.0.05, and back to the stock sound without switching off. Only on a build
 *  that has the staging op (W12); on any other the tab says why. Both actions are labelled UNTESTED ON A UNIT (tried.ts). */
import { DSP_SAFE, NEEDS_3005, type DspRunning, type Model } from "../model.js";
import { BRASS1 } from "../dsp/brass1.js";
import { Go, Untested } from "./bits.js";

const RUNNING: Record<DspRunning, string> = {
  unknown: "unknown: the page can't tell after a (re)connection. \"Back to the stock sound\" is safe either way",
  stock: "the stock sound (Novation's DSP program)",
  brass1: "brass1, played by the panel, keys and MIDI",
  "brass1-alone": "brass1, loaded but not yet reached by the panel, keys and MIDI: they don't sound",
  none: "nothing: the DSP did not answer. \"Back to the stock sound\" or a power cycle brings it back",
};

export function VoicesView({ m }: { m: Model }) {
  const d = m.dsp, why = m.dspWhy, busy = !!d.busy;
  return (
    <>
      <div class="card" id="voices">
        <h2>Voices (DSP)</h2>
        <p>The A-Station's sound is a program in its DSP chip. With OS 3.0.05 this page can put a program of ours there in its place, and take it out again,
          without switching off. Nothing is written to the unit's flash: a power cycle always brings the stock sound back.</p>
        <table><tbody>
          <tr><td>Now running</td><td id="dsp-running">{m.mode === "none" ? "not connected" : RUNNING[d.running]}</td></tr>
        </tbody></table>
        {why && <p class="note" id="dsp-why">{why === NEEDS_3005 ? <>Needs OS 3.0.05: see <Go m={m} to="Firmware">the Firmware tab</Go>.{NEEDS_3005.slice(NEEDS_3005.indexOf(" The unit"))}</> : why}</p>}
        {m.dspBrokeOff && <p class="warn" id="dsp-broke-off">A load of a DSP program broke off in this browser last time (the tab was closed during it). The unit is safe: a power cycle, or "Back to the stock sound", brings the stock sound back. <button class="btn small" onClick={() => m.forgetBrokeOff()}>Understood</button></p>}
      </div>
      <div class="grid">
        <div class="card" id="brass1">
          <h3>brass1 <Untested id="dspLoad" risk /></h3>
          <p>Our eight-voice brass: three sawtooth oscillators a voice, a 24 dB low-pass swept by the mod envelope, vibrato from LFO 1, the chorus and the reverb.
            The A-Station's own panel, keys and MIDI play it, as they play the stock sound; its knobs set its amounts.</p>
          <p class="dim">Sending it takes a few seconds: {BRASS1.words.length.toLocaleString("en")} program words and a 512-word pitch table, about 4.9 KB in pieces of 128 bytes. Leave the tab open and the unit on meanwhile.
            Source: dsp/brass1.asm (ours, MIT).</p>
          <p class="row">
            <button class="btn main" id="dsp-load" disabled={!!why || busy} title={why || undefined} onClick={() => void m.loadBrass1()}>{d.busy === "load" ? "Loading…" : "Load brass1"}</button>
          </p>
          {d.busy === "load" && (
            <div id="dsp-progress">
              <progress max={d.total || 1} value={d.done} />
              <p class="dim">{d.step} {d.total ? `${d.done} of ${d.total} pieces sent.` : ""}</p>
            </div>
          )}
        </div>
        <div class="card" id="stock">
          <h3>Back to the stock sound <Untested id="dspBack" /></h3>
          <p>Puts Novation's DSP program back, with the program the unit has selected, as at switch-on. It does no harm when the stock sound runs already.</p>
          <p class="row">
            <button class="btn" id="dsp-stock" disabled={!!why || busy} title={why || undefined} onClick={() => void m.backToStock()}>{d.busy === "stock" ? "Going back…" : "Back to the stock sound"}</button>
          </p>
        </div>
      </div>
      {d.error && <div class="card warnbox" role="alert" id="dsp-error"><p>{d.error}</p>{d.safe && <p id="dsp-safe">{DSP_SAFE}</p>}</div>}
      {d.result && !d.error && <p class="note" id="dsp-result">{d.result}</p>}
      <p class="dim">While brass1 runs, the Play tab still works: the unit's own code drives it. The demo unit plays a brass-like sketch of it.</p>
    </>
  );
}
