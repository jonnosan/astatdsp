/** W3 and W4: from a stock A-Station to OS 3.0.05 and back, every step a browser can do done here (web-editor B1 to B8). A step is
 *  labelled UNTESTED ON A UNIT until it was done through this page on a real unit (tried.ts; Risks says the same from it). The
 *  demo unit plays every step, a lost block included, and takes only its own made-up file. */
import { useState } from "preact/hooks";
import { Steps } from "jtx-panel-kit/app/Steps";
import { PortPicker } from "jtx-panel-kit/view/PortPicker";
import { RESULT_SHA256, STOCK_SHA256 } from "../fwbridge.js";
import { FIRMWARE_GAP_MS, FW_STEPS, type FwStep, type Model, versionWords } from "../model.js";
import { fwParts } from "../tried.js";
import { BugReport, Go, Out, Save, Untested, short } from "./bits.js";
import { NOVATION_DOWNLOADS } from "./Help.js";

export const NOVATION_ZIP = "https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/novation/downloads/10671/a-station-os2.zip";

/** After the check, the first use: the Play tab. */
export const PLAY_IT = "Play it: volume down, then a note (Z to M)";

/** Why Next can't go on from this step yet, or "": a file to send first, a send to finish first. */
function nextWhy(m: Model): string {
  const f = m.fw.file, step = m.fw.step;
  if (step === "file" && (!f || f.stock || f.demo !== (m.mode === "demo"))) return m.mode === "demo" ? "Next once the file is made: press \"Use the demo unit's made-up file\" above." : "Next once the file is made: choose astat2102.syx above.";
  if (step === "send" && m.fw.result !== "sent") return m.fw.busy === "sending" ? "Next once the send has ended." : "Next once the whole file is sent: press Send it above.";
  if (step === "restart" && m.fw.afterSend === "send") return "Once the unit has restarted, press \"It is back on\" above.";
  return "";
}

