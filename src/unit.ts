/** The demo unit: a model of an A-Station, not an emulator (the stock DSP program and OS are Novation's, and none of it is
 *  here). What it models, and only that:
 *
 *  - the monitor of our OS: ping answers 3.0.05 (`18 05`) or 3.0.03; ops 04 to 08 and, on 3.0.05, a DSP program of ours: op
 *    0D into the staging RAM (each reply its sum), op 09 checking the blob as `dl_load` does (src/dsp/blob.ts parseBlob: the
 *    address, the length, the magic, the nonce, the CRC, P:0 covering the vectors, the tables in range) and clearing its magic,
 *    op 0E opening and closing the gate, op 0C back to the stock program; their states and refusals are the ones
 *    our ops5_test.py (not public) expects of the firmware in Ghidra's emulator. Ops it has no model for are refused as
 *    the unit would refuse them; poke and call are refused (never sent by the page anyway).
 *    Started as a stock unit (OS 2.1.02) it ignores every type 08 message, as the stock parser does;
 *  - the stock dump requests: type 40 gets the current sound (142 bytes), 43 the globals (270 bytes), 41 one program (142),
 *    42 a pair (270); and the dumps: 00 becomes the current sound, 01 and 02 with control 1 are stored (not with memory
 *    protect on, and not with control 0, as on our unit), with byte 43 cleared for a sound of OS 1.0.07 or older. Its 400
 *    programs are made-up sounds of ours (FLAVOUR below), not Novation's factory sounds. Faults: memory protect, and the next
 *    reply cut short;
 *  - the panel: the display and its dots, the five mode lights and FUNCTION, SELECT (mode) stepping through the modes as the unit does
 *    (Program, Save, Utility, MIDI Tx channel, MIDI Rx channel), + and − and the number keys picking programs, AUDITION
 *    sounding a note while held. Keypad menus (FUNCTION on shift) are not modelled;
 *  - the knobs, from the page (op 08) or "by hand" (the demo box): each move sends its CC on the Tx channel, as the unit does;
 *  - notes, CCs and NRPNs on the Rx channel, played by `sound.ts`. A program change loads one of a few patches of ours
 *    chosen by the program's category (its last digit), not the factory sound.
 *
 *  Replies come after one loop of 5 ms plus the bytes' time at 31,250 baud, roughly as a DIN cable would bring them. */
import { Simulator } from "jtx-panel-kit/core/simulator";
import { DUMP, GLOBAL, HEAD, KEY, MON, OP, PANEL_BYTES, afterTaking, b7, nibbles, u7, unNibble } from "./device.js";
import { KNOBS, NO_SELECTION, PROGRAM_BYTES, SWITCHES, curve, knobBySlot, mix12, mixFromLevels, switchById, switchKey, type KnobDef, type Selection } from "./params.js";
import { charOf as charOfSeg, segmentsOf } from "./segments.js";
import type { Patch, Synth } from "./sound.js";
import { BRASS1 } from "./dsp/brass1.js";
import { DspError, parseBlob, REFUSE, STAGE_END } from "./dsp/blob.js";

/** What runs on the demo unit's DSP: "stock" its own program; "ours" a program of ours alone (the gate on: the stock code
 *  doesn't drive it, so the keys and MIDI do nothing); "open" ours, driven by the stock code (op 0E 1); "dead" the DSP did not
 *  answer a load (07): the gate stays on until op 0C or a power cycle. */
export type DspState = "stock" | "ours" | "open" | "dead";

export type Firmware = "3.0.05" | "3.0.04" | "3.0.03" | "stock";
export const VERSION: Record<Firmware, [number, number]> = { "3.0.05": [0x18, 0x05], "3.0.04": [0x18, 0x04], "3.0.03": [0x18, 0x03], stock: [0x11, 0x02] };
const FIRMWARE_OF = new Map(Object.entries(VERSION).map(([k, v]) => [`${v[0]} ${v[1]}`, k as Firmware]));
/** The boot loader (SELECT (mode) held at power-on): what its display shows. "nu" = nu oS, waiting for AUDITION; "send" = SE nd; a
 *  number = percent received; "done" = tn oF; "pa"/"cs" = PA ER / CS ER, stopped until power-off with nothing written. */
export type Boot = null | "nu" | "send" | number | "done" | "pa" | "cs";
/** How long the OS number shows at switch-on, in the unit's own time (ms). */
export const SHOW_VERSION_MS = 500;
export const MODES = ["PROGRAM", "MIDI RX CH", "MIDI TX CH", "UTILITY", "SAVE"] as const;
const STAGING = { from: 0xb400, to: 0xde00 }; // 3.0.05: 0xB400 to 0xDDFF (.ops5 at 0xDE00)
/** brass1 open on the DSP: three saws, the 24 dB filter, no noise or ring mod; everything else as the panel has it. */
const BRASS1_SW: Record<string, number> = { oscWave0: 0, oscWave1: 0, oscWave2: 0, slope: 1 };
const BRASS1_CC: Record<string, number> = { cc75: 0, cc76: 0 };

