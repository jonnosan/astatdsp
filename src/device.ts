/** What the page may say to an A-Station, as bytes. Pure: no port, no timers.
 *
 *  - The monitor of our OS 3.0.0x: `F0 00 20 29 01 40 7F 08 <op> a0 a1 a2 a3 n0 n1 [2n nibbles] F7`, address and n 7 bits a
 *    byte low first, the payload as nibbles high first; replies `08 <op|40> ...`, refusals `08 7F <op> <code>`. A port of
 *    our `mon_client.py` (not public; `request`, `parse`); `tests/vectors/monitor.json` holds bytes made by that file.
 *  - Which ops a build has, from the version its ping answers (W12). An unknown version is said to be unknown, never guessed.
 *  - The stock dump requests: type 40 (the current sound, 142 bytes back) and 43 (the globals, 270 bytes back). They must
 *    carry the bank and program bytes, even for the globals.
 *  - Notes, controllers and NRPNs (CC 98 number, CC 6 value; the A-Station ignores CC 99), always whole messages: an
 *    incomplete one swallows the next message on its way to the unit.
 *
 *  On a public page the monitor's poke (02) and call (03) are never built: `request` refuses them, and so do 0A (DSP write) and
 *  0B (DSP read), which are developer tools. On 3.0.05 a DSP program of ours goes in without them: op 0D puts it into the
 *  staging RAM (0xB400 up to, never at or past, 0xDE00) at most 128 bytes a message, op 09 loads it (address, n = its length,
 *  payload = the nonce), op 0E opens or closes the gate, op 0C goes back to the stock program. Their builders below refuse
 *  anything else. */

export const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x01, 0x40] as const;
export const CH7F = 0x7f;
export const MON = 0x08;

export const OP = { ping: 0x00, peek: 0x01, poke: 0x02, call: 0x03, play: 0x04, stop: 0x05, keys: 0x06, panel: 0x07, knob: 0x08, load: 0x09, dspWrite: 0x0a, dspRead: 0x0b, stockDsp: 0x0c, stage: 0x0d, gate: 0x0e } as const;
/** Ops a public page never sends, whatever asks for them. */
export const NEVER = new Set<number>([OP.poke, OP.call, OP.dspWrite, OP.dspRead]);

export const REFUSALS: Record<number, string> = {
  1: "unknown op", 2: "bad length", 3: "address refused", 4: "odd call address",
  5: "busy: the demo song is playing, or a menu is open", 6: "the DSP program was refused", 7: "the DSP did not answer",
  8: "a DSP program an earlier load used", 9: "not now: no DSP program of ours is loaded, or the stock one runs already",
};

/** What each build can do. 3.0.01 and 3.0.02 have the monitor but no panel ops. */
export interface Build { name: string; panel: boolean; dsp: boolean; staging: boolean }
export const BUILDS: Record<string, Build> = {
  "18 01": { name: "OS 3.0.01", panel: false, dsp: false, staging: false },
  "18 02": { name: "OS 3.0.02", panel: false, dsp: false, staging: false },
  "18 03": { name: "OS 3.0.03", panel: true, dsp: false, staging: false },
  "18 04": { name: "OS 3.0.04", panel: true, dsp: true, staging: false },
  "18 05": { name: "OS 3.0.05", panel: true, dsp: true, staging: true },
};
export const versionKey = (v: readonly [number, number]) => v.map((b) => b.toString(16).padStart(2, "0")).join(" ");
export const buildOf = (v: readonly [number, number]): Build | null => BUILDS[versionKey(v)] ?? null;

export class MonError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "MonError";
  }
}

export const b7 = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (7 * i)) & 0x7f);
export const u7 = (bs: ArrayLike<number>, at = 0, n = bs.length - at) => {
  let v = 0;
  for (let i = n - 1; i >= 0; i--) v = v * 128 + ((bs[at + i] ?? 0) & 0x7f);
  return v;
};
export const nibbles = (d: ArrayLike<number>) => Array.from(d).flatMap((x) => [x >> 4, x & 15]);
export const unNibble = (b: ArrayLike<number>, at: number, n: number) => Uint8Array.from({ length: n }, (_, i) => (((b[at + 2 * i] ?? 0) & 15) << 4) | ((b[at + 2 * i + 1] ?? 0) & 15));

