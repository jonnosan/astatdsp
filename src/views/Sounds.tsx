/** W5 and W7, Sounds: the current sound in a player's groups, a program chosen or read, programs to files, and a file tried or
 *  stored into a user slot. On Novation's OS 2.1.02 and on ours alike (the stock dumps). Every part is labelled UNTESTED ON A
 *  UNIT until it was done on a real A-Station through this page (tried.ts). */
import { useEffect, useRef, useState } from "preact/hooks";
import type { Model } from "../model.js";
import { describe } from "../program.js";
import { factoryName } from "../params.js";
import { versionName } from "../device.js";
import { Save, Untested } from "./bits.js";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

export function SoundsView({ m }: { m: Model }) {
  const s = m.sounds, why = s.why, busy = !!s.busy;
  return (
    <>
      <div class="card" id="sounds">
        <h2>Sounds</h2>
        <p>The sound the unit plays now, its 400 stored programs, and your own files of them. These are the A-Station's own messages, so this tab works the same on
          Novation's OS 2.1.02 and on ours (both tried on our unit) <Untested id="stockSounds" />. Files are the unit's own SysEx: other librarians read them too.</p>
        <table><tbody>
          <tr><td>Memory protect</td><td id="protect">{s.protect === null ? "not read yet" : s.protect ? <b>on: the unit stores nothing until it is turned off (UTILITY, then +)</b> : "off: the unit can store sounds"}{" "}
            <button class="btn small" id="read-globals" disabled={!!why || busy} onClick={() => void s.readGlobals()}>Read the settings</button></td></tr>
          <tr><td>MIDI channel</td><td>programs are chosen on channel <b id="rx-channel">{m.channel}</b>{s.globals ? " (the unit's receive channel, read from it)" : " (read the settings to be sure it is the unit's)"}</td></tr>
        </tbody></table>
        {why && <p class="note" id="sounds-why">{why}</p>}
      </div>
      <div class="grid">
        <Current m={m} />
        <Programs m={m} />
        <ToFiles m={m} />
        <FromFile m={m} />
      </div>
      <Shown m={m} />
      <JobBar m={m} />
    </>
  );
}

/** What runs, how far, Stop, and how the last action ended: kept at the bottom of the window (fixed, compact) whatever is
 *  scrolled, so it is in sight whichever card started it; a space of its height at the end of the tab keeps the last card
 *  clear of it. */
