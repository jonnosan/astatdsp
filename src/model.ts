/** The page's one source of truth: which unit, whether it answers and with which build, what its panel shows, what the page
 *  knows of the sound, the keys held, and the firmware steps. Views read it and call its actions; only this file and device.ts
 *  touch MIDI.
 *
 *  - Until our firmware has answered a ping nothing goes out by itself but the ping (the session's own rule). Notes, CCs and
 *    knob moves go out only while it answers; a firmware step or a backup the owner starts sends what that step needs.
 *  - Reading the panel (op 07) is the regular poll; a knob turned on the unit arrives as its CC on the Tx channel.
 *  - A value the page has just set isn't pulled back by an older one from the unit (HOLD_MS).
 *  - Held keys and notes are let go on Notes off, on disconnect and when the tab closes.
 *  - One tab drives (D1, driver.ts): only the tab holding the driver lock opens MIDI ports; the demo unit runs in any tab.
 *  - The update-mode quiet belongs to the real unit (D2): the record `astatdsp:unit-state`, set from the moment the owner reaches
 *    update mode (unless the demo unit is connected then: it keeps its own quiet), or connects a real unit at steps 5 to 7, and
 *    ended only by the owner's word with the real unit connected in the driving tab (or, where no trace of a real unit is in
 *    this browser, by their answer that they only read the steps). The steps can always be read; only what would send waits.
 *    While it is set nothing reaches a real unit but the firmware send at step 6 (and the ping Ask the unit leads with, once it
 *    has ended the record). */
import { useEffect, useReducer } from "preact/hooks";
import { guardJobs } from "jtx-panel-kit/core/guards";
import { Keys, keyRules } from "jtx-panel-kit/core/keys";
import { Log } from "jtx-panel-kit/core/log";
import { MidiPorts, midiSupport, requestMidi, type MidiSupport } from "jtx-panel-kit/core/midi";
import { Poller } from "jtx-panel-kit/core/poller";
import { tap, type Port } from "jtx-panel-kit/core/port";
import type { Report } from "jtx-panel-kit/core/report";
import { NoAnswer, Refused, Session, type Exchange } from "jtx-panel-kit/core/session";
import {
  DSP_TIMEOUT_MS, DUMP, GLOBAL, OP, STAGE_PIECE, STAGING, TIMEOUT_MS, allNotesOff, buildOf, cc, dumpData, dumpRequest, gateRequest, keyEvent, knobReading,
  loadRequest, noteOff, noteOn, nrpn, pieceSum, ping, replyTo, stagePiece, stockRequest,
  type Build, type PanelRead, type Reply,
} from "./device.js";
import { BRASS1 } from "./dsp/brass1.js";
import { EXP_ADDR, expTable, stageBlob } from "./dsp/blob.js";
import { checkStock, demoFile, fileVersion, isDemoFile, makeFirmware, messagesOf, sendPaced, sha256 } from "./fwbridge.js";
import { Echoes } from "./echo.js";
import { DSP_KEY, FW_KEY, Marks, STORE_KEY, type Mark, type Seen } from "./marks.js";
import { Driver, UnitState, type UnitRecord } from "./driver.js";
import { describer } from "./meaning.js";
import { KNOBS, mixWords, sentBy, NO_SELECTION, PROGRAM_BYTES, SWITCHES, mix12, mixFromLevels, switchKey, type KnobDef, type Selection, type Key } from "./params.js";
import { Synth } from "./sound.js";
import { Sounds } from "./sounds.js";
import { DemoUnit, VERSION, keyName, type Firmware } from "./unit.js";