/** The init sound, and the few patches of ours a program change chooses from by the program's last digit. */
const INIT: Record<string, number> = {
  cc5: 0, cc7: 100, cc80: 70, cc82: 0, cc83: 50, cc85: 0, mix12: 84, cc74: 0, cc75: 0, cc76: 0, cc77: 0,
  cc105: 90, cc106: 10, cc102: 64, n11: 0, cc107: 64, cc108: 0, cc109: 60, cc110: 110, cc111: 30,
  cc114: 0, cc115: 50, cc116: 0, cc117: 30, cc91: 0,
};
for (let o = 0; o < 3; o++) for (const [b, v] of [[40, 64], [41, 64], [43, 64], [44, 64], [45, 64], [46, 64]] as const) INIT[`cc${b + 8 * o}`] = v;
const FLAVOUR: Record<number, Record<string, number>> = {
  0: { cc105: 52, cc106: 40, cc107: 96, cc109: 40, cc110: 0, cc115: 38, cc111: 12, octave0: 0, octave1: 0 }, // bass
  1: { cc105: 84, cc106: 50, cc107: 80, cc115: 60, cc41: 60, cc49: 68, cc5: 30 }, // hard lead
  2: { cc105: 70, cc106: 60, cc107: 100, cc109: 36, cc110: 0, cc115: 30, cc91: 50 }, // arpeggio
  3: { cc105: 76, cc106: 70, cc107: 90, cc115: 46, oscWave0: 1, oscWave1: 1 }, // dance
  4: { cc105: 66, cc108: 80, cc110: 120, cc111: 90, cc102: 76, cc83: 40, cc91: 100, cc41: 58, cc49: 70 }, // pad
  5: { cc105: 88, cc109: 50, cc110: 30, cc107: 84, cc115: 40, oscWave0: 1 }, // keyboard
  6: { cc105: 80, cc108: 60, cc110: 115, cc111: 80, cc41: 56, cc49: 72, cc74: 110, cc91: 90 }, // strings
  7: { cc105: 56, cc106: 30, cc107: 124, cc108: 6, cc114: 22, cc115: 56, cc116: 40, cc111: 60, cc74: 127, cc41: 58, cc49: 70, cc43: 72, cc91: 100 }, // brass
  8: { cc105: 100, cc108: 0, cc110: 127, cc111: 10, oscWave0: 1, oscWave1: 1, octave1: 2 }, // organ
  9: { cc105: 74, cc108: 20, cc43: 70, cc51: 70, cc5: 20, cc91: 60 }, // soft lead
};

export interface Heard {
  at: number;
  what: string;
}

export class DemoUnit extends Simulator implements Patch {
  readonly name = "Demo unit";
  firmware: Firmware;
  on = true;
  values = new Map<string, number>();
  switches = new Map<string, number>();
  mode = 0;
  program = 167;
  saveTo = 167;
  rx = 1;
  tx = 1;
  edited = false;
  /** a tens digit typed in Program mode, waiting for its units */
  typed: number | null = null;
  heard: Heard[] = [];
  playing = false;
  boot: Boot = null;
  /** demo faults for the firmware steps: lose a block on the next update, so it ends in PA ER */
  loseBlock = false;
  /** demo fault: the DSP does not answer the next load (op 09 refuses 07, and the gate stays on) */
  dspSilent = false;
  /** memory protect (global byte 2 = 0): stores are ignored, as the unit ignores them */
  protect = false;
  /** demo fault: the next dump it sends comes out 20 bytes short */
  shortReply = false;
  /** the programs stored, by number; the rest are made up from FLAVOUR */
  readonly memory = new Map<number, Uint8Array>();
  /** the edit buffer's bytes; the knobs' values lie over it */
  buffer = new Uint8Array(128);
  /** a bank chosen by CC 32, for the next program change */
  private bankSel: number | null = null;
  dsp: DspState = "stock";
  /** the program op 09 last loaded, if it was brass1 */
  dspProgram: "brass1" | "other" | null = null;
  private update: { blocks: number; next: number; version: [number, number]; written: boolean } | null = null;
  readonly staging = new Uint8Array(STAGING.to - STAGING.from);
  sound: Synth | null = null;
  private ears3 = new Set<(m: Uint8Array) => void>();
  private watchers = new Set<() => void>();
  private nrpnNumber: number | null = null;
  private ms = 0;
  /** at switch-on the display shows the OS's first digits (21 or 30) for about half a second, then the program */
  private versionUntil = -1;
  private notes = new Set<number>();

