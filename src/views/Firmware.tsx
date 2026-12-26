/** W3 and W4: from a stock A-Station to OS 3.0.05 and back, every step a browser can do done here (web-editor B1 to B8). Every
 *  install, going-back and recovery step is labelled UNTESTED ON A UNIT until the round trip has been made from the public page
 *  (rules R1 to R5). The demo unit plays every step, a lost block included. */
import { useState } from "preact/hooks";
import { PortPicker } from "../../kit/src/view/PortPicker.js";
import { RESULT_SHA256, STOCK_SHA256 } from "../fwbridge.js";
import { FW_STEPS, type FwStep, type Model, versionWords } from "../model.js";
import { BugReport, Go, Save, Untested, short } from "./bits.js";

export const NOVATION_ZIP = "https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/novation/downloads/10671/a-station-os2.zip";

export function FirmwareView({ m }: { m: Model }) {
  const step = m.fw.step;
  const i = FW_STEPS.findIndex(([s]) => s === step);
  const next = FW_STEPS[i + 1]?.[0];
  return (
    <>
      <h2>Put OS 3.0.05 on your A-Station <Untested id="install" risk /></h2>
      <p class="dim">Our firmware: Novation's OS 2.1.02 plus a SysEx monitor that lets this page read the display and lights, press keys, turn knobs, and
        load DSP programs of our own. Your browser makes it from Novation's own file. About 5 minutes; the send itself takes about 72 seconds.</p>
      <nav class="steps" aria-label="Steps">
        {FW_STEPS.map(([s, t]) => <button key={s} id={`fw-${s}`} class={s === step ? "on" : ""} aria-current={s === step ? "step" : undefined} onClick={() => m.fwGo(s)}>{t}</button>)}
      </nav>
      {m.isQuiet && <p class="note" id="quiet">While the unit may be in update mode the page sends nothing by itself, not even its regular check: only the file, when you press Send, and a single question when you press Check in step 8.</p>}
      <div class="card fwstep" id={`step-${step}`}><Step m={m} step={step} /></div>
      {m.fw.error && <p class="bad" role="alert" id="fw-error">{m.fw.error}</p>}
      {next && step !== "trouble" && step !== "back" && <p><button class="btn main" id="fw-next" disabled={!!m.fw.busy} onClick={() => m.fwGo(next)}>Next: {FW_STEPS[i + 1]?.[1]}</button></p>}
    </>
  );
}

function Ports({ m }: { m: Model }) {
  if (m.mode === "demo") return <p class="dim">The demo unit is connected. Its buttons (power, MODE, AUDITION) are in the demo box at the top.</p>;
  if (m.ports) return <PortPicker ports={m.ports} />;
  return <p><button class="btn" id="fw-connect" onClick={() => void m.connect()}>Choose the MIDI ports…</button> <span class="dim">or try every step first on the <a href="#" onClick={(e) => (e.preventDefault(), m.startDemo("stock"), m.fwGo(m.fw.step))}>demo unit, as a stock unit</a>.</span></p>;
}

function Step({ m, step }: { m: Model; step: FwStep }) {
  switch (step) {
    case "for-me": return <ForMe />;
    case "risks": return <Risks />;
    case "backup": return <Backup m={m} />;
    case "file": return <File m={m} stock={false} />;
    case "mode": return <Mode m={m} />;
    case "send": return <Send m={m} />;
    case "restart": return <Restart m={m} />;
    case "check": return <Check m={m} />;
    case "back": return <Back m={m} />;
    case "trouble": return <Trouble m={m} />;
  }
}