/** One monitor request, as mon_client.request builds it. n defaults to the payload's length (peek: give n, no payload). */
export function request(op: number, addr = 0, payload: ArrayLike<number> = [], n?: number): Uint8Array {
  if (NEVER.has(op)) throw new MonError(`op ${op.toString(16)} is never sent by this page`);
  const len = n ?? payload.length;
  if (!(addr >= 0 && addr < 0x1000000 && len >= 0 && len < 0x4000 && addr + len <= 0x1000000)) throw new MonError(`address ${addr} + ${len} is outside the 24-bit address space`);
  return Uint8Array.from([...HEAD, CH7F, MON, op, ...b7(addr, 4), ...b7(len, 2), ...nibbles(payload), 0xf7]);
}

export const PANEL_BYTES = 31;
/** The panel's state as op 07 reads it: RAM 0xFFFD20 to 0xFFFD39, the LED port, the mode and menu bytes. */
export interface PanelRead {
  /** 0xFFFD20.. (26 bytes): the live digits are at 12 and 13, the dot overlays at 10 and 11, the light under the LFO speed knob at 14 (bit 1), the
   *  PROGRAM blink at 24 */
  ram: Uint8Array;
  /** the LED port, active low: bit 0 PROGRAM, 1 MIDI RX CH, 2 MIDI TX CH, 3 UTILITY, 4 SAVE, 6 FUNCTION */
  pbdr: number;
  /** 0 Program, 1 MIDI Rx channel, 2 MIDI Tx channel, 3 Utility, 4 Save */
  mode: number;
  b11e: number;
  b120: number;
  menu: number;
}
/** Is a light on? MIDI TX CH also flashes whenever the unit sends, and the reply that reads it is itself sent: the port always has it lit. So that
 *  one goes by the mode (our A-Station, 27 Dec 2026). */
export const ledLit = (p: PanelRead | null, bit: number) => !!p && (bit === 2 ? p.mode === 2 : ((p.pbdr >> bit) & 1) === 0);
export const lfoLit = (p: PanelRead | null) => !!p && ((p.ram[14] ?? 0) & 2) !== 0;
export type Reply =
  | { op: 0; version: [number, number]; tag: string }
  | { op: 1; addr: number; data: Uint8Array }
  | { op: 4 | 8 | 0x0c | 0x0e }
  | { op: 5; wasPlaying: boolean }
  | { op: 6; keys: number }
  | { op: 7; panel: PanelRead }
  | { op: 9; loaded: number }
  | { op: 0x0d; sum: number }
  | { op: "refused"; of: number; code: number; why: string };

export const isReply = (m: ArrayLike<number>) => m.length >= 10 && HEAD.every((b, i) => m[i] === b) && m[7] === MON && m[m.length - 1] === 0xf7;

/** A reply, or null for a message that is not a monitor reply. A malformed reply throws. */
export function parse(m: Uint8Array): Reply | null {
  if (!isReply(m)) return null;
  const op = m[8] ?? 0, b = m.subarray(9, -1);
  const want = (n: number) => {
    if (b.length !== n) throw new MonError(`malformed reply to op ${(op & 0x3f).toString(16)}`);
  };
  switch (op) {
    case 0x7f:
      want(2);
      return { op: "refused", of: b[0] ?? 0, code: b[1] ?? 0, why: REFUSALS[b[1] ?? 0] ?? `code ${b[1]}` };
    case 0x40:
      want(6);
      return { op: 0, version: [b[0] ?? 0, b[1] ?? 0], tag: String.fromCharCode(...b.subarray(2)) };
    case 0x41: {
      const n = u7(b, 4, 2);
      if (b.length !== 6 + 2 * n || b.subarray(6).some((x) => x > 15)) throw new MonError("malformed peek reply");
      return { op: 1, addr: u7(b, 0, 4), data: unNibble(b, 6, n) };
    }
    case 0x44: case 0x48: case 0x4c: case 0x4e:
      want(0);
      return { op: (op - 0x40) as 4 | 8 | 0x0c | 0x0e };
    case 0x45:
      want(1);
      return { op: 5, wasPlaying: !!b[0] };
    case 0x46:
      want(1);
      return { op: 6, keys: b[0] ?? 0 };
    case 0x47: {
      if (b.length !== 2 * PANEL_BYTES || b.some((x) => x > 15)) throw new MonError(`panel reply: ${b.length} nibbles`);
      const d = unNibble(b, 0, PANEL_BYTES);
      return { op: 7, panel: { ram: d.slice(0, 26), pbdr: d[26] ?? 0xff, mode: d[27] ?? 0, b11e: d[28] ?? 0, b120: d[29] ?? 0, menu: d[30] ?? 0 } };
    }
    case 0x49:
      want(1);
      return { op: 9, loaded: b[0] ?? 0 };
    case 0x4d:
      want(1);
      return { op: 0x0d, sum: b[0] ?? 0 };
    default:
      throw new MonError(`unknown reply op ${op.toString(16)}`);
  }
}