function JobBar({ m }: { m: Model }) {
  const s = m.sounds, busy = !!s.busy;
  const bar = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  const shown = busy || !!s.error || !!s.result;
  useEffect(() => {
    const el = bar.current;
    if (!el) return setH(0);
    setH(el.offsetHeight);
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);
  if (!shown) return null;
  return (
    <>
      <div style={{ height: `${h + 8}px` }} aria-hidden="true" />
      <div class="jobbar" id="sounds-status" ref={bar}>
        {busy && (
          <div id="sounds-progress" class="row">
            <span>{s.busy}…</span>
            {s.total > 1 && <><progress max={s.total} value={s.done} /><span class="dim">{s.done} of {s.total} programs. {s.result}</span>
              <button class="btn small" id="sounds-stop" onClick={() => s.cancel()}>Stop</button></>}
          </div>
        )}
        {s.keepAsk && (
          <div id="backup-keep">
            <p role="status">{s.result}</p>
            <p class="row">{s.keepSaved && <button class="btn main" id="backup-have" onClick={() => s.haveBackup()}>I have the backup file</button>}
              <button class={`btn${s.keepSaved ? "" : " main"}`} id="backup-again" onClick={() => s.saveAgain()}>Save it again</button></p>
          </div>
        )}
        {s.error && <p class="bad" role="alert" id="sounds-error">{s.error}</p>}
        {s.result && !busy && !s.error && <p class="ok" role="status" id="sounds-result">{s.result}</p>}
      </div>
    </>
  );
}

function Current({ m }: { m: Model }) {
  const s = m.sounds, off = !!s.why || !!s.busy;
  const [slot, setSlot] = useState("300");
  const slotN = num(slot);
  return (
    <div class="card" id="current">
      <h3>The current sound <Untested id="soundRead" /></h3>
      <p>What the unit plays now, edits included. Read it to see every setting below, grouped as on the panel and its menus.</p>
      <p class="row">
        <button class="btn main" id="read-current" disabled={off} onClick={() => void s.readCurrent()}>Read the current sound</button>
        <button class="btn" id="save-current" disabled={!s.shown} onClick={() => s.saveShown()}>Save what is shown to a file</button>
      </p>
      {s.shown && (
        <p class="row">
          <label>Store what is shown as program <input id="store-shown-slot" type="number" min={300} max={499} value={slot} style="width:5.5em" onInput={(e) => setSlot(e.currentTarget.value)} /></label>
          <button class="btn" id="store-shown" disabled={off} onClick={() => s.askShown(slotN)}>Store…</button>
          <Untested id="store" />
        </p>
      )}
      <label class="small"><input type="checkbox" id="follow" checked={s.follow} onChange={(e) => ((s.follow = e.currentTarget.checked), m.tell())} /> read it again when a program is chosen on the unit <Untested id="follow" /></label>
      <p class="dim small">The unit says so with a program change on its MIDI OUT; the page then reads the sound again within a second. It does this with our firmware on; with Novation's, press Read (the page sends nothing by itself until our firmware has answered). Turning a knob on the unit shows on the Play tab, not here: press Read again.</p>
    </div>
  );
}

function Programs({ m }: { m: Model }) {
  const s = m.sounds, off = !!s.why || !!s.busy;
  const [bank, setBank] = useState(3);
  const [p, setP] = useState("0");
  const n = num(p), ok = Number.isInteger(n) && n >= 0 && n <= 99, prog = bank * 100 + (ok ? n : 0);
  const name = ok ? factoryName(prog) : null;
  return (
    <div class="card" id="programs">
      <h3>Programs</h3>
      <p>Banks 1 and 2 hold the factory sounds (100 to 299), banks 3 and 4 your own (300 to 499).</p>
      <p class="row">
        <label>Bank <select id="prog-bank" value={bank} onChange={(e) => setBank(Number(e.currentTarget.value))}>{[1, 2, 3, 4].map((b) => <option key={b} value={b}>{b} ({b}00–{b}99{b < 3 ? ", factory" : ", yours"})</option>)}</select></label>
        <label>Program <input id="prog-number" type="number" min={0} max={99} value={p} style="width:5em" onInput={(e) => setP(e.currentTarget.value)} /></label>
        <b id="prog-shown">{ok ? prog : "0 to 99"}</b>{name && <span class="dim">(at the factory: {name})</span>}
      </p>
      <p class="row">
        <button class="btn main" id="prog-choose" disabled={off || !ok} onClick={() => void s.choose(prog)}>Choose it on the unit</button>
        <Untested id="choose" />
        <button class="btn" id="prog-read" disabled={off || !ok} onClick={() => void s.readProgram(prog)}>Read it, without choosing it</button>
        <Untested id="programRead" />
      </p>
      <p class="dim small">Choosing sends bank select (CC 32) and a program change; any edits to the current sound are dropped, as when you choose a program on the unit. Nothing is stored.</p>
    </div>
  );
}

function ToFiles({ m }: { m: Model }) {
  const s = m.sounds, off = !!s.why || !!s.busy;
  const [bank, setBank] = useState<string>("3");
  return (
    <div class="card" id="to-files">
      <h3>Save programs to a file <Untested id="programRead" /></h3>
      <p>The page asks for each program in turn and makes one file of them. One bank takes about {m.mode === "demo" ? "a second on the demo unit" : "10 seconds"}, all four {m.mode === "demo" ? "a few seconds" : "about 40"}. Nothing on the unit changes; Stop at any time.</p>
      <p class="row">
        <select id="save-which" aria-label="Which programs to save" value={bank} onChange={(e) => setBank(e.currentTarget.value)}>
          {["1", "2", "3", "4"].map((b) => <option key={b} value={b}>bank {b} ({b}00–{b}99)</option>)}
          <option value="all">all 400 programs</option>
        </select>
        <button class="btn main" id="save-bank" disabled={off} onClick={() => void s.saveBank(bank === "all" ? "all" : Number(bank))}>Read and save</button>
      </p>
      {s.made.length > 0 && (
        <ul id="made">
          {s.made.map((f) => (
            <li key={f.name} class={f.backup ? "backup" : undefined}>
              <span onClick={() => s.savedFile(f.name)}><Save data={f.data} name={f.name}>{f.name}</Save></span> <span class="dim">{f.words}, {f.data.length.toLocaleString("en")} bytes</span>
              {f.backup && !f.saved && !f.kept && <b class="bad"> Not saved yet: press it to save, and keep the file.</b>}
            </li>
          ))}
        </ul>
      )}
      <p class="dim small">Each file is offered to your browser to save as it is made, and kept in this list until you leave the page. A backup made before a store is the only copy of what was there: keep the downloaded file. Each backup has its own name (the time), so none replaces another.</p>
    </div>
  );
}

function FromFile({ m }: { m: Model }) {
  const s = m.sounds, f = s.file, off = !!s.why || !!s.busy;
  const [i, setI] = useState(0);
  const [slot, setSlot] = useState("");
  const [to, setTo] = useState(3);
  const one = f?.ok ? f.sounds[Math.min(i, f.sounds.length - 1)] : undefined;
  const at = Math.min(i, (f?.ok ? f.sounds.length : 1) - 1);
  const dflt = one?.program && one.program >= 300 ? String(one.program) : "300";
  const slotN = num(slot || dflt);
  const read = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    s.chooseFile(file.name, new Uint8Array(await file.arrayBuffer()));
    setI(0);
    setSlot("");
    input.value = "";
  };
  return (
    <div class="card" id="from-file">
      <h3>From a file <Untested id="audition" /></h3>
      <p>A .syx file of A-Station sounds: one this page saved, or one the unit sent to another program. The page checks it first and sends nothing until you press a button.</p>
      <p><label class="btn">Choose a file…<input type="file" class="hidden" id="sound-file" accept=".syx,.mid,application/octet-stream" onChange={(e) => void read(e)} /></label></p>
      {f && !f.ok && <p class="bad" id="file-check">{f.name}: not taken. {f.why}.</p>}
      {f?.ok && one && (
        <>
          <p class="ok" id="file-check">{f.name}: fits. {f.words[0]?.toUpperCase()}{f.words.slice(1)}, made by {versionName(one.version) ?? "an unknown OS"}.{f.notes.map((n) => <span key={n}> Note: {n}.</span>)}</p>
          {f.sounds.length > 1 && (
            <p><label>Sound <select id="file-sound" value={at} onChange={(e) => setI(Number(e.currentTarget.value))}>{f.sounds.map((x, k) => <option key={k} value={k}>{x.program === null ? "the current sound" : `program ${x.program}`}</option>)}</select></label></p>
          )}
          <p class="row">
            <button class="btn main" id="audition" disabled={off} onClick={() => void s.audition(at)}>Try it</button>
            <span class="dim small">Makes it the unit's current sound: heard at once, not stored. It replaces the sound the unit has now, so edits on the panel that weren't saved are lost. Choosing a program or switching off undoes it.</span>
          </p>
          <p class="row">
            <label>Store it as program <input id="store-slot" type="number" min={300} max={499} value={slot || dflt} style="width:5.5em" onInput={(e) => setSlot(e.currentTarget.value)} /></label>
            <button class="btn" id="store-ask" disabled={off} onClick={() => s.askSlot(at, slotN)}>Store…</button>
            <Untested id="store" />
          </p>
          {f.banks.length > 0 && (
            <p class="row">
              <span>Bank {f.banks.length === 1 ? f.banks[0] : <select id="bank-from" aria-label="Bank of the file">{f.banks.map((b) => <option key={b}>{b}</option>)}</select>} of the file into</span>
              <select id="bank-to" aria-label="Into the unit's bank" value={to} onChange={(e) => setTo(Number(e.currentTarget.value))}><option value={3}>bank 3 (300–399)</option><option value={4}>bank 4 (400–499)</option></select>
              <button class="btn" id="store-bank-ask" disabled={off} onClick={() => s.askBank(f.banks.length === 1 ? (f.banks[0] ?? 0) : Number((document.getElementById("bank-from") as HTMLSelectElement | null)?.value ?? f.banks[0]), to)}>Store the bank…</button>
            </p>
          )}
          <p class="dim small">Storing writes the unit's memory, and only into your banks (300 to 499): the factory banks are never written from this page. Memory protect must be off; the page reads it first.</p>
        </>
      )}
      <Confirm m={m} />
    </div>
  );
}