  constructor(firmware: Firmware = "3.0.05") {
    super(5, { queue: 16 });
    this.firmware = firmware;
    this.load(this.program);
  }
  /** Told when anything a person would see on the unit changes. */
  onChange(fn: () => void) {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }
  private tell() {
    for (const w of [...this.watchers]) w();
  }
  override listen(fn: (m: Uint8Array) => void) {
    const off = super.listen(fn);
    this.ears3.add(fn);
    return () => (off(), void this.ears3.delete(fn));
  }
  /** What the unit sends by itself (its knobs' CCs), after the bytes' time on the cable. */
  private emit(m: Uint8Array) {
    if (!this.on) return;
    setTimeout(() => this.on && this.ears3.forEach((e) => e(m)), 1 + m.length * 0.32);
  }
  private note(what: string) {
    this.heard.unshift({ at: Date.now(), what });
    this.heard.length = Math.min(this.heard.length, 10);
  }

  // ---- the Patch the sound reads
  get(key: string) {
    return this.values.get(key) ?? 64;
  }
  sw(key: string) {
    return this.switches.get(key) ?? 0;
  }
  get selection(): Selection {
    return { osc: this.sw("oscSelect"), lfo: this.sw("lfoSelect"), pwm: this.sw("pwmSource"), src: this.sw("source") };
  }

  switchOff() {
    this.on = false;
    this.faults.silent = true;
    this.sound?.allOff(this);
    this.notes.clear();
    this.tell();
  }
  /** As after power: the firmware chosen, Program mode, the program it had. */
  switchOn(firmware = this.firmware) {
    if (this.boot === "done" && this.update?.written) this.firmware = FIRMWARE_OF.get(this.update.version.join(" ")) ?? this.firmware;
    else this.firmware = firmware;
    this.boot = null;
    this.update = null;
    this.on = true;
    this.versionUntil = this.ms + SHOW_VERSION_MS;
    this.faults.silent = false;
    this.mode = 0;
    this.typed = null;
    this.playing = false;
    this.dspReset();
    this.load(this.program);
    this.tell();
  }
  /** At power-off the RAM is lost and the stock OS loads its own DSP program again. */
  private dspReset() {
    this.dsp = "stock";
    this.dspProgram = null;
    this.staging.fill(0);
  }
  /** What the sound plays from: the panel's values, with brass1's own voice when it runs. */
  get patch(): Patch {
    if (!(this.dsp === "open" && this.dspProgram === "brass1")) return this;
    return { get: (k) => BRASS1_CC[k] ?? this.get(k), sw: (k) => BRASS1_SW[k] ?? this.sw(k) };
  }
  /** Whether the stock code drives a DSP program that makes sound: not while ours runs alone or the DSP is gone. */
  get voiced() {
    return this.dsp === "stock" || this.dsp === "open";
  }
  private setDsp(state: DspState, program?: "brass1" | "other" | null) {
    this.dsp = state;
    if (program !== undefined) this.dspProgram = program;
    this.sound?.allOff(this);
    this.notes.clear();
    this.sound?.update(this.patch);
    this.note(state === "stock" ? "the stock DSP program runs" : state === "open" ? `${this.dspProgram === "brass1" ? "brass1" : "a program of ours"} plays from the panel and MIDI` : state === "ours" ? "a program of ours runs alone (the keys and MIDI don't reach it)" : "the DSP does not answer");
    this.tell();
  }

  /** Power on with SELECT (mode) held: the boot loader shows "nu oS" and waits for AUDITION. Nothing of the OS runs. */
  switchOnHoldingMode() {
    this.switchOff();
    this.dspReset();
    this.on = true;
    this.faults.silent = false;
    this.boot = "nu";
    this.update = null;
    this.note("switched on with SELECT (mode) held: nu oS");
    this.tell();
  }
  /** AUDITION pressed by hand: in the boot loader it moves "nu oS" on to "SE nd". */
  pressAudition() {
    if (this.boot === "nu") {
      this.boot = "send";
      this.note("AUDITION pressed: SE nd");
      return this.tell();
    }
    if (!this.boot) (this.key(KEY.audition, true), this.key(KEY.audition, false));
  }
  /** What the display shows, as text, whatever runs (the page reads it only while the OS runs). */
  shown(): string {
    const b = this.boot;
    if (!this.on) return "  "; // switched off: dark, whatever it was doing
    if (b === "nu") return this.ms % 1024 < 512 ? "nu" : "oS";
    if (b === "send") return this.ms % 1024 < 512 ? "SE" : "nd";
    if (b === "done") return this.ms % 1024 < 512 ? "tn" : "oF";
    if (b === "pa") return this.ms % 1024 < 512 ? "PA" : "ER";
    if (b === "cs") return this.ms % 1024 < 512 ? "CS" : "ER";
    if (typeof b === "number") return b >= 100 ? "00" : String(b).padStart(2, "0");
    const [a, c] = this.display();
    return `${charOfSeg(a)}${charOfSeg(c)}`;
  }
  /** One message in the boot loader: the update file's start, blocks and end, checked in order (the demo checks the order and
   *  the count; the unit also checks every block's sum and the total). */
  private bootMessage(m: Uint8Array) {
    if (this.boot !== "send" && typeof this.boot !== "number") return; // before AUDITION, or after an error: nothing is taken
    if (!HEAD.every((x, i) => m[i] === x) || m[6] !== 0x7f) return;
    const type = m[7] ?? 0, ver: [number, number] = [m[9] ?? 0, m[10] ?? 0];
    // the real one ignored our ping at SE nd, 15 times, and then took the file (27 Dec 2026)
    if (type !== 0x7f && type !== 0x7e && type !== 0x7d) return;
    const fail = (why: "pa" | "cs") => ((this.boot = why), this.note(why === "pa" ? "PA ER: a bad block; nothing written" : "CS ER: a bad end or total; nothing written"), this.tell());
    if (type === 0x7f) {
      this.update = { blocks: u7(m, 13, 2), next: 0, version: ver, written: false };
      this.boot = 0;
      return this.tell();
    }
    const u = this.update;
    if (!u || ver[0] !== u.version[0] || ver[1] !== u.version[1]) return fail("pa");
    if (type === 0x7e) {
      const n = u7(m, 13, 2);
      if (this.loseBlock && n === 40) {
        this.loseBlock = false;
        return; // lost on the way: the next block's number is wrong
      }
      if (n !== u.next) return fail("pa");
      u.next++;
      const pct = Math.floor((100 * u.next) / Math.max(1, u.blocks));
      if (pct !== this.boot) (this.boot = pct), this.tell();
      return;
    }
    if (type === 0x7d) {
      if (u.next !== u.blocks) return fail("cs");
      u.written = true;
      this.boot = "done";
      this.note("tn oF: written");
      return this.tell();
    }
  }