export function FirmwareView({ m }: { m: Model }) {
  const step = m.fw.step;
  const i = FW_STEPS.findIndex(([s]) => s === step);
  const next = FW_STEPS[i + 1]?.[0];
  const gate = nextWhy(m);
  // a tick only where the page knows it: the rest is the owner's to know
  const known = (s: FwStep) => (s === "file" ? !!m.fw.file : s === "send" || s === "restart" ? m.whole : false);
  // Next shows the step from its top, and gives it the keyboard
  const goNext = (to: FwStep) => {
    m.fwGo(to);
    setTimeout(() => document.getElementById(`fwstep-${to}`)?.focus(), 0);
  };
  const here = <div class="fwstep" id={`fwstep-${step}`} tabIndex={-1}><Step m={m} step={step} />{m.fw.error && <p class="bad" role="alert" id="fw-error">{m.fw.error}</p>}</div>;
  const foot = step === "check" ? <p><button class="btn main" id="fw-next" disabled={!!m.fw.busy} onClick={() => m.go("Play")}>Next: {PLAY_IT}</button></p>
    : next && !APART.has(step) && <p class="row"><button class="btn main" id="fw-next" disabled={!!m.fw.busy || !!gate} onClick={() => goNext(next)}>Next: {FW_STEPS[i + 1]?.[1]}</button>{gate && <span class="dim" id="fw-next-why">{gate}</span>}</p>;
  return (
    <>
      <h2>Put OS 3.0.05 on your A-Station <Untested id="install" risk /></h2>
      <p class="dim">Our firmware: Novation's OS 2.1.02 plus a SysEx monitor that lets this page read the display and lights, press keys, turn knobs, and
        load DSP programs of our own. Your browser makes it from Novation's own file. About 5 minutes; the send itself takes about 72 seconds.</p>
      {m.stepsWhy && <p class="dim" id="fw-steps-why">{m.stepsWhy}{m.unitRecord && m.mode !== "unit" ? " The page keeps this for your unit whatever is connected, also after a reload or in another tab of it; asking the demo unit doesn't end it." : ""}</p>}
      {m.canForgetRecord && <p class="note" id="fw-forget">Did you only read the steps? This note was made when step 5, 6 or 7 was opened, and no unit has been connected to this page in this browser, so the page can't tell whether your A-Station is in update mode. If you only read them, and your unit isn't in update mode, the note can go. If it may be, or you aren't sure, keep the note: connect your unit and follow step 5. <button class="btn small" id="fw-forget-record" onClick={() => m.forgetRecord()}>I only read them: forget the note</button></p>}
      {m.isQuiet && <p class="note" id="quiet">While the unit may be in update mode the page sends nothing by itself, not even its regular check: only the file, when you press Send, and a single question when you press Ask the unit in step 8.</p>}
      <Steps steps={FW_STEPS.filter(([s]) => !APART.has(s)).map(([id, t]) => ({ id, name: t.replace(/^\d+\. /, ""), note: "", skipped: !known(id) }))} at={step} busy={!!m.fw.busy} go={(s) => m.fwGo(s as FwStep)} open={(s) => m.fwStepWhy(s as FwStep)} headId={(s) => `fw-${s}`} foot={foot}>{here}</Steps>
      <div class="row" aria-label="Other ways">{FW_STEPS.filter(([s]) => APART.has(s)).map(([s, t]) => <button key={s} id={`fw-${s}`} aria-pressed={s === step} disabled={m.fwStepRefused(s)} title={m.fwStepWhy(s) || undefined} onClick={() => m.fwGo(s)}>{t}</button>)}</div>
      {APART.has(step) && <div class="card">{here}</div>}
    </>
  );
}
/** not in the row of steps: another way, and what to do when nothing happens */
const APART = new Set<FwStep>(["back", "trouble"]);

function Ports({ m }: { m: Model }) {
  if (m.mode === "demo") return <p class="dim">The demo unit is connected. Its buttons (power, SELECT (mode), AUDITION) are in the demo box at the top.</p>;
  if (m.ports) return <PortPicker ports={m.ports} locked={m.portsLocked} />;
  return <p><button class="btn" id="fw-connect" onClick={() => void m.connect()}>Choose the MIDI ports…</button> <span class="dim">or try every step first on the <a href="#" onClick={(e) => (e.preventDefault(), m.startDemo("stock", { then: () => m.fwGo(m.fw.step) }))}>demo unit, as a stock unit</a>.</span></p>;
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
          <tr><td>For</td><td>The Novation <b>A-Station</b> running OS <b>2.1.02</b> (Novation's last), or one of ours, 3.0.01 to 3.0.05.</td></tr>
          <tr><td>Not for</td><td>The K-Station (its updates are made for it alone). An A-Station on OS 1.x: first put Novation's 2.1.02 on it, with these same steps and Novation's file unchanged ("Going back"), then ours.</td></tr>
          <tr><td>Which OS is on it</td><td>Switch it on: for less than half a second the display shows the version, <b>21</b> for 2.1, <b>30</b> for ours. Hold key 3 while switching on to see the rest after it: <b>02</b> on Novation's 2.1.02, <b>01</b> to <b>05</b> on ours.</td></tr>
          <tr><td>You need</td><td>A computer with Chrome (Edge is Chromium based but untested); a MIDI interface with both cables (your interface's OUT to the A-Station's MIDI IN, and its MIDI OUT back to your interface's IN, for the check at the end); Novation's free file (step 4).</td></tr>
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
        <li><b>The unit's update mode can't be harmed by this.</b> It is in the unit's own start-up code, which an update never writes. Holding SELECT (mode) while switching on always reaches it, so you can always send a file again.</li>
        <li><b>A send that stops part-way changes nothing.</b> The unit keeps everything it receives in memory and writes it only after the whole file has passed its checks. If the cable is pulled, the tab closed or the power cut during the send, switch it off, and start again from update mode.</li>
        <li>The factory OS the unit left the factory with is kept apart and never written by an update.</li>
        <li><b>Don't switch it off while it writes</b>: the few seconds after the send, until the display shows <b>tn oF</b>.</li>
        <li>The way back is Novation's own file, sent the same way ("Going back").</li>
        <li>Nothing here needs the case opened.</li>
      </ul>
      <p class="warn" id="risks-tried">This is unofficial firmware, not made or endorsed by Novation, and you use it at your own risk. Done through this page on our own A-Station: {fwParts("unit")}.
        {fwParts("untested") && <> <b>Not yet tried on a unit</b>: {fwParts("untested")}.</>} Help's "What was tried on a unit" says how.</p>
    </>
  );
}

function Backup({ m }: { m: Model }) {
  const [files, setFiles] = useState<{ sound: Uint8Array | null; globals: Uint8Array | null }>({ sound: null, globals: null });
  const [busy, setBusy] = useState("");
  const held = m.session?.busy.holds("controls") ?? (m.sounds.busy || null);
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
        the page asks it for its global settings and the sound now playing, and you keep them as files. To keep your 400 programs as a file too, save them first
        on <Go m={m} to="Sounds" id="backup-sounds">the Sounds tab</Go> ("all 400 programs", then Read and save: about 45 seconds), then come back here.</p>
      <Ports m={m} />
      <p class="row">
        <button class="btn" id="backup-globals" disabled={!m.session || !!busy || !!held} title={held ?? undefined} onClick={() => void get("globals")}>{busy === "globals" ? "Asking…" : "Read the global settings"}</button>
        <Save data={files.globals} name="a-station-globals.syx" id="save-globals">Save a-station-globals.syx</Save>
        <button class="btn" id="backup-sound" disabled={!m.session || !!busy || !!held} title={held ?? undefined} onClick={() => void get("sound")}>{busy === "sound" ? "Asking…" : "Read the current sound"}</button>
        <Save data={files.sound} name="a-station-sound.syx" id="save-sound">Save a-station-sound.syx</Save>
      </p>
      {held && !busy && <p class="dim" id="backup-busy">Not now: {held}.</p>}
      <p class="dim">These are the unit's own dumps (270 and 142 bytes); any SysEx librarian can send them back.</p>
    </>
  );
}

function File({ m, stock }: { m: Model; stock: boolean }) {
  const f = m.fw.file && m.fw.file.stock === stock ? m.fw.file : null;
  const demo = m.mode === "demo", refused = m.fw.refused?.stock === stock ? m.fw.refused : null;
  // a file made before the demo unit was started, or the demo's file with a real unit connected: never sent
  const wrong = f && f.demo !== demo;
  return (
    <>
      <h3>{stock ? "Novation's file, unchanged" : "Make the file"}</h3>
      <ol>
        <li>Download Novation's <a href={NOVATION_ZIP} rel="noopener noreferrer">a-station-os2.zip</a> (the link starts a 3 MB download at once), from <Out href={NOVATION_DOWNLOADS}>Novation's downloads for its legacy Station synths</Out>.</li>
        <li>Take <b>astat2102.syx</b> out of it: it is in the zip's folder <b>astn_2102</b>, beside the folders Mac and PC (not <b>PC/astat2102.OS</b>, which is for Novation's own updater program). <b>Mac:</b> double-click the zip in Downloads; Finder makes a folder beside it, with astn_2102 inside. <b>Windows:</b> right-click the zip, Extract All…, then open the folder it makes, then astn_2102.</li>
        <li>Choose that file here: <label class="btn"><input type="file" id={stock ? "stock-file" : "fw-file"} accept=".syx" class="hidden" disabled={!!m.fw.busy} onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void file.arrayBuffer().then((b) => m.chooseFile(file.name, new Uint8Array(b), stock));
          e.currentTarget.value = "";
        }} />Choose astat2102.syx…</label>{demo && <span class="dim"> (with your own unit connected; the demo unit takes only its own file, below)</span>}</li>
      </ol>
      {demo && <p><button class={`btn${f?.demo ? "" : " main"}`} id={stock ? "demo-stock-file" : "demo-file"} onClick={() => m.chooseDemoFile(stock)}>Use the demo unit's made-up file</button> <span class="dim">(for the demo unit only; the page never sends it to a real unit)</span></p>}
      {refused && <p class="bad" role="alert" id={stock ? "stock-refused" : "fw-refused"}>The demo unit takes only its own made-up file, so the page didn't take {refused.name}: press "Use the demo unit's made-up file" just above. With your own unit connected, this is the file to choose.</p>}
      {wrong && <p class="bad" role="alert" id={stock ? "stock-wrong" : "fw-wrong"}>{f.demo ? "That is the demo unit's made-up file: it is never sent to a real unit. Choose your own astat2102.syx above." : `The demo unit is connected now, and it takes only its own made-up file, not ${f.name}: press "Use the demo unit's made-up file" above.`}</p>}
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
        <li>Hold <b>SELECT (mode)</b> and switch it on. Let go when the display shows <b>nu oS</b> (two words, one after the other).</li>
        <li>Press <b>AUDITION</b> (the ♪ key, demo) until it shows <b>SE nd</b>. <b>Without that press it takes nothing</b>: a file sent to <b>nu oS</b> is lost.</li>
        <li>Choose the MIDI port its MIDI IN is on:</li>
      </ol>
      <Ports m={m} />
      <p class="dim">The unit says nothing in update mode, so the page can't check it is there: the display is the check. From now on the page sends nothing by itself.</p>
      {m.canLeaveUpdateMode && <p><button class="btn small" id="fw-not-update-mode" onClick={() => m.notInUpdateMode()}>It isn't in update mode: use it normally</button> <span class="dim">{m.mode === "demo" && m.unitRecord ? "(the demo unit's only: your own unit's wait goes on until you say so with it connected)" : "(the steps go back to the start, and the page asks the unit again)"}</span></p>}
      {m.unitRecord && m.mode !== "unit" && !m.fw.afterSend && <p class="dim" id="fw-not-update-mode-how">If your unit isn't in update mode, connect it here (Choose the MIDI ports), then say so with the button that appears here: the page sends it nothing until then.</p>}
      {m.unitRecord && !m.unitState.saved && <p class="warn" id="fw-unsaved">This browser doesn't let the page keep anything, so a reload, or closing this tab, forgets that your unit may be in update mode: keep this tab open until the update is done (step 8's Ask the unit) or you have said it isn't in update mode.</p>}
    </>
  );
}

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;
function Send({ m }: { m: Model }) {
  const f = m.fw.file, fw = m.fw, sending = fw.busy === "sending";
  // the file made here, not at step 4: the page stays quiet meanwhile (going back: Novation's file unchanged)
  const [stockPick, setStockPick] = useState(false);
  const total = f?.messages ?? 145, demo = m.mode === "demo";
  const wrong = !!f && f.demo !== demo;
  // the send itself: the gaps between the messages
  const about = (gap: number) => mmss(Math.max(0, total - 1) * gap);
  return (
    <>
      <h3>Send <Untested id="install" risk /></h3>
      {!f ? (
        <div id="send-make">
          <p>First make the file, here: the page stays quiet meanwhile. {stockPick
            ? <a href="#" id="send-make-ours" onClick={(e) => (e.preventDefault(), setStockPick(false))}>Make our OS 3.0.05 instead</a>
            : <a href="#" id="send-make-stock" onClick={(e) => (e.preventDefault(), setStockPick(true))}>Going back to Novation's OS instead: its file unchanged</a>}.</p>
          <File m={m} stock={stockPick} />
        </div>
      ) : (
        <>
          <p>{f.stock ? `Novation's OS 2.1.02 (${f.name}, unchanged)` : `Our OS 3.0.05, made from your ${f.name}`}: {total} messages{demo ? `. On your unit about ${about(FIRMWARE_GAP_MS)}; the demo is quicker.` : `, one every half second, about ${about(m.gapMs)}.`} The unit shows the percentage received.
            Leave this tab open and in front; the screen is kept awake, and closing the tab asks first.</p>
          {wrong && <div id="send-wrong"><p class="dim">Choose the file again here: the page stays quiet meanwhile.</p><File m={m} stock={f.stock} /></div>}
          <p class="row">
            <button class="btn main" id="send-it" disabled={sending || !m.session || wrong} onClick={() => void m.sendFile()}>Send it</button>
            <button class="btn" id="send-stop" disabled={!sending} onClick={() => m.cancelSend()}>Stop</button>
          </p>
          {(sending || fw.done > 0) && (
            <div id="fw-progress">
              <progress max={fw.total || total} value={fw.done} />
              <p role="status">{fw.done} of {fw.total || total} sent{sending ? `, about ${mmss(fw.msLeft)} left` : fw.result === "sent" ? ", all of it" : ""}.</p>
            </div>
          )}
          <p class="dim">A send that stops part-way writes nothing: the unit keeps its old OS. Switch it off and start again from update mode.</p>
          {m.cut && <p id="send-ask">To see that it still has its old OS: switch it off, and on again with no key held, then <button class="btn small" id="send-back-on" disabled={!!fw.busy} onClick={() => m.backOn()}>It is back on</button> and ask it.</p>}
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
        <li>After <b>tn oF</b>: switch it off, and on again normally (no key held). It shows <b>{m.fw.file?.stock ? "21" : "30"}</b> for a moment, then its program number.</li>
      </ol>
      <p><button class="btn main" id="fw-back-on" disabled={!!m.fw.busy} onClick={() => m.backOn()}>It is back on</button></p>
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
      {m.cutBefore ? <p id="check-cut">Nothing was written, so the unit should still show its old OS when it starts: <b>21</b> for Novation's 2.1, <b>30</b> for one of ours.</p> : <p>First the unit itself: switched on with key 3 held, its display shows <b>{back ? "21" : "30"}</b> and then <b>{back ? "02" : "05"}</b>. Without a key held it shows <b>{back ? "21" : "30"}</b> and then its program number.</p>}
      <p>Then the page asks it (the unit's MIDI OUT must go back to your interface's IN):</p>
      <Ports m={m} />
      <p><button class="btn main" id="ask-unit" disabled={m.fw.busy === "asking" || !m.session || !!m.running} title={m.running ? `Not now: ${m.running}` : undefined} onClick={() => void m.check()}>Ask the unit</button>
        {m.running && <span class="dim" id="ask-why"> Not now: {m.running}. Ask the unit once it has ended.</span>}</p>
      {m.fw.busy === "asking" && <p role="status">Asking…</p>}
      {m.mode === "demo" && m.unitRecord && <p class="dim" id="ask-demo-only">This asks the demo unit only: your own unit's wait goes on until you ask it, with it connected.</p>}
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
      ) : r.startsWith("stock ") ? (
        <p class="bad" id="fw-result"><b>Still Novation's OS{r === "stock 11 02" ? " 2.1.02" : ` (${r.slice(6)})`}.</b> The update isn't on it: a send that stops part-way writes nothing. To put OS 3.0.05 on, go back to step 5 and send the whole file.</p>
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
      <h4 id="when-broken">When an update can leave the unit unable to start</h4>
      <p>
        Only in one short moment. The unit takes the whole file into its memory and checks it before it writes anything, so a send
        that stops part-way (Stop pressed, a cable pulled, the computer asleep) writes nothing: the old OS still starts. The writing
        comes after the last message, and the unit shows <b>tn oF</b> when it is done. Switching off, or a power cut, in that gap can
        leave the OS update area half written. We reckon the gap at about one to two seconds (about a hundred pages of the flash,
        each written in at most about 10 ms; only pages that change are written), but it has not been timed. So: once the send has
        finished, wait for <b>tn oF</b> before you switch off.
      </p>
      <h4 id="how-back">What we know about getting it back</h4>
      <p>
        From reading the unit's start-up code (not seen on a unit: we have not broken ours on purpose, as the moment above almost
        never comes by itself):
      </p>
      <ul>
        <li>At every switch-on the unit checks the OS update area: its name, that its version is not older than the factory copy's, and its checksum. A half-written area fails the check.</li>
        <li>Then it starts the OS it left the factory with, from a copy that no update ever writes, and shows <b>FA OS</b> for about half a second.</li>
        <li>Update mode (SELECT (mode) held at switch-on, then AUDITION until <b>SE nd</b>) belongs to that factory copy, so it is there however the update area was left. Sending Novation's file, or ours, through it writes a whole area again.</li>
      </ul>
      <table><tbody>
        <tr><td>It shows <b>nu oS</b> at a start with no key held</td><td>Update mode comes only with SELECT (mode) held at switch-on: check that key isn't held down or stuck, and switch on again. An update that stopped part-way writes nothing, so the old OS still starts. To update anyway, press AUDITION until <b>SE nd</b> and go on from step 6.</td></tr>
        <tr><td>It shows <b>FA OS</b> for a moment at switch-on</td><td>Inferred from the unit's start-up code, not seen: the OS update area failed its check, and the unit runs the OS it left the factory with. Send Novation's file again ("Going back", then steps 5 to 7) to put 2.1.02 back.</td></tr>
        <tr><td>Dark display, or stuck at <b>30</b> or <b>21</b></td><td>Switch off. Hold SELECT (mode) and switch on: update mode is always there. Send Novation's file unchanged.</td></tr>
        <tr><td>Nothing helps</td><td id="factory-os">The A-Station keeps a copy of the OS it left the factory with, which no update writes, and a key combination at switch-on puts that copy back. On a unit bought new with OS 1.0.x (ours had 1.0.06) the copy is that 1.0.x; we haven't seen what the copy holds on a unit that came with 2.x, so don't count on it there.
          On any A-Station, whatever it came with, the way back is Novation's own OS 2.1.02 file through the normal update mode: the "Going back" steps above. Before putting the factory copy back, ask us: <BugReport m={m}>report it</BugReport>.</td></tr>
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
