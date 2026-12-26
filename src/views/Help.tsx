/** W8: Help, H1 to H9 in a player's words, with the table of what was tried on a unit (W11). Opens without a connection. */
import type { Model } from "../model.js";
import { SOURCES, pageVersion } from "../model.js";
import { TRIALS } from "../tried.js";
import { BugReport, Go, Out } from "./bits.js";

/** Novation's legacy downloads page for the A-Station: the user guide and the OS 2.1.02 file (gear/a-station.md "Sources"). */
export const NOVATION_DOWNLOADS = "https://downloads.focusrite.com/novation/synthesisers-legacy/station";

export function HelpView({ m }: { m: Model }) {
  return (
    <div class="help">
      <h2 id="h-start">Start</h2>
      <p><b>With no unit:</b> on the Start tab, "Start the demo unit". It is a made-up A-Station in your browser, with a sketch of its sound; everything on the page works on it, and the box at the top lets you do what you would do at the unit (switch it off, hold a key while switching on, turn a knob, choose the next program).</p>
      <p><b>With your unit:</b> a MIDI interface and two cables: your interface's OUT to the A-Station's MIDI IN, and the A-Station's MIDI OUT back to your interface's IN. The page needs both: it asks, and the unit answers. Then "Your unit…" at the top, allow MIDI when the browser asks, and choose the two ports.</p>
      <p><b>Browser:</b> Chrome or Edge, on a computer. Firefox may work (it asks for an add-on) and is untested. Safari, iPhone and iPad have no Web MIDI: the demo unit works there.</p>
      <p><b>The first three things:</b> turn the volume down, then on the Play tab play a note (the keys Z to M on your computer); turn the filter frequency knob; on the Sounds tab, read the current sound and save it to a file.</p>

      <h2 id="h-controls">Controls</h2>
      <ul>
        <li><b>Knobs:</b> drag up or right to turn up; the mouse wheel; or Tab to one and use the arrow keys (Shift for fine steps). Each shows its CC number. A knob turned on the unit shows on the page within a second.</li>
        <li><b>Keys on the panel:</b> click and hold, or Tab to one and hold Space. They act as the unit's own keys.</li>
        <li><b>Notes:</b> the on-screen keyboard, or your computer's keys Z to M and Q to U. <b>Notes off</b>, at the top of every tab, lets go of everything.</li>
        <li><b>Dimmed:</b> a control that can't reach the unit just now (not connected, the unit busy with a long job, or a build that lacks it); the words beside it or its tooltip say why. The slide switches can't be moved from the page: move them on the unit.</li>
        <li><b>Long jobs</b> (a bank read, a store, a firmware send) keep the screen awake and ask before the tab is closed. They go on if you switch to another tab.</li>
      </ul>

      <h2 id="h-ours">The A-Station with our firmware</h2>
      <p>It plays and sounds exactly as with Novation's 2.1.02, and keeps your programs and settings. What it adds is a way for this page to reach it: the page can read the display and lights, press the panel's keys and turn its knobs. On the Voices tab, with OS 3.0.05, the page can put a DSP program of ours in place of the A-Station's own sound (brass1: eight voices, played by the unit's own panel, keys and MIDI) and go back to the stock sound without switching off. None of that is written to the unit's memory: a power cycle always brings the stock sound back.</p>
      <p><b>Sounds</b> works with Novation's firmware too: reading the current sound and the 400 programs, saving them to files, trying a sound from a file and storing one into your banks all use the A-Station's own messages. With our firmware the page also follows a program you choose on the unit.</p>

      <h2 id="h-sounds">Sounds and Voices, briefly</h2>
      <ul>
        <li><b>Read the current sound:</b> every setting, grouped as oscillators, mixer, filter, envelopes, LFOs, effects, arpeggiator and voice. Times and frequencies are close, not measured (marked ≈); a setting nobody has written down says "unknown".</li>
        <li><b>Programs:</b> 100 to 299 are the factory banks, 300 to 499 yours. "Choose it on the unit" is like choosing it on the panel: unsaved edits are dropped, nothing is stored.</li>
        <li><b>Save to files:</b> the current sound, one program, a bank, or all 400. The unit is only read.</li>
        <li><b>Try a file:</b> it becomes the sound you hear, not stored; choosing a program or switching off undoes it.</li>
        <li><b>Store a file:</b> only into 300 to 499, after asking, with memory protect off. The page reads what is in that slot and saves it to a file first (you can switch that off for a single program; never for a bank), then reads the slot back to check it.</li>
        <li><b>Memory protect</b> is a setting of the unit. To turn it off: SELECT (mode) until the UTILITY light is lit, press +, then SELECT (mode) back to PROGRAM (leaving the mode keeps it).</li>
        <li><b>Voices (DSP):</b> load brass1, play it from the Play tab or the unit, and "Back to the stock sound". Only OS 3.0.05 can do it.</li>
      </ul>

      <h2 id="h-firmware">Firmware</h2>
      <p>Putting OS 3.0.05 on, going back to Novation's 2.1.02, and what to do if it doesn't start: <Go m={m} to="Firmware">the Firmware tab</Go>, every step in the page. Which build is on: the status at the top of the page, or the display at switch-on (<b>21</b> is Novation's 2.1, <b>30</b> ours; hold key 1 while switching on to see the rest, <b>05</b> for 3.0.05). This page: version <span id="page-version">{pageVersion()}</span>. Our firmware's source and build: <Out href={SOURCES.firmware}>the firmware folder</Out>.</p>

      <h2 id="h-limits">Limits</h2>
      <ul>
        <li>The page can't read where the knobs physically point, only the sound's values and what the unit sends when one is turned. It can't read the LFO light, and it can't move the slide switches.</li>
        <li>The A-Station keeps no program names, so the page can't say which sound a slot holds before it reads it; the factory names shown are those the banks left the factory with.</li>
        <li>It doesn't put global settings back from a file, and doesn't edit the sound's settings on the Sounds tab (use the knobs, or the unit).</li>
        <li>With Novation's firmware the page can't see the panel, press keys or follow a program change by itself: the Sounds tab works, the rest needs ours.</li>
        <li>The demo unit's sound is a sketch, not the A-Station's engine; its stored programs are made-up sounds of ours, not Novation's.</li>
        <li>Anything marked <span class="untested">untested on a unit</span> has been tried only on the demo unit or with our own tools: see the table below.</li>
      </ul>

      <h2 id="h-nothing">Nothing happens?</h2>
      <table><thead><tr><th>You see</th><th>Try</th></tr></thead><tbody>
        <tr><td>"no answer" at the top, but the Sounds tab works</td><td>The unit still has Novation's firmware (it shows <b>21</b> at switch-on): it ignores the page's own questions. Everything on the Sounds tab works; for the rest, <Go m={m} to="Firmware">put OS 3.0.05 on it</Go>.</td></tr>
        <tr><td>"no answer", and Sounds says no answer too</td><td>The cables: both are needed, the right way round (OUT to IN). Then the ports chosen at the top. Then another program (a DAW, a librarian) holding the port: close it and choose the port again. The unit must be running normally, not showing <b>nu oS</b> or <b>SE nd</b>.</td></tr>
        <tr><td>A reply "cut short or damaged"</td><td>Some interfaces and hubs drop long messages. Try again; then another interface or a direct cable.</td></tr>
        <tr><td>"Memory protect is on"</td><td>SELECT (mode) until UTILITY is lit, press +, SELECT (mode) back to PROGRAM; then Store again.</td></tr>
        <tr><td>A store "read back different"</td><td>The unit took the message but didn't keep it, most often because of memory protect. The backup file has what was there before.</td></tr>
        <tr><td>A store "broke off" or stopped part way</td><td>The message says which programs are the file's now, which one may have been written, and which backup file holds what was there. Read that program to see what it holds; to put the old sound back, choose the backup file and store it.</td></tr>
        <tr><td>"Another tab of this page is using the unit"</td><td>Close the other tab: one tab drives a unit at a time.</td></tr>
        <tr><td>Installing went wrong</td><td>The table at the end of <Go m={m} to="Firmware">the Firmware tab</Go>.</td></tr>
      </tbody></table>
      <p><BugReport m={m} />: the form has the page's version, the firmware and the browser filled in. Copy the MIDI log (its tab) into it.</p>

      <h2 id="h-more">More</h2>
      <ul>
        <li>Novation's A-Station user guide and OS 2.1.02: <Out href={NOVATION_DOWNLOADS}>Novation's downloads for the A-Station</Out> (on Focusrite's site).</li>
        <li>How to put our firmware on: the <Go m={m} to="Firmware">Firmware tab</Go>. Our firmware's source, build script and README: <Out href={SOURCES.firmware}>firmware/</Out>.</li>
        <li>This page's source: <Out href={SOURCES.page}>github.com/jonnosan/astatdsp</Out>.</li>
        <li>Our technical notes on the A-Station (its messages, its memory and the undocumented parts): <Out href={SOURCES.notes}>jtx-undocumented-midi-details</Out>.</li>
      </ul>

      <h2 id="h-tried">What was tried on a unit</h2>
      <p class="dim">A label comes off only after that part was done on a real A-Station through this page. The demo unit doesn't count.</p>
      <table id="tried"><thead><tr><th>Part</th><th>State</th><th>How it was tried</th></tr></thead><tbody>
        {Object.entries(TRIALS).map(([id, t]) => <tr key={id}><td>{t.part}</td><td>{t.state === "unit" ? "on a unit" : <span class="untested">untested on a unit</span>}</td><td>{t.how}</td></tr>)}
      </tbody></table>

      <h2 id="credits">Credits</h2>
      <p>Made by Jonno Downes. Built with <Out href="https://preactjs.com/">Preact</Out> (MIT) and our <Out href="https://github.com/jonnosan/jtx-panel-kit">jtx-panel-kit</Out> (MIT); made with <Out href="https://vite.dev/">Vite</Out> and <Out href="https://vitest.dev/">Vitest</Out> (MIT) and <Out href="https://www.typescriptlang.org/">TypeScript</Out> (Apache 2.0).
        The A-Station's messages, its update file, its program layout and its memory were worked out from Novation's OS 2.1.02, read with <Out href="https://ghidra-sre.org/">Ghidra</Out> (Apache 2.0), from Novation's user guide, and from our own unit.
        The full list with licences is in THIRD-PARTY.txt beside the page.</p>
      <p>No Novation firmware and none of Novation's factory sounds are in this page or its repo: the page holds only our own bytes, makes the firmware file from yours, and the demo unit's programs are made-up sounds of ours.
        Not made or endorsed by Novation or Focusrite. Novation and A-Station are Focusrite's names, used only to say what this works with. This page and our firmware's own code are MIT licensed.</p>

      <h2 id="h-privacy">Privacy</h2>
      <p>The page sends nothing anywhere: no tracking, no uploads. Files you choose (Novation's OS file, a sound file) are read in your browser and go only to your unit, when you press a button. Files the page makes are handed to your browser to save.</p>
      <p>It keeps three things in this browser's local storage: which two MIDI ports you used last (<code>midi-ports:</code> followed by the page's address), the A-Station's MIDI channel (<code>astatdsp:channel</code>), and, only while a DSP load runs, a mark that it is running (<code>astatdsp:dsp-job</code>), so that a load cut off by a closed tab is mentioned next time. Clearing the site's data removes them.</p>
      <p>"Report a bug" opens a form on GitHub with the page's version, the firmware and the browser filled in: no port names, no serial numbers. Nothing is sent until you submit it there.</p>
    </div>
  );
}