  /** A program: as stored, or one of our patches by its last digit. */
  load(program: number) {
    this.program = program;
    this.applyBlock(this.memory.get(program) ?? madeUp(program));
  }
  /** 128 bytes into the edit buffer: the knobs' values and the switches from them. */
  applyBlock(b: Uint8Array) {
    this.buffer = b.slice();
    const vol = this.values.get("cc7") ?? 100;
    this.values = new Map(Object.entries(INIT));
    this.values.set("cc7", vol);
    for (const [k, at] of DEMO_BYTES) this.values.set(k, b[at] ?? 0);
    this.values.set("mix12", mixFromLevels(b[37] ?? 0, b[38] ?? 0));
    this.switches = switchesOf(b);
    this.edited = false;
    this.sound?.update(this.patch);
  }

  // ---- the panel
  private display(): [number, number] {
    const two = (n: number) => String(n % 100).padStart(2, "0");
    if (this.ms < this.versionUntil) return segmentsOf(this.firmware === "stock" ? "21" : "30");
    let [a, b] = segmentsOf(this.mode === 1 ? two(this.rx) : this.mode === 2 ? two(this.tx) : this.mode === 4 ? two(this.saveTo) : this.typed !== null ? `${this.typed}-` : two(this.program));
    if (this.mode === 0 && this.edited) a |= 0x80;
    if (this.mode === 4) b |= 0x80;
    return [a, b];
  }
  /** The LED port, active low; bit 7 (the DSP's reset) stays high, as on a running unit. */
  pbdr() {
    let lit = 1 << this.mode;
    if (this.sw("function") === 1) lit |= 1 << 6;
    return 0xff & ~lit;
  }
  panelBytes(): Uint8Array {
    const d = new Uint8Array(PANEL_BYTES);
    const [a, b] = this.display();
    d.set([(this.ms >>> 24) & 255, (this.ms >>> 16) & 255, (this.ms >>> 8) & 255, this.ms & 255], 0);
    d[6] = d[8] = d[12] = a;
    d[7] = d[9] = d[13] = b;
    d[10] = a & 0x80;
    d[11] = b & 0x80;
    if ((this.ms * curve.lfoHz(this.values.get(this.selection.lfo ? "cc83" : "cc80") ?? 0)) % 1000 < 500) d[14] = 2;
    d[22] = this.pbdr();
    d[24] = Math.floor(this.program / 100) << 5;
    d[26] = this.pbdr() & ~4; // MIDI TX CH: this answer is being sent
    d[27] = this.mode;
    return d;
  }