/** A match for Session.exchange: the reply to `op`, or its refusal; anything else is not ours. */
export function replyTo<T extends Reply>(op: number) {
  return (m: Uint8Array): T | { op: "refused"; of: number; code: number; why: string } | undefined => {
    let r: Reply | null;
    try {
      r = parse(m);
    } catch {
      return undefined;
    }
    if (!r) return undefined;
    if (r.op === "refused") return r.of === op ? r : undefined;
    return r.op === op ? (r as T) : undefined;
  };
}

export const ping = {
  message: request(OP.ping),
  match: (m: Uint8Array) => {
    const r = replyTo<Extract<Reply, { op: 0 }>>(OP.ping)(m);
    return r && r.op === 0 ? r : undefined;
  },
};

// ---- keys (op 06) and knobs (op 08)

/** Key codes of the panel (our device notes, not public: RP5): ASCII digits, + P, − N, MODE S, AUDITION D. */
export const KEY = { "0": 0x30, "1": 0x31, "2": 0x32, "3": 0x33, "4": 0x34, "5": 0x35, "6": 0x36, "7": 0x37, "8": 0x38, "9": 0x39, "+": 0x50, "-": 0x4e, mode: 0x53, audition: 0x44 } as const;
export const KEY_CODES = new Set<number>(Object.values(KEY));
/** One key event word: state << 8 | code, 1 = pressed, 0 = let go. A release matters: without it + and − repeat and an audition
 *  note hangs (RP8). Only the panel's keys are built; the ten switches' events are not traced, so none is sent. */
export function keyEvent(code: number, down: boolean): Uint8Array {
  if (!KEY_CODES.has(code)) throw new MonError(`key code ${code} is not one of the panel's keys`);
  return request(OP.keys, 0, [down ? 1 : 0, code]);
}
export const KNOB_SLOTS = 0x19;
/** A knob reading into the unit's knob ring, as if the knob had been turned there: slot 0 to 0x18, value 0 to 127. */
export function knobReading(slot: number, value: number): Uint8Array {
  if (!(Number.isInteger(slot) && slot >= 0 && slot < KNOB_SLOTS && Number.isInteger(value) && value >= 0 && value <= 127)) throw new MonError("knob: slot 0..0x18, value 0..127");
  return request(OP.knob, 0, [slot, value]);
}

// ---- the stock SysEx dumps

export const DUMP = { sound: 0x00, program: 0x01, pair: 0x02, globals: 0x03, askSound: 0x40, askGlobals: 0x43 } as const;
/** A dump request. `version`: the bytes the unit answered with (11 02 for 2.1.02). */
export function dumpRequest(type: 0x40 | 0x43, version: readonly [number, number]): Uint8Array {
  return Uint8Array.from([...HEAD, CH7F, type, 0x00, version[0], version[1], 0x00, 0x00, 0xf7]);
}
/** The data of a dump the unit sent (type 00 current sound: 128 bytes; 03 globals: 256), or undefined. */
export function dumpData(m: Uint8Array, type: 0x00 | 0x03): Uint8Array | undefined {
  const len = type === 0x00 ? 128 : 256;
  if (m.length !== 14 + len || !HEAD.every((b, i) => m[i] === b) || m[7] !== type || m[m.length - 1] !== 0xf7) return undefined;
  return m.slice(13, 13 + len);
}
/** Global bytes the page reads: 4 the Rx channel, 5 the Tx channel (0 = channel 1). */
export const GLOBAL = { rx: 4, tx: 5 } as const;

// ---- channel messages

const chan = (ch: number) => {
  if (!(Number.isInteger(ch) && ch >= 1 && ch <= 16)) throw new RangeError("channel 1 to 16");
  return ch - 1;
};
const d7 = (v: number) => Math.max(0, Math.min(127, Math.round(v)));
export const cc = (ch: number, n: number, v: number) => Uint8Array.from([0xb0 | chan(ch), d7(n), d7(v)]);
/** An NRPN as the A-Station takes it: CC 98 the number, CC 6 the value; two whole messages. */
export const nrpn = (ch: number, n: number, v: number) => [cc(ch, 98, n), cc(ch, 6, v)];
export const noteOn = (ch: number, note: number, vel: number) => Uint8Array.from([0x90 | chan(ch), d7(note), Math.max(1, d7(vel))]);
export const noteOff = (ch: number, note: number) => Uint8Array.from([0x80 | chan(ch), d7(note), 0x40]);
/** Notes off: CC 123, which the A-Station takes as all notes off. */
export const allNotesOff = (ch: number) => cc(ch, 123, 0);

