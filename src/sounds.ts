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
 *    the globals just before), with the slot read and saved to a file first (always: one slot or a bank; each backup its own
 *    name, kept in the list), and every stored program read back and compared: accepted is not the same as stored. Anything
 *    that breaks off once a store message has gone out says which programs are the file's, which one may have been written,
 *    and which file holds what was there. */
import { sleep } from "jtx-panel-kit/core/timer";
import { Refused } from "jtx-panel-kit/core/session";
import {
  DUMP, GLOBAL, PROGRAM_LEN, StoreRefused, USER_FROM, afterTaking, differ, dumpRequest, programChange, programRequest, readDump, soundMessage, storeMessage,
  type Version,
} from "./device.js";
import { STORE_KEY } from "./marks.js";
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
  /** a sound tried from a file: the file's name and the OS that made it (not the unit's) */
  file?: { name: string; version: [number, number] };
}
export interface Made {
  name: string;
  data: Uint8Array;
  words: string;
  /** what was in the unit before a store: never dropped from the list */
  backup?: boolean;
  /** whether the browser took the download (false: save it from the list) */
  saved: boolean;
  /** a backup the owner said is theirs ("I have the backup file"): a download the browser started may still have been
   *  blocked or asked about, so only this lets a store go on (D3: a save from the list doesn't) */
  kept?: boolean;
}
export type Ask = null | { kind: "slot"; sound: number; slot: number } | { kind: "bank"; from: number; to: number };