  key(code: number, down: boolean) {
    this.note(`${keyName(code)} ${down ? "pressed" : "let go"}`);
    if (code === KEY.audition) {
      if (this.mode === 3 && down) this.playing = !this.playing;
      else if (this.mode !== 3) down ? this.play(60, 100) : this.stopNote(60);
      return this.tell();
    }
    if (!down) return this.tell();
    if (code === KEY.mode) {
      this.mode = this.mode === 0 ? 4 : this.mode - 1;
      this.typed = null;
    } else if (code === KEY["+"] || code === KEY["-"]) {
      const by = code === KEY["+"] ? 1 : -1;
      if (this.mode === 0 || this.mode === 3) this.choose(((this.program - 100 + by + 400) % 400) + 100);
      else if (this.mode === 1) this.rx = ((this.rx - 1 + by + 16) % 16) + 1;
      else if (this.mode === 2) this.tx = ((this.tx - 1 + by + 16) % 16) + 1;
      else this.saveTo = ((this.saveTo - 100 + by + 400) % 400) + 100;
    } else if (code >= 0x30 && code <= 0x39 && this.mode === 0 && this.sw("function") === 0) {
      const n = code - 0x30;
      if (this.typed === null) this.typed = n;
      else {
        this.choose(Math.floor(this.program / 100) * 100 + this.typed * 10 + n);
        this.typed = null;
      }
    }
    this.tell();
  }
  /** A program chosen on the panel: loaded, and CC 32 + program change sent on the Tx channel, as the unit does (X2). */
  choose(n: number) {
    this.load(n);
    this.emit(Uint8Array.from([0xb0 | (this.tx - 1), 32, Math.floor(n / 100)]));
    this.emit(Uint8Array.from([0xc0 | (this.tx - 1), n % 100]));
  }
  /** A knob moved, from op 08 or by hand: the sound follows and its CC goes out on the Tx channel. */
  knob(slot: number, value: number, by: "page" | "hand") {
    const k = knobBySlot.get(slot);
    if (!k) return;
    value = k.part?.value(value) ?? value; // as the real one takes its own knobs
    this.setKnob(k, value);
    this.note(`${k.label} turned to ${value}${by === "hand" ? " on the unit" : ""}`);
    const key = k.key(this.selection), ch = this.tx - 1;
    if (key === "mix12") {
      const [l1, l2] = mix12(value);
      this.emit(Uint8Array.from([0xb0 | ch, 72, l1]));
      this.emit(Uint8Array.from([0xb0 | ch, 73, l2]));
    } else if (key.startsWith("n")) {
      this.emit(Uint8Array.from([0xb0 | ch, 98, Number(key.slice(1))]));
      this.emit(Uint8Array.from([0xb0 | ch, 6, value]));
    } else this.emit(Uint8Array.from([0xb0 | ch, Number(key.slice(2)), value]));
    this.tell();
  }
  private setKnob(k: KnobDef, value: number) {
    this.values.set(k.key(this.selection), value);
    if (k.id === "mix12") [72, 73].forEach((c, i) => this.values.set(`cc${c}`, mix12(value)[i] ?? 0));
    this.edited = true;
    this.sound?.update(this.patch);
  }
  /** A switch moved by hand (the page can't move the unit's switches yet). */
  setSwitch(id: string, position: number) {
    const d = switchById.get(id);
    if (!d) return;
    this.switches.set(switchKey(d, this.selection), position);
    packSwitches(this.buffer, new Map([[switchKey(d, this.selection), position]]), true);
    this.note(`${d.label} set to ${d.positions[position]}`);
    this.sound?.update(this.patch);
    this.tell();
  }
  private play(note: number, vel: number) {
    this.notes.add(note);
    if (this.voiced) this.sound?.noteOn(note, vel, this.patch);
  }
  private stopNote(note: number) {
    this.notes.delete(note);
    this.sound?.noteOff(note, this.patch);
  }
  get sounding() {
    return this.sound?.sounding ?? this.notes.size;
  }

