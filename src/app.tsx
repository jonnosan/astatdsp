/** The frame of the page: the name, the connection always in sight (W10), Notes off on every tab, the tabs, the panel on top,
 *  one view at a time, the demo box, and the links on every tab (W13, W14). */
import type { ComponentType } from "preact";
import { useEffect } from "preact/hooks";
import { Footer } from "../kit/src/view/Links.js";
import { PortPicker } from "../kit/src/view/PortPicker.js";
import { MODES, keyName } from "./unit.js";
import { SOURCES, TABS, type Model, type Tab, useModel, versionWords } from "./model.js";
import { knobById } from "./params.js";
import { Face } from "./views/Face.js";
import { FirmwareView } from "./views/Firmware.js";
import { HelpView } from "./views/Help.js";
import { LogTab } from "./views/Other.js";
import { SoundsView } from "./views/Sounds.js";
import { VoicesView } from "./views/Voices.js";
import { PlayView } from "./views/Play.js";
import { StartView } from "./views/Start.js";

const VIEWS: Record<Tab, ComponentType<{ m: Model }>> = {
  Start: StartView, Play: PlayView, Sounds: SoundsView, "Voices (DSP)": VoicesView, Firmware: FirmwareView, "MIDI log": LogTab, Help: HelpView,
};
const idOf = (t: Tab) => t.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");

export function Page({ m }: { m: Model }) {
  useModel(m);
  useEffect(() => {
    const bye = () => m.leaving();
    addEventListener("pagehide", bye);
    const tick = setInterval(() => m.mode === "demo" && m.tell(), 300); // the demo unit's own display alternates, as the unit's does
    return () => (removeEventListener("pagehide", bye), clearInterval(tick));
  }, [m]);
  const View = VIEWS[m.tab];
  const s = m.session, phase = s?.status.phase;
  const state = !s ? "Not connected"
    : phase === "ready" ? versionWords(m.version)
    : m.isQuiet ? "in update mode? (the page waits)"
    : phase === "checking" ? "asking…" : phase === "unplugged" ? "unplugged" : "no answer";
  const face = m.tab !== "Start" && m.tab !== "Help" && m.tab !== "Firmware";
  return (
    <>
      <header>
        <h1><span class="mark">A-Station</span> astatdsp</h1>
        <span class="status" role="status" id="status">
          <span class={`dot ${phase === "ready" && m.build ? "on" : s ? "bad" : ""}`} />
          {m.mode === "demo" ? "Demo unit · " : m.mode === "unit" ? "Your unit · " : ""}{state}
        </span>
        {s?.status.busy && <span class="status busy" id="busy">{s.status.busy}</span>}
        <span class="row">
          <button class="btn" id="notes-off" onClick={() => m.notesOff()}>Notes off</button>
          {m.mode === "none" && <button class="btn" id="hdr-demo" onClick={() => (m.startDemo(), m.tab === "Start" && m.go("Play"))}>Demo unit</button>}
          {m.mode === "none" && !m.demoOnly && <button class="btn" id="hdr-connect" onClick={() => void m.connect()}>Your unit…</button>}
          {m.mode !== "none" && <button class="btn" id="disconnect" disabled={!!s?.busy.holds("job")} onClick={() => void m.disconnect()}>Disconnect</button>}
        </span>
      </header>
      {m.mode === "unit" && m.ports && <div class="bar"><PortPicker ports={m.ports} /></div>}
      {m.mode === "unit" && phase === "silent" && !m.isQuiet && <Silent m={m} />}
      {m.version && !m.build && <p class="note" id="unknown-build">The unit answers as a build this page doesn't know ({m.version.map((x) => x.toString(16)).join(" ")}). The page offers nothing it can't be sure of: see the Firmware tab.</p>}
      <nav role="tablist" aria-label="Parts of the page">
        {TABS.map((t) => <button key={t} role="tab" id={`tab-${idOf(t)}`} aria-selected={t === m.tab} class={t === m.tab ? "on" : ""} onClick={() => m.go(t)}>{t}</button>)}
      </nav>
      {m.message && <p class="note" role="alert" id="message">{m.message}</p>}
      {m.mode === "demo" && <DemoBox m={m} />}
      {face && <><Face m={m} /><Readout m={m} /></>}
      <main id="view" aria-labelledby={`tab-${idOf(m.tab)}`}>
        <View m={m} />
      </main>
      <Footer about={() => m.report()} sources={SOURCES} />
      <p class="foot dim">astatdsp {typeof __VERSION__ === "string" ? __VERSION__ : ""} · not made or endorsed by Novation or Focusrite.</p>
    </>
  );
}