function Confirm({ m }: { m: Model }) {
  const a = m.sounds.ask;
  // one dialog per question: a new question (another slot) takes the focus again
  return a ? <Asking key={a.kind === "slot" ? `s${a.slot}` : `b${a.from}-${a.to}`} m={m} /> : null;
}

/** The question before a store: it takes the focus, Escape or Cancel closes it, and the focus goes back to the button that
 *  asked (or the Store button, if that one has gone). */
function Asking({ m }: { m: Model }) {
  const s = m.sounds, a = s.ask;
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    back.current = document.activeElement;
    box.current?.focus();
    box.current?.scrollIntoView?.({ block: "nearest" });
    return () => {
      const b = back.current as HTMLElement | null;
      const to = b && b.isConnected ? b : document.getElementById("store-ask") ?? document.getElementById("store-shown");
      to?.focus();
    };
  }, []);
  const keys = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), s.dismiss());
  if (!a) return null;
  if (a.kind === "slot") {
    return (
      <div class="card warnbox" id="store-confirm" role="dialog" aria-modal="false" aria-label={`Store into program ${a.slot}`} tabIndex={-1} ref={box} onKeyDown={keys}>
        <p><b>Store into program {a.slot}?</b> This writes the unit's memory. The sound stored as program {a.slot} now is overwritten, and the unit keeps no names,
          so the page can't say which sound that is.</p>
        <p id="backup-first">First the page reads program {a.slot} and saves it to a file (a-station-{a.slot}-before-, then the date and time). That file is the only copy of what was there: keep it.
          Nothing is stored until you press "I have the backup file" (a save from the list below offers it too): a browser may block a download, or ask about it, without the page knowing.</p>
        <p class="row"><button class="btn main" id="store-go" onClick={() => void s.storeSlot()}>Store into {a.slot}</button><button class="btn" id="store-cancel" onClick={() => s.dismiss()}>Cancel</button></p>
        <p class="dim small">Afterwards the page reads program {a.slot} back and compares it with the file.</p>
      </div>
    );
  }
  return (
    <div class="card warnbox" id="store-confirm" role="dialog" aria-modal="false" aria-label={`Store into bank ${a.to}`} tabIndex={-1} ref={box} onKeyDown={keys}>
      <p><b>Store bank {a.from} of the file into bank {a.to} ({a.to}00 to {a.to}99)?</b> This writes the unit's memory: all 100 programs of bank {a.to} are overwritten.</p>
      <p id="backup-first">First the page reads all 100 and saves them to a file (a-station-bank-{a.to}-before-, then the date and time; the only copy of what was there: keep it). Nothing is stored until you press "I have the backup file" (a save from the list below offers it too). Then it stores each program and reads it back. About {m.mode === "demo" ? "two seconds on the demo unit" : "a minute"}; leave the tab open and the unit on. Stop leaves the programs already stored as the file's and the rest as they were.</p>
      <p class="row"><button class="btn main" id="store-go" onClick={() => void s.storeBank()}>Back up bank {a.to}, then store</button><button class="btn" id="store-cancel" onClick={() => s.dismiss()}>Cancel</button></p>
    </div>
  );
}