function ForMe() {
  return (
    <>
      <h3>Is this for me?</h3>
      <table>
        <tbody>
          <tr><td>For</td><td>The Novation <b>A-Station</b> running OS <b>2.1.02</b> (Novation's last), or one of ours: 3.0.03, 3.0.04 or 3.0.05.</td></tr>
          <tr><td>Not for</td><td>The K-Station (its updates are made for it alone). An A-Station on OS 1.x: first put Novation's 2.1.02 on it, with these same steps and Novation's file unchanged ("Going back"), then ours.</td></tr>
          <tr><td>Which OS is on it</td><td>Switch it on: for less than half a second the display shows the version, <b>21</b> for 2.1, <b>30</b> for ours. Hold key 1 while switching on to see the rest after it: <b>02</b> on Novation's 2.1.02, <b>03</b>, <b>04</b> or <b>05</b> on ours.</td></tr>
          <tr><td>You need</td><td>A computer with Chrome or Edge; a MIDI interface with both cables (your interface's OUT to the A-Station's MIDI IN, and its MIDI OUT back to your interface's IN, for the check at the end); Novation's free file (step 4).</td></tr>
          <tr><td>What is kept</td><td>Your programs and global settings: an OS update doesn't touch them. Nothing is lost.</td></tr>
          <tr><td>How long</td><td>About 5 minutes. The send takes about 72 seconds.</td></tr>
        </tbody>
      </table>
    </>
  );
}

function Risks() {
  return (
    <>
      <h3>Risks, plainly, and the way back <Untested id="back" risk /></h3>
      <ul>
        <li><b>The unit's update mode can't be harmed by this.</b> It is in the unit's own start-up code, which an update never writes. Holding MODE while switching on always reaches it, so you can always send a file again.</li>
        <li><b>A send that stops part-way changes nothing.</b> The unit keeps everything it receives in memory and writes it only after the whole file has passed its checks. If the cable is pulled, the tab closed or the power cut during the send, switch it off, and start again from update mode.</li>
        <li>The factory OS the unit left the factory with is kept apart and never written by an update.</li>
        <li><b>Don't switch it off while it writes</b>: the few seconds after the send, until the display shows <b>tn oF</b>.</li>
        <li>The way back is Novation's own file, sent the same way ("Going back").</li>
        <li>Nothing here needs the case opened.</li>
      </ul>
      <p class="warn">This is unofficial firmware, not made or endorsed by Novation. It has been put on our own A-Station with our own tools, but <b>not yet by this page</b>: every install step here is untested on a unit, and you use it at your own risk.</p>
    </>
  );
}

function Backup({ m }: { m: Model }) {
  const [files, setFiles] = useState<{ sound: Uint8Array | null; globals: Uint8Array | null }>({ sound: null, globals: null });
  const [busy, setBusy] = useState("");
  const get = async (what: "sound" | "globals") => {
    setBusy(what);
    const d = await m.backup(what);
    setBusy("");
    if (d) setFiles((f) => ({ ...f, [what]: d }));
  };
  return (
    <>
      <h3>Back up (optional) <Untested id="backup" /></h3>
      <p>A firmware update doesn't touch your programs or global settings. If you like a copy anyway: with the unit running normally (not in update mode), connected both ways,
        the page asks it for its global settings and the sound now playing, and you keep them as files. Saving your 400 programs comes later, on the Sounds tab.</p>
      <Ports m={m} />
      <p class="row">
        <button class="btn" id="backup-globals" disabled={!m.session || !!busy} onClick={() => void get("globals")}>{busy === "globals" ? "Asking…" : "Read the global settings"}</button>
        <Save data={files.globals} name="a-station-globals.syx" id="save-globals">Save a-station-globals.syx</Save>
        <button class="btn" id="backup-sound" disabled={!m.session || !!busy} onClick={() => void get("sound")}>{busy === "sound" ? "Asking…" : "Read the current sound"}</button>
        <Save data={files.sound} name="a-station-sound.syx" id="save-sound">Save a-station-sound.syx</Save>
      </p>
      <p class="dim">These are the unit's own dumps (142 and 270 bytes); any SysEx librarian can send them back.</p>
    </>
  );
}

function File({ m, stock }: { m: Model; stock: boolean }) {
  const f = m.fw.file && m.fw.file.stock === stock ? m.fw.file : null;
  return (
    <>
      <h3>{stock ? "Novation's file, unchanged" : "Make the file"}</h3>
      <ol>
        <li>Download Novation's <a href={NOVATION_ZIP} rel="noopener noreferrer">a-station-os2.zip</a> (from Novation's downloads for its legacy Station synths).</li>
        <li>Take <b>astat2102.syx</b> out of it. <b>Mac:</b> double-click the zip in Downloads; Finder makes a folder beside it with the file inside. <b>Windows:</b> right-click the zip, Extract All…, then open the folder it makes.</li>
        <li>Choose that file here: <label class="btn"><input type="file" id={stock ? "stock-file" : "fw-file"} accept=".syx" class="hidden" disabled={!!m.fw.busy} onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void file.arrayBuffer().then((b) => m.chooseFile(file.name, new Uint8Array(b), stock));
          e.currentTarget.value = "";
        }} />Choose astat2102.syx…</label></li>
      </ol>
      {m.mode === "demo" && <p><button class="btn" id={stock ? "demo-stock-file" : "demo-file"} onClick={() => m.chooseDemoFile(stock)}>Use the demo unit's made-up file</button> <span class="dim">(for the demo unit only; the page never sends it to a real unit)</span></p>}
      <p class="dim">{stock ? <>The page checks it by its SHA-256 ({short(STOCK_SHA256)}) and sends it as it is.</> : <>The page checks your file by its SHA-256 ({short(STOCK_SHA256)}), adds our code to it, and checks the result ({short(RESULT_SHA256)}).</>} <b>Nothing is uploaded</b>: it all happens in this browser.</p>
      {m.fw.busy && m.fw.busy !== "sending" && <p role="status">{m.fw.busy}</p>}
      {f && (
        <div class="ok" id="fw-made">
          <p><b>{f.demo ? "The demo file is ready" : stock ? "Novation's OS 2.1.02, checked" : "Your OS 3.0.05 is made"}</b>: {f.messages} messages, {f.syx.length.toLocaleString("en")} bytes.</p>
          <table><tbody>
            <tr><td>Your file</td><td><code>{f.chosenSha}</code>{f.demo ? "" : " (Novation's astat2102.syx)"}</td></tr>
            {!stock && <tr><td>The result</td><td><code>{f.sha}</code>{f.demo ? "" : " (as expected)"}</td></tr>}
          </tbody></table>
          {!f.demo && !stock && <p><Save data={f.syx} name="astat3005.syx" id="save-fw">Save astat3005.syx</Save> <span class="dim">if you'd rather send it with another program (one message every half second).</span></p>}
        </div>
      )}
    </>
  );
}

function Mode({ m }: { m: Model }) {
  return (
    <>
      <h3>Update mode <Untested id="install" risk /></h3>
      <ol>
        <li>Switch the A-Station off.</li>
        <li>Hold <b>SELECT</b> (mode) and switch it on. Let go when the display shows <b>nu oS</b> (two words, one after the other).</li>
        <li>Press <b>AUDITION</b> (the ♪ key, demo) until it shows <b>SE nd</b>. <b>Without that press it takes nothing</b>: a file sent to <b>nu oS</b> is lost.</li>
        <li>Choose the MIDI port its MIDI IN is on:</li>
      </ol>
      <Ports m={m} />
      <p class="dim">The unit says nothing in update mode, so the page can't check it is there: the display is the check. From now on the page sends nothing by itself.</p>
    </>
  );
}

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;
function Send({ m }: { m: Model }) {
  const f = m.fw.file, fw = m.fw, sending = fw.busy === "sending";
  const total = f?.messages ?? 145;
  return (
    <>
      <h3>Send <Untested id="install" risk /></h3>
      {!f ? <p>First make the file: <a href="#" onClick={(e) => (e.preventDefault(), m.fwGo("file"))}>step 4</a>.</p> : (
        <>
          <p>{f.stock ? `Novation's OS 2.1.02 (${f.name}, unchanged)` : `Our OS 3.0.05, made from your ${f.name}`}: {total} messages, one every {m.gapMs === 500 ? "half second" : `${m.gapMs} ms (the demo unit is quicker)`}, about {mmss(total * m.gapMs)}. The unit shows the percentage received.
            Leave this tab open and in front; the screen is kept awake, and closing the tab asks first.</p>
          <p class="row">
            <button class="btn main" id="send-it" disabled={sending || !m.session} onClick={() => void m.sendFile()}>Send it</button>
            <button class="btn" id="send-stop" disabled={!sending} onClick={() => m.cancelSend()}>Stop</button>
          </p>
          {(sending || fw.done > 0) && (
            <div id="fw-progress">
              <progress max={fw.total || total} value={fw.done} />
              <p role="status">{fw.done} of {fw.total || total} sent{sending ? `, about ${mmss(fw.msLeft)} left` : fw.result === "sent" ? ", all of it" : ""}.</p>
            </div>
          )}
          <p class="dim">A send that stops part-way writes nothing: the unit keeps its old OS. Switch it off and start again from update mode.</p>
        </>
      )}
    </>
  );
}

function Restart({ m }: { m: Model }) {
  return (
    <>
      <h3>Restart <Untested id="install" risk /></h3>
      <ol>
        <li>Wait: after the last message the unit writes for a few seconds, then shows <b>tn oF</b>. <b>Don't switch it off before.</b></li>
        <li>If it shows <b>PA ER</b> or <b>CS ER</b> instead, a message went missing or was damaged on the way, and <b>nothing was written</b>: switch it off and go back to step 5.</li>
        <li>After <b>tn oF</b>: switch it off, and on again normally (no key held). It shows <b>30</b> for a moment, then its program number.</li>
      </ol>
      <p><button class="btn main" id="fw-back-on" onClick={() => m.fwGo("check")}>It is back on</button></p>
    </>
  );
}

function Check({ m }: { m: Model }) {
  // the send's own outcome ("sent", "stopped", "failed") shares the field: only a check's answer is judged here
  const r = ["sent", "stopped", "failed"].includes(m.fw.result) ? "" : m.fw.result;
  const ok = m.version?.[0] === 0x18 && m.version[1] === 0x05, back = !!m.fw.file?.stock;
  return (
    <>
      <h3>Check it took <Untested id="check" risk /></h3>
      <p>First the unit itself: switched on with key 1 held, its display shows <b>30</b> and then <b>05</b>. Without a key held it shows <b>30</b> and then its program number.</p>
      <p>Then the page asks it (the unit's MIDI OUT must go back to your interface's IN):</p>
      <Ports m={m} />
      <p><button class="btn main" id="ask-unit" disabled={m.fw.busy === "asking" || !m.session} onClick={() => void m.check()}>Ask the unit</button></p>
      {m.fw.busy === "asking" && <p role="status">Asking…</p>}
      {r && back ? (r === "stock 11 02" ? (
        <p class="ok" id="fw-result"><b>Back on Novation's OS 2.1.02.</b> The page's own questions go unanswered, as they should, and Novation's globals request answers with version 11 02. The unit shows <b>21</b> when it starts.</p>
      ) : r.startsWith("stock ") ? (
        <p class="bad" id="fw-result">Novation's OS answers, but as {r.slice(6)}, not 11 02.</p>
      ) : ok || r.startsWith("OS 3") ? (
        <p class="bad" id="fw-result">The unit still answers as {r}: Novation's file didn't go in. Go back to step 5.</p>
      ) : (
        <p class="bad" id="fw-result"><b>No answer at all.</b> Novation's OS answers its globals request even when the page's own questions go unanswered: check the cable from the unit's MIDI OUT to your interface's IN, and the input port above.</p>
      )) : r && (ok ? (
        <p class="ok" id="fw-result"><b>Installed.</b> The unit answers as {versionWords(m.version)}. <Go m={m} to="Play">Play it</Go>, with the volume down first.</p>
      ) : r === "no answer" ? (
        <div class="bad" id="fw-result"><p><b>Not answering.</b> Either the update didn't go in (the unit still runs Novation's OS, which ignores the page), or the page can't hear it.</p>
          <ul><li>The display at switch-on says which: <b>21</b> is still Novation's; <b>30</b> is ours, and the page can't hear it.</li>
            <li>If <b>30</b>: check the cable from the unit's MIDI OUT to your interface's IN, and the input port chosen above.</li>
            <li>If <b>21</b>: go back to step 5, and press AUDITION until <b>SE nd</b> before sending.</li></ul></div>
      ) : (
        <p class="bad" id="fw-result">The unit answers as {r}: the page reaches it, but this update didn't go in. Go back to step 5.</p>
      ))}
    </>
  );
}