  // ---- what comes in
  protected loop() {
    this.ms += 5;
  }
  protected short(m: Uint8Array) {
    if (!this.on || this.boot !== null) return;
    const s = m[0] ?? 0;
    if ((s & 15) !== this.rx - 1 || s >= 0xf0) return;
    const [d1 = 0, d2 = 0] = [m[1], m[2]];
    const kind = s & 0xf0;
    if (kind === 0x90 && d2 > 0) this.play(d1, d2);
    else if (kind === 0x80 || kind === 0x90) this.stopNote(d1);
    else if (kind === 0xb0) {
      if (d1 === 32) this.bankSel = d2 >= 1 && d2 <= 4 ? d2 : this.bankSel; // 1-4 only; CC 0 is ignored
      else if (d1 === 98) this.nrpnNumber = d2;
      else if (d1 === 6 && this.nrpnNumber !== null) this.values.set(`n${this.nrpnNumber}`, d2);
      else if (d1 === 120 || d1 >= 123) {
        this.sound?.allOff(this);
        this.notes.clear();
      } else {
        this.values.set(`cc${d1}`, d2);
        if (d1 === 72 || d1 === 73) this.values.set("mix12", mixFromLevels(this.get("cc72"), this.get("cc73")));
        this.edited = true;
      }
      this.sound?.update(this.patch);
    } else if (kind === 0xc0) this.load((this.bankSel ?? Math.floor(this.program / 100)) * 100 + Math.min(99, d1));
    this.tell();
  }
  protected answer(m: Uint8Array): Uint8Array | null {
    if (this.on && this.boot !== null) return (this.bootMessage(m), null);
    if (!this.on || !HEAD.every((b, i) => m[i] === b) || m[m.length - 1] !== 0xf7) return null;
    const ch = m[6] ?? 0;
    if (ch !== 0x7f && ch !== this.rx - 1) return null;
    const type = m[7] ?? 0;
    const ver = VERSION[this.firmware];
    if (type >= 0x40 && type <= 0x43) {
      if (m.length !== 14) return null;
      return this.cut(this.dumpFor(type, m[8] ?? 0, m[11] ?? 0, m[12] ?? 0, ver));
    }
    if (type <= 0x02) return (this.take(type, m), null);
    if (type !== MON || this.firmware === "stock") return null; // the stock parser resets on any type from 4 to 0x3F
    return this.monitor(m);
  }
  private monitor(m: Uint8Array): Uint8Array | null {
    const op = m[8] ?? 0, addr = u7(m, 9, 4), n = u7(m, 13, 2);
    const nib = m.subarray(15, -1);
    // the collector takes 2n nibbles, but for op 09 the nonce's 4 whatever n says, and none for an op that takes no payload
    const want = op === OP.load ? (n ? 4 : 0) : op === OP.stage && n > 128 ? nib.length : op === OP.peek || op === OP.ping || op === OP.panel || op === OP.play || op === OP.stop || op === OP.stockDsp || op === OP.gate ? nib.length : 2 * n;
    if (nib.length !== want) return null; // cut short: the collector waits, then drops it
    const payload = unNibble(nib, 0, nib.length / 2);
    const out = (...body: number[]) => Uint8Array.from([...HEAD, 0x7f, MON, ...body, 0xf7]);
    const no = (code: number) => out(0x7f, op, code);
    const v305 = this.firmware === "3.0.05";
    if ((op === OP.load || op === OP.stockDsp) && this.firmware === "3.0.03") return no(1);
    switch (op) {
      case OP.ping:
        return out(0x40, ...VERSION[this.firmware], ..."ASM1".split("").map((c) => c.charCodeAt(0)));
      case OP.peek: {
        if (n < 1 || n > 256) return no(2);
        const at = addr - 0xfffd20;
        if (at < 0 || at + n > 26) return no(3); // the demo unit has only its panel's RAM to show
        return out(0x41, ...b7(addr, 4), ...b7(n, 2), ...nibbles(this.panelBytes().subarray(at, at + n)));
      }
      case OP.poke: case OP.call: case OP.dspWrite: case OP.dspRead:
        return no(op === OP.poke || op === OP.call ? 3 : 9);
      case OP.play:
        if (this.playing) return no(5);
        this.playing = true;
        this.tell();
        return out(0x44);
      case OP.stop: {
        const was = this.playing;
        this.playing = false;
        this.tell();
        return out(0x45, was ? 1 : 0);
      }
      case OP.keys: {
        if (n < 2 || n > 16 || n % 2) return no(2);
        for (let i = 0; i < n; i += 2) this.key(payload[i + 1] ?? 0, (payload[i] ?? 0) === 1);
        return out(0x46, n / 2);
      }
      case OP.panel:
        if (n) return no(2);
        return out(0x47, ...nibbles(this.panelBytes()));
      case OP.knob: {
        if (n !== 2) return no(2);
        const [slot = 0, value = 0] = payload;
        if (slot > 0x18 || value > 127) return no(3);
        this.knob(slot, value, "page");
        return out(0x48);
      }
      case OP.load:
        return this.dspLoad(addr, n, ((payload[0] ?? 0) << 8) | (payload[1] ?? 0), no, out);
      case OP.stockDsp: {
        if (v305) this.unopen(); // x_stock: before op_dsp_stock's own checks, as mon.s
        if (this.playing) return no(REFUSE.playing);
        if (n) return no(REFUSE.length);
        if (this.dsp === "stock") return no(REFUSE.notNow);
        this.setDsp("stock", null);
        return out(0x4c);
      }
      case OP.stage: {
        if (!v305) return no(1); // allowed in any state: staging is free RAM
        if (n < 1 || n > 128) return no(2);
        if (addr < STAGING.from || addr + n > STAGING.to) return no(3);
        this.staging.set(payload, addr - STAGING.from);
        return out(0x4d, payload.reduce((a, x) => a + x, 0) & 0x7f);
      }
      case OP.gate: {
        if (!v305) return no(1);
        if (n) return no(REFUSE.length);
        if (this.playing) return no(REFUSE.playing);
        if (addr > 1) return no(REFUSE.address);
        if (addr === 0) {
          if (this.dsp !== "open") return no(REFUSE.notNow); // close: only a gate 0E opened
          this.setDsp("ours");
          return out(0x4e);
        }
        if (this.dsp === "dead") return no(REFUSE.noAnswer); // the write of Y:0x2B = 3 is refused at once after a timeout
        if (this.dsp !== "ours") return no(REFUSE.notNow); // open: only from our program with the gate on
        this.setDsp("open");
        return out(0x4e);
      }
      default:
        return no(1);
    }
  }
  /** Ops 09 and 0C close a gate 0E opened before they run (3.0.05's x_load, x_stock). */
  private unopen() {
    if (this.dsp === "open") this.dsp = "ours";
  }
  /** Op 09, as mon.s op_dsp_load and dspload.s dl_load: 05 while the demo plays, 02 with no nonce, then every check of the blob
   *  before anything changes (03, 02, 08, 06); then the magic cleared, the DSP reset and loaded, or 07 if it doesn't answer. */
  private dspLoad(addr: number, n: number, nonce: number, no: (c: number) => Uint8Array, out: (...b: number[]) => Uint8Array) {
    if (this.firmware === "3.0.05") this.unopen(); // x_load: before op_dsp_load's own checks, as mon.s
    if (this.playing) return no(REFUSE.playing);
    if (!n) return no(REFUSE.length);
    const ram = new Uint8Array(Math.min(n, 0x4000));
    for (let i = 0; i < ram.length; i++) {
      const at = addr + i - STAGING.from;
      ram[i] = at >= 0 && at < this.staging.length ? this.staging[at] ?? 0 : 0;
    }
    let program: number[];
    try {
      program = parseBlob(ram, nonce, addr, n).words;
    } catch (e) {
      return no(e instanceof DspError ? e.code : REFUSE.blob);
    }
    if (addr + n > STAGE_END) return no(REFUSE.address);
    this.staging[addr - STAGING.from] = 0; // the magic cleared: the same blob is never loaded twice
    const brass = program.length === BRASS1.words.length && program.every((w, i) => w === BRASS1.words[i]);
    if (this.dspSilent) {
      this.dspSilent = false;
      this.setDsp("dead", brass ? "brass1" : "other");
      return no(REFUSE.noAnswer);
    }
    this.setDsp("ours", brass ? "brass1" : "other");
    return out(0x49, 0);
  }
  /** The reply to request 40 to 43, or null where the unit sends nothing (41/42 out of range). */
  private dumpFor(type: number, c: number, b: number, p: number, ver: [number, number]): Uint8Array | null {
    const head = (t: number, cb: number, bank: number, prog: number) => [...HEAD, 0x7f, t, cb, ver[0], ver[1], bank, prog];
    if (type === DUMP.askSound) return Uint8Array.from([...head(DUMP.sound, 0, 0, 0), ...this.programBytes(), 0xf7]);
    if (type === DUMP.askGlobals) return Uint8Array.from([...head(DUMP.globals, 0, 0, 0), ...this.globalBytes(), 0xf7]);
    const bank = c ? b : Math.floor(this.program / 100); // control 0: the selected bank
    if (!(bank >= 1 && bank <= 4 && p <= 99) || (type === 0x42 && p % 2)) return null;
    const at = (n: number) => this.memory.get(n) ?? madeUp(n);
    if (type === 0x41) return Uint8Array.from([...head(DUMP.program, c, bank, p), ...at(bank * 100 + p), 0xf7]);
    return Uint8Array.from([...head(DUMP.pair, c, bank, p), ...at(bank * 100 + p), ...at(bank * 100 + p + 1), 0xf7]);
  }
  /** The fault: the next reply 20 bytes short (the middle lost, as an interface dropping bytes would). */
  private cut(r: Uint8Array | null) {
    if (!r || !this.shortReply) return r;
    this.shortReply = false;
    return Uint8Array.from([...r.subarray(0, 40), ...r.subarray(60)]);
  }
  /** A dump that came in: 00 the current sound; 01/02 stored with control 1 unless protect is on. Bad lengths are dropped. */
  private take(type: number, m: Uint8Array) {
    const ver: [number, number] = [m[9] ?? 0, m[10] ?? 0];
    const len = type === DUMP.pair ? 256 : 128;
    if (m.length !== 14 + len || m.subarray(13, -1).some((x) => x > 0x7f)) return;
    const data = m.slice(13, -1);
    if (type === DUMP.sound) {
      this.applyBlock(afterTaking(data, ver));
      this.edited = true;
      this.note("a sound came in over MIDI (not stored)");
      return this.tell();
    }
    const c = m[8] ?? 0, bank = m[11] ?? 0, p = m[12] ?? 0;
    if (c !== 1 || !(bank >= 1 && bank <= 4 && p <= 99)) return this.note("a program dump with control 0: taken, not stored");
    if (this.protect) return (this.note("memory protect is on: nothing stored (the FUNCTION light flashes)"), this.tell());
    for (let k = 0; k * 128 < len; k++) this.memory.set(bank * 100 + p + k, afterTaking(data.slice(k * 128, (k + 1) * 128), ver));
    this.note(`stored as program ${bank * 100 + p}${len > 128 ? ` and ${bank * 100 + p + 1}` : ""}`);
    this.tell();
  }
  programBytes(): Uint8Array {
    const d = this.buffer.slice();
    for (const [key, at] of DEMO_BYTES) d[at] = this.get(key) & 0x7f;
    return d;
  }
  globalBytes(): Uint8Array {
    const d = new Uint8Array(256);
    d[2] = this.protect ? 0 : 1;
    d[GLOBAL.rx] = this.rx - 1;
    d[GLOBAL.tx] = this.tx - 1;
    return d;
  }
  /** Turn a knob by hand, as somebody at the unit would. */
  turn(id: string, value: number) {
    const k = KNOBS.find((x) => x.id === id);
    if (k) this.knob(k.slot, value, "hand");
  }
  override close() {
    super.close();
    this.sound?.allOff(this);
  }
}

