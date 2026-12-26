import { LogView } from "../../kit/src/view/LogView.js";
import type { Model } from "../model.js";
import { pageVersion } from "../model.js";
import { BugReport } from "./bits.js";

/** W9: the kit's log, headed for a bug report. */
export function LogTab({ m }: { m: Model }) {
  return (
    <div class="card kit" id="midi-log">
      <LogView log={m.log} about={() => `astatdsp ${pageVersion()}, ${m.firmwareWords()}`} report={() => m.report()} what="the display and the lights" />
      <p>Something wrong? Copy the log, then <BugReport m={m} /> and paste it there.</p>
    </div>
  );
}

/** Tabs of later phases: what they will hold. */
export function SoundsView() {
  return (
    <div class="card"><h2>Sounds</h2><p class="dim">To come: the current sound as settings, saved to a file and put back after a check; your 400 programs by bank, backed up and restored.</p></div>
  );
}
export function VoicesView() {
  return (
    <div class="card"><h2>Voices (DSP)</h2><p class="dim">To come, with OS 3.0.05: load a DSP program of ours (brass1, eight voices) or one from a file, with progress, and go back to the stock engine without switching off.</p></div>
  );
}