export class NotTaken extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "NotTaken";
  }
}
class Stopped extends Error {}
/** The waits of a job: Stop ends them at once. */
const STOP = "Stopped.";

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
  /** files the page made: the last saves, and every backup before a store */
  made: Made[] = [];
  file: FileCheck | null = null;
  ask: Ask = null;
  /** the log's counting line while a bulk job runs (L2) */
  bulk: string | null = null;
  /** a store waits for the owner to say they have this backup file, or null */
  keepAsk: string | null = null;
  private stop: AbortController | null = null;
  private followAt: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly m: Model) {}

  private tell(p: Partial<Pick<Sounds, "busy" | "done" | "total" | "error" | "result">> = {}) {
    Object.assign(this, p);
    this.m.tell();
  }
  /** An action refused: said in the tab's lines, or, while a job of this tab runs, as the page's message, so that the job's
   *  own lines (its question, its result) stay as they are. */
  private refuse(why: string) {
    if (this.busy) return this.m.say(why);
    this.tell({ error: why, result: "" });
  }
  /** A new question or file: the last action's lines go, unless a job of this tab runs (its lines are its own). */
  private fresh() {
    if (!this.busy) this.tell({ error: "", result: "" });
    else this.m.tell();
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
    if (m.realWait) return m.realWait;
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
    this.keepAsk = null;
  }
  cancel() {
    this.stop?.abort();
  }

  // ---- the plumbing: one request, one reply, straight on the port

  /** Send `msg`, wait for the dump `want` accepts. A dump of the right type that is cut short or damaged rejects at once. */
  private request<T>(msg: Uint8Array, want: (d: Exclude<ReturnType<typeof readDump>, null | string>) => T | undefined, type: number, ms = REPLY_MS): Promise<T> {
    const port = this.m.session?.port;
    if (!port) return Promise.reject(new NotTaken("Not connected."));
    const stop = this.stop?.signal;
    if (stop?.aborted) return Promise.reject(new Stopped(STOP));
    return new Promise((ok, no) => {
      const abort = () => end(() => no(new Stopped(STOP)));
      stop?.addEventListener("abort", abort, { once: true });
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
      const end = (f: () => void) => (clearTimeout(t), off(), stop?.removeEventListener("abort", abort), f());
      try {
        port.send(msg);
      } catch (e) {
        end(() => no(new NotTaken(`The message could not be sent: the MIDI port is gone (${e instanceof Error ? e.message : e}). Choose the ports again.`)));
      }
    });
  }
  /** Hold the unit for a job: the panel read and the controls wait; `long`: a kit long job (screen awake, ask before closing). */
  private async hold<T>(why: string, long: boolean, fn: () => Promise<T>): Promise<T | undefined> {
    const no = this.why;
    if (no) return void this.refuse(no);
    const s = this.m.session!;
    if (s.busy.why) return void this.refuse(this.busy ? `Not now: ${s.busy.why}.` : s.busy.why);
    const end = s.busy.begin(why, { job: long });
    this.stop = new AbortController();
    this.tell({ busy: why, error: "", result: "", done: 0, total: 0 });
    this.m.notesOffHere(); // their note-offs owed until the job has ended
    try {
      await s.idle(); // a session job under way (a panel read, a ping) finishes before this job's first message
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
  /** A pause in a job; Stop ends it at once. */
  private wait(ms: number) {
    return sleep(ms, this.stop?.signal).catch(() => {
      throw new Stopped(STOP);
    });
  }
  /** `fn`, with a Stop inside it said as `where`. */
  private async stopSays<T>(where: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      throw e instanceof Stopped ? new Stopped(where) : e;
    }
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
      const asked = Date.now(), d = await this.readCurrentNow();
      this.shown = { what: "the current sound", program: null, data: d.data, version: d.version, at: Date.now() };
      this.m.takeSound(d.data, asked);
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
      await this.wait(this.m.mode === "demo" ? 30 : 250);
      const asked = Date.now(), d = await this.readCurrentNow();
      this.shown = { what: `the current sound: program ${n}`, program: n, data: d.data, version: d.version, at: Date.now() };
      this.m.takeSound(d.data, asked);
      this.tell({ result: `Program ${n} chosen on the unit (MIDI channel ${this.m.channel}).` });
    });
  }
  /** The shown sound as a file of the unit's own SysEx. */
  saveShown() {
    const s = this.shown;
    if (!s) return;
    const data = s.program === null ? soundFile(s.data, s.version) : programsFile([{ program: s.program, data: s.data, version: s.version }]);
    this.offer({ name: s.program === null ? "a-station-sound.syx" : `a-station-${s.program}.syx`, data, words: s.what, saved: false });
  }
  /** One bank (1-4) or all four to a file: request 41 per program, one at a time, paced; Stop at any time (nothing on the unit
   *  changes either way). */
  async saveBank(bank: number | "all") {
    const list = (bank === "all" ? [1, 2, 3, 4] : [bank]).flatMap((b) => Array.from({ length: 100 }, (_, p) => b * 100 + p));
    const name = bank === "all" ? "a-station-all-banks.syx" : `a-station-bank-${bank}.syx`;
    await this.hold(bank === "all" ? "reading all 400 programs: leave the tab open" : `reading bank ${bank}: leave the tab open`, true, async () => {
      const got = await this.readMany(list);
      this.offer({ name, data: programsFile(got), words: bank === "all" ? "all 400 programs" : `bank ${bank} (${bank}00 to ${bank}99)`, saved: false });
      this.tell({ result: `Read ${got.length} programs. Nothing on the unit changed.` });
    });
  }
  private async readMany(list: number[]) {
    this.bulk = SOUND_GROUPS.read;
    this.tell({ total: list.length, done: 0 });
    const got: { program: number; data: Uint8Array; version: [number, number] }[] = [];
    const where = () => `Stopped after ${got.length} of ${list.length} programs. Nothing on the unit changed; no file was made.`;
    for (const n of list) {
      this.check(where());
      const d = await this.stopSays(where(), () => this.readOne(n, true));
      got.push({ program: n, ...d });
      this.tell({ done: got.length });
      await this.stopSays(where(), () => this.wait(this.pace.read));
    }
    this.bulk = null;
    return got;
  }
  /** A file the page made: kept in the list, and handed to the browser to save. A save of the same name replaces the older
   *  one, and only the last 8 saves are kept; a backup is never replaced or dropped (each has its own name). */
  private offer(f: Made) {
    f.saved = this.m.download(f.name, f.data);
    const saves = this.made.filter((x) => !x.backup && x.name !== f.name);
    const backups = this.made.filter((x) => x.backup);
    this.made = f.backup ? [f, ...backups, ...saves.slice(0, 8)] : [...backups, f, ...saves.slice(0, 7)];
    this.m.tell();
  }
  /** The owner saved `name` from the list: the browser took the file, so "I have the backup file" is offered for it. A store
   *  waiting for it still waits for that button (D3): the click is not the owner's word that the file is theirs. */
  savedFile(name: string) {
    const f = this.made.find((x) => x.name === name);
    if (!f || f.saved) return;
    f.saved = true;
    if (f.name === this.keepAsk) return this.tell({ result: keepWords(f.name, true) });
    this.m.tell();
  }
  /** "I have the backup file": the owner says the backup a store waits for is in their downloads. */
  haveBackup() {
    const f = this.made.find((x) => x.name === this.keepAsk);
    // offered only once the browser took the download: one it refused is in no downloads
    if (f && f.saved && !f.kept) (f.kept = true), this.m.tell();
  }
  /** Whether "I have the backup file" is offered: the browser took the download of the backup the store waits for. */
  get keepSaved(): boolean {
    return !!this.made.find((x) => x.name === this.keepAsk)?.saved;
  }
  /** "Save it again": the backup a store waits for, offered to the browser once more. */
  saveAgain() {
    const f = this.made.find((x) => x.name === this.keepAsk);
    if (!f) return;
    const was = f.saved;
    f.saved = this.m.download(f.name, f.data) || f.saved;
    if (f.saved !== was) return this.tell({ result: keepWords(f.name, f.saved) });
    this.m.tell();
  }
  /** A backup's name: what it holds, the time, and a counter if two fall in the same second. Never one already offered. */
  private backupName(what: string) {
    const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
    const base = `a-station-${what}-before-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    let name = `${base}.syx`;
    for (let k = 2; this.made.some((x) => x.name === name); k++) name = `${base}-${k}.syx`;
    return name;
  }
  /** Read what is in the unit and offer it as a backup before a store; its name. */
  private backup(what: string, words: string, data: Uint8Array) {
    const name = this.backupName(what);
    this.offer({ name, data, words, backup: true, saved: false });
    return name;
  }
  /** Nothing is stored until the owner has the backup: they press "I have the backup file" (a download the browser started may
   *  still be blocked, or wait on a question of the browser's), offered once the browser took the file (as it is made, by "Save
   *  it again", or saved from the list: D3, the list alone never lets it go on). "Save it again" offers it once more;
   *  Stop leaves the unit as it was. The undo of a store must not live only in an open tab. */
  private async backupKept(name: string) {
    const f = this.made.find((x) => x.name === name);
    if (!f || f.kept) return;
    this.keepAsk = name;
    this.tell({ result: keepWords(name, f.saved) });
    try {
      await this.stopSays(`Stopped before storing: nothing was written. The backup ${name} is still in the list.`, async () => {
        while (!f.kept) await this.wait(200);
      });
    } finally {
      this.keepAsk = null;
    }
  }
  /** What to say about a backup's file. */
  private keep(name: string) {
    const f = this.made.find((x) => x.name === name);
    return f && !f.saved ? `${name} (the browser did not save it: save it from the list on this tab now, and keep it)` : `${name} (in your downloads: keep it)`;
  }

  // ---- from a file

  chooseFile(name: string, bytes: Uint8Array) {
    this.file = checkFile(name, bytes);
    this.ask = null;
    this.fresh();
  }
  /** Store what is shown (the current sound or a program read) into a user slot: it becomes the file below, as if saved and
   *  chosen, and goes through the same question, memory protect check, backup and read-back as a file does. */
  askShown(slot: number) {
    const sh = this.shown;
    if (!sh) return;
    // a slot refused leaves the file chosen before as it was: what is shown becomes the file only once the question is shown
    const no = slotRefused(slot);
    if (no) return this.refuse(no);
    if (this.busy) return this.refuse(`Not now: ${this.busy}.`);
    const data = sh.program === null ? soundFile(sh.data, sh.version) : programsFile([{ program: sh.program, data: sh.data, version: sh.version }]);
    this.file = checkFile(sh.program === null ? "the current sound, as read" : `program ${sh.program}, as read`, data);
    this.askSlot(0, slot);
  }
  /** Try sound `i` of the file as the current sound (type 00): heard at once, not stored. Read back to see that it took. */
  async audition(i: number) {
    const f = this.file, s = f?.ok ? f.sounds[i] : undefined, name = f?.name ?? "";
    if (!s) return;
    await this.hold("trying a sound from the file", false, async () => {
      this.m.session!.port.send(soundMessage(s.data, s.version));
      await this.wait(this.m.mode === "demo" ? 20 : 150);
      const asked = Date.now(), d = await this.readCurrentNow();
      const off = differ(d.data, afterTaking(s.data, s.version));
      this.shown = { what: "the current sound (from the file, not stored)", program: null, data: d.data, version: d.version, at: Date.now(), file: { name, version: s.version } };
      this.m.takeSound(d.data, asked);
      if (off.length) throw new NotTaken(`The unit's current sound differs from the file in ${off.length} byte${off.length === 1 ? "" : "s"} (${off.slice(0, 6).join(", ")}${off.length > 6 ? ", …" : ""}): it may not have taken it.`);
      this.tell({ result: `The unit plays it now (read back: the same). It is not stored: choosing a program or switching off undoes it.` });
    });
  }
  /** Ask before storing: the confirm names the slot and what is overwritten. */
  askSlot(sound: number, slot: number) {
    const no = slotRefused(slot);
    if (no) return this.refuse(no);
    if (this.busy) return this.refuse(`Not now: ${this.busy}.`);
    this.ask = { kind: "slot", sound, slot };
    this.tell({ error: "", result: "" });
  }
  askBank(from: number, to: number) {
    if (!(to === 3 || to === 4)) return this.refuse("Banks 1 and 2 hold the factory sounds: this page stores only into bank 3 (300-399) or 4 (400-499).");
    if (this.busy) return this.refuse(`Not now: ${this.busy}.`);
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
  /** Store the asked sound into its slot: memory protect checked, the slot read and saved to a file first (always), stored,
   *  read back. */
  async storeSlot() {
    const a = this.ask, f = this.file;
    if (a?.kind !== "slot" || !f?.ok) return;
    const s = f.sounds[a.sound];
    if (!s) return;
    this.ask = null;
    await this.hold(`storing into program ${a.slot}: leave the tab open`, true, () => this.marked({ slot: a.slot }, async () => {
      const msg = storeMessage(a.slot, s.data, s.version); // refuses a factory slot before anything goes out
      await this.protectOff();
      this.tell({ result: `Reading program ${a.slot} first, to save it…` });
      const old = await this.stopSays("Stopped before storing: nothing was written.", () => this.readOne(a.slot));
      const backup = this.backup(String(a.slot), `program ${a.slot} as it was before the store`, programsFile([{ program: a.slot, ...old }]));
      this.m.marks.update(STORE_KEY, { backup });
      await this.backupKept(backup);
      this.check(`Stopped before storing: nothing was written. What was in program ${a.slot} is in ${this.keep(backup)}.`);
      this.m.marks.update(STORE_KEY, { storing: true });
      let r: number[];
      try {
        r = await this.storeOne(a.slot, msg, s);
      } catch (e) {
        throw new NotTaken(`${e instanceof Stopped ? "You stopped it after the store went out." : `It broke off after the store went out: ${e instanceof Error ? e.message : e}`} Program ${a.slot} may have been written with the file's sound, or may still hold what was there: read program ${a.slot} to see. What was there before is in ${this.keep(backup)}; to put it back, choose that file here and store it into ${a.slot}.`);
      }
      if (r.length) throw new NotTaken(`Program ${a.slot} read back different from the file in ${r.length} byte${r.length === 1 ? "" : "s"} (${r.slice(0, 6).join(", ")}${r.length > 6 ? ", …" : ""}): the unit took the message but did not store it as sent. Is memory protect off? Try again. What was there before is in ${this.keep(backup)}.`);
      this.tell({ result: `Stored as program ${a.slot}, and read back the same. What was there is in ${this.keep(backup)}.` });
    }));
  }
  /** A whole bank of the file into bank 3 or 4: its 100 programs backed up first, then each stored and read back. */
  async storeBank() {
    const a = this.ask, f = this.file;
    if (a?.kind !== "bank" || !f?.ok) return;
    const src = Array.from({ length: 100 }, (_, p) => f.sounds.find((x) => x.program === a.from * 100 + p));
    if (src.some((x) => !x)) return this.refuse(`The file doesn't hold all of bank ${a.from}.`);
    this.ask = null;
    await this.hold(`storing bank ${a.to}: leave the tab open and the unit on`, true, () => this.marked({ bank: a.to }, async () => {
      const msgs = src.map((s, p) => storeMessage(a.to * 100 + p, s!.data, s!.version));
      await this.protectOff();
      this.tell({ result: `Backing up bank ${a.to} first…` });
      const old = await this.stopSays("Stopped while backing up: nothing was written, and no file was made.", () => this.readMany(Array.from({ length: 100 }, (_, p) => a.to * 100 + p)));
      const backup = this.backup(`bank-${a.to}`, `bank ${a.to} as it was before the store`, programsFile(old));
      this.m.marks.update(STORE_KEY, { backup });
      await this.backupKept(backup);
      this.bulk = SOUND_GROUPS.store;
      this.tell({ result: `Storing, each program read back…`, done: 0, total: 100 });
      const wrong: number[] = [];
      const at = (p: number) => a.to * 100 + p;
      /** what the bank holds now, when the store broke off at program `p` (its message sent if `sent`) */
      const where = (p: number, sent: boolean) => {
        const file = p ? `Programs ${at(0)} to ${at(p - 1)} are the file's now${wrong.length ? ` (but ${wrong.join(", ")} read back different)` : ""}. ` : "";
        const maybe = sent ? `Program ${at(p)} may have been written. ` : "";
        const first = sent ? p + 1 : p;
        const rest = first <= 99 ? `${first === 99 ? `Program ${at(99)} is` : `Programs ${at(first)} to ${at(99)} are`} as they were. ` : "";
        return `${file}${maybe}${rest}${this.keep(backup)} holds the whole bank as it was before.`;
      };
      for (let p = 0; p < 100; p++) {
        this.check(p ? `You stopped it. ${where(p, false)}` : `Stopped before storing: nothing was written. ${this.keep(backup)} holds bank ${a.to}.`);
        if (p === 0) this.m.marks.update(STORE_KEY, { storing: true });
        let r: number[];
        try {
          r = await this.storeOne(at(p), msgs[p]!, src[p]!);
        } catch (e) {
          throw new NotTaken(`${e instanceof Stopped ? "You stopped it." : `It broke off: ${e instanceof Error ? e.message : e}`} ${where(p, true)}`);
        }
        if (r.length) wrong.push(at(p));
        this.tell({ done: p + 1 });
      }
      if (wrong.length) throw new NotTaken(`${wrong.length} of 100 programs read back different from the file (${wrong.slice(0, 8).join(", ")}${wrong.length > 8 ? ", …" : ""}). ${this.keep(backup)} holds the bank as it was.`);
      this.tell({ result: `Bank ${a.to} stored from bank ${a.from} of the file, all 100 read back the same. ${this.keep(backup)} holds it as it was.` });
    }));
  }
  /** A store's mark (marks.ts), so that one cut off by a closed or reloaded tab is said at the next visit with where its
   *  backup is. It goes when the store ends with the page still on the same unit. */
  private async marked<T>(what: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
    const s = this.m.session;
    this.m.marks.begin(STORE_KEY, { ...what, real: this.m.mode === "unit" });
    try {
      return await fn();
    } finally {
      if (this.m.session === s) this.m.marks.end(STORE_KEY);
    }
  }
  /** Store one program and read it back (L4: accepted is not applied); the bytes that differ. Stop ends its waits. */
  private async storeOne(n: number, msg: Uint8Array, s: FileSound) {
    const port = this.m.session?.port;
    if (!port) throw new NotTaken("Not connected.");
    port.send(msg);
    await this.wait(this.pace.store);
    const back = await this.readOne(n, true);
    return differ(back.data, afterTaking(s.data, s.version));
  }

  // ---- following the unit

  /** What the unit sends by itself: a program chosen on its panel goes out as CC 32 + program change on its Tx channel. Read
   *  the current sound again shortly after, only while our firmware answers (until then the page sends nothing by itself). */
  heard(x: Uint8Array) {
    if (this.m.echoing || (x[0]! & 0xf0) !== 0xc0) return;
    if ((x[0]! & 15) + 1 !== (this.m.txChannel ?? this.m.channel)) return;
    if (this.m.tab !== "Sounds" || !this.follow) return this.m.soundMoved(); // the knobs on Play show the current sound too
    if (!this.m.linked || this.busy) return this.m.soundMoved(); // Play reads it when it is looked at
    if (this.followAt) clearTimeout(this.followAt);
    this.followAt = setTimeout(() => {
      this.followAt = null;
      if (!this.busy && !this.m.session?.busy.why) void this.readCurrent();
      else this.m.soundMoved();
    }, 150);
  }
}

