/** The frame of the page: the name, the connection always in sight (W10), Notes off on every tab, the tabs, the panel on top
 *  with the keys right under it, one view at a time, the demo box (under the panel on the tabs that have it, so the keys stay
 *  in sight), and the links on every tab (W13, W14). The tabs follow the tabs pattern (arrow keys,
 *  one Tab stop) and the browser's history (Back goes to the tab before); a skip link jumps past the panel. */
import type { ComponentType } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Footer } from "../kit/src/view/Links.js";
import { PortPicker } from "../kit/src/view/PortPicker.js";
import { MODES, keyName } from "./unit.js";
import { SOURCES, TABS, type Model, type Tab, tabOfSlug, tabSlug, useModel, versionWords } from "./model.js";
import { knobById } from "./params.js";
import { Face } from "./views/Face.js";
import { FirmwareView } from "./views/Firmware.js";
import { HelpView } from "./views/Help.js";
import { Keyboard, usePlayKeys } from "./views/Keyboard.js";
import { Untested } from "./views/bits.js";
import { LogTab } from "./views/Other.js";
import { SoundsView } from "./views/Sounds.js";
import { VoicesView } from "./views/Voices.js";
import { PlayView } from "./views/Play.js";
import { StartView } from "./views/Start.js";

const VIEWS: Record<Tab, ComponentType<{ m: Model }>> = {
  Start: StartView, Play: PlayView, Sounds: SoundsView, "Voices (DSP)": VoicesView, Firmware: FirmwareView, "MIDI log": LogTab, Help: HelpView,
};
const idOf = tabSlug;
const focusTab = (t: Tab) => setTimeout(() => document.getElementById(`tab-${idOf(t)}`)?.focus(), 0);