function Back({ m }: { m: Model }) {
  return (
    <>
      <h3>Going back to Novation's OS 2.1.02 <Untested id="back" risk /></h3>
      <p>The same steps with Novation's file unchanged: your programs and settings stay. Or the other way, with one of our builds.</p>
      <File m={m} stock />
      <p>Then steps 5, 6 and 7: <a href="#" id="back-mode" onClick={(e) => (e.preventDefault(), m.fwGo("mode"))}>update mode</a>. At the end the unit shows <b>21</b> when it starts, and the page no longer gets an answer: Novation's OS ignores it.</p>
      <h3>Recovery <Untested id="recover" risk /></h3>
      <table><tbody>
        <tr><td>It shows <b>nu oS</b> or <b>SE nd</b> at every start</td><td>An update was begun and not finished: send the file again from step 6.</td></tr>
        <tr><td>Dark display, or stuck at <b>30</b> or <b>21</b></td><td>Switch off. Hold SELECT and switch on: update mode is always there. Send Novation's file unchanged.</td></tr>
        <tr><td>Nothing helps</td><td>The unit keeps the OS it left the factory with apart; it can be brought back from the panel (for an A-Station bought new with 1.0.x). Ask us first: <BugReport m={m}>report it</BugReport>.</td></tr>
      </tbody></table>
    </>
  );
}

