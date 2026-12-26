/** W8, phase 1: the sections H1 to H9, Credits and Privacy in full, the rest a first draft; the untested table (W11). */
import type { Model } from "../model.js";
import { SOURCES, pageVersion } from "../model.js";
import { TRIALS } from "../tried.js";
import { BugReport, Go, Out } from "./bits.js";

export function HelpView({ m }: { m: Model }) {
  return (
    <div class="help">
      <h2>Start</h2>
      <p><b>With no unit:</b> Start, then "Start the demo unit". <b>With the unit:</b> a MIDI interface, its OUT to the A-Station's MIDI IN and the A-Station's MIDI OUT back to its IN; then Connect, and choose the two ports.
        Chrome or Edge; Firefox may work and is untested; Safari has no Web MIDI. First: turn the volume down, play a note, turn the filter frequency.</p>
      <h2>Controls</h2>
      <p>Knobs: drag up or right, or the mouse wheel once clicked, or the arrow keys (Shift for fine steps). Keys: click and hold, or Tab to them and hold Space. The computer's keys Z to M and Q to U play notes on the Play tab.
        A dimmed control can't reach the unit just now; its tooltip says why. The unit's switches can't be moved from the page yet.</p>
      <h2>The A-Station with our firmware</h2>
      <p>It plays and sounds exactly as with Novation's 2.1.02. What it adds: the page can read its display and lights, press its keys and turn its knobs, and, on the Voices tab with OS 3.0.05, put a DSP program of ours in place of the stock sound (brass1, eight voices, played by the unit's own panel, keys and MIDI) and go back to the stock sound without switching off. Nothing of that is written to the flash: a power cycle always brings the stock sound back.</p>
      <h2>Firmware</h2>
      <p>Putting it on, going back, recovery: <Go m={m} to="Firmware">the Firmware tab</Go>. Which build is on: the status at the top, or the display at switch-on (hold key 1: <b>30</b>, then <b>05</b>). This page: version {pageVersion()}.</p>
      <h2>Limits</h2>
      <p>The page can't read the knobs' positions, only the values of the sound and what the unit sends when one is turned. It can't read the LFO light. It can't move the slide switches. The demo unit's sound is a sketch, not the A-Station's engine.</p>
      <h2>Nothing happens?</h2>
      <ul>
        <li><b>The unit doesn't answer:</b> most often it still has Novation's firmware, which ignores the page (it shows <b>21</b> at switch-on). Then the cables (both are needed), the ports chosen, or another program holding the port.</li>
        <li>Installing: the table at the end of <Go m={m} to="Firmware">the Firmware tab</Go>.</li>
        <li><BugReport m={m} />: the form has the page's version, the firmware and the browser filled in; copy the MIDI log into it.</li>
      </ul>
      <h2>More</h2>
      <p>Source of this page and of our firmware: <Out href={SOURCES.page}>github.com/jonnosan/astatdsp</Out>. Our technical notes on the A-Station: <Out href={SOURCES.notes}>jtx-undocumented-midi-details</Out>. Novation's user guide is on Novation's site.</p>
      <h2>What was tried on a unit</h2>
      <p class="dim">A label comes off only after that part was done on a real A-Station through this page. The demo unit doesn't count.</p>
      <table id="tried"><thead><tr><th>Part</th><th>State</th><th>How it was tried</th></tr></thead><tbody>
        {Object.entries(TRIALS).map(([id, t]) => <tr key={id}><td>{t.part}</td><td>{t.state === "unit" ? "on a unit" : <span class="untested">untested on a unit</span>}</td><td>{t.how}</td></tr>)}
      </tbody></table>
      <h2 id="credits">Credits</h2>
      <p>Made by Jonno Downes. Built with <Out href="https://preactjs.com/">Preact</Out> (MIT) and our <Out href="https://github.com/jonnosan/jtx-panel-kit">jtx-panel-kit</Out> (MIT); made with Vite, Vitest and TypeScript.
        The A-Station's messages, its update file and its memory were worked out from Novation's OS 2.1.02, read with <Out href="https://ghidra-sre.org/">Ghidra</Out>, and from our own unit.
        The full list with licences is in THIRD-PARTY.txt beside the page.</p>
      <p>No Novation firmware is in this page or its repo: the page holds only our own bytes and makes the file from yours. Not made or endorsed by Novation or Focusrite. Novation and A-Station are Focusrite's names, used only to say what this works with.
        This page and our firmware's own code are MIT licensed.</p>
      <h2>Privacy</h2>
      <p>The page sends nothing anywhere. Files you choose stay in your browser. It keeps two things in this browser: which two MIDI ports you used last, and the A-Station's channel; clearing the site's data removes them.
        "Report a bug" opens a form on GitHub with the page's version, the firmware and the browser filled in, no port names and no serial numbers; nothing is sent until you submit it there.</p>
    </div>
  );
}