export const REPO = "jonnosan/astatdsp";
export const SOURCES = { firmware: `https://github.com/${REPO}/tree/main/firmware`, page: `https://github.com/${REPO}`, notes: "https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/a-station" };
export const TABS = ["Start", "Play", "Sounds", "Voices (DSP)", "Firmware", "MIDI log", "Help"] as const;
export type Tab = (typeof TABS)[number];
/** A tab's name in the address ("#voices-dsp"), so that Back goes to the tab before. */
export const tabSlug = (t: Tab) => t.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");
export const tabOfSlug = (slug: string): Tab | null => TABS.find((t) => tabSlug(t) === slug.replace(/^#/, "")) ?? null;
/** The firmware steps while the unit may be in update mode: the page sends nothing by itself. */
const QUIET_STEPS = new Set<string>(["mode", "send", "restart"]);
/** The steps open while the real unit's record is set (steps 5 to 8, and Nothing happens? to read): the record keeps one. */
const REC_STEPS = new Set<string>(["mode", "send", "restart", "check", "trouble"]);
/** the steps where the page may offer to forget an update-mode record: those that only read */
const FORGET_STEPS = new Set<string>(["for-me", "risks", "backup", "file", "back"]);
/** Why steps 1 to 4 and Going back are refused while your unit may be in update mode before a send, and the two ways out. */
export const LEAVE_QUIET_WHY = "Your unit may be in update mode (steps 5 and 6), where it must hear nothing but the file, so the page sends it nothing. Steps 1 to 4 and Going back can be read, but send nothing. Two ways out, with your unit connected in this tab: say so at step 5 (\"It isn't in update mode: use it normally\"), or press Ask the unit at step 8. The file can be made at step 6.";
/** The same after a firmware send to your unit: it may still be in update mode or writing its flash. */
export const LEAVE_AFTER_WHY = "Your unit may still be in update mode or writing its flash after the firmware send, so the page sends it nothing. Steps 1 to 4 and Going back can be read, but send nothing. The way out, with your unit connected in this tab: It is back on at step 7, then Ask the unit at step 8.";
/** After a send to your unit that was stopped or broke off: nothing was written, and it is still in update mode. */
export const LEAVE_CUT_WHY = "The send didn't go through, so nothing was written: your unit still has its old OS. It is in update mode, where it must hear nothing but the file, so the page sends it nothing. Steps 1 to 4 and Going back can be read, but send nothing. Two ways on: switch it off and hold SELECT (mode) to start again from step 5; or switch it off and on with no key held, press It is back on at step 6, then Ask the unit at step 8.";
/** The demo unit's own quiet before a send: its steps 1 to 4 wait too. */
export const LEAVE_DEMO_WHY = "The demo unit may be in update mode (steps 5 and 6), where it must hear nothing but the file, so the page stays quiet. Steps 1 to 4 and Going back can be read, but send nothing. If it isn't in update mode, say so at step 5 (\"It isn't in update mode: use it normally\"). The file can be made at step 6.";
export const REAL_QUIET = "Your unit may be in update mode (Firmware, steps 5 to 8), where it must hear nothing but the file: the page sends it nothing until you say at step 5 that it isn't in update mode, or press Ask the unit at step 8.";
export const REAL_AFTER = "Your unit may still be in update mode or writing its flash after the firmware send (Firmware, steps 7 and 8): the page sends it nothing until you press Ask the unit at step 8.";
const HOLD_MS = 400;
const POLL_GAP_MS = 120;
/** The update's pace: 0.5 s between messages, as the unit was updated (its loader writes each block before the next). */
export const FIRMWARE_GAP_MS = 500;
const DEMO_GAP_MS = 40;

export type Who = "page" | "unit" | "sound";
export interface Touched {
  label: string;
  value: number;
  words: string;
  print: string;
  by: Who;
  at: number;
}
export type FwStep = "for-me" | "risks" | "backup" | "file" | "mode" | "send" | "restart" | "check" | "back" | "trouble";
export const FW_STEPS: [FwStep, string][] = [
  ["for-me", "1. Is this for me?"], ["risks", "2. Risks, and the way back"], ["backup", "3. Back up (optional)"], ["file", "4. Make the file"],
  ["mode", "5. Update mode"], ["send", "6. Send"], ["restart", "7. Restart"], ["check", "8. Check it took"], ["back", "Going back"], ["trouble", "Nothing happens?"],
];
export interface FwFile {
  name: string;
  syx: Uint8Array;
  /** the SHA-256 of what is sent */
  sha: string;
  /** the SHA-256 of the file the owner chose */
  chosenSha: string;
  messages: number;
  /** the stock file sent as it is (going back), not our firmware */
  stock: boolean;
  demo: boolean;
  version: [number, number] | null;
}

/** Which sound the DSP runs, as far as the page knows: from what it did itself. After a (re)connection it can't know. */
export type DspRunning = "unknown" | "stock" | "brass1" | "brass1-alone" | "none";
export interface DspJob {
  running: DspRunning;
  /** "" or what runs: "load" | "stock" */
  busy: "" | "load" | "stock";
  /** words for the step under way */
  step: string;
  done: number;
  total: number;
  error: string;
  /** after a failure once op 09 had gone out: the unit is safe, and how to get the stock sound back */
  safe: boolean;
  result: string;
}
/** The refusal codes of ops 09, 0C, 0D and 0E in a player's words (mon.s's header). */
export function dspRefusal(op: number, code: number): string {
  switch (code) {
    case 2: return "it refused the message's length. That is a fault of this page: please report it";
    case 3: return "it refused the address. That is a fault of this page: please report it";
    case 5: return "the demo song is playing: stop it and try again";
    case 6: return op === OP.stockDsp ? "its copy of the stock DSP program failed its check, so it changed nothing" : "it refused the DSP program (the program's check failed): nothing changed";
    case 7: return "the DSP did not answer. The stock sound stays cut off until \"Back to the stock sound\" or a power cycle";
    case 8: return "that program was used by an earlier load already: load it again";
    case 9: return op === OP.stockDsp ? "the stock sound runs already" : op === OP.gate ? "no DSP program of ours is waiting to be played" : "not now";
    default: return `refusal code ${code}`;
  }
}
/** The marks of jobs under way (marks.ts): kept until the job ends while the page is still with it, so that one cut off by a
 *  closed or reloaded tab, or by another unit started, is said at the next visit. A DSP load, a firmware send, a store. */
export type MarkWhat = "dsp" | "fw" | "store";
const MARK_KEYS: Record<MarkWhat, string> = { dsp: DSP_KEY, fw: FW_KEY, store: STORE_KEY };
/** Voices on a unit that doesn't answer the page: Novation's OS never does. */
export const NEEDS_3005 = "Needs OS 3.0.05: see the Firmware tab. The unit doesn't answer this page's questions, as with Novation's OS.";
export const DSP_SAFE = "The unit is safe: nothing is written to its flash. A power cycle, or \"Back to the stock sound\", brings the stock sound back.";
/** A firmware send whose port went part-way. */
class CutOff extends Error {
  constructor() {
    super("the MIDI port went");
  }
}
class DspStop extends Error {
  constructor(readonly op: number, readonly code: number | null, msg: string) {
    super(msg);
  }
}

/** What brass1 doesn't read (dsp/brass1.asm, "What it reads": three saws, LFO 1 as a triangle to pitch, the 24 dB low-pass;
 *  not noise, FM, LFO 2, glide, nor the effects but the chorus and reverb): the control, in words, for the panel and the
 *  Voices tab. */
export const BRASS1_IGNORES: Record<string, string> = {
  oscWave: "the waveform switch (brass1 always plays saws)",
  pw: "pulse width",
  pwmSource: "the pwm source",
  lfoWave: "the LFO waveform (LFO 1 is a triangle)",
  filterLfo2: "LFO 2's filter depth",
  porta: "glide (porta)",
  level: "the noise, ring and external level",
  slope: "the filter slope (always 24 dB)",
};
export const BRASS1_LFO2 = "LFO 2 (lfo select at 2)";

export class Model {
  tab: Tab = "Start";
  mode: "none" | "demo" | "unit" = "none";
  readonly support: MidiSupport;
  readonly demoOnly: boolean;
  unit: DemoUnit | null = null;
  ports: MidiPorts | null = null;
  session: Session | null = null;
  keys: Keys | null = null;
  /** messages the port hands back (a virtual bus, a merge): logged as echoes, taken as nothing */
  private echoes = new Echoes();
  private echoIn = false;
  log = new Log(describer(() => this.echoIn, () => this.sounds?.bulk ?? null), 24_000);
  /** the Sounds tab: the current sound, programs, files (sounds.ts) */
  readonly sounds: Sounds = new Sounds(this);
  /** what the last ping said; null until our firmware answered */
  version: [number, number] | null = null;
  build: Build | null = null;
  /** the unit stopped answering, since (ms), or null */
  silentSince: number | null = null;
  panel: PanelRead | null = null;
  panelAt = 0;
  values = new Map<string, number>();
  /** where each value came from */
  origin = new Map<string, "dump" | "unit" | "page">();
  switches = new Map<string, number>();
  touched: Touched | null = null;
  /** the A-Station's Rx channel: where notes and CCs go */
  channel = readChannel();
  /** the Tx channel, if the globals were read: where its knobs' CCs come from */
  txChannel: number | null = null;
  /** knobs as the unit's own knob (op 08), or as their CC */
  knobsBy: "knob" | "cc" = "knob";
  octave = 0;
  velocity = 100;
  notes = new Set<number>();
  message = "";
  /** `afterSend`: a send began since update mode, so the unit may be in update mode or writing its flash: "send" until the
   *  owner says It is back on (step 7), "back" from then until Ask the unit (step 8); "" otherwise. For your unit it follows
   *  its record (D2: `unitState`, shared by the tabs); for the demo unit it is the demo's own, and ends with it. */
  fw: { step: FwStep; file: FwFile | null; busy: string; error: string; done: number; total: number; msLeft: number; result: string; refused: { name: string; stock: boolean } | null; afterSend: "" | "send" | "back" } = { step: "for-me", file: null, busy: "", error: "", done: 0, total: 0, msLeft: 0, result: "", refused: null, afterSend: "" };
  dsp: DspJob = { running: "unknown", busy: "", step: "", done: 0, total: 0, error: "", safe: false, result: "" };
  /** the marks of jobs under way, shared by the page's tabs in this browser */
  readonly marks = new Marks();
  /** a new session asked for while a job runs: the page asks first (in the page, not a browser dialog). `job` follows what
   *  runs now ("" once nothing does); `go` is told the words the owner answered, and asks again if they no longer hold */
  switchAsk: { job: string; what: string; go: (seen: string) => void } | null = null;
  /** note-offs (and CC 123) the owner asked for while a job held the unit, by channel: sent when it has ended */
  private owedOff = new Map<number, Set<number>>();
  private flushing = false;
  /** while the unit may be in update mode (steps 5 to 8): nothing goes out by itself, not even a ping */
  private quietEnd: (() => void) | null = null;
  /** whether the quiet's reason is the after-send wait's (a long job: the tab asks before closing) */
  private quietJob = false;
  private quietWhy = "";
  private asked = 0;
  /** the `since` of the record this tab's steps last followed (syncQuiet) */
  private recFollowed: number | null = null;
  /** the `since` of the record this tab made (the owner reached update mode here): not offered to forget in this tab */
  private wroteRec: number | null = null;
  /** the firmware step was put where the real unit's record says (adopt), not chosen by the owner since */
  private stepFromRecord = false;
  /** the demo unit's own update-mode quiet, in this tab's memory only (a fresh demo unit is not in update mode) */
  private demoQuiet = false;
  /** a Connect under way (from taking the lock to opening the ports): another tab may not take the unit over meanwhile */
  private connecting = false;
  /** this tab's last firmware send: "part" once one stopped part-way (the unit wrote nothing: update mode again) */
  private lastSend: "none" | "running" | "whole" | "part" = "none";
  /** what the last send, its count and its outcome were about: the demo unit or a real one */
  private lastSendDemo: boolean | null = null;
  /** the record (`since`) under which this tab's send to the real unit was cut off */
  private cutSince: number | null = null;
  /** This tab's last send to your unit didn't go through, and nothing has been sent to it since by any tab: nothing was written, and it is safe to switch
   *  off. Never while the record says that a whole file went out: then it may be writing its flash. */
  private get realCut(): boolean {
    const rec = this.unitState.get();
    return this.lastSend === "part" && this.lastSendDemo === false && rec?.phase === "update-mode" && rec.since === this.cutSince;
  }
  /** The same of the unit that is here now, the demo unit or yours. */
  get cut(): boolean {
    return this.mode === "demo" ? this.lastSend === "part" && this.lastSendDemo === true : this.realCut;
  }
  /** step 8 was reached after such a send: of the demo unit, or of your unit with the record's `since` it had then */
  private cutAt: { demo: boolean; since: number | null } | null = null;
  /** step 8 was reached after such a send, and nothing has been sent since: the unit should still show its old OS. Of your
   *  unit, only while its record still says update mode from that same time: any tab's send since then (the record says
   *  after-send, or is gone after Ask the unit) ends it for good. */
  get cutBefore(): boolean {
    const c = this.cutAt;
    if (!c) return false;
    if (c.demo) return this.mode === "demo";
    const rec = this.unitState.get();
    if (!rec || rec.phase === "after-send") {
      this.cutAt = null;
      return false;
    }
    return this.mode !== "demo" && rec.since === c.since;
  }
  /** all of the file went out in the last send */
  whole = false;
  private syncing = false;
  /** a port recheck came during a DSP job: the answer after it is not a new unit, and the job's result stays (D4) */
  private dspKept = false;
  /** the tapped port without the D2 gate: the firmware send's own way out */
  private fwPort: Port | null = null;
  /** the real unit's state (D2), shared by the page's tabs */
  readonly unitState = new UnitState();
  /** one tab drives the real unit (D1) */
  readonly driver: Driver;
  private abortSend: AbortController | null = null;
  private poller: Poller | null = null;
  private offs: (() => void)[] = [];
  private setAt = new Map<string, number>();
  private moved = false;
  private movedAt: ReturnType<typeof setTimeout> | null = null;
  /** knobs that were turned here and follow a switch, until the unit has said what they set: what stood there before */
  private guessed = new Map<string, { key: string; value: number | undefined; from: "dump" | "unit" | "page" }>();
  private nrpnIn: number | null = null;
  private ears = new Set<() => void>();

  constructor(o: { demoOnly?: boolean } = {}) {
    this.demoOnly = o.demoOnly ?? false;
    this.support = typeof navigator === "undefined" ? { ok: false, reason: "no-webmidi" } : midiSupport();
    const t = typeof location === "undefined" ? null : tabOfSlug(location.hash);
    if (t) this.tab = t;
    this.driver = new Driver(this.marks.tab, { keep: () => this.keepWhy, letGo: () => this.letGo(), tell: () => this.tell() });
    // D2: the real unit's state first: a reload, or a new tab, comes back where that unit may be
    if (this.adopt()) this.tab = "Firmware";
    if (!this.demoOnly && this.support.ok) void this.driver.look();
  }
  /** The record of the real unit (D2), or null. */
  get unitRecord(): UnitRecord | null {
    return this.unitState.get();
  }
  /** Why nothing may reach a real unit now (its record is set, D2), or "". Only for a real unit: the demo runs as it is. */
  get realWait(): string {
    if (this.mode !== "unit") return "";
    const r = this.unitState.get();
    return r ? (r.phase === "after-send" ? REAL_AFTER : REAL_QUIET) : "";
  }
  /** Why the firmware steps outside 5 to 8 wait just now (the real unit's record, or the demo unit's own quiet), or "". */
  get stepsWhy(): string {
    const r = this.unitState.get();
    if (r && this.realCut) return LEAVE_CUT_WHY;
    if (r) return r.phase === "after-send" ? LEAVE_AFTER_WHY : LEAVE_QUIET_WHY;
    return this.isQuiet && !this.fw.afterSend ? LEAVE_DEMO_WHY : "";
  }
  /** The firmware steps where the real unit's record says it may be (a reload, another tab, Disconnect, the demo ended).
   *  Whether there is a record. */
  private adopt(): boolean {
    const r = this.unitState.get();
    if (!r) return false;
    const step = (REC_STEPS.has(r.step) ? r.step : "mode") as FwStep;
    const afterSend = r.phase === "after-send" ? (step === "check" ? "back" : "send") : REC_STEPS.has(this.fw.step) ? this.fw.afterSend : "";
    if (this.fw.step !== step) this.stepFromRecord = true;
    this.fw = { ...this.fw, step, afterSend };
    this.recFollowed = r.since; // followed: from here on the owner reads what they like
    return true;
  }
  /** The record of the real unit follows the firmware steps (not with the demo unit connected: its quiet is its own). Set from
   *  update mode on, whatever else is connected; a send moves it to "after-send", and only a send cut part-way back. */
  private noteUnit() {
    if (this.mode === "demo") return;
    const r = this.unitState.get();
    const phase = r?.phase === "after-send" || (this.fw.afterSend && this.lastSend !== "part") ? "after-send" : "update-mode";
    const step = REC_STEPS.has(this.fw.step) ? this.fw.step : (r?.step ?? "mode");
    if (r && r.phase === phase && r.step === step) return;
    const since = r?.since ?? Date.now();
    this.unitState.set({ phase, step, since });
    if (!r) this.wroteRec = since;
  }
  /** Why this tab won't let another tab take the unit over now (D1), or "". */
  get keepWhy(): string {
    if (this.connecting) return "That tab is connecting your unit just now: try again in a moment.";
    const job = this.running || this.fw.busy;
    if (job) return `That tab is running a job on the unit (${job}): use it until the job has ended.`;
    const r = this.unitState.get();
    if (r?.phase === "after-send" || this.fw.afterSend) return "In that tab the unit may still be in update mode or writing its flash after a firmware send: use that tab, and press Ask the unit there (Firmware, step 8).";
    if (r || this.isQuiet) return "In that tab the unit may be in update mode (Firmware, steps 5 to 8): use that tab, and say there that it isn't in update mode (step 5), or press Ask the unit (step 8).";
    return "";
  }
  /** Another tab took the unit over: this one lets go of it. */
  private letGo() {
    this.notesOff(); // the notes and keys this tab holds are let go on the unit first (nothing runs: keepWhy)
    this.stop();
    this.say("Another tab of this page took your unit over: this tab sends it nothing now.");
  }
  /** "Use this tab instead": the other tab is asked to let go (it refuses while a job or the update-mode wait runs, and this tab
   *  says why); once this tab holds the lock, your unit is connected here. */
  async useThisTab(o: { force?: boolean } = {}): Promise<boolean> {
    if (!o.force && this.askFirst("Using this tab", () => void this.useThisTab({ force: true }))) return false;
    if (!(await this.driver.takeOver())) return false;
    return this.connect({ force: true, then: () => this.tab === "Start" && this.go("Play") });
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  tell() {
    this.syncQuiet();
    if (this.switchAsk) {
      const now = this.jobNow;
      if (now !== this.switchAsk.job) this.switchAsk = { ...this.switchAsk, job: now };
    }
    if (this.owedOff.size && !this.flushing && this.offsGo) this.flushOffs();
    for (const e of [...this.ears]) e();
  }
  /** Another tab. The address and Back are the frame's (the kit's Shell). */
  go(tab: Tab) {
    this.tab = tab;
    this.tell();
    this.catchUp();
  }
  /** The unit went to another program: the knobs show the one before until the sound is read again. That is done when somebody looks at them. */
  soundMoved() {
    this.moved = true;
    if (this.movedAt) clearTimeout(this.movedAt);
    this.movedAt = setTimeout(() => ((this.movedAt = null), this.catchUp()), 150); // the unit takes the new one in; and somebody may be stepping through them
  }
  private catchUp() {
    if (!this.moved || this.movedAt || this.tab !== "Play" || this.mode === "none") return;
    if (this.cantSend) return void (this.movedAt = setTimeout(() => ((this.movedAt = null), this.catchUp()), 500)); // a job has the unit: after it. Nothing goes out for the asking
    this.moved = false;
    void this.readSound();
  }
  /** whether the message coming in now is the port handing back one the page sent */
  /** A job of that kind that broke off in this browser (the tab closed or reloaded, or another unit started, during it), said
   *  until the owner says Understood; and one another tab of the page is running now. */
  seen(what: MarkWhat): Seen {
    return this.marks.seen(MARK_KEYS[what]);
  }
  /** a DSP load broke off */
  get dspBrokeOff(): boolean {
    return !!this.seen("dsp").broke;
  }
  /** a firmware send broke off */
  get fwBrokeOff(): boolean {
    // never while your unit may be writing its flash: these words say to switch it off (fwBrokeOffWaiting has the words then)
    if (this.unitState.get()?.phase === "after-send") return false;
    return !!this.seen("fw").broke;
  }
  /** a send broke off while the record still says your unit may be writing its flash: said without advice to switch off */
  get fwBrokeOffWaiting(): boolean {
    return this.unitState.get()?.phase === "after-send" && !!this.seen("fw").broke;
  }
  /** a store broke off: which slot or bank, and how far it got */
  get storeBrokeOff(): Mark | null {
    return this.seen("store").broke;
  }
  get echoing() {
    return this.echoIn;
  }
  get linked() {
    return this.session?.status.phase === "ready" && !!this.build;
  }
  /** Why a panel control does nothing just now (brass1 running doesn't read it), or "". */
  ignored(id: string): string {
    if (this.dsp.running !== "brass1" && this.dsp.running !== "brass1-alone") return "";
    const what = BRASS1_IGNORES[id] ?? ((id === "lfoSpeed" || id === "lfoDelay") && this.selection.lfo === 1 ? BRASS1_LFO2 : "");
    return what ? `brass1 runs, and doesn't read ${what}` : "";
  }
  get selection(): Selection {
    return { osc: this.sw("oscSelect"), lfo: this.sw("lfoSelect"), pwm: this.sw("pwmSource"), src: this.sw("source") };
  }
  sw(key: string) {
    return this.switches.get(key) ?? (key.startsWith("octave") ? 1 : 0);
  }
  valueOf(k: KnobDef): number | null {
    return this.values.get(k.key(this.selection)) ?? null;
  }
  switchValue(id: string): number | null {
    const d = SWITCHES.find((s) => s.id === id);
    if (!d) return null;
    if (this.mode === "demo" && this.unit) return this.unit.sw(switchKey(d, this.unit.selection));
    return this.switches.get(switchKey(d, this.selection)) ?? null;
  }

  // ---- connecting

  /** A long job of this page (`Session.job`, a long Sounds job, a firmware send) holding the unit, in words, or null: not the
   *  after-send wait, whose reason is a long job's too (so that the tab asks before closing). */
  get jobHolds(): string | null {
    const j = this.session?.busy.holds("job") ?? null;
    return j === QUIET_AFTER || j === QUIET ? null : j;
  }
  /** What runs on the unit now, in words, or "": a long job, a DSP job, a firmware send, or a Sounds job (a read, a choice, a
   *  sound tried). */
  get running(): string {
    if (!this.session) return "";
    return this.jobHolds ?? (this.dsp.busy ? "a DSP job" : this.fw.busy === "sending" ? "sending the firmware" : this.sounds.busy);
  }
  /** Whether the switch question names only the update-mode wait (nothing else runs). */
  get waiting(): boolean {
    return !!this.jobNow && !this.running;
  }
  /** What a new session would cut off now, in words, or "": what runs, or the update-mode wait (steps 5 to 7, and step 8
   *  until Ask the unit after a send). */
  get jobNow(): string {
    if (!this.session) return "";
    return this.running || (this.fw.afterSend ? WAIT_WORDS : this.isQuiet ? QUIET_WORDS : "");
  }
  /** Ask first, in the page, when a new session would cut off a job; `go` runs once the owner says so. True if it asked. */
  private askFirst(what: string, go: () => void): boolean {
    const job = this.jobNow;
    if (!job) return false;
    // the words follow what runs (tell); the owner's answer holds only for the job it named: another one is asked about first
    const answer = (seen: string) => {
      const now = this.jobNow;
      if (now && now !== seen) {
        if (this.switchAsk) this.switchAsk = { ...this.switchAsk, job: now };
        return this.tell();
      }
      this.switchAsk = null;
      go();
    };
    this.switchAsk = { job, what, go: answer };
    this.tell();
    return true;
  }
  cancelSwitch() {
    this.switchAsk = null;
    this.tell();
  }
  /** The demo unit, with sound; `firmware`: what it starts with (stock, for the firmware steps). While a job runs it asks
   *  first (`force`: the owner said go on). It runs in any tab (it opens no port), and never touches the real unit's record. */
  startDemo(firmware: Firmware = "3.0.05", o: { force?: boolean; then?: () => void } = {}) {
    if (!o.force && this.askFirst(STARTING_DEMO, () => this.startDemo(firmware, { ...o, force: true }))) return false;
    // a real unit's record is never dropped here (D2): the demo unit's own steps and quiet end with it (stop)
    const wasStep = this.fw.step, wasDemo = this.mode === "demo", fromRecord = this.stepFromRecord;
    this.stop();
    // your unit's record before a send doesn't put the demo unit in update mode: it starts on the step the owner was reading,
    // or at the start where the steps only show where your unit may be (a reload, another tab)
    if (!wasDemo && this.unitState.get()?.phase === "update-mode" && !this.fw.afterSend) {
      this.fw = { ...this.fw, step: fromRecord ? "for-me" : wasStep, error: "" };
      this.stepFromRecord = false;
    }
    const u = new DemoUnit(firmware);
    try {
      u.sound = Synth.make();
    } catch {
      u.sound = null;
    }
    u.start();
    this.unit = u;
    this.mode = "demo";
    this.offs.push(u.onChange(() => this.fromDemo()));
    this.link(u);
    this.session?.recheck();
    this.tell();
    o.then?.();
    return true;
  }
  /** Only on the owner's click: the browser may ask for MIDI permission. While a job runs it asks first (`force`: the owner
   *  said go on). Only the tab holding the driver lock opens ports (D1); its first act is to read the real unit's record
   *  (D2). Whether a session was started. */
  async connect(o: { force?: boolean; then?: () => void } = {}): Promise<boolean> {
    if (!o.force && this.askFirst("Connecting your unit", () => void this.connect({ ...o, force: true }))) return false;
    if (!this.support.ok) {
      this.message = noMidi(this.support);
      this.tell();
      return false;
    }
    // D1: another tab of the page drives the unit: no port here ("Use this tab instead")
    if (!(await this.driver.take())) return false;
    let access;
    this.connecting = true;
    try {
      access = await requestMidi();
    } catch {
      if (this.mode !== "unit") this.driver.release();
      this.message = "The browser did not allow MIDI. Allow it for this page (the icon by the address) and try again.";
      this.tell();
      return false;
    } finally {
      this.connecting = false;
    }
    // D1: the lock must still be this tab's once the browser has answered, or no port is opened here
    if (!this.driver.held) {
      this.message = "Another tab of this page has your unit now: this tab opens no MIDI port.";
      this.tell();
      return false;
    }
    this.stop({ keepDriver: true });
    this.adopt(); // D2, before any port opens
    const ports = new MidiPorts(access);
    this.ports = ports;
    this.mode = "unit";
    this.unitState.markRealSeen();
    // connected at steps 5 to 7: the unit may be in update mode already, so its record comes before the first message
    if (this.tab === "Firmware" && QUIET_STEPS.has(this.fw.step)) this.noteUnit();
    this.link(ports.port);
    const s = this.session;
    this.offs.push(
      ports.watch((link, back) => {
        if (link !== "open") s?.unplugged();
        if (back) s?.recheck();
        this.tell();
      }),
    );
    if (ports.link === "open") s?.recheck();
    else s?.unplugged();
    o.then?.();
    if (this.unitState.get()) this.tab = "Firmware"; // where your unit may be
    this.tell();
    return true;
  }

  private link(port: Port) {
    // the outcome of a send belongs to the kind of unit it went to: never beside the other's
    if (this.lastSendDemo !== null && this.lastSendDemo !== (this.mode === "demo") && this.fw.result) this.fw = { ...this.fw, result: "", error: "", done: 0, total: 0, msLeft: 0 };
    if (this.lastSendDemo !== (this.mode === "demo")) (this.cutAt = null), (this.whole = false);
    this.echoes.reset();
    const tapped = tap(port, (d, m) => {
      if (d === "out") this.echoes.out(m);
      else this.echoIn = this.echoes.take(m);
      this.log.add(d, m);
    });
    this.fwPort = tapped;
    // D2: whatever any path sends goes through the gate, which lets nothing reach a real unit while its record is set
    const gated: Port = {
      get name() {
        return tapped.name;
      },
      send: (m, at) => {
        if (this.realWait) return;
        tapped.send(m, at);
      },
      listen: (fn) => tapped.listen(fn),
      close: () => tapped.close(),
    };
    const s = new Session(gated, { message: ping.message, match: (m) => this.pinged(m) }, TIMEOUT_MS, undefined, { ownOnly: true }); // a unit in update mode must hear nothing but the file
    this.session = s;
    this.keys = new Keys(s, {
      down: (x, c) => this.keyJob(x, c, true),
      up: (x, c) => this.keyJob(x, c, false),
      upAtOnce: (c) => (this.linked && !this.realWait ? (s.port.send(keyEvent(c, false)), true) : false),
      name: keyName,
    }, keyRules({ holdMs: 8000 }));
    this.offs.push(this.keys.subscribe(() => this.tell()));
    this.offs.push(s.port.listen((m) => this.heard(m)));
    this.offs.push(s.port.listen((m) => this.sounds.heard(m)));
    let was = s.status.phase;
    this.offs.push(
      s.subscribe((now) => {
        if (now.phase === "silent" && was !== "silent") this.silentSince = Date.now();
        if (now.phase === "ready") this.silentSince = null;
        if (now.phase === "ready" && was !== "ready" && this.build) void this.readSound();
        // a port recheck during a DSP job (the same port back) is not a new unit: the job's result stays (D4)
        if (now.phase !== "ready" && was === "ready" && this.dsp.busy) this.dspKept = true;
        if (now.phase === "ready" && was !== "ready" && !this.dsp.busy) {
          if (this.dspKept) this.dspKept = false;
          else this.dsp = { ...this.dsp, running: "unknown", result: "", error: "", safe: false }; // power cycled, or another unit: no old result beside "unknown"
        }
        if (now.phase !== "ready") this.panel = null;
        was = now.phase;
        this.tell();
      }),
    );
    this.quietEnd = null;
    // the demo unit started from the update-mode steps keeps its own quiet there (one started elsewhere is fresh, not in
    // update mode); a real unit's comes from its record: before the first read
    if (this.mode === "demo") this.demoQuiet = this.tab === "Firmware" && this.quietFor(this.fw.step);
    this.syncQuiet();
    this.poller = new Poller(s, [{ every: 1, job: (x) => this.readPanel(x) }], {
      gapMs: POLL_GAP_MS, retryMs: 1000,
      paused: () => (typeof document !== "undefined" && document.hidden) || (!!this.ports && this.ports.link !== "open") || !!this.realWait,
    });
    this.offs.push(guardJobs(s));
  }
  /** The jobs other tabs of the page are running now, in words (their marks are live): said, not waited for (D1: only one tab
   *  has a real unit). */
  get jobsElsewhere(): string[] {
    return (["dsp", "fw", "store"] as const).filter((w) => this.seen(w).elsewhere).map((w) => JOB_WORDS[w]);
  }
  /** A job another tab runs on your unit now, in words, or "": update mode waits until it has ended. */
  private get realJobElsewhere(): string {
    const w = (["dsp", "fw", "store"] as const).find((k) => this.seen(k).elsewhere?.real);
    return w ? JOB_WORDS[w] : "";
  }
  private pinged(m: Uint8Array) {
    const r = ping.match(m);
    if (!r) return undefined;
    this.version = r.version;
    this.build = buildOf(r.version);
    return r;
  }
  /** The regular read: the display and lights, when the build has the panel op. Otherwise only a ping (it keeps the line checked). */
  private async readPanel(x: Exchange) {
    if (!this.build?.panel) {
      await x(ping.message, (m) => this.pinged(m));
      return this.tell();
    }
    const r = await x(request7(), replyTo<Extract<Reply, { op: 7 }>>(OP.panel));
    if (r.op === 7) {
      this.panel = r.panel;
      this.panelAt = Date.now();
      this.tell();
    }
  }
  /** After our firmware answered: the globals (the channels) and the current sound (what the knobs show). */
  async readSound() {
    const s = this.session, v = this.version;
    if (!s || !v) return;
    try {
      const g = await s.run((x) => x(dumpRequest(DUMP.askGlobals, v), (m) => (this.echoIn ? undefined : dumpData(m, DUMP.globals)), 2500));
      if (g) this.takeGlobals(g);
      let asked = 0;
      const d = await s.run((x) => ((asked = Date.now()), x(dumpRequest(DUMP.askSound, v), (m) => (this.echoIn ? undefined : dumpData(m, DUMP.sound)), 2500)));
      if (d) this.takeSound(d, asked);
    } catch {
      /* not answered: the knobs stay "not read" */
    }
    this.tell();
  }
  /** The current sound's bytes: what the knobs show. `asked`: when they were asked for; a knob turned here since then is newer than they are. */
  takeSound(d: Uint8Array, asked = Infinity) {
    const newer = (key: string) => (this.setAt.get(key) ?? 0) >= asked;
    const guesses = new Map([...this.guessed.values()].map((g) => [g.key, g]));
    for (const [key, at] of PROGRAM_BYTES) {
      const v = d[at] ?? 0, g = guesses.get(key);
      if (g) (g.value = v), (g.from = "dump"); // if the unit then says that it was another one: this stands there
      if (!newer(key === "cc72" || key === "cc73" ? "mix12" : key)) this.setValue(key, v, "dump");
    }
    if (!newer("mix12")) this.setValue("mix12", this.mixPlace(d[37] ?? 0, d[38] ?? 0), "dump");
  }
  /** Where the osc 1 / 2 knob stands for two levels: where it is, if they are what that gives (two places give both full). */
  private mixPlace(a: number, b: number): number {
    const at = this.values.get("mix12");
    return at !== undefined && mix12(at).join() === [a, b].join() ? at : mixFromLevels(a, b);
  }
  /** A knob's value in words. The mix from its two levels: a stored sound can have some that the knob can't make. */
  sayOf(k: KnobDef): string {
    const a = this.values.get("cc72"), b = this.values.get("cc73");
    return k.id === "mix12" && a !== undefined && b !== undefined ? mixWords(a, b) : k.say(this.valueOf(k) ?? 0);
  }
  /** The globals: the Rx channel (where notes, CCs and program changes go) and the Tx channel (where the unit's come from). */
  takeGlobals(g: Uint8Array) {
    const rx = (g[GLOBAL.rx] ?? 0) + 1;
    if (rx !== this.channel) this.setChannel(rx);
    this.txChannel = (g[GLOBAL.tx] ?? 0) + 1;
  }
  /** A file the page made, handed to the browser to save (nothing leaves the browser). Whether the download could be started
   *  (false: no document here, or the browser refused; the file stays offered in the list). */
  download(name: string, data: Uint8Array): boolean {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return false;
    try {
      const url = URL.createObjectURL(new Blob([data as unknown as BlobPart], { type: "application/octet-stream" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return true;
    } catch {
      return false;
    }
  }

  // ---- what the unit sends by itself

  private heard(m: Uint8Array) {
    if (this.echoIn) return; // our own message, handed back by the port
    const st = m[0] ?? 0;
    if ((st & 0xf0) !== 0xb0) return;
    const ch = (st & 15) + 1;
    if (ch !== (this.txChannel ?? this.channel)) return;
    const n = m[1] ?? 0, v = m[2] ?? 0;
    let key: string;
    if (n === 98) return void (this.nrpnIn = v);
    if (n === 6 && this.nrpnIn !== null) key = `n${this.nrpnIn}`;
    else key = `cc${n}`;
    const held = Date.now() - (this.setAt.get(n === 72 || n === 73 ? "mix12" : key) ?? 0) < HOLD_MS; // just set from here: what comes is older, or the same
    if (!held) this.setValue(key, v, "unit");
    // one knob for two LFOs, three oscillators or three sources: which one it sets is known only by what it sends, and the page shows that one
    const from = sentBy.get(key as Key);
    if (from) {
      const { osc, lfo, pwm, src } = from.at;
      for (const [name, at] of [["oscSelect", osc], ["lfoSelect", lfo], ["pwmSource", pwm], ["source", src]] as const) if (at !== undefined) this.switches.set(name, at);
      // turned from the page before that was known: what the page took it for has not moved
      const was = this.guessed.get(from.id);
      if (was && was.key !== key) was.value === undefined ? (this.values.delete(was.key), this.origin.delete(was.key)) : this.setValue(was.key, was.value, was.from);
      this.guessed.delete(from.id);
    }
    if (held) return this.tell();
    if (n === 72 || n === 73) this.setValue("mix12", this.mixPlace(this.values.get("cc72") ?? 0, this.values.get("cc73") ?? 0), "unit");
    const k = KNOBS.find((x) => x.key(this.selection) === key) ?? (n === 72 || n === 73 ? KNOBS.find((x) => x.id === "mix12") : undefined);
    if (k) this.touch(k, "unit");
    this.tell();
  }
  /** The demo unit's switches are the model's: the page shows them as the unit has them. */
  private fromDemo() {
    const u = this.unit;
    if (u) for (const [k, v] of u.switches) this.switches.set(k, v);
    this.tell();
  }
  private setValue(key: string, v: number, from: "dump" | "unit" | "page") {
    this.values.set(key, v);
    this.origin.set(key, from);
  }
  private touch(k: KnobDef, by: Who) {
    const v = this.valueOf(k) ?? 0;
    this.touched = { label: k.label, value: v, words: this.sayOf(k), print: k.print(this.selection), by, at: Date.now() };
  }

  // ---- actions from the page

  /** Why the page's controls can't reach the unit just now, or "". */
  get cantSend(): string {
    if (this.mode === "none") return "Connect a unit or start the demo unit first.";
    if (this.realWait) return this.realWait;
    if (!this.linked) {
      if (this.build === null && this.version) return "This build of the firmware isn't one the page knows.";
      if (this.isQuiet) return "The page sends nothing while the unit may be in update mode (Firmware, steps 5 to 7).";
      if (this.session?.status.phase === "checking") return "Asking the unit…";
      return "The unit doesn't answer the page, so nothing is sent: notes, knobs and keys need OS 3.0.05 on it (Novation's OS never answers; see the Firmware tab). With 3.0.05 on it, check both cables and the ports.";
    }
    return this.session?.busy.holds("controls") ?? "";
  }
  /** A knob from the page: the value moves only if it can go to the unit; otherwise the page says why, and nothing moves. */
  turn(k: KnobDef, value: number) {
    const why = this.cantSend;
    if (why) return void (this.message !== why && this.say(why));
    const v = Math.max(k.part?.lo ?? 0, Math.min(k.part?.hi ?? 127, Math.round(value)));
    const key = k.key(this.selection), asKnob = this.knobsBy === "knob" && !!this.build?.panel;
    if (asKnob && k.follows && !this.guessed.has(k.id)) this.guessed.set(k.id, { key, value: this.values.get(key), from: this.origin.get(key) ?? "dump" });
    this.setValue(key, v, "page");
    if (k.id === "mix12") mix12(v).forEach((l, i) => this.setValue(`cc${72 + i}`, l, "page"));
    this.setAt.set(key, Date.now());
    this.touch(k, "page");
    this.tell();
    const s = this.session;
    if (!s) return;
    if (asKnob) {
      s.run((x) => x(knobReading(k.slot, k.part?.at(v) ?? v), replyTo(OP.knob)), { key: `knob${k.slot}`, control: true }).catch(this.oops);
    } else {
      const ch = this.channel;
      const msgs = key === "mix12" ? mix12(v).map((l, i) => cc(ch, 72 + i, l)) : key.startsWith("n") ? nrpn(ch, Number(key.slice(1)), v) : [cc(ch, Number(key.slice(2)), v)];
      for (const m of msgs) s.port.send(m);
    }
  }
  /** A switch: on the demo unit it moves; a real unit's switches can't be moved from the page yet (their events aren't traced). */
  flip(id: string, position: number) {
    if (this.mode === "demo" && this.unit) this.unit.setSwitch(id, position);
  }
  private async keyJob(x: Exchange, code: number, down: boolean) {
    const r = await x(keyEvent(code, down), replyTo(OP.keys));
    if (r?.op === "refused") throw new Refused(`The unit refused the key: ${r.why}`);
    return r;
  }
  /** A key of the drawn panel. Nothing is asked for (no down, so no up either) while the page can't send. */
  keyDown(code: number) {
    const why = this.cantSend;
    if (why) return this.say(why);
    if (!this.build?.panel) return this.say("This build has no way to press the unit's keys from the page.");
    this.keys?.down(code);
  }
  keyUp(code: number) {
    this.keys?.up(code);
  }
  playNote(note: number) {
    const s = this.session;
    if (!s || this.cantSend || this.notes.has(note)) return;
    this.notes.add(note);
    s.port.send(noteOn(this.channel, note, this.velocity));
    this.tell();
  }
  /** A note let go: its note-off goes out only while nothing holds the unit; otherwise it is owed until what holds it has
   *  ended (as Notes off's are). */
  endNote(note: number) {
    const s = this.session;
    if (!this.notes.delete(note) || !s) return;
    if (this.offsGo) s.port.send(noteOff(this.channel, note));
    else if (this.heldBy && s.status.phase !== "closed" && s.status.phase !== "unplugged") this.oweOffs(this.channel, [note]);
    this.tell();
  }
  /** A job (a Sounds job) or the update-mode quiet begins: the page's notes are let go here, and the unit's note-offs owed
   *  until it has ended. Nothing is sent now. */
  notesOffHere() {
    const s = this.session;
    if (s && this.notes.size && s.status.phase !== "closed" && s.status.phase !== "unplugged") this.oweOffs(this.channel, this.notes);
    this.notes.clear();
    this.unit?.sound?.allOff(this.unit);
  }
  /** Whether note-offs may go out now: our firmware answers, the page isn't quiet, and no job holds the unit. */
  private get offsGo(): boolean {
    const s = this.session;
    return !!s && this.linked && !this.quietEnd && !this.realWait && !this.fw.busy && !this.dsp.busy && !this.sounds.busy && !s.busy.holds("controls") && !s.busy.holds("job");
  }
  /** What holds the unit just now (a job, the update-mode quiet, another tab), in words, or "". */
  private get heldBy(): string {
    const s = this.session;
    if (!s) return "";
    if (this.quietEnd || this.realWait) return "the update-mode wait (Firmware, step 8's Ask the unit)";
    if (this.fw.busy === "sending") return "the firmware send";
    if (this.dsp.busy) return this.dsp.busy === "load" ? "the brass1 load" : "going back to the stock sound";
    if (this.sounds.busy) return this.sounds.busy;
    return s.busy.holds("job") ?? s.busy.holds("controls") ?? (this.fw.busy ? this.fw.busy : "");
  }
  /** Note-offs and CC 123 on `ch`, owed until the job holding the unit has ended. */
  private oweOffs(ch: number, notes: Iterable<number>) {
    const owed = this.owedOff.get(ch) ?? new Set<number>();
    for (const n of notes) owed.add(n);
    this.owedOff.set(ch, owed);
  }
  private flushOffs() {
    const s = this.session;
    if (!s) return;
    this.flushing = true;
    try {
      for (const [ch, notes] of this.owedOff) {
        for (const n of notes) s.port.send(noteOff(ch, n));
        s.port.send(allNotesOff(ch));
      }
      this.owedOff.clear();
    } finally {
      this.flushing = false;
    }
  }
  /** Notes off: every note the page holds let go, every held key let go, and CC 123 (all notes off) on the channel, while our
   *  firmware answers and no job holds the unit. While a job (or the update-mode wait) holds it, they are let go here, and the
   *  unit's go out when it has ended; on a unit that doesn't answer, here only. */
  notesOff() {
    const s = this.session;
    this.keys?.releaseAll(); // the ups wait while a job holds the unit (keys.ts)
    if (s && this.offsGo) {
      for (const n of this.notes) s.port.send(noteOff(this.channel, n));
      s.port.send(allNotesOff(this.channel));
    } else if (s && this.heldBy && s.status.phase !== "closed" && s.status.phase !== "unplugged") {
      this.oweOffs(this.channel, this.notes);
      this.say(`Let go here. The unit's notes are released when ${this.heldBy} has ended.`);
    }
    this.notes.clear();
    this.unit?.sound?.allOff(this.unit);
    this.tell();
  }
  /** The window lost the keyboard: the notes the page itself started are let go. They go out (note-offs, no CC 123) only
   *  while our firmware answers and no job holds the controls; otherwise they are let go here only (a job's own Notes off
   *  came before it, and nothing else may go out by itself). */
  blurOff() {
    const s = this.session;
    if (s && this.offsGo) {
      this.keys?.releaseAll();
      for (const n of this.notes) s.port.send(noteOff(this.channel, n));
    }
    this.notes.clear();
    this.unit?.sound?.allOff(this.unit);
    this.tell();
  }
  /** The channel notes and CCs go to. While a job holds the unit only the page's channel changes: nothing is sent, and the
   *  notes held on the old one are let go when it has ended. */
  setChannel(ch: number) {
    if (ch < 1 || ch > 16) return;
    if (ch === this.channel) return;
    const s = this.session;
    // notes held on the old channel are let go there; with none held nothing is sent (a fresh page, its channel read from the unit)
    if (s && this.offsGo && this.notes.size) this.notesOff();
    else {
      if (s && this.heldBy && this.notes.size) this.oweOffs(this.channel, this.notes);
      this.notes.clear();
      this.unit?.sound?.allOff(this.unit);
    }
    this.channel = ch;
    try {
      localStorage.setItem("astatdsp:channel", String(ch));
    } catch {
      /* not kept: chosen again next time */
    }
    this.tell();
  }

  // ---- the firmware steps (W3, W4)

  get gapMs() {
    return this.mode === "demo" ? DEMO_GAP_MS : FIRMWARE_GAP_MS;
  }
  /** A firmware step, unless `fwStepWhy` refuses it (then the page says why). Whether the step was taken. Reaching update
   *  mode sets the real unit's record (D2) whatever is connected, unless the demo unit is: then the quiet is the demo's own. */
  fwGo(step: FwStep): boolean {
    const why = this.fwStepWhy(step);
    if (why) return (this.say(why), false);
    this.fw = { ...this.fw, step, error: "" };
    this.stepFromRecord = false;
    const q = this.quietFor(step);
    if (this.mode === "demo") this.demoQuiet ||= q; // read elsewhere, the quiet stays: it ends by the owner's word or Ask the unit
    else if (q) this.noteUnit();
    this.tell();
    return true;
  }
  /** Whether the page stays quiet at `step`: steps 5 to 7; step 8 after a send, or while quiet already, until Ask the unit;
   *  Nothing happens? while quiet already (its help is read without ending the wait). */
  private quietFor(step: FwStep): boolean {
    const held = !!this.fw.afterSend || (this.mode === "demo" ? this.demoQuiet : !!this.unitState.get());
    return QUIET_STEPS.has(step) || ((step === "check" || step === "trouble") && held);
  }
  /** Why going to `step` now is refused, or "". Every step can be read whatever the record or the quiet says: only what
   *  would send waits (the gate, the quiet, cantSend). While the firmware is sent: only the Send step (its progress and Stop
   *  stay in sight). After a send, step 8 only by It is back on. Update mode is not begun while a job runs, here or on your
   *  unit in another tab. */
  fwStepWhy(step: FwStep): string {
    if (this.fw.busy === "sending") return step === "send" ? "" : "Not while the firmware is sent: Stop it first, or wait until it has ended.";
    if (this.fw.busy === "asking" && step !== this.fw.step) return "Not now: the page is asking the unit. It takes a few seconds.";
    if (this.fw.busy && this.isQuiet && !QUIET_STEPS.has(step)) return `Not now: ${this.fw.busy}`;
    const rec = this.unitState.get();
    const after = this.fw.afterSend;
    if (after === "send" && step === "check") return "Press \"It is back on\" in step 7 once the unit has restarted.";
    if (this.quietFor(step) && !this.isQuiet && !rec) {
      // D2: with the storage refusing, a record set here would never reach the tab that has your unit
      if (this.mode !== "demo" && !this.driver.held && !this.unitState.writable()) return "Not before your unit is connected in this tab: this browser won't keep the page's notes, so another tab with your unit would not know it is in update mode. Press Connect here first (or begin update mode in the tab that has your unit).";
      const job = this.running;
      if (job) return `Not now: ${job}. Update mode waits until it has ended.`;
      const other = this.mode === "demo" ? "" : this.realJobElsewhere;
      if (other) return `Not now: another tab of this page is running ${other} on your unit. Update mode waits until it has ended.`;
    }
    return "";
  }
  /** Whether going to `step` now is refused (`fwStepWhy`). */
  fwStepRefused(step: FwStep): boolean {
    return !!this.fwStepWhy(step);
  }
  /** Step 7's It is back on: the owner says the unit has restarted; also at step 6 after a send that didn't go through, which wrote nothing. Step 8 then,
   *  still quiet until Ask the unit. */
  backOn(): boolean {
    if (!(this.fw.step === "restart" || (this.fw.step === "send" && ["stopped", "failed"].includes(this.fw.result))) || this.fw.busy) return false;
    this.cutAt = this.cut ? { demo: this.mode === "demo", since: this.mode === "demo" ? null : this.cutSince } : null;
    this.fw = { ...this.fw, step: "check", error: "", afterSend: this.fw.afterSend ? "back" : "" };
    if (this.mode === "demo") this.demoQuiet = this.quietFor("check");
    else this.noteUnit();
    this.tell();
    return true;
  }
  /** Whether the page may offer to forget your unit's record, as a question the owner answers (whether they only read the
   *  steps): the record is an update-mode one (an after-send record is written only for a real unit's send, so it is never
   *  offered), no trace of a real unit is in this browser (`realSeen`, driver.ts), none is connected now (here or in another
   *  tab), this tab didn't make it just now (the owner following the steps live isn't asked), and the steps are on one that
   *  only reads (1 to 4 or Going back: never at 5 to 8, where the owner may be in the middle of an update). Opening step 5, 6
   *  or 7 with no unit connected leaves such a record. */
  get canForgetRecord(): boolean {
    const rec = this.unitState.get();
    return !!rec && rec.phase === "update-mode" && FORGET_STEPS.has(this.fw.step) && rec.since !== this.wroteRec && this.mode !== "unit" && !this.driver.blocked && !this.fw.busy && !this.unitState.realSeen();
  }
  /** The owner answers that they only read the steps (their unit was never put in update mode by them): the record goes, and the steps go back to the start. */
  forgetRecord(): boolean {
    if (!this.canForgetRecord) return false;
    this.unitState.clear();
    this.recFollowed = null;
    this.stepFromRecord = false;
    if (this.mode === "none") {
      this.fw = { ...this.fw, step: "for-me", afterSend: "", error: "" };
      this.lastSend = "none";
      this.cutAt = null;
    }
    this.tell();
    return true;
  }
  /** Whether the owner may say the unit isn't in update mode: only at step 5, before anything is sent, about the unit
   *  connected: your unit (its record ends only by your word with it connected in the tab that drives it, D2), or the demo
   *  unit's own quiet (which leaves your unit's record as it is). */
  get canLeaveUpdateMode() {
    if (this.fw.step !== "mode" || this.fw.busy || this.fw.afterSend) return false;
    const rec = this.unitState.get();
    if (this.mode === "unit") return !!rec && rec.phase === "update-mode" && this.driver.held;
    return this.mode === "demo" && this.demoQuiet;
  }
  /** Why the MIDI ports can't be changed just now (a job sends to them), or "". */
  get portsLocked(): string {
    if (this.fw.busy === "sending") return "The ports stay as they are while the firmware is sent.";
    const job = this.running;
    return job ? `The ports stay as they are until this has ended: ${job}.` : "";
  }
  /** The owner says the unit is not in update mode: the firmware steps back to the start, and the page reads the unit again
   *  (a ping first). With your unit connected here, its record ends. */
  notInUpdateMode() {
    if (!this.canLeaveUpdateMode) return false;
    if (this.mode === "unit") this.unitState.clear();
    this.demoQuiet = false;
    this.lastSend = "none";
    // the demo unit's word: your unit's record, if set, keeps the steps at 5 to 8
    if (this.unitState.get()) this.say("The demo unit isn't in update mode. Your own unit may still be: the page sends it nothing until you say so with it connected.");
    else this.fw = { ...this.fw, step: "for-me", error: "" };
    this.tell(); // the quiet ends (syncQuiet): a ping before anything else
    return true;
  }
  /** Steps 5 to 7, and step 8 after a send: the unit may be in its boot loader, which must hear nothing but the file. Polling
   *  and pings wait until the owner asks the unit (step 8's check). */
  get isQuiet() {
    return this.quietEnd !== null;
  }
  /** The session's quiet follows the unit connected: a real unit's record (D2), or the demo unit's own quiet. A real unit's
   *  ends only once its record has gone, which is only by the owner's word in this tab. */
  private syncQuiet() {
    if (this.syncing) return;
    this.syncing = true;
    try {
      const rec = this.unitState.get();
      // a record new to this tab (another tab reached update mode): this tab's steps go where it says, once; reading other steps after is the owner's choice
      if (rec && rec.since !== this.recFollowed && !REC_STEPS.has(this.fw.step) && !this.fw.busy) {
        this.fw = { ...this.fw, step: (REC_STEPS.has(rec.step) ? rec.step : "mode") as FwStep };
        this.stepFromRecord = true;
      }
      this.recFollowed = rec ? rec.since : null;
      const on = this.mode === "unit" ? !!rec : this.mode === "demo" ? this.demoQuiet : false;
      const job = this.mode === "unit" ? rec?.phase === "after-send" || !!this.fw.afterSend : !!this.fw.afterSend;
      this.quiet(on, job);
    } finally {
      this.syncing = false;
    }
  }
  /** The quiet's reason: the after-send wait's is a long job (the tab asks before closing, the screen stays awake). The keys
   *  the page held are forgotten when the wait begins: the unit restarts into update mode, so there is nothing to let go. */
  private quiet(on: boolean, job: boolean) {
    const s = this.session;
    // a send that was cut off never leads to a flash write: it isn't said then
    const why = job && !this.cut ? QUIET_AFTER : QUIET;
    if (on && s && (!this.quietEnd || this.quietJob !== job || this.quietWhy !== why)) {
      const was = this.quietEnd, wasJob = !!was && this.quietJob;
      this.quietEnd = s.busy.begin(why, { controls: true, polls: true, job });
      this.quietWhy = why;
      this.quietJob = job;
      was?.(); // the new reason first: no moment without one
      if (!was) this.notesOffHere();
      if (job && !wasJob) this.keys?.forget();
    }
    if (!on && this.quietEnd) {
      // the unit may have restarted meanwhile: nothing but a ping until it answers, whatever waited through the quiet
      s?.recheck();
      this.quietEnd();
      this.quietEnd = null;
      this.quietJob = false;
    }
  }
  /** B4: the owner's astat2102.syx made into ours, or (going back) checked and sent as it is. Errors are the maker's words. */
  async chooseFile(name: string, bytes: Uint8Array, stock: boolean) {
    // a new file: the last send's count is not this file's
    const fresh = { error: "", file: null, done: 0, total: 0, msLeft: 0, result: "", refused: null };
    // the demo unit takes only its own made-up file: said as the file is chosen, and nothing is made from it
    if (this.mode === "demo") return ((this.fw = { ...this.fw, ...fresh, busy: "", refused: { name, stock } }), this.tell());
    this.fw = { ...this.fw, ...fresh, busy: "Checking the file…" };
    this.tell();
    try {
      let syx: Uint8Array, sha: string, chosenSha: string;
      if (stock) {
        chosenSha = sha = await checkStock(bytes);
        syx = bytes;
      } else {
        const made = await makeFirmware(bytes);
        (syx = made.syx), (sha = made.resultSha), (chosenSha = made.stockSha);
      }
      this.fw = { ...this.fw, busy: "", file: { name, syx, sha, chosenSha, messages: messagesOf(syx).length, stock, demo: false, version: fileVersion(syx) } };
    } catch (e) {
      this.fw = { ...this.fw, busy: "", error: e instanceof Error ? e.message : String(e) };
    }
    this.tell();
  }
  /** The demo unit's made-up file: OS 3.0.05, or for going back the stock version. */
  chooseDemoFile(stock: boolean) {
    const syx = demoFile(stock ? VERSION.stock : VERSION["3.0.05"]);
    void sha256(syx).then((sha) => {
      this.fw = { ...this.fw, error: "", done: 0, total: 0, msLeft: 0, result: "", refused: null, file: { name: stock ? "demo astat2102.syx" : "demo astat3005.syx", syx, sha, chosenSha: sha, messages: messagesOf(syx).length, stock, demo: true, version: fileVersion(syx) } };
      this.tell();
    });
  }
  /** B5: the file to the unit in update mode, one message every half second; the long job's guards hold meanwhile. To your
   *  unit only from update mode (its record's phase, D2): the one thing that reaches it while the record is set, and that by
   *  its own way past the gate. */
  async sendFile() {
    const f = this.fw.file, s = this.session;
    if (!f || !s) return;
    if (this.fw.busy) return this.fwFail(`Not now: ${this.fw.busy === "asking" ? "the page is asking the unit" : this.fw.busy}`);
    const where = f.stock ? "Going back" : "step 4";
    if (f.demo && this.mode !== "demo") return this.fwFail(`That is the demo unit's made-up file. It is never sent to a real unit: choose your own file in ${where}.`);
    if (!f.demo && this.mode === "demo") return this.fwFail(`The demo unit takes only its own made-up file: "Use the demo unit's made-up file" in ${where}.`);
    if (this.mode === "unit" && this.ports?.link !== "open") return this.fwFail("Choose the MIDI ports first (at the top of the page), with the unit showing SE nd.");
    const rec = this.unitState.get();
    if (this.mode === "unit" && (rec?.phase === "after-send" || this.fw.step !== "send" || !this.driver.held)) return this.fwFail("Not now: your unit may still be writing its flash after the last send. Press It is back on (step 7), then Ask the unit (step 8); then start again from update mode (step 5).");
    const other = s.busy.count > (this.quietEnd ? 1 : 0) ? (s.busy.holds("job") ?? "Another tab of this page is using the unit: close it first.") : null;
    if (other) return this.fwFail(other);
    const out = this.fwPort;
    if (!out) return;
    const end = s.busy.begin("sending the firmware: leave the tab open and the unit on", { job: true });
    const stop = new AbortController();
    this.abortSend = stop;
    const demo = this.mode === "demo";
    // the send's mark, so that one cut off by a closed or reloaded tab is said at the next visit; the wait after it is the
    // real unit's record (D2)
    // a send to your unit supersedes what any tab's earlier send left: its "broke off, nothing written" is not true any more
    if (!demo) this.marks.supersede(FW_KEY);
    this.marks.begin(FW_KEY, { demo, real: !demo });
    this.lastSend = "running";
    this.lastSendDemo = demo;
    this.cutAt = null;
    this.whole = false;
    this.fw = { ...this.fw, busy: "sending", error: "", done: 0, total: f.messages, msLeft: f.messages * this.gapMs, result: "", afterSend: "send" };
    if (demo) this.demoQuiet = true;
    else this.unitState.set({ phase: "after-send", step: "send", since: rec?.since ?? Date.now() });
    this.tell(); // the wait's reason from the first message on
    // the chosen ports: a message the port drops (it went, or another was chosen) cuts the send off, said as that
    // also one that went and came straight back between two messages: what was on its way may be lost
    const ports = this.ports, unsent = ports?.unsent ?? 0, stream = ports?.stream();
    const gone = () => !!ports && (ports.link !== "open" || ports.unsent > unsent || !!stream?.lost()) || this.session !== s;
    /** messages handed to the port, also one it then failed on: the last may have completed the file */
    let given = 0;
    const port: Port = {
      get name() {
        return out.name;
      },
      send: (m, at) => {
        if (gone()) throw new CutOff();
        given++;
        out.send(m, at);
        if (gone()) throw new CutOff();
      },
      listen: (fn) => out.listen(fn),
      close: () => undefined,
    };
    try {
      await sendPaced(port, f.syx, {
        sha: f.sha,
        gapMs: this.gapMs,
        signal: stop.signal,
        onProgress: (done, total, msLeft) => ((this.fw = { ...this.fw, done, total, msLeft }), this.tell()),
      });
      this.lastSend = "whole";
      this.whole = true;
      this.fw = { ...this.fw, busy: "", result: "sent", step: "restart", afterSend: "send" };
      if (this.session === s) this.noteUnit(); // the unit writes its flash now: still nothing until step 8
    } catch (e) {
      const stopped = stop.signal.aborted;
      const cut = e instanceof CutOff;
      this.fw = { ...this.fw, busy: "", result: stopped ? "stopped" : "failed", error: stopped ? "Stopped. A send that stops part-way writes nothing: the unit still has its old OS. Start again from update mode (step 5)."
        : cut ? `The send was cut off after ${this.fw.done} of ${this.fw.total} messages: the MIDI port went (or another was chosen), so the rest could not go out. Nothing is written by a send that stops part-way: switch the unit off, choose the ports again, and start again from update mode (step 5).`
        : `The send broke off: ${e instanceof Error ? e.message : e}. Nothing is written by a send that stops part-way: switch the unit off and start again from update mode (step 5).` };
      if (this.session === s && given >= f.messages) {
        // the port failed on the very last message: the unit may have the whole file, and be writing it
        this.lastSend = "whole";
        this.fw = { ...this.fw, step: "restart", error: "The MIDI port failed at the very last message, so the unit may have the whole file and be writing its flash now. Don't switch it off until it shows tn oF. If it still shows a percentage after half a minute, nothing was written." };
        this.noteUnit();
      } else if (this.session === s) {
        // nothing was written: the unit is in update mode still (or will be again), not writing its flash
        this.lastSend = "part";
        this.cutSince = rec?.since ?? Date.now();
        if (!demo) this.unitState.set({ phase: "update-mode", step: "send", since: this.cutSince });
      }
    } finally {
      this.abortSend = null;
      end();
      // cut off by the page itself going (tab closed or reloaded, another unit started): stop() kept the record of a send cut
      // part-way, and it is said
      if (this.session === s) this.marks.end(FW_KEY);
      this.tell();
    }
  }
  cancelSend() {
    this.abortSend?.abort();
  }
  private fwFail(error: string) {
    this.fw = { ...this.fw, error };
    this.tell();
  }
  /** B6: ask the unit again, after it was switched off and on. With your unit connected in the tab that drives it, this is the
   *  owner's word that ends its record (D2): the ping goes first. Asking the demo unit ends only the demo's own wait. */
  async check() {
    const s = this.session;
    if (!s) return this.fwFail("Connect first: Your unit at the top, or the demo unit.");
    // a job under way would lose the build it reads by (a store, a brass1 load): nothing is asked meanwhile
    const job = this.running;
    if (job) return this.fwFail(`Not now: ${job}. Ask the unit once it has ended.`);
    if (this.mode === "unit" && !this.driver.held) return this.fwFail("Another tab of this page has your unit: ask it there.");
    this.version = this.build = null;
    s.recheck(); // first: the ping leads anything that waited through the quiet
    this.fw = { ...this.fw, afterSend: "" };
    this.lastSend = "none";
    this.demoQuiet = false;
    if (this.mode === "unit") this.unitState.clear();
    this.fw = { ...this.fw, busy: "asking", result: "" };
    const turn = ++this.asked, mine = () => this.asked === turn && this.session === s && this.fw.busy === "asking";
    this.tell(); // the quiet ends (syncQuiet)
    try {
      await s.run(async () => 0);
      if (!mine()) return;
      this.fw = { ...this.fw, busy: "", result: versionWords(this.version) };
    } catch (e) {
      let result = e instanceof NoAnswer ? "no answer" : String(e);
      // Novation's OS never answers our ping: its own globals request says whether it runs (after going back, or after a send that was stopped)
      if (result === "no answer" && mine()) result = (await this.stockVersion(s)) ?? "no answer";
      if (!mine()) return; // another unit, or another question, since
      this.fw = { ...this.fw, busy: "", result };
    }
    this.tell();
  }
  /** Novation's OS: its globals dump carries its version (bytes 9-10 of the message). "stock 11 02", or null. */
  private stockVersion(s: NonNullable<Model["session"]>): Promise<string | null> {
    return new Promise((ok) => {
      const t = setTimeout(() => (off(), ok(null)), 3000);
      const off = s.port.listen((m) => {
        if (!dumpData(m, DUMP.globals)) return;
        clearTimeout(t); off();
        ok(`stock ${(m[9] ?? 0).toString(16).padStart(2, "0")} ${(m[10] ?? 0).toString(16).padStart(2, "0")}`);
      });
      s.port.send(dumpRequest(DUMP.askGlobals, [0x11, 0x02]));
    });
  }
  /** B3: a stock dump to a file. Works on the stock OS too: the owner asks for it. */
  async backup(what: "sound" | "globals"): Promise<Uint8Array | null> {
    const s = this.session;
    if (!s || s.status.phase === "unplugged" || s.status.phase === "closed") return (this.fwFail("Connect first, with the unit running normally."), null);
    if (this.realWait) return (this.fwFail(this.realWait), null);
    const held = s.busy.why ?? (this.sounds.busy || null);
    if (held) return (this.fwFail(`Not now: ${held}. Wait until it has ended, then read the settings.`), null);
    const type = what === "sound" ? DUMP.askSound : DUMP.askGlobals, back = what === "sound" ? DUMP.sound : DUMP.globals;
    // the unit to itself meanwhile, as a Sounds read: no store or load starts alongside, nothing takes its reply
    const end = s.busy.begin(what === "sound" ? "reading the current sound for a backup" : "reading the global settings for a backup", { controls: true, polls: true });
    let got: Uint8Array | null;
    try {
      await s.idle();
      const v = this.version ?? VERSION.stock;
      got = await new Promise<Uint8Array | null>((ok) => {
        const t = setTimeout(() => (off(), ok(null)), 2500);
        const off = s.port.listen((m) => dumpData(m, back) && (clearTimeout(t), off(), ok(m.slice())));
        s.port.send(dumpRequest(type, v));
      });
    } finally {
      end();
    }
    if (!got) this.fwFail(`No answer to the request for the ${what === "sound" ? "current sound" : "global settings"}. Is the unit running normally (not in update mode), with both cables in?`);
    return got;
  }

  // ---- a DSP program of ours (3.0.05: ops 0D, 09, 0E, 0C)

  /** Why the Voices tab can't load or go back just now, or "". W12: only OS 3.0.05 has the staging op. */
  get dspWhy(): string {
    if (this.mode === "none") return "Connect a unit or start the demo unit first.";
    if (this.realWait) return this.realWait;
    if (!this.linked) return this.build === null && this.version ? "This build of the firmware isn't one the page knows, so it offers nothing here." : this.session?.status.phase === "checking" ? "Asking the unit…" : NEEDS_3005;
    if (!this.build?.staging) return `${this.build?.name ?? "This build"} can't take a DSP program from this page: that needs OS 3.0.05 (its staging op). Put 3.0.05 on it on the Firmware tab.`;
    if (this.dsp.busy) return "";
    return this.session?.busy.holds("controls") ?? "";
  }
  private dspSet(p: Partial<DspJob>) {
    this.dsp = { ...this.dsp, ...p };
    this.tell();
  }
  /** brass1 into the DSP: the blob staged by op 0D in pieces of 128 bytes (each reply's sum checked), op 09 with a fresh nonce,
   *  then op 0E 1 so the stock code (the panel, keys and MIDI) plays it. A long job: the unit to itself, the screen awake, a
   *  question before the tab closes. */
  async loadBrass1() {
    const s = this.session;
    if (!s || this.dspWhy || this.dsp.busy) return;
    const nonce = randomNonce();
    const blob = stageBlob(BRASS1.load, BRASS1.words, [["y", EXP_ADDR, expTable()]], nonce);
    if (STAGING.from + blob.length > STAGING.to) return this.dspSet({ error: "brass1 does not fit in the staging RAM (a fault of this page)." });
    const pieces = Math.ceil(blob.length / STAGE_PIECE);
    this.notesOff();
    this.dspSet({ busy: "load", step: "Sending brass1 to the unit's memory…", done: 0, total: pieces, error: "", safe: false, result: "" });
    let sent09 = false;
    this.marks.begin(DSP_KEY, { real: this.mode === "unit" });
    try {
      await s.job("loading brass1 into the DSP: leave the tab open and the unit on", async (x) => {
        for (let i = 0; i < pieces; i++) {
          const at = i * STAGE_PIECE, piece = blob.subarray(at, at + STAGE_PIECE);
          const r = await x(stagePiece(STAGING.from + at, piece), replyTo<Extract<Reply, { op: 0x0d }>>(OP.stage));
          if (r.op === "refused") throw new DspStop(OP.stage, r.code, `The unit refused a piece of the program: ${dspRefusal(OP.stage, r.code)}.`);
          if (r.sum !== pieceSum(piece)) throw new DspStop(OP.stage, null, `A piece came back wrong (piece ${i + 1}: the unit's sum ${r.sum}, the page's ${pieceSum(piece)}). Nothing was loaded: try again; if it happens again, check the cable.`);
          this.dspSet({ done: i + 1 });
        }
        this.dspSet({ step: "Loading it into the DSP…" });
        sent09 = true;
        const l = await x(loadRequest(STAGING.from, blob.length, nonce), replyTo<Extract<Reply, { op: 9 }>>(OP.load), DSP_TIMEOUT_MS);
        if (l.op === "refused") throw new DspStop(OP.load, l.code, `The unit did not load it: ${dspRefusal(OP.load, l.code)}.`);
        this.dspSet({ running: "brass1-alone", step: "Letting the panel, keys and MIDI play it…" });
        const g = await x(gateRequest(true), replyTo<Extract<Reply, { op: 0x0e }>>(OP.gate));
        if (g.op === "refused") throw new DspStop(OP.gate, g.code, `brass1 is loaded, but the panel can't play it yet: ${dspRefusal(OP.gate, g.code)}.`);
      });
      this.dspSet({ busy: "", step: "", running: "brass1", result: "brass1 runs. Play it on the Play tab, from the unit's keys or over MIDI; \"Back to the stock sound\" ends it." });
    } catch (e) {
      if (this.session !== s) return; // cut off by another session or the tab going: that session's state is not this one's
      const code = e instanceof DspStop ? e.code : null;
      const op = e instanceof DspStop ? e.op : null;
      let running = this.dsp.running;
      // on 3.0.05 op 09 closes a gate 0E opened BEFORE its own checks (mon.s x_load): a refused load with brass1 playing
      // leaves brass1 running with the panel no longer reaching it (R14 review)
      const closedIt = op === OP.load && code !== null && code !== 7 && code !== 8 && running === "brass1";
      if (closedIt) running = "brass1-alone";
      if (op === OP.load && code === 7) running = "none";
      else if (op === OP.load && code === 8) running = "unknown";
      else if (op === OP.gate) running = code === 7 ? "none" : "brass1-alone";
      else if (sent09 && !(e instanceof DspStop)) running = "unknown"; // no answer, or the page was stopped, after 09 went out
      const words = e instanceof DspStop ? e.message + (closedIt ? " brass1 still runs, but the panel, keys and MIDI no longer reach it: \"Back to the stock sound\" or loading again puts that right." : "") : e instanceof NoAnswer ? (sent09 ? "The unit did not answer the load." : "The unit stopped answering while the program was sent. Nothing was loaded.") : e instanceof Refused ? `Not sent: ${e.why}` : `It broke off: ${e instanceof Error ? e.message : e}.`;
      // a refusal of 09 for 02/03/05/06 comes before the unit changes anything
      const unchanged = op === OP.load && code !== null && code !== 7 && code !== 8 && !closedIt;
      this.dspSet({ busy: "", step: "", running, error: words, safe: sent09 && !unchanged });
    } finally {
      // cut off by the page itself going (tab closed or reloaded, another unit started): stop() kept the record, and it is said
      if (this.session === s) this.marks.end(DSP_KEY);
      else this.tell();
    }
  }
  /** Op 0C: the stock DSP program and the current sound back, without switching off (it closes a gate 0E opened first). */
  async backToStock() {
    const s = this.session;
    if (!s || this.dspWhy || this.dsp.busy) return;
    this.notesOff();
    this.dspSet({ busy: "stock", step: "Going back to the stock sound…", done: 0, total: 0, error: "", safe: false, result: "" });
    try {
      const r = await s.job("going back to the stock sound", (x) => x(stockRequest(), replyTo<Extract<Reply, { op: 0x0c }>>(OP.stockDsp), DSP_TIMEOUT_MS));
      if (r.op === "refused") {
        if (r.code === 9) return this.dspSet({ busy: "", step: "", running: "stock", result: "The stock sound runs already: nothing to do." });
        // 0C closes a gate 0E opened before its own checks (mon.s x_stock), refused or not
        const alone = r.code !== 7 && this.dsp.running === "brass1";
        return this.dspSet({ busy: "", step: "", running: r.code === 7 ? "none" : alone ? "brass1-alone" : this.dsp.running, error: `The unit did not go back: ${dspRefusal(OP.stockDsp, r.code)}.${r.code === 7 ? " Switch the unit off and on: it starts with the stock sound." : alone ? " brass1 still runs, but the panel no longer reaches it; try again." : ""}` });
      }
      this.dspSet({ busy: "", step: "", running: "stock", result: "The stock sound is back, with the current program." });
    } catch (e) {
      if (this.session !== s) return;
      // a Refused job never sent 0C: the state is as it was
      this.dspSet({ busy: "", step: "", running: e instanceof Refused ? this.dsp.running : "unknown", error: e instanceof Refused ? `Not sent: ${e.why}` : "The unit did not answer. Switch it off and on: it starts with the stock sound." });
    }
  }
  /** Understood: the record of a job that broke off goes (not one another tab is running now). */
  forgetBrokeOff(what: MarkWhat = "dsp") {
    this.marks.forget(MARK_KEYS[what]);
    this.tell();
  }

  // ---- leaving

  /** The session ends (Disconnect, another unit, the tab going). The real unit's record stays (D2): only the owner's word ends
   *  it. The demo unit's own steps and quiet end with it: a fresh demo unit is not in update mode. `keepDriver`: a new real
   *  session follows at once in this tab, so the driver lock stays. */
  stop(o: { keepDriver?: boolean } = {}) {
    const was = this.mode;
    this.marks.cutAll(); // a job running now is cut off: said now and at the next visit
    this.abortSend?.abort();
    this.sounds?.reset();
    this.keys?.releaseAll();
    this.keys?.dispose();
    this.poller?.stop();
    for (const off of this.offs.splice(0)) off();
    this.session?.close();
    this.unit?.close();
    this.unit?.sound?.close();
    this.ports?.close();
    this.unit = this.session = this.poller = this.keys = this.ports = null;
    this.quietEnd = null;
    this.quietJob = false;
    this.mode = "none";
    this.version = this.build = this.panel = null;
    this.silentSince = null;
    this.notes.clear();
    // what the page knew of the last unit's sound and DSP is not the next one's
    this.values.clear();
    this.origin.clear();
    this.switches.clear();
    this.setAt.clear();
    this.guessed.clear();
    this.moved = false;
    if (this.movedAt) clearTimeout(this.movedAt);
    this.movedAt = null;
    this.nrpnIn = null;
    this.touched = null;
    this.txChannel = null;
    this.dsp = { running: "unknown", busy: "", step: "", done: 0, total: 0, error: "", safe: false, result: "" };
    this.switchAsk = null;
    if (this.fw.busy === "asking") this.fw = { ...this.fw, busy: "" }; // its answer won't come any more
    this.owedOff.clear();
    this.fwPort = null;
    this.dspKept = false;
    this.demoQuiet = false;
    if (!o.keepDriver) this.driver.release();
    if (was === "demo") {
      this.fw = { ...this.fw, afterSend: "" };
      this.lastSend = "none";
      if (QUIET_STEPS.has(this.fw.step)) this.fw = { ...this.fw, step: "for-me", error: "" };
    }
    this.adopt();
    this.tell();
  }
  async disconnect() {
    this.notesOff();
    await new Promise((r) => setTimeout(r, 150));
    this.stop();
  }
  /** The tab is closing: held keys and notes let go at once. */
  leaving() {
    if (this.offsGo) {
      this.keys?.releaseAtOnce();
      for (const n of this.notes) this.session?.port.send(noteOff(this.channel, n));
      this.session?.port.send(allNotesOff(this.channel));
    }
    this.stop();
  }
  say(text: string) {
    this.message = text;
    this.tell();
    setTimeout(() => this.message === text && ((this.message = ""), this.tell()), 6000);
  }
  private oops = (e: unknown) => {
    if (e instanceof Refused) this.say(e.why);
  };
  /** For Report a bug and the log's Copy: no port names, no serial numbers. */
  report(): Report {
    return { repo: REPO, page: `astatdsp ${pageVersion()}`, firmware: this.firmwareWords() };
  }
  firmwareWords() {
    if (this.mode === "none") return "no unit connected";
    const who = this.mode === "demo" ? "demo unit" : "a real unit";
    return `${who}, ${this.version ? versionWords(this.version) : "not answering"}`;
  }
}

const QUIET = "the unit may be in update mode: the page sends nothing by itself until step 8's Ask the unit";
/** the after-send wait's reason: a long job's, so that closing the tab asks first */
const QUIET_AFTER = "the unit may be in update mode or writing its flash after the send: the page sends nothing by itself until step 8's Ask the unit";
const WAIT_WORDS = "the wait after the firmware send (the unit may still be writing its flash; Firmware, step 7 or 8)";
const QUIET_WORDS = "the update-mode wait (Firmware, steps 5 to 7)";
/** the switch question's words for starting the demo unit */
export const STARTING_DEMO = "Starting the demo unit";
export const JOB_WORDS = { dsp: "a DSP load", fw: "a firmware send", store: "a store into the unit's memory" } as const;
const request7 = () => knobless(OP.panel);
function knobless(op: number) {
  return Uint8Array.from([0xf0, 0x00, 0x20, 0x29, 0x01, 0x40, 0x7f, 0x08, op, 0, 0, 0, 0, 0, 0, 0xf7]);
}
export const pageVersion = () => (typeof __VERSION__ === "string" ? __VERSION__ : "dev");
export function versionWords(v: [number, number] | null) {
  if (!v) return "not answering";
  const b = buildOf(v);
  return b ? `${b.name} (monitor ${v.map((x) => x.toString(16).padStart(2, "0")).join(" ")})` : `a build this page doesn't know (${v.map((x) => x.toString(16)).join(" ")})`;
}
export function noMidi(s: MidiSupport): string {
  if (s.ok) return "";
  return s.reason === "safari" ? "Safari has no Web MIDI. Use Chrome (Edge is Chromium based but untested), or try the demo unit." : s.reason === "insecure" ? "Web MIDI needs the page over https." : "This browser has no Web MIDI. Use Chrome (Edge is Chromium based but untested), or try the demo unit.";
}
function randomNonce() {
  const b = new Uint16Array(1);
  globalThis.crypto.getRandomValues(b);
  return b[0] ?? 0;
}
function readChannel() {
  try {
    const n = Number(globalThis.localStorage?.getItem("astatdsp:channel"));
    return n >= 1 && n <= 16 ? n : 1;
  } catch {
    return 1;
  }
}

/** Draw again when the model changes. */
export function useModel(m: Model) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.subscribe(() => again(0)), [m]);
}
export { NO_SELECTION, isDemoFile, DSP_KEY, FW_KEY, STORE_KEY };