function Trouble({ m }: { m: Model }) {
  return (
    <>
      <h3>Nothing happens?</h3>
      <table><thead><tr><th>You see</th><th>Try</th></tr></thead><tbody>
        <tr><td>The display stays at <b>nu oS</b> while the page sends</td><td>AUDITION wasn't pressed: nothing was taken. Press it until <b>SE nd</b>, then send again.</td></tr>
        <tr><td>No percentage on the display while the page sends</td><td>The file isn't reaching the unit: the wrong output port, the cable not in MIDI IN, or another program holds the port (close it, choose the port again).</td></tr>
        <tr><td><b>PA ER</b></td><td>A message went missing or was damaged. Nothing was written. Switch off; start again from update mode. A long chain of MIDI gear, or a busy interface, can lose messages: connect it as directly as you can.</td></tr>
        <tr><td><b>CS ER</b></td><td>The end of the file, or the whole file's sum, was wrong. Nothing was written. Start again from update mode; if it keeps happening, make the file again.</td></tr>
        <tr><td>The page says the file isn't Novation's</td><td>Take astat2102.syx from a-station-os2.zip again, unchanged; some programs change a .syx when they open it.</td></tr>
        <tr><td>All well, but the page doesn't answer afterwards</td><td>The input port, or the cable from the unit's MIDI OUT. The display at switch-on says which OS runs (<b>30</b> is ours).</td></tr>
      </tbody></table>
      <p>Something else? <BugReport m={m} />, with the MIDI log copied in.</p>
    </>
  );
}