function Silent({ m }: { m: Model }) {
  return (
    <div class="card warnbox" id="silent">
      <h3>The unit does not answer</h3>
      <ul>
        <li><b>Novation's firmware:</b> it ignores the page (it shows <b>21</b> at switch-on). <a href="#" onClick={(e) => (e.preventDefault(), m.fwGo("for-me"), m.go("Firmware"))}>Put OS 3.0.05 on it</a>.</li>
        <li><b>Cables:</b> both are needed, your interface's OUT to its MIDI IN and its MIDI OUT to your interface's IN.</li>
        <li><b>Ports:</b> choose the two the cables are on.</li>
        <li><b>Another program</b> may have the port: close it and choose the port again.</li>
      </ul>
      <p class="dim">The page keeps asking, once a second, and goes on by itself when the unit answers.</p>
    </div>
  );
}

function Readout({ m }: { m: Model }) {
  const t = m.touched;
  const k = t ? [...knobById.values()].find((x) => x.label === t.label) : undefined;
  const ago = t ? Math.max(0, (Date.now() - t.at) / 1000) : 0;
  return (
    <p id="readout" aria-live="polite">
      {t && k ? <><b>{t.label}</b> {t.value} <span class="mono">({t.print})</span> · {t.words} · {t.by === "unit" ? `turned on the unit ${ago.toFixed(1)} s ago` : "from the page"}</> : <span class="dim">Turn a knob or press a key on the panel; its value shows here.</span>}
    </p>
  );
}

/** The demo unit: always labelled, and the things one would do at the unit itself. */
function DemoBox({ m }: { m: Model }) {
  const u = m.unit;
  if (!u) return null;
  const boot = u.boot !== null;
  return (
    <div class="card demobox" id="demo-box">
      <p><b>Demo unit</b> <span class="dim">A made-up A-Station in your browser ({u.on ? (boot ? "in update mode" : u.firmware === "stock" ? "Novation's OS 2.1.02" : `our OS ${u.firmware}`) : "switched off"}). Pretend to be at it:</span></p>
      <div class="row">
        <span class="lcd" id="demo-display" title="What the unit's own display shows">{u.shown()}</span>
        <span class="dim">{u.on && !boot ? `${MODES[u.mode]} light` : ""}</span>
        <button class="btn small" id="demo-off" onClick={() => u.switchOff()}>Switch off</button>
        <button class="btn small" id="demo-on" onClick={() => u.switchOn()}>Switch on</button>
        <button class="btn small" id="demo-on-mode" onClick={() => u.switchOnHoldingMode()}>Switch on holding SELECT (mode)</button>
        <button class="btn small" id="demo-audition" onClick={() => u.pressAudition()}>Press AUDITION</button>
        <button class="btn small" id="demo-turn" disabled={!u.on || boot} onClick={() => u.turn("cutoff", (u.get("cc105") + 23) % 128)}>Turn the filter knob</button>
        <label class="small"><input type="checkbox" id="demo-dsp-silent" checked={u.dspSilent} onChange={(e) => ((u.dspSilent = e.currentTarget.checked), m.tell())} /> the DSP won't answer the next load</label>
        <label class="small"><input type="checkbox" id="demo-protect" checked={u.protect} onChange={(e) => ((u.protect = e.currentTarget.checked), m.tell())} /> memory protect on</label>
        <label class="small"><input type="checkbox" id="demo-short" checked={u.shortReply} onChange={(e) => ((u.shortReply = e.currentTarget.checked), m.tell())} /> the next dump comes back cut short</label>
        <button class="btn small" id="demo-next-prog" disabled={!u.on || boot} onClick={() => (u.key(0x50, true), u.key(0x50, false))}>Press + (next program)</button>
        <label class="small"><input type="checkbox" id="demo-lose" checked={u.loseBlock} onChange={(e) => ((u.loseBlock = e.currentTarget.checked), m.tell())} /> lose a block on the next update</label>
      </div>
      {u.heard[0] && <p class="dim small" id="demo-heard">Last at the unit: {u.heard.slice(0, 3).map((h) => h.what).join(" · ")}</p>}
    </div>
  );
}
export { keyName };