export function Page({ m }: { m: Model }) {
  useModel(m);
  useEffect(() => {
    const bye = () => m.leaving();
    addEventListener("pagehide", bye);
    // Back and Forward between tabs
    const pop = () => m.go(tabOfSlug(location.hash) ?? "Start", false);
    addEventListener("popstate", pop);
    const tick = setInterval(() => m.mode === "demo" && m.tell(), 300); // the demo unit's own display alternates, as the unit's does
    // another tab's job marks, and the real unit's record (D2): one that changes is said, and followed, as it changes
    let marks = "";
    const look = () => {
      const now = JSON.stringify([(["dsp", "fw", "store"] as const).map((w) => m.seen(w)), m.unitRecord]);
      if (now !== marks) (marks = now), m.tell();
    };
    const beat = setInterval(look, 2000);
    addEventListener("storage", look);
    return () => (removeEventListener("pagehide", bye), removeEventListener("popstate", pop), removeEventListener("storage", look), clearInterval(tick), clearInterval(beat));
  }, [m]);
  const View = VIEWS[m.tab];
  const s = m.session, phase = s?.status.phase;
  const state = !s ? "Not connected"
    : phase === "ready" ? versionWords(m.version)
    : m.isQuiet ? "in update mode? (the page waits)"
    : phase === "checking" ? "asking…" : phase === "unplugged" ? "unplugged" : "no answer";
  const face = m.tab !== "Start" && m.tab !== "Help" && m.tab !== "Firmware";
  usePlayKeys(m, face);
  const arrows = (e: KeyboardEvent) => {
    const i = TABS.indexOf(m.tab);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const t = TABS[(to + TABS.length) % TABS.length]!;
    m.go(t);
    focusTab(t);
  };
  const skip = (e: Event) => (e.preventDefault(), document.getElementById("view")?.focus());
  return (
    <>
      <a href="#view" class="skip" id="skip" onClick={skip}>Skip to the tab's controls</a>
      <header>
        <h1><span class="mark">A-Station</span> astatdsp</h1>
        <span class="status" role="status" id="status">
          <span class={`dot ${phase === "ready" && m.build ? "on" : s ? "bad" : ""}`} />
          {m.mode === "demo" ? "Demo unit · " : m.mode === "unit" ? "Your unit · " : ""}{state}
        </span>
        {s?.status.busy && <span class="status busy" id="busy">{s.status.busy}</span>}
        <span class="row">
          <button class="btn" id="notes-off" onClick={() => m.notesOff()}>Notes off</button>
          {m.mode === "none" && <button class="btn" id="hdr-demo" onClick={() => m.startDemo("3.0.05", { then: () => m.tab === "Start" && m.go("Play") })}>Demo unit</button>}
          {m.mode === "none" && !m.demoOnly && <button class="btn" id="hdr-connect" onClick={() => void m.connect()}>Your unit…</button>}
          {m.mode !== "none" && <button class="btn" id="disconnect" disabled={!!m.jobHolds} onClick={() => void m.disconnect()}>Disconnect</button>}
        </span>
      </header>
      {m.mode === "unit" && m.ports && <div class="bar"><PortPicker ports={m.ports} locked={m.portsLocked} /></div>}
      {m.mode === "unit" && phase === "silent" && !m.isQuiet && <Silent m={m} />}
      {m.version && !m.build && <p class="note bar-note" id="unknown-build">The unit answers as a build this page doesn't know ({m.version.map((x) => x.toString(16)).join(" ")}). The page offers nothing it can't be sure of: see the Firmware tab.</p>}
      <nav aria-label="Parts of the page">
        <div role="tablist" aria-label="Parts of the page" class="tabs" onKeyDown={arrows}>
          {TABS.map((t) => <button key={t} role="tab" id={`tab-${idOf(t)}`} aria-selected={t === m.tab} aria-controls="view" tabIndex={t === m.tab ? 0 : -1} class={t === m.tab ? "on" : ""} onClick={() => m.go(t)}>{t}</button>)}
        </div>
      </nav>
      {m.switchAsk && <SwitchAsk m={m} />}
      {m.message && <p class="note bar-note" role="alert" id="message">{m.message}</p>}
      <BrokeOff m={m} />
      <OtherTab m={m} />
      {(m.isQuiet || (m.unitRecord && m.mode !== "demo")) && m.tab !== "Firmware" && (
        <p class="note bar-note" id="quiet-away">{m.realWait || m.mode === "none" ? "The page sends your unit nothing just now: it may be in update mode (Firmware, steps 5 to 8), and a unit in update mode must hear nothing but the file." : "The page sends nothing by itself just now: the Firmware steps are at update mode (steps 5 to 7, or step 8 before Ask the unit), and a unit in update mode must hear nothing but the file."}{" "}
          <button class="btn small" onClick={() => m.go("Firmware")}>Back to the Firmware steps</button>{" "}
          {m.canLeaveUpdateMode && <button class="btn small" id="not-update-mode" onClick={() => m.notInUpdateMode()}>It isn't in update mode: use it normally</button>}</p>
      )}
      {m.mode === "demo" && !face && <DemoBox m={m} />}
      {face && (
        <section aria-label="The A-Station's front panel" id="panel">
          <PanelTried />
          <Face m={m} />
          {/* G2: the keys right under the sound controls, in sight with them at 1280 by 768 */}
          <div class="strip"><Keyboard m={m} compact={m.tab !== "Play"} /></div>
          <Readout m={m} />
        </section>
      )}
      {m.mode === "demo" && face && <DemoBox m={m} />}
      <main id="view" tabIndex={-1} aria-labelledby={`tab-${idOf(m.tab)}`}>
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

/** The panel's parts not yet tried on a unit through this page (W11), named where the panel is. */
function PanelTried() {
  return (
    <p class="dim small facetried" id="panel-tried">On a real unit: the display and lights <Untested id="panel" />, its keys <Untested id="keys" />, its knobs <Untested id="knobs" />, a knob turned on the unit showing here <Untested id="fromUnit" />.</p>
  );
}

/** What was last turned, in words. Only the words go to a screen reader, and only once a turn has settled (not the counter). */
function Readout({ m }: { m: Model }) {
  const t = m.touched;
  const k = t ? [...knobById.values()].find((x) => x.label === t.label) : undefined;
  const ago = t ? Math.max(0, (Date.now() - t.at) / 1000) : 0;
  const said = t && k ? `${t.label} ${t.value} (${t.print}), ${t.words}, ${t.by === "unit" ? "turned on the unit" : "from the page"}` : "";
  const [live, setLive] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setLive(said), 700);
    return () => clearTimeout(id);
  }, [said]);
  return (
    <>
      <p id="readout">
        {t && k ? <><b>{t.label}</b> {t.value} <span class="mono">({t.print})</span> · {t.words} · {t.by === "unit" ? <>turned on the unit <span class="dim" id="readout-ago">{ago.toFixed(1)} s ago</span></> : "from the page"}</> : <span class="dim">Turn a knob or press a key on the panel; its value shows here.</span>}
      </p>
      <p class="hidden" aria-live="polite" id="readout-live">{live}</p>
    </>
  );
}

