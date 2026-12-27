import type { Model } from "../model.js";
import { noMidi } from "../model.js";
import { Go, Untested } from "./bits.js";

/** W1: one line on what this is, and three ways in. Without Web MIDI the demo comes first. Once connected, the card of the
 *  unit in use says so instead of offering to start it again; starting another while a job runs asks first (model.ts). */
export function StartView({ m }: { m: Model }) {
  const no = m.demoOnly ? "This file holds only the demo unit." : noMidi(m.support);
  const inUse = (what: string) => <p class="ok" id="in-use">In use now: {what}. <Go m={m} to="Play">Play it</Go>, or Disconnect at the top first to start again.</p>;
  const mine = (
    <div class="card" key="mine">
      <h2>My A-Station has OS 3.0.05</h2>
      <p class="dim">It shows <b>30</b> for a moment when it starts. Your interface's OUT to its MIDI IN, its MIDI OUT back to your interface's IN.</p>
      {m.mode === "unit" ? inUse("your unit") : no ? <p id="no-midi">{no}</p> : <button class="btn main" id="mine" onClick={() => void m.connect({ then: () => m.go("Play") })}>{m.mode === "demo" ? "Connect it instead of the demo…" : "Connect…"}</button>}
    </div>
  );
  const demo = (
    <div class="card" key="demo">
      <h2>Try it without an A-Station</h2>
      <p class="dim">A demo unit in your browser, with sound: a sketch of the A-Station's voice, not the real thing.</p>
      {m.mode === "demo" ? inUse("the demo unit") : <button class="btn main" id="demo" onClick={() => m.startDemo("3.0.05", { then: () => m.go("Play") })}>{m.mode === "unit" ? "Start the demo unit instead" : "Start the demo unit"}</button>}
    </div>
  );
  return (
    <>
      <h2 class="name">astatdsp</h2>
      <p class="lead">The Novation A-Station's front panel in your browser, and new sounds for its DSP</p>
      <p class="dim intro">With our free OS 3.0.05 on the unit, this page shows its display and lights live, works its keys and knobs, and plays it <Untested id="panel" />. It is unofficial, not made or endorsed by Novation.</p>
      <div class="three">
        {no ? [demo, mine] : [mine, demo]}
        <div class="card" key="original">
          <h2>My A-Station still has its original firmware</h2>
          <p class="dim">Put OS 3.0.05 on it over MIDI, from Novation's own file, in about 5 minutes. There is a way back. <Untested id="install" /></p>
          <button class="btn main" id="original" onClick={() => (m.fwGo("for-me"), m.go("Firmware"))}>Show me how</button>
        </div>
      </div>
      <p class="dim">Chrome on a computer (Edge is Chromium based but untested). In Safari and on an iPhone or iPad only the demo unit works.</p>
    </>
  );
}
