/** The Sounds tab's model (W5, W7): the current sound read and shown, a program chosen on the unit, programs and banks saved to
 *  files, and a file tried (audition) or stored into a user slot.
 *
 *  Everything here uses the stock OS's own dumps and requests (types 00 to 03, 40 to 43), so it works on Novation's 2.1.02 as
 *  on ours. It talks straight to the port, not through the monitor's session (a stock unit never answers the ping), one
 *  request at a time, each waiting for its own reply. While it runs, the session's busy holds the regular panel read and the
 *  controls; a long job (a bank, all banks, a store) is a kit long job: the screen kept awake and a question before the tab
 *  closes.
 *
 *  - Only the owner's click sends anything. Following a program chosen on the unit (its CC 32 + program change on the Tx
 *    channel) reads the current sound again by itself only once our firmware has answered, as the page's rule is.
 *  - Storing writes the unit's memory: only into 300-499 (device.ts refuses the rest), never with memory protect on (read from
 *    the globals just before), with the slot read and saved to a file first (asked; always for a bank), and every stored program
 *    read back and compared: accepted is not the same as stored. */
import { sleep } from "../kit/src/core/timer.js";
import { Refused } from "../kit/src/core/session.js";
import {
  DUMP, GLOBAL, PROGRAM_LEN, StoreRefused, USER_FROM, afterTaking, differ, dumpRequest, programChange, programRequest, readDump, soundMessage, storeMessage,
  type Version,
} from "./device.js";
import { checkFile, programsFile, soundFile, type FileCheck, type FileSound } from "./files.js";
import type { Model } from "./model.js";
import { VERSION } from "./unit.js";

export const SOUND_GROUPS = { read: "programs read from the unit's memory", store: "programs stored into the unit's memory, each read back" } as const;
/** Between requests in a long read, and after a store before its read-back (the unit writes its flash meanwhile). */
export const PACE = { read: 40, store: 300 } as const;
const DEMO_PACE = { read: 2, store: 15 } as const;
const REPLY_MS = 2500;

export interface Shown {
  /** what it is, in words: "the current sound", "program 345" */
  what: string;
  program: number | null;
  data: Uint8Array;
  version: [number, number];
  at: number;
}
export interface Made {
  name: string;
  data: Uint8Array;
  words: string;
}
export type Ask = null | { kind: "slot"; sound: number; slot: number } | { kind: "bank"; from: number; to: number };

export class NotTaken extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "NotTaken";
  }
}
class Stopped extends Error {}