// ---- a DSP program of ours (3.0.05: ops 0D, 09, 0E, 0C)

export const STAGING = { from: 0xb400, to: 0xde00 } as const;
export const STAGE_PIECE = 128;
/** One piece of a staging blob into the staging RAM (op 0D): 1 to 128 bytes, inside 0xB400..0xDDFF. */
export function stagePiece(addr: number, bytes: ArrayLike<number>): Uint8Array {
  const n = bytes.length;
  if (!(Number.isInteger(addr) && n >= 1 && n <= STAGE_PIECE && addr >= STAGING.from && addr + n <= STAGING.to)) throw new MonError(`staging: ${n} bytes at ${addr.toString(16)} is not inside B400..DDFF in pieces of 1 to 128`);
  return request(OP.stage, addr, bytes);
}
/** The sum op 0D answers for a piece: its bytes' sum, 7 bits. */
export const pieceSum = (bytes: ArrayLike<number>) => Array.from(bytes).reduce((a, x) => a + x, 0) & 0x7f;
/** Op 09: load the blob staged at `addr`, `n` bytes long; the payload is the blob's nonce, two bytes high first. */
export function loadRequest(addr: number, n: number, nonce: number): Uint8Array {
  if (!(addr === STAGING.from && Number.isInteger(n) && n >= 12 && n % 2 === 0 && addr + n <= STAGING.to)) throw new MonError(`load: ${n} bytes at ${addr.toString(16)} is not a blob in the staging RAM`);
  if (!(Number.isInteger(nonce) && nonce >= 0 && nonce <= 0xffff)) throw new MonError("load: the nonce is 16 bits");
  return request(OP.load, addr, [nonce >> 8, nonce & 0xff], n);
}
/** Op 0E: address 1 opens the gate (the stock code drives our program), 0 closes it. */
export const gateRequest = (open: boolean) => request(OP.gate, open ? 1 : 0);
/** Op 0C: back to the stock DSP program and the current sound. */
export const stockRequest = () => request(OP.stockDsp);
/** Waits for ops 09 and 0C: they reset and load the DSP before they answer (each of their own waits is at most 0.5 s). */
export const DSP_TIMEOUT_MS = 6000;

export const TIMEOUT_MS = 1000; // a DIN cable: a panel reply is about 72 bytes, 23 ms at 31,250 baud; generous for interfaces

// ---- programs: the stock OS's own dumps and requests (2.1.02 and ours alike)

/** The A-Station's banks: 100-199 and 200-299 hold the factory sounds, 300-399 and 400-499 the owner's. The page stores only
 *  into the owner's banks, however it is asked. */
export const USER_FROM = 300;
export const PROGRAM_LEN = 128;
export type Version = readonly [number, number];
export class StoreRefused extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "StoreRefused";
  }
}
const isProgram = (n: number) => Number.isInteger(n) && n >= 100 && n <= 499;
export const bankOf = (n: number) => Math.floor(n / 100);
const block = (data: ArrayLike<number>) => {
  if (data.length !== PROGRAM_LEN || Array.from(data).some((x) => !(x >= 0 && x <= 0x7f))) throw new MonError("a program is 128 bytes of 0 to 127");
  return Array.from(data);
};
const dumpHead = (type: number, control: number, v: Version, bank: number, program: number) => [...HEAD, CH7F, type, control, v[0], v[1], bank, program];
/** Request 41 for program 100-499. Control 1: the bank byte counts (with 0 the unit would use its selected bank); the reply
 *  copies the control byte. */
export function programRequest(n: number, v: Version): Uint8Array {
  if (!isProgram(n)) throw new MonError("programs are 100 to 499");
  return Uint8Array.from([...dumpHead(0x41, 1, v, bankOf(n), n % 100), 0xf7]);
}
/** Type 00: make 128 bytes the current sound. Not stored: a program change or switching off undoes it. */
export function soundMessage(data: ArrayLike<number>, v: Version): Uint8Array {
  return Uint8Array.from([...dumpHead(DUMP.sound, 0, v, 0, 0), ...block(data), 0xf7]);
}
/** Type 01 with control 1: store 128 bytes as program 300-499 (it writes the unit's memory). A factory slot (100-299) is
 *  refused here, whatever asks for it. */
