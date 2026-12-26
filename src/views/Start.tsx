import type { Model } from "../model.js";
import { noMidi } from "../model.js";
import { Untested } from "./bits.js";

/** W1: one line on what this is, and three ways in. Without Web MIDI the demo comes first. */
export function StartView({ m }: { m: Model }) {
  const no = m.demoOnly ? "This file holds only the demo unit." : noMidi(m.support);
  const mine = (
    <div class="card" key="mine">
      <h2>My A-Station has OS 3.0.05</h2>
      <p class="dim">It shows <b>30</b> for a moment when it starts. Your interface's OUT to its MIDI IN, its MIDI OUT back to your interface's IN.</p>
      {no ? <p id="no-midi">{no}</p> : <button class="btn main" id="mine" onClick={() => void m.connect().then(() => m.go("Play"))}>Connect…</button>}
    </div>
  );
  const demo = (
    <div class="card" key="demo">
      <h2>Try it without an A-Station</h2>
      <p class="dim">A demo unit in your browser, with sound: a sketch of the A-Station's voice, not the real thing.</p>
      <button class="btn main" id="demo" onClick={() => (m.startDemo(), m.go("Play"))}>Start the demo unit</button>
    </div>
  );
  return (
    <>
      <h1 class="name">astatdsp</h1>
      <h2 class="lead">The Novation A-Station's front panel in your browser, and new sounds for its DSP</h2>
      <p class="dim intro">With our free OS 3.0.05 on the unit, this page shows its display and lights live, works its keys and knobs, and plays it. It is unofficial, not made or endorsed by Novation.</p>
      <div class="three">
        {no ? [demo, mine] : [mine, demo]}
        <div class="card" key="original">
          <h2>My A-Station still has its original firmware</h2>
          <p class="dim">Put OS 3.0.05 on it over MIDI, from Novation's own file, in about 5 minutes. There is a way back. <Untested id="install" /></p>
          <button class="btn main" id="original" onClick={() => (m.fwGo("for-me"), m.go("Firmware"))}>Show me how</button>
        </div>
      </div>
      <p class="dim">Chrome or Edge on a computer. In Safari and on an iPhone or iPad only the demo unit works.</p>
    </>
  );
}