function Shown({ m }: { m: Model }) {
  const sh = m.sounds.shown;
  if (!sh) return <div class="card" id="shown"><p class="dim">Read the current sound or a program: its settings show here.</p></div>;
  return (
    <div class="card" id="shown">
      <h2>{sh.what[0]?.toUpperCase()}{sh.what.slice(1)}</h2>
      <p class="dim small" id="shown-from">{sh.file ? <>From {sh.file.name} (made by {versionName(sh.file.version) ?? "an unknown OS"}), not stored; tried {new Date(sh.at).toLocaleTimeString()}.</> : <>Read {new Date(sh.at).toLocaleTimeString()}, {versionName(sh.version) ?? "an unknown OS"}.</>} Times and frequencies marked ≈ are on a curve of ours, not measured on the unit. "Unknown" means nobody has written down what that byte does.</p>
      <div class="grid">
        {describe(sh.data).map(({ group, rows }) => (
          <div class="card" key={group} data-group={group}>
            <h3>{group}</h3>
            <table><tbody>
              {rows.map((r, k) => <tr key={k} class={r.unknown ? "dim" : ""}><td>{r.label}</td><td>{r.words}</td><td class="mono dim via">{r.via}</td></tr>)}
            </tbody></table>
          </div>
        ))}
      </div>
    </div>
  );
}