export function storeMessage(n: number, data: ArrayLike<number>, v: Version): Uint8Array {
  if (!isProgram(n)) throw new StoreRefused("Programs are 100 to 499.");
  if (n < USER_FROM) throw new StoreRefused(`Program ${n} is in a factory bank (100 to 299): this page never stores there. Choose 300 to 499.`);
  return Uint8Array.from([...dumpHead(DUMP.program, 1, v, bankOf(n), n % 100), ...block(data), 0xf7]);
}
/** Type 01 with control 0, for a file: what the unit sends for one program, with nothing that would make another program
 *  store it into a set slot. */
export function programFileMessage(n: number, data: ArrayLike<number>, v: Version): Uint8Array {
  if (!isProgram(n)) throw new MonError("programs are 100 to 499");
  return Uint8Array.from([...dumpHead(DUMP.program, 0, v, bankOf(n), n % 100), ...block(data), 0xf7]);
}
/** Choosing program 100-499 on the unit: CC 32 = the bank (1-4), then program change 0-99, on its Rx channel. */
export function programChange(ch: number, n: number): [Uint8Array, Uint8Array] {
  if (!isProgram(n)) throw new RangeError("programs are 100 to 499");
  return [cc(ch, 32, bankOf(n)), Uint8Array.from([0xc0 | (ch - 1), n % 100])];
}

/** A dump as the unit sends it, taken apart. `program` is 100-499 for types 01 and 02 (02: the first, even one), else null. */
export interface Dump {
  type: 0 | 1 | 2 | 3;
  control: number;
  version: [number, number];
  program: number | null;
  /** 128 bytes (00, 01), 256 (02: two programs; 03: the globals) */
  data: Uint8Array;
}
const DUMP_LEN: Record<number, number> = { 0: 142, 1: 142, 2: 270, 3: 270 };
/** A whole A-Station dump, or what is wrong with it in words, or null when it is not an A-Station dump at all. */
export function readDump(m: Uint8Array): Dump | string | null {
  if (m.length < 9 || m[0] !== 0xf0 || !HEAD.every((b, i) => m[i] === b)) return null;
  const type = m[7] ?? -1;
  const want = DUMP_LEN[type];
  if (want === undefined) return null;
  if (m[m.length - 1] !== 0xf7) return `a ${DUMP_NAMES[type]} that doesn't end (no F7)`;
  if (m.length !== want) return `a ${DUMP_NAMES[type]} of ${m.length} bytes, not ${want}: cut short or damaged`;
  if (m.subarray(1, -1).some((x) => x > 0x7f)) return `a ${DUMP_NAMES[type]} with a byte over 127 inside: damaged`;
  const bank = m[11] ?? 0, p = m[12] ?? 0;
  let program: number | null = null;
  if (type === 1 || type === 2) {
    if (!(bank >= 1 && bank <= 4 && p <= 99)) return `a ${DUMP_NAMES[type]} for bank ${bank}, program ${p}: no such program`;
    if (type === 2 && p % 2) return "a program pair that starts on an odd program";
    program = bank * 100 + p;
  }
  return { type: type as Dump["type"], control: m[8] ?? 0, version: [m[9] ?? 0, m[10] ?? 0], program, data: m.slice(13, -1) };
}
export const DUMP_NAMES: Record<number, string> = { 0: "current sound", 1: "program", 2: "program pair", 3: "global settings dump" };

/** The versions a dump may carry: Novation's 1.0.x (08 xx) and 2.1.02 (11 02), and ours (18 01 to 18 05). */
export function versionName(v: Version): string | null {
  if (v[0] === 0x08 && v[1] <= 99) return `OS 1.0.${String(v[1]).padStart(2, "0")}`;
  if (v[0] === 0x11 && v[1] === 0x02) return "OS 2.1.02";
  return buildOf(v)?.name ?? null;
}
/** The unit clears program byte 43 (filter overdrive) of a sound whose version bytes are 08 07 or lower, as it takes it
 *  (our device notes, not public: "Program conversion"). What a stored or auditioned sound should read back as. */
export function afterTaking(data: Uint8Array, v: Version): Uint8Array {
  const d = data.slice();
  if ((v[0] << 8) + v[1] <= 0x0807) d[43] = 0;
  return d;
}
/** The bytes that differ, by place. */
export const differ = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).filter((i) => a[i] !== b[i]);