/** The question a store waits on until the owner has its backup: in their downloads (the browser took it), or not saved. */
function keepWords(name: string, saved: boolean) {
  return saved
    ? `Is the backup ${name} in your downloads? The browser may have blocked it or be asking about it. Press "I have the backup file" once it is there, or "Save it again": nothing is stored until then. Stop leaves the unit as it was.`
    : `The browser did not save the backup ${name}. Save it from the list on this tab, or press "Save it again", then press "I have the backup file" once you have it: nothing is stored until then. Stop leaves the unit as it was.`;
}
/** Why a program can't be stored into (only 300 to 499), or "". */
export function slotRefused(slot: number): string {
  if (Number.isInteger(slot) && slot >= USER_FROM && slot <= 499) return "";
  return slot >= 100 && slot < USER_FROM ? `Program ${slot} is in a factory bank (100 to 299): this page never stores there. Choose 300 to 499.` : "Choose a program from 300 to 499.";
}
export const PROTECT_ON = "Memory protect is on, so the unit would not store anything. To turn it off at the unit: press SELECT (mode) until the UTILITY light is lit, press + (the display shows it unprotected), then press SELECT (mode) until the PROGRAM light is lit again (leaving the mode keeps the setting). Then store again: the page reads the setting first.";
export { PROGRAM_LEN, GLOBAL };