export class Sounds {
  shown: Shown | null = null;
  globals: Uint8Array | null = null;
  /** true on, false off, null not read */
  protect: boolean | null = null;
  follow = true;
  busy = "";
  done = 0;
  total = 0;
  error = "";
  result = "";
  /** files the page made: the last save, and each backup before a store */
  made: Made[] = [];
  file: FileCheck | null = null;
  ask: Ask = null;
  backupFirst = true;
  /** the log's counting line while a bulk job runs (L2) */
  bulk: string | null = null;
  private stop: AbortController | null = null;
  private followAt: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly m: Model) {}

  private tell(p: Partial<Pick<Sounds, "busy" | "done" | "total" | "error" | "result">> = {}) {
    Object.assign(this, p);
    this.m.tell();
  }
  private get pace() {
    return this.m.mode === "demo" ? DEMO_PACE : PACE;
  }
  /** The version bytes to ask with: what our firmware said, or Novation's 2.1.02. The stock OS doesn't check them. */
  private get v(): Version {
    return this.m.version ?? VERSION.stock;
  }
  /** Why nothing can be read or sent just now, or "". */
  get why(): string {
    const m = this.m;
    if (m.mode === "none" || !m.session) return "Connect your unit or start the demo unit first.";
    const ph = m.session.status.phase;
    if (ph === "unplugged" || ph === "closed" || (m.mode === "unit" && m.ports?.link !== "open")) return "Choose the MIDI ports first (at the top of the page): both are needed, the unit answers on its MIDI OUT.";
    if (m.isQuiet) return "The page sends nothing while the unit may be in update mode (Firmware, steps 5 to 7).";
    if (this.busy) return "";
    return m.session.busy.why ?? "";
  }
  reset() {
    this.stop?.abort();
    if (this.followAt) clearTimeout(this.followAt);
    this.shown = this.globals = null;
    this.protect = null;
    this.busy = "";
    this.bulk = null;
    this.ask = null;
  }
  cancel() {
    this.stop?.abort();
  }

  // ---- the plumbing: one request, one reply, straight on the port

  /** Send `msg`, wait for the dump `want` accepts. A dump of the right type that is cut short or damaged rejects at once. */
  private request<T>(msg: Uint8Array, want: (d: Exclude<ReturnType<typeof readDump>, null | string>) => T | undefined, type: number, ms = REPLY_MS): Promise<T> {
    const port = this.m.session?.port;
    if (!port) return Promise.reject(new NotTaken("Not connected."));
    return new Promise((ok, no) => {
      const off = port.listen((x) => {
        if (this.m.echoing) return; // the port handing back what the page sent
        const d = readDump(x);
        if (d === null) return;
        if (typeof d === "string") {
          if (x[7] !== type) return;
          return end(() => no(new NotTaken(`The unit's reply was ${d}. Try again; if it happens again, the MIDI interface may be dropping long messages.`)));
        }
        if (d.type !== type) return;
        const r = want(d);
        if (r !== undefined) end(() => ok(r));
      });
      const t = setTimeout(() => end(() => no(new NotTaken("No answer from the unit. Is it switched on and running normally (not in update mode), with both cables in and the right ports chosen?"))), ms);
      const end = (f: () => void) => (clearTimeout(t), off(), f());
      port.send(msg);
    });
  }
  /** Hold the unit for a job: the panel read and the controls wait; `long`: a kit long job (screen awake, ask before closing). */
  private async hold<T>(why: string, long: boolean, fn: () => Promise<T>): Promise<T | undefined> {
    const no = this.why;
    if (no) return void this.tell({ error: no, result: "" });
    const s = this.m.session!;
    if (s.busy.why) return void this.tell({ error: s.busy.why, result: "" });
    const end = s.busy.begin(why, { job: long });
    this.stop = new AbortController();
    this.tell({ busy: why, error: "", result: "", done: 0, total: 0 });
    try {
      return await fn();
    } catch (e) {
      this.tell({ error: e instanceof Stopped ? e.message : e instanceof NotTaken || e instanceof StoreRefused || e instanceof Refused ? e.message : `It broke off: ${e instanceof Error ? e.message : e}` });
      return undefined;
    } finally {
      end();
      this.stop = null;
      this.bulk = null;
      this.tell({ busy: "" });
    }
  }
  private check(where: string) {
    if (this.stop?.signal.aborted) throw new Stopped(where);
  }
  private readCurrentNow() {
    return this.request(dumpRequest(DUMP.askSound, this.v), (d) => d, 0);
  }
  private readGlobalsNow = async () => {
    const d = await this.request(dumpRequest(DUMP.askGlobals, this.v), (x) => x, 3);
    this.globals = d.data;
    this.protect = (d.data[2] ?? 0) === 0;
    this.m.takeGlobals(d.data);
    return d.data;
  };
  /** One program by request 41; a short reply is asked once more in a long job. */
  private async readOne(n: number, again = false): Promise<{ data: Uint8Array; version: [number, number] }> {
    try {
      return await this.request(programRequest(n, this.v), (d) => (d.program === n ? { data: d.data, version: d.version } : undefined), 1);
    } catch (e) {
      if (!again || !(e instanceof NotTaken)) throw e;
      return this.readOne(n, false);
    }
  }

  // ---- the owner's actions

  /** Read the current sound (request 40) and show it; the Play tab's knobs take its values too. */
  async readCurrent() {
    await this.hold("reading the current sound", false, async () => {
      const d = await this.readCurrentNow();
      this.shown = { what: "the current sound", program: null, data: d.data, version: d.version, at: Date.now() };
      this.m.takeSound(d.data);
      this.tell({ result: "" });
    });
  }
  async readGlobals() {
    await this.hold("reading the global settings", false, async () => void (await this.readGlobalsNow()));
  }
  /** Read one stored program (request 41) and show it. The unit's sound doesn't change. */
  async readProgram(n: number) {
    await this.hold(`reading program ${n}`, false, async () => {
      const d = await this.readOne(n);
      this.shown = { what: `program ${n} (as stored; the unit's sound unchanged)`, program: n, data: d.data, version: d.version, at: Date.now() };
      this.tell({ result: "" });
    });
  }
  /** Choose program n on the unit (CC 32 + program change on its Rx channel, read from the globals), then read it. A state
   *  change only: nothing is stored. */
  async choose(n: number) {
    await this.hold(`choosing program ${n}`, false, async () => {
      if (!this.globals) await this.readGlobalsNow();
      const port = this.m.session!.port;
      for (const x of programChange(this.m.channel, n)) port.send(x);
      await sleep(this.m.mode === "demo" ? 30 : 250);
      const d = await this.readCurrentNow();
      this.shown = { what: `the current sound: program ${n}`, program: n, data: d.data, version: d.version, at: Date.now() };
      this.m.takeSound(d.data);
      this.tell({ result: `Program ${n} chosen on the unit (MIDI channel ${this.m.channel}).` });
    });
  }
  /** The shown sound as a file of the unit's own SysEx. */
  saveShown() {
    const s = this.shown;
    if (!s) return;
    const data = s.program === null ? soundFile(s.data, s.version) : programsFile([{ program: s.program, data: s.data, version: s.version }]);
    this.offer({ name: s.program === null ? "a-station-sound.syx" : `a-station-${s.program}.syx`, data, words: s.what });
  }
  /** One bank (1-4) or all four to a file: request 41 per program, one at a time, paced; Stop at any time (nothing on the unit
   *  changes either way). */
  async saveBank(bank: number | "all") {
    const list = (bank === "all" ? [1, 2, 3, 4] : [bank]).flatMap((b) => Array.from({ length: 100 }, (_, p) => b * 100 + p));
    const name = bank === "all" ? "a-station-all-banks.syx" : `a-station-bank-${bank}.syx`;
    await this.hold(bank === "all" ? "reading all 400 programs: leave the tab open" : `reading bank ${bank}: leave the tab open`, true, async () => {
      const got = await this.readMany(list);
      this.offer({ name, data: programsFile(got), words: bank === "all" ? "all 400 programs" : `bank ${bank} (${bank}00 to ${bank}99)` });
      this.tell({ result: `Read ${got.length} programs. Nothing on the unit changed.` });
    });
  }
  private async readMany(list: number[]) {
    this.bulk = SOUND_GROUPS.read;
    this.tell({ total: list.length, done: 0 });
    const got: { program: number; data: Uint8Array; version: [number, number] }[] = [];
    for (const n of list) {
      this.check(`Stopped after ${got.length} of ${list.length} programs. Nothing on the unit changed; no file was made.`);
      const d = await this.readOne(n, true);
      got.push({ program: n, ...d });
      this.tell({ done: got.length });
      await sleep(this.pace.read);
    }
    this.bulk = null;
    return got;
  }
  /** A file the page made: kept in the list, and handed to the browser to save. */
  private offer(f: Made) {
    this.made = [f, ...this.made.filter((x) => x.name !== f.name)].slice(0, 8);
    this.m.download(f.name, f.data);
    this.m.tell();
  }

  // ---- from a file

  chooseFile(name: string, bytes: Uint8Array) {
    this.file = checkFile(name, bytes);
    this.ask = null;
    this.tell({ error: "", result: "" });
  }
  /** Try sound `i` of the file as the current sound (type 00): heard at once, not stored. Read back to see that it took. */
  async audition(i: number) {
    const f = this.file, s = f?.ok ? f.sounds[i] : undefined;
    if (!s) return;
    await this.hold("trying a sound from the file", false, async () => {
      this.m.session!.port.send(soundMessage(s.data, s.version));
      await sleep(this.m.mode === "demo" ? 20 : 150);
      const d = await this.readCurrentNow();
      const off = differ(d.data, afterTaking(s.data, s.version));
      this.shown = { what: "the current sound (from the file, not stored)", program: null, data: d.data, version: d.version, at: Date.now() };
      this.m.takeSound(d.data);
      if (off.length) throw new NotTaken(`The unit's current sound differs from the file in ${off.length} byte${off.length === 1 ? "" : "s"} (${off.slice(0, 6).join(", ")}${off.length > 6 ? ", …" : ""}): it may not have taken it.`);
      this.tell({ result: `The unit plays it now (read back: the same). It is not stored: choosing a program or switching off undoes it.` });
    });
  }
  /** Ask before storing: the confirm names the slot and what is overwritten. */
  askSlot(sound: number, slot: number) {
    if (!(Number.isInteger(slot) && slot >= USER_FROM && slot <= 499)) return this.tell({ error: slot >= 100 && slot < USER_FROM ? `Program ${slot} is in a factory bank (100 to 299): this page never stores there. Choose 300 to 499.` : "Choose a program from 300 to 499." });
    this.ask = { kind: "slot", sound, slot };
    this.tell({ error: "", result: "" });
  }
  askBank(from: number, to: number) {
    if (!(to === 3 || to === 4)) return this.tell({ error: "Banks 1 and 2 hold the factory sounds: this page stores only into bank 3 (300-399) or 4 (400-499)." });
    this.ask = { kind: "bank", from, to };
    this.tell({ error: "", result: "" });
  }
  dismiss() {
    this.ask = null;
    this.tell();
  }
  /** Memory protect on: say how to turn it off. Read from the globals just before every store. */
  private async protectOff() {
    await this.readGlobalsNow();
    if (this.protect) throw new NotTaken(PROTECT_ON);
  }
  /** Store the asked sound into its slot: memory protect checked, the slot backed up first if asked, stored, read back. */
  async storeSlot() {
    const a = this.ask, f = this.file;
    if (a?.kind !== "slot" || !f?.ok) return;
    const s = f.sounds[a.sound];
    if (!s) return;
    this.ask = null;
    await this.hold(`storing into program ${a.slot}: leave the tab open`, true, async () => {
      const msg = storeMessage(a.slot, s.data, s.version); // refuses a factory slot before anything goes out
      await this.protectOff();
      if (this.backupFirst) {
        this.tell({ result: `Reading program ${a.slot} first, to save it…` });
        const old = await this.readOne(a.slot);
        this.offer({ name: `a-station-${a.slot}-before.syx`, data: programsFile([{ program: a.slot, ...old }]), words: `program ${a.slot} as it was before the store` });
      }
      this.check("Stopped before storing: nothing was written.");
      const r = await this.storeOne(a.slot, msg, s);
      if (r.length) throw new NotTaken(`Program ${a.slot} read back different from the file in ${r.length} byte${r.length === 1 ? "" : "s"} (${r.slice(0, 6).join(", ")}${r.length > 6 ? ", …" : ""}): the unit took the message but did not store it as sent. Is memory protect off? Try again.`);
      this.tell({ result: `Stored as program ${a.slot}, and read back the same.${this.backupFirst ? ` What was there is in a-station-${a.slot}-before.syx.` : ""}` });
    });
  }
  /** A whole bank of the file into bank 3 or 4: its 100 programs backed up first (always), then each stored and read back. */
  async storeBank() {
    const a = this.ask, f = this.file;
    if (a?.kind !== "bank" || !f?.ok) return;
    const src = Array.from({ length: 100 }, (_, p) => f.sounds.find((x) => x.program === a.from * 100 + p));
    if (src.some((x) => !x)) return this.tell({ error: `The file doesn't hold all of bank ${a.from}.` });
    this.ask = null;
    await this.hold(`storing bank ${a.to}: leave the tab open and the unit on`, true, async () => {
      const msgs = src.map((s, p) => storeMessage(a.to * 100 + p, s!.data, s!.version));
      await this.protectOff();
      this.tell({ result: `Backing up bank ${a.to} first…` });
      const old = await this.readMany(Array.from({ length: 100 }, (_, p) => a.to * 100 + p));
      const backup = `a-station-bank-${a.to}-before.syx`;
      this.offer({ name: backup, data: programsFile(old), words: `bank ${a.to} as it was before the store` });
      this.bulk = SOUND_GROUPS.store;
      this.tell({ result: `Storing, each program read back…`, done: 0, total: 100 });
      const wrong: number[] = [];
      for (let p = 0; p < 100; p++) {
        this.check(p ? `Stopped: programs ${a.to}00 to ${a.to * 100 + p - 1} are the file's now, the rest are as they were. ${backup} holds the bank as it was.` : "Stopped before storing: nothing was written.");
        if ((await this.storeOne(a.to * 100 + p, msgs[p]!, src[p]!)).length) wrong.push(a.to * 100 + p);
        this.tell({ done: p + 1 });
      }
      if (wrong.length) throw new NotTaken(`${wrong.length} of 100 programs read back different from the file (${wrong.slice(0, 8).join(", ")}${wrong.length > 8 ? ", …" : ""}). ${backup} holds the bank as it was.`);
      this.tell({ result: `Bank ${a.to} stored from bank ${a.from} of the file, all 100 read back the same. ${backup} holds it as it was.` });
    });
  }
  /** Store one program and read it back (L4: accepted is not applied); the bytes that differ. */
  private async storeOne(n: number, msg: Uint8Array, s: FileSound) {
    this.m.session!.port.send(msg);
    await sleep(this.pace.store);
    const back = await this.readOne(n, true);
    return differ(back.data, afterTaking(s.data, s.version));
  }

  // ---- following the unit

  /** What the unit sends by itself: a program chosen on its panel goes out as CC 32 + program change on its Tx channel. Read
   *  the current sound again shortly after, only while our firmware answers (until then the page sends nothing by itself). */
  heard(x: Uint8Array) {
    if (!this.follow || this.m.echoing || (x[0]! & 0xf0) !== 0xc0) return;
    if ((x[0]! & 15) + 1 !== (this.m.txChannel ?? this.m.channel)) return;
    if (!this.m.linked || this.busy || this.m.tab !== "Sounds") return;
    if (this.followAt) clearTimeout(this.followAt);
    this.followAt = setTimeout(() => {
      this.followAt = null;
      if (!this.busy && !this.m.session?.busy.why) void this.readCurrent();
    }, 150);
  }
}

export const PROTECT_ON = "Memory protect is on, so the unit would not store anything. To turn it off at the unit: press MODE SELECT until the UTILITY light is lit, press + (the display shows it unprotected), then press MODE SELECT until the PROGRAM light is lit again (leaving the mode keeps the setting). Then store again: the page reads the setting first.";
export { PROGRAM_LEN, GLOBAL };