export const KEY_NAMES: Record<number, string> = {
  [KEY.mode]: "SELECT (mode)", [KEY.audition]: "AUDITION (demo)", [KEY["+"]]: "+ (write)", [KEY["-"]]: "− (compare)",
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [0x30 + i, String(i)])),
};
export const keyName = (code: number) => KEY_NAMES[code] ?? `key ${code.toString(16)}`;
export { NO_SELECTION, SWITCHES };

/** The knob values the demo unit keeps, and their program bytes: the page's, and the reverb send (byte 107) it plays. */
const DEMO_BYTES: [string, number][] = [...PROGRAM_BYTES, ["cc91", 107]];
/** Bytes whose zero is 64 (signed), and the arp rate (120 BPM), for a made-up sound. */
const SIGNED = [4, ...Array.from({ length: 24 }, (_, i) => 7 + i), 31, 32, 33, 34, 35, 36, 48, 49, 50, 51, 52, 53, 54, 55, 57, 58, 61, 66, 81, 82, 83, 92, 98, 108, 111, 114, 117];
/** The demo's own sound for program n: one of our patches by its last digit, a little different for each n. Not Novation's. */
export function madeUp(n: number): Uint8Array {
  const b = new Uint8Array(128);
  for (const i of SIGNED) b[i] = 64;
  b[84] = 56;
  b[125] = 64;
  const v = new Map<string, number>(Object.entries(INIT));
  const sw = new Map<string, number>([["octave0", 1], ["octave1", 1], ["octave2", 1], ["slope", 1]]);
  for (const [k, x] of Object.entries(FLAVOUR[n % 10] ?? {})) (k.startsWith("cc") || k.startsWith("n") ? v : sw).set(k, x);
  v.set("cc105", Math.max(0, Math.min(127, (v.get("cc105") ?? 64) + ((n * 7) % 17) - 8)));
  if (n === 499) for (const k of ["cc91", "cc74", "cc75"]) v.set(k, 0); // a plain sound to start from
  const [a, c] = mix12(v.get("mix12") ?? 64);
  v.set("cc72", a);
  v.set("cc73", c);
  for (const [k, at] of DEMO_BYTES) b[at] = (v.get(k) ?? b[at] ?? 0) & 0x7f;
  packSwitches(b, sw);
  return b;
}
const setBits = (b: Uint8Array, at: number, lo: number, w: number, x: number) => {
  const mask = ((1 << w) - 1) << lo;
  b[at] = ((b[at] ?? 0) & ~mask) | ((x << lo) & mask);
};
const field = (b: Uint8Array, at: number, lo: number, w: number) => ((b[at] ?? 0) >> lo) & ((1 << w) - 1);
/** The switches into the program's packed bytes (program.ts names the fields). */
function packSwitches(b: Uint8Array, sw: Map<string, number>, only = false) {
  const g = (k: string, d = 0) => sw.get(k) ?? d;
  const bits = (b: Uint8Array, at: number, lo: number, w: number, x: number, k?: string) => (!only || (k && sw.has(k))) && setBits(b, at, lo, w, x);
  for (let o = 0; o < 3; o++) {
    bits(b, 5, 2 * o, 2, g(`oscWave${o}`) ? 3 : 2, `oscWave${o}`);
    bits(b, 6, 2 * o, 2, g(`octave${o}`, 1), `octave${o}`);
  }
  bits(b, 6, 6, 1, g("sync"), "sync");
  bits(b, 0, 5, 1, g("slope", 1), "slope");
  for (let l = 0; l < 2; l++) bits(b, 78, 2 + 2 * l, 2, g(`lfoWave${l}`), `lfoWave${l}`);
  bits(b, 127, 0, 2, g("oscSelect"), "oscSelect");
  bits(b, 127, 2, 2, g("source"), "source");
  bits(b, 127, 4, 2, g("pwmSource"), "pwmSource");
  bits(b, 127, 6, 1, g("lfoSelect"), "lfoSelect");
}
function switchesOf(b: Uint8Array) {
  const sw = new Map<string, number>();
  for (let o = 0; o < 3; o++) {
    sw.set(`oscWave${o}`, field(b, 5, 2 * o, 2) === 3 ? 1 : 0);
    sw.set(`octave${o}`, field(b, 6, 2 * o, 2));
  }
  sw.set("sync", field(b, 6, 6, 1));
  sw.set("slope", field(b, 0, 5, 1));
  for (let l = 0; l < 2; l++) sw.set(`lfoWave${l}`, field(b, 78, 2 + 2 * l, 2));
  sw.set("oscSelect", Math.min(2, field(b, 127, 0, 2)));
  sw.set("source", Math.min(2, field(b, 127, 2, 2)));
  sw.set("pwmSource", Math.min(1, field(b, 127, 4, 2)));
  sw.set("lfoSelect", field(b, 127, 6, 1));
  return sw;
}