/** A new session asked for while a job runs: say what it would cut off, and go on only if the owner says so. */
function SwitchAsk({ m }: { m: Model }) {
  const a = m.switchAsk;
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    back.current = document.activeElement;
    box.current?.querySelector<HTMLButtonElement>("#switch-cancel")?.focus();
    return () => {
      const b = back.current as HTMLElement | null;
      if (b && b.isConnected) b.focus();
    };
  }, []);
  if (!a) return null;
  return (
    <div class="card warnbox ask" id="switch-ask" role="alertdialog" aria-labelledby="switch-title" aria-describedby="switch-text" ref={box}
      onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), m.cancelSwitch())}>
      {a.job ? <>
        <p id="switch-title"><b>{a.what} now would cut off what is running: {a.job}.</b></p>
        <p id="switch-text">{m.waiting ? (m.mode === "demo" && !m.unitRecord
          ? <>It is the demo unit's own update mode: it ends with the demo unit, and the firmware steps go back to the start.</>
          : m.unitRecord?.phase === "after-send" ? <>The wait itself goes on: the page sends your unit nothing, with any unit connected, until Ask the unit in the Firmware steps with your unit connected. Don't switch your unit off while it may still be writing its flash.</>
          : <>The wait itself goes on: your unit may be in update mode, so the page sends it nothing, with any unit connected, until you say at step 5 that it isn't in update mode, or press Ask the unit in step 8, with your unit connected.</>)
          : <>It would stop part-way, as Stop does: a DSP load leaves the unit safe (a power cycle, or "Back to the stock sound", brings the stock sound back); a firmware send writes nothing; a store says which programs were written; a read or a sound tried changes nothing more. The page says so afterwards too.</>}</p>
      </> : <>
        <p id="switch-title"><b>What was running has ended: {a.what.toLowerCase()} cuts nothing off now.</b></p>
        <p id="switch-text">Nothing runs on the unit just now.</p>
      </>}
      <p class="row">
        <button class="btn main" id="switch-cancel" onClick={() => m.cancelSwitch()}>{a.job ? "Keep it running" : "Cancel"}</button>
        <button class="btn" id="switch-go" onClick={() => a.go(a.job)}>{a.job ? "Stop it, and go on" : "Go on"}</button>
      </p>
    </div>
  );
}

/** D1: another tab of the page drives your unit, so this one opens no port; "Use this tab instead" asks it to let go. */
function OtherTab({ m }: { m: Model }) {
  const d = m.driver;
  if (!d.blocked && !d.asking || m.demoOnly) return null;
  return (
    <p class="note bar-note" id="other-tab">This page is open in another tab: use that one.{" "}
      {d.asking ? <span role="status">Asking that tab to let go…</span> : <button class="btn small" id="use-this-tab" onClick={() => void m.useThisTab()}>Use this tab instead</button>}
      {d.refused && <span class="bad" role="alert" id="other-tab-why"> It didn't let go: {d.refused}</span>}
      <span class="dim"> (the demo unit works in any tab)</span></p>
  );
}

/** A job that broke off before (the tab closed or reloaded, or another unit started, during it): said until Understood. */
function BrokeOff({ m }: { m: Model }) {
  return (
    <>
      {m.dspBrokeOff && (
        <p class="warn bar-note" id="dsp-broke-off">A load of a DSP program broke off before it finished (the tab was closed or reloaded, or another unit was started, during it). The unit it went to is safe: nothing is written to its flash, and a power cycle, or "Back to the stock sound" on the Voices tab, brings the stock sound back.{" "}
          {m.tab !== "Voices (DSP)" && <><button class="btn small" onClick={() => m.go("Voices (DSP)")}>The Voices tab</button>{" "}</>}
          <button class="btn small" id="dsp-broke-off-ok" onClick={() => m.forgetBrokeOff("dsp")}>Understood</button></p>
      )}
      {(["dsp", "fw", "store"] as const).some((w) => m.seen(w).elsewhere) && (
        <p class="note bar-note" id="job-elsewhere">Another tab of this page is running a job in this browser ({m.jobsElsewhere.join(", ")}): leave that tab open until it ends. This tab says so if it breaks off.</p>
      )}
      <StoreBrokeOff m={m} />
      {m.fwBrokeOff && (
        <p class="warn bar-note" id="fw-broke-off">A firmware send broke off before it finished (the tab was closed or reloaded, or another unit was started, during it). A send that stops part-way writes nothing: the unit still has its old OS. Switch it off, and start again from update mode.{" "}
          <button class="btn small" id="fw-broke-off-mode" onClick={() => m.fwGo("mode") && m.go("Firmware")}>Firmware, step 5</button>{" "}
          <button class="btn small" id="fw-broke-off-ok" onClick={() => m.forgetBrokeOff("fw")}>Understood</button></p>
      )}
    </>
  );
}


/** A store cut off by a closed or reloaded tab, or another unit started: what may have been written, and where the backup is. */
function StoreBrokeOff({ m }: { m: Model }) {
  const k = m.storeBrokeOff;
  if (!k) return null;
  const slot = typeof k.slot === "number" ? k.slot : null, bank = typeof k.bank === "number" ? k.bank : null;
  const what = slot !== null ? `program ${slot}` : bank !== null ? `bank ${bank}` : "the unit's memory";
  const backup = typeof k.backup === "string" ? k.backup : null;
  const where = slot !== null ? `read program ${slot}` : bank !== null ? `save bank ${bank} to a file` : "read the programs";
  const again = slot !== null ? `store it into ${slot}` : bank !== null ? `store its bank into bank ${bank}` : "store it again";
  return (
    <p class="warn bar-note" id="store-broke-off">A store into {what} broke off before it finished (the tab was closed or reloaded, or another unit was started, during it).{" "}
      {!backup ? "It stopped while the page was still reading what was there, before any backup was offered: nothing was written."
        : !k.storing ? <>It stopped before anything was stored: nothing was written. The backup <b>{backup}</b> was offered; if your browser saved it, it is in your downloads.</>
        : <>Some of it may have been written: on the Sounds tab, {where} to see. What was there before is in the backup <b>{backup}</b>, in your downloads if your browser saved it: keep it. To put it back, choose that file on the Sounds tab and {again}.</>}{" "}
      {m.tab !== "Sounds" && <><button class="btn small" onClick={() => m.go("Sounds")}>The Sounds tab</button>{" "}</>}
      <button class="btn small" id="store-broke-off-ok" onClick={() => m.forgetBrokeOff("store")}>Understood</button></p>
  );
}

/** The demo unit: always labelled, and the things one would do at the unit itself. */
function DemoBox({ m }: { m: Model }) {
  const u = m.unit;
  if (!u) return null;
  const boot = u.boot !== null;
  const faults = [u.dspSilent, u.protect, u.shortReply, u.loseBlock].filter(Boolean).length;
  return (
    <aside class="card demobox" id="demo-box" aria-label="Demo unit">
      <p><b>Demo unit</b> <span class="dim">A made-up A-Station in your browser ({u.on ? (boot ? "in update mode" : u.firmware === "stock" ? "Novation's OS 2.1.02" : `our OS ${u.firmware}`) : "switched off"}). Pretend to be at it:</span></p>
      <div class="row">
        <span class="lcd" id="demo-display" title="What the unit's own display shows">{u.shown()}</span>
        <span class="dim">{u.on && !boot ? `${MODES[u.mode]} light` : ""}</span>
        <button class="btn small" id="demo-off" onClick={() => u.switchOff()}>Switch off</button>
        <button class="btn small" id="demo-on" onClick={() => u.switchOn()}>Switch on</button>
        <button class="btn small" id="demo-on-mode" onClick={() => u.switchOnHoldingMode()}>Switch on holding SELECT (mode)</button>
        <button class="btn small" id="demo-audition" onClick={() => u.pressAudition()}>Press AUDITION</button>
        <button class="btn small" id="demo-turn" disabled={!u.on || boot} onClick={() => u.turn("cutoff", (u.get("cc105") + 23) % 128)}>Turn the filter knob</button>
        <button class="btn small" id="demo-next-prog" disabled={!u.on || boot} onClick={() => (u.key(0x50, true), u.key(0x50, false))}>Press + (next program)</button>
      </div>
      <details id="demo-faults">
        <summary class="small">Faults to try{faults ? `: ${faults} set` : ""}</summary>
        <div class="row">
          <label class="small"><input type="checkbox" id="demo-dsp-silent" checked={u.dspSilent} onChange={(e) => ((u.dspSilent = e.currentTarget.checked), m.tell())} /> the DSP won't answer the next load</label>
          <label class="small"><input type="checkbox" id="demo-protect" checked={u.protect} onChange={(e) => ((u.protect = e.currentTarget.checked), m.tell())} /> memory protect on</label>
          <label class="small"><input type="checkbox" id="demo-short" checked={u.shortReply} onChange={(e) => ((u.shortReply = e.currentTarget.checked), m.tell())} /> the next dump comes back cut short</label>
          <label class="small"><input type="checkbox" id="demo-lose" checked={u.loseBlock} onChange={(e) => ((u.loseBlock = e.currentTarget.checked), m.tell())} /> lose a block on the next update</label>
        </div>
      </details>
      {u.heard[0] && <p class="dim small" id="demo-heard">Last at the unit: {u.heard.slice(0, 3).map((h) => h.what).join(" · ")}</p>}
    </aside>
  );
}
export { keyName };
